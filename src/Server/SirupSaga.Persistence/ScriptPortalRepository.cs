using System.Data.Common;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private static async Task<int> ReadPreviousMap(DbSession s,DbTransaction? tx,string character,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT MapId FROM CharacterPreviousMaps WHERE CharacterId=@character",new{character},tx,ct);
        return rows.Count==0?0:rows[0].Int("MapId"); // 원본 SQL의 previousMapID 초기값이다.
    }
    private static async Task WritePreviousMap(DbSession s,DbTransaction tx,string character,int sourceMap,int targetMap,CancellationToken ct)
    {
        if(sourceMap==targetMap||ScriptPortalRules.IsFreeMarket(sourceMap))return;
        var parameters=new{character,map=sourceMap};
        if(await ScalarAsync(s,"SELECT COUNT(*) FROM CharacterPreviousMaps WHERE CharacterId=@character",parameters,tx,ct)==0)
            await ExecuteAsync(s,"INSERT INTO CharacterPreviousMaps(CharacterId,MapId,Revision) VALUES(@character,@map,1)",parameters,tx,ct);
        else await ExecuteAsync(s,"UPDATE CharacterPreviousMaps SET MapId=@map,Revision=Revision+1 WHERE CharacterId=@character",parameters,tx,ct);
    }
    private static async Task RememberMapChange(DbSession s,DbTransaction tx,string character,int targetMap,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT MapId FROM Characters WHERE CharacterId=@character",new{character},tx,ct);
        Require(rows.Count==1,"character_not_found");await WritePreviousMap(s,tx,character,rows[0].Int("MapId"),targetMap,ct);
    }
    private static ScriptPortalDestination PortalDestination(CombatLocation source,ScriptPortalBinding portal,int previousMap)
    {
        try{return ScriptPortalRules.Resolve(source.MapId,portal.PortalId,previousMap);}
        catch(InventoryException error){throw new PersistenceException(error.Code);}
    }
    private static async Task ValidatePortalEnabled(DbSession s,DbTransaction tx,CombatLocation source,string portal,CancellationToken ct)
    {
        if(portal.Length==0)return;
        var current=await ReadAdminMap(s,tx,source,ct);
        Require(current.Portals.SingleOrDefault(p=>p.Id==portal)?.Enabled!=false,"portal_disabled");
    }
    public Task<ScriptPortalDestination> ResolveScriptPortalAsync(CombatOwner owner,CombatLocation source,ScriptPortalBinding portal,
        int x,int y,CancellationToken ct=default)
    {
        owner=Normalize(owner);ValidateLocation(source);
        return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockSocialWorld(s,tx,source.WorldId,token);await LockCombatOwner(s,tx,now,owner,source,token);
            Require(ScriptPortalRules.InRange(x,y,portal.X,portal.Y),"script_portal_too_far");
            var target=PortalDestination(source,portal,await ReadPreviousMap(s,tx,owner.CharacterId,token));
            var asset=await LoadAssets(s,tx,owner.CharacterId,false,token);
            Require(asset.BaseState.Level>=target.MinimumLevel,"script_portal_level_required");
            await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,source,token);return target;
        },ct);
    }
    private async Task ValidateScriptPortal(DbSession s,DbTransaction tx,long now,CombatOwner owner,CombatLocation source,
        ScriptPortalBinding portal,CharacterState checkpoint,CombatLocation target,Guid transfer,CancellationToken ct)
    {
        Require(source.WorldId==target.WorldId&&source.ChannelId==target.ChannelId&&source.InstanceId==target.InstanceId,"script_portal_channel_instance_mismatch");
        Require(checkpoint.MapId==source.MapId&&ScriptPortalRules.InRange(checkpoint.X,checkpoint.Y,portal.X,portal.Y),"script_portal_too_far");
        var rule=PortalDestination(source,portal,await ReadPreviousMap(s,tx,owner.CharacterId,ct));
        Require(rule.MapId==target.MapId,"script_portal_destination_changed");
        var assets=await LoadAssets(s,tx,owner.CharacterId,false,ct);
        Require(assets.BaseState.Level>=rule.MinimumLevel,"script_portal_level_required");
        if(rule.CheckActive)
        {
            var administration=await ReadAdminMap(s,tx,target,ct);
            Require(!administration.Properties.Any(p=>p.Key=="eventActive"&&bool.TryParse(p.Value,out bool value)&&value),"script_portal_boss_active");
            var reactors=await ReadAsync(s,"SELECT StateJson FROM WorldReactors WHERE "+P14MapWhere,P14MapArgs(target),tx,ct);
            Require(!reactors.Any(r=>JsonSerializer.Deserialize<ReactorState>(r.Text("StateJson")) is{Retired:true,TemplateId:9000001 or 9000002}),"script_portal_boss_active");
            Require(await ScalarAsync(s,"SELECT COUNT(*) FROM WorldAdminMobSeeds WHERE "+P14MapWhere+" AND Status='Alive' AND (TemplateId IN(8500000,8500001,8500002) OR TemplateId BETWEEN 8800000 AND 8800010)",P14MapArgs(target),tx,ct)==0,"script_portal_boss_active");
        }
        if(rule.Capacity>0)
        {
            // world 배타 잠금 아래 현재 actor와 아직 도착하지 않은 인계 예약을 같은 정원으로 센다.
            var present=await ReadAsync(s,"SELECT c.CharacterId FROM Characters c JOIN CharacterLeases l ON l.CharacterId=c.CharacterId JOIN ChannelAdmissions a ON a.AdmissionId=c.AdmissionId WHERE c.MapId=@map AND a.WorldId=@world AND a.ChannelId=@channel AND a.State='active' AND l.LeaseUntil>@now AND NOT EXISTS(SELECT 1 FROM CharacterRoutes r WHERE r.CharacterId=c.CharacterId AND (r.MapId<>@map OR r.InstanceId<>@instance))",
                new{world=target.WorldId,channel=target.ChannelId,map=target.MapId,instance=target.InstanceId.ToString("N"),now},tx,ct);
            var characters=present.Select(r=>r.Text("CharacterId")).ToHashSet(StringComparer.Ordinal);
            var pending=await ReadAsync(s,"SELECT * FROM CharacterTransfers WHERE WorldId=@world AND State IN('Prepared','TargetReady','OwnerTransferred') AND "+UnsupersededTransfer,new{world=target.WorldId},tx,ct);
            foreach(var row in pending)
            {
                var reservation=Transfer(row);
                if(reservation.TransferId!=transfer&&reservation.ExpiresAt>now&&reservation.TargetMap.Location==target)
                    characters.Add(Id(reservation.CharacterId));
            }
            characters.Remove(owner.CharacterId);
            Require(characters.Count<rule.Capacity,"script_portal_room_full");
        }
    }
    private static string LocalPortalHash(LocalPortalCommand command)=>CombatHash(new{command.OperationId,command.Owner.CharacterId,MapId=command.OriginalMapId,command.PortalId});
    private static LocalPortalReceipt ValidateLocalPortalReceipt(Row row,LocalPortalCommand command)
    {
        var known=JsonSerializer.Deserialize<LocalPortalReceipt>(row.Text("ResultJson"))??throw new PersistenceException("portal_receipt_invalid");
        Require(row.Text("CharacterId")==command.Owner.CharacterId&&known.PortalId==command.PortalId&&
            (command.OriginalMapId==known.SourceMapId||command.OriginalMapId==command.Source.MapId)&&
            row.Text("RequestHash")==LocalPortalHash(command with{OriginalMapId=known.SourceMapId}),"PortalIntentConflict");
        return known;
    }
    public Task<LocalPortalExecution?> QueryLocalPortalAsync(LocalPortalCommand command,CancellationToken ct=default)
    {
        command=command with{Owner=Normalize(command.Owner)};ValidateLocation(command.Source);
        return TransactionAsync<LocalPortalExecution?>(async(s,tx,now,token)=>
        {
            await LockSocialWorld(s,tx,command.Source.WorldId,token);await LockCombatOwner(s,tx,now,command.Owner,command.Source,token);
            var rows=await ReadAsync(s,"SELECT * FROM LocalPortalOperations WHERE OperationId=@operation",new{operation=command.OperationId.ToString("N")},tx,token);
            if(rows.Count==0)return null;
            var known=ValidateLocalPortalReceipt(rows[0],command);
            var current=await LoadAssets(s,tx,command.Owner.CharacterId,false,token);
            await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),command.Owner,command.Source,token);
            return new LocalPortalExecution(known with{Replayed=true},current);
        },ct);
    }
    public Task<LocalPortalExecution> ExecuteLocalPortalAsync(LocalPortalCommand command,CancellationToken ct=default)
    {
        command=command with{Owner=Normalize(command.Owner)};ValidateLocation(command.Source);
        Require(command.OperationId!=Guid.Empty&&command.PortalId.Length is >=1 and <=64&&command.TargetMapId>0,"portal_intent_invalid");
        return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockSocialWorld(s,tx,command.Source.WorldId,token);await LockCombatOwner(s,tx,now,command.Owner,command.Source,token);
            Require(await ScalarAsync(s,"SELECT COUNT(*) FROM CharacterRoutes WHERE CharacterId=@character",new{character=command.Owner.CharacterId},tx,token)==0,"distributed_transfer_required");
            var rows=await ReadAsync(s,"SELECT * FROM LocalPortalOperations WHERE OperationId=@operation",new{operation=command.OperationId.ToString("N")},tx,token);
            if(rows.Count>0)
            {
                var known=ValidateLocalPortalReceipt(rows[0],command);
                var current=await LoadAssets(s,tx,command.Owner.CharacterId,false,token);
                await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),command.Owner,command.Source,token);
                return new LocalPortalExecution(known with{Replayed=true},current);
            }
            var assets=await LoadAssets(s,tx,command.Owner.CharacterId,false,token);
            Require(command.OriginalMapId==command.Source.MapId&&command.Checkpoint.MapId==command.Source.MapId,"portal_wrong_map");
            await ValidatePortalEnabled(s,tx,command.Source,command.PortalId,token);
            Require(assets.BaseState.StatsRevision==command.Checkpoint.StatsRevision&&assets.Inventory.Revision==command.InventoryRevision,"portal_asset_revision_conflict");
            Require(command.Checkpoint.Hp>0&&command.Checkpoint.Hp<=assets.EffectiveStats.MaxHp&&command.Checkpoint.Mp>=0&&command.Checkpoint.Mp<=assets.EffectiveStats.MaxMp,"portal_vitals_invalid");
            if(command.Script is{} script)
                await ValidateScriptPortal(s,tx,await NowAsync(s,tx,token),command.Owner,command.Source,script,command.Checkpoint,command.Source with{MapId=command.TargetMapId},Guid.Empty,token);
            await WritePreviousMap(s,tx,command.Owner.CharacterId,command.Source.MapId,command.TargetMapId,token);
            await ExecuteAsync(s,"UPDATE Characters SET MapId=@map,X=@x,Y=@y,FixedX=NULL,FixedY=NULL,Hp=@hp,Mp=@mp,StatsRevision=StatsRevision+1,Revision=Revision+1 WHERE CharacterId=@character",
                new{character=command.Owner.CharacterId,map=command.TargetMapId,x=command.TargetX,y=command.TargetY,hp=command.Checkpoint.Hp,mp=command.Checkpoint.Mp},tx,token);
            var receipt=new LocalPortalReceipt(command.OperationId,"Accepted",command.TargetMapId,command.TargetX,command.TargetY,command.OriginalMapId,command.PortalId);
            await ExecuteAsync(s,"INSERT INTO LocalPortalOperations(OperationId,CharacterId,RequestHash,ResultJson,CreatedAt) VALUES(@operation,@character,@hash,@json,@now)",
                new{operation=command.OperationId.ToString("N"),character=command.Owner.CharacterId,hash=LocalPortalHash(command),json=JsonSerializer.Serialize(receipt),now=await NowAsync(s,tx,token)},tx,token);
            await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),command.Owner,command.Source,token);
            return new LocalPortalExecution(receipt,await LoadAssets(s,tx,command.Owner.CharacterId,false,token));
        },ct);
    }
}
