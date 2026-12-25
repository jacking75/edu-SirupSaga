using System.Data.Common;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;
namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private static string ChairHash(ChairCommand command)=>CombatHash(new{command.Owner.CharacterId,command.OperationId,command.Action,
        command.ExpectedRevision,command.ItemInstanceId,command.InventoryRevision,command.StatsRevision,command.CapturedNextHealAt,command.CapturedHealSequence});
    private static async Task<ChairAuthority?> ReadChair(DbSession s,DbTransaction? tx,string characterId,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT * FROM CharacterChairs WHERE CharacterId=@characterId",new{characterId},tx,ct);
        if(rows.Count==0)return null;var row=rows.Single();
        var pose=JsonSerializer.Deserialize<ChairPosture>(row.Text("StateJson"))??throw new PersistenceException("chair_state_invalid");
        Require(pose.Revision==row.Long("Revision"),"chair_state_invalid");
        return new(pose,row.Long("OwnerEpoch"),new(row.Int("WorldId"),row.Int("ChannelId"),row.Int("MapId"),Guid.Parse(row.Text("InstanceId"))));
    }
    private static async Task<ChairReceipt?> ReadChairReceipt(DbSession s,DbTransaction? tx,ChairCommand command,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT CharacterId,RequestHash,ResultJson FROM ChairOperations WHERE OperationId=@id",new{id=command.OperationId.ToString("N")},tx,ct);
        if(rows.Count==0)return null;var row=rows.Single();
        Require(row.Text("CharacterId")==command.Owner.CharacterId&&row.Text("RequestHash")==ChairHash(command),"chair_payload_conflict");
        return JsonSerializer.Deserialize<ChairReceipt>(row.Text("ResultJson"))??throw new PersistenceException("chair_receipt_invalid");
    }
    public async Task<ChairReceipt?> FindChairAsync(ChairCommand command,CancellationToken ct=default)
    {
        command=command with{Owner=Normalize(command.Owner)};
        await using var session=await sessions.OpenAsync(ct);return await ReadChairReceipt(session,null,command,ct);
    }
    public Task<ChairQuery> QueryChairAsync(ChairCommand command,CancellationToken ct=default)
    {
        ValidateLocation(command.Location);command=command with{Owner=Normalize(command.Owner)};
        return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockCombatOwner(s,tx,now,command.Owner,command.Location,token);
            var known=await ReadChairReceipt(s,tx,command,token);
            var chair=await ReadChair(s,tx,command.Owner.CharacterId,token)??new(ChairPosture.Empty,command.Owner.OwnerEpoch,command.Location);
            var asset=await LoadAssets(s,tx,command.Owner.CharacterId,false,token);
            await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),command.Owner,command.Location,token);
            return new ChairQuery(known,chair,asset);
        },ct);
    }
    public async Task<ChairReceipt> ExecuteChairAsync(ChairCommand command,CancellationToken ct=default)
    {
        Require(command.OperationId!=Guid.Empty&&Enum.IsDefined(command.Action)&&command.ExpectedRevision>=0&&command.StatsRevision>=0&&
            command.InventoryRevision>=0,"chair_intent_invalid");
        ValidateLocation(command.Location);command=command with{Owner=Normalize(command.Owner)};
        try
        {
            return await TransactionAsync(async(s,tx,now,token)=>
            {
                await LockCombatOwner(s,tx,now,command.Owner,command.Location,token);
                var previous=await ReadChairReceipt(s,tx,command,token);
                var before=await LoadAssets(s,tx,command.Owner.CharacterId,false,token);
                var authority=await ReadChair(s,tx,command.Owner.CharacterId,token)??new(ChairPosture.Empty,command.Owner.OwnerEpoch,command.Location);
                if(previous is not null)return previous with{Chair=authority,Character=before,HpRecovered=0,Replayed=true};
                Require(before.BaseState.StatsRevision==command.StatsRevision&&before.Inventory.Revision==command.InventoryRevision,"chair_asset_revision_conflict");
                var (asset,vitals)=await ExpireAssets(s,tx,command.Owner.CharacterId,before,command.CurrentVitals,await NowAsync(s,tx,token),token);
                var pose=authority.Posture;int recovered=0;string code;
                if(command.Action==ChairAction.ResetAdmission)
                {pose=ChairRules.Stand(pose);code="ChairAdmissionReset";}
                else
                {
                    Require(authority.OwnerEpoch==command.Owner.OwnerEpoch&&authority.Location==command.Location,"chair_owner_changed");
                    Require(pose.Revision==command.ExpectedRevision,"chair_revision_conflict");
                    switch(command.Action)
                    {
                        case ChairAction.Sit:
                            Require(vitals.Hp>0,"chair_dead");
                            pose=ChairRules.Sit(pose,asset.Inventory,command.ItemInstanceId,command.X,command.Y,command.GroundedIdle,await NowAsync(s,tx,token));
                            code="ChairSitting";break;
                        case ChairAction.Stand:pose=ChairRules.Stand(pose);code="ChairStanding";break;
                        case ChairAction.Recover:
                            var recovery=ChairRules.Recover(pose,asset.Inventory,vitals,asset.EffectiveStats.MaxHp,command.ExpectedRevision,
                                command.CapturedNextHealAt,command.CapturedHealSequence,command.X,command.Y,command.GroundedIdle,await NowAsync(s,tx,token));
                            pose=recovery.Posture;vitals=recovery.Vitals;recovered=recovery.HpRecovered;code="ChairRecovered";break;
                        default:throw new PersistenceException("chair_intent_invalid");
                    }
                }
                var current=new ChairAuthority(pose,command.Owner.OwnerEpoch,command.Location);
                var parameters=new{characterId=command.Owner.CharacterId,revision=pose.Revision,epoch=command.Owner.OwnerEpoch,
                    world=command.Location.WorldId,channel=command.Location.ChannelId,map=command.Location.MapId,instance=command.Location.InstanceId.ToString("N"),state=JsonSerializer.Serialize(pose)};
                if(await ScalarAsync(s,"SELECT COUNT(*) FROM CharacterChairs WHERE CharacterId=@characterId",parameters,tx,token)==0)
                    await ExecuteAsync(s,"INSERT INTO CharacterChairs(CharacterId,Revision,OwnerEpoch,WorldId,ChannelId,MapId,InstanceId,StateJson) VALUES(@characterId,@revision,@epoch,@world,@channel,@map,@instance,@state)",parameters,tx,token);
                else await ExecuteAsync(s,"UPDATE CharacterChairs SET Revision=@revision,OwnerEpoch=@epoch,WorldId=@world,ChannelId=@channel,MapId=@map,InstanceId=@instance,StateJson=@state WHERE CharacterId=@characterId",parameters,tx,token);
                // 서버가 스스로 넣는 입장 초기화·일어서기는 HP·MP를 바꾸지 않는다. 그때 StatsRevision을 올리면
                // 그 갱신이 닿기 전 클라이언트가 보낸 능력·아이템 요청이 revision 충돌로 거절된다(CL36).
                if(vitals!=Vitals(asset.BaseState))await WriteVitals(s,tx,command.Owner.CharacterId,vitals,token);
                var result=new ChairReceipt(command.OperationId,code,current,await LoadAssets(s,tx,command.Owner.CharacterId,false,token),recovered);
                await ExecuteAsync(s,"INSERT INTO ChairOperations(OperationId,CharacterId,RequestHash,ResultJson,WorkJson,CreatedAt) VALUES(@id,@characterId,@hash,@result,@work,@now)",
                    new{id=command.OperationId.ToString("N"),characterId=command.Owner.CharacterId,hash=ChairHash(command),result=JsonSerializer.Serialize(result),work=JsonSerializer.Serialize(command),now=await NowAsync(s,tx,token)},tx,token);
                await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),command.Owner,command.Location,token);return result;
            },ct);
        }
        catch(InventoryException error){throw new PersistenceException(error.Code);}
        catch(AbilityException error){throw new PersistenceException(error.Code);}
        catch(Exception error)when(sessions.Provider.IsUniqueViolation(error))
        {
            var current=await QueryChairAsync(command,ct);
            return (current.Receipt??throw new PersistenceException("chair_operation_conflict")) with
                {Chair=current.Chair,Character=current.Character,Replayed=true,HpRecovered=0};
        }
    }
}
