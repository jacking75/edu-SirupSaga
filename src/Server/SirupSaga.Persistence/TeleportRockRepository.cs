using System.Data.Common;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private static async Task<CashTeleportTarget> ReadCashTeleportTarget(DbSession s,DbTransaction? tx,CombatLocation location,string name,long now,CancellationToken ct)
    {
        Require(name.Length is>=1 and<=24&&!name.Any(char.IsControl),"cash_teleport_target_invalid");
        var rows=await ReadAsync(s,"SELECT c.CharacterId,l.OwnerEpoch,l.OwnerNodeId,c.MapId FROM Characters c JOIN CharacterLeases l ON l.CharacterId=c.CharacterId JOIN SocialPresence p ON p.CharacterId=c.CharacterId JOIN ChannelAdmissions a ON a.AdmissionId=c.AdmissionId JOIN Accounts account ON account.AccountId=c.AccountId WHERE c.WorldId=@world AND c.NameKey=@name AND l.LeaseUntil>@now AND p.OwnerEpoch=l.OwnerEpoch AND p.MapId=c.MapId AND p.ChannelId=@channel AND p.InstanceId=@empty AND a.WorldId=@world AND a.ChannelId=@channel AND a.State='active' AND a.ExpiresAt>@now AND a.AuthRevision=account.AuthRevision AND EXISTS(SELECT 1 FROM AuthSessions auth WHERE auth.AccountId=account.AccountId AND auth.AuthRevision=account.AuthRevision AND auth.ExpiresAt>@now)",new{world=location.WorldId,channel=location.ChannelId,name=NameKey(name),empty=Guid.Empty.ToString("N"),now},tx,ct);
        Require(rows.Count==1,"cash_teleport_target_unavailable");var row=rows[0];string targetId=row.Text("CharacterId");
        Require(await ScalarAsync(s,"SELECT COUNT(*) FROM CharacterTransfers WHERE CharacterId=@id AND State IN('Prepared','TargetReady') AND "+UnsupersededTransfer,new{id=targetId},tx,ct)==0,"cash_teleport_target_unavailable");
        if(tx is not null)await ValidateDistributedCharacter(s,tx,now,targetId,row.Text("OwnerNodeId"),location with{MapId=row.Int("MapId")},ct);
        return new(targetId,row.Long("OwnerEpoch"),row.Int("MapId"));
    }
    public async Task<CashTeleportTarget> ResolveCashTeleportTargetAsync(CombatLocation location,string name,CancellationToken ct=default)
    {
        ValidateLocation(location);await using var s=await sessions.OpenAsync(ct);
        return await ReadCashTeleportTarget(s,null,location,name,await NowAsync(s,null,ct),ct);
    }
    private async Task LockCashTeleportActors(DbSession s,DbTransaction tx,CashPetCommand command,long now,CancellationToken ct)
    {
        if(command.Warp?.TargetCharacterId is{} target)
            foreach(string id in new[]{command.Owner.CharacterId,Id(target)}.Distinct().OrderBy(id=>id,StringComparer.Ordinal))
                Require(await ExecuteAsync(s,"UPDATE Characters SET Revision=Revision WHERE CharacterId=@id",new{id},tx,ct)==1,"character_not_found");
        await LockCombatOwner(s,tx,now,command.Owner,command.Location,ct);
    }
    private static async Task<TeleportRockState> ReadTeleportRocks(DbSession s,DbTransaction? tx,string characterId,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT Revision,RegularJson,VipJson FROM CharacterTeleportRocks WHERE CharacterId=@characterId",new{characterId},tx,ct);
        if(rows.Count==0)return TeleportRockState.Empty;
        var row=rows[0];var state=new TeleportRockState(row.Long("Revision"),
            JsonSerializer.Deserialize<int[]>(row.Text("RegularJson"))??[],JsonSerializer.Deserialize<int[]>(row.Text("VipJson"))??[]);
        TeleportRockRules.Validate(state);return state;
    }

    private async Task<CashPetReceipt> ChangeTeleportRocks(DbSession s,DbTransaction tx,CashPetCommand command,long now,CancellationToken ct)
    {
        var intent=command.Intent;Require(intent.Value is 0 or 1&&intent.TeleportRevision>=0,"teleport_list_invalid");
        string characterId=command.Owner.CharacterId;await LockCombatOwner(s,tx,now,command.Owner,command.Location,ct);
        var known=await ReadCashPetReceipt(s,tx,command,ct);if(known is not null)return known;
        var before=await ReadTeleportRocks(s,tx,characterId,ct);
        var after=TeleportRockRules.Change(before,intent.Value==1,intent.Action==CashPetAction.AddTeleportMap,command.Location.MapId,intent.TargetValue,intent.TeleportRevision);
        if(after.Revision!=before.Revision)
        {
            if(await ScalarAsync(s,"SELECT COUNT(*) FROM CharacterTeleportRocks WHERE CharacterId=@characterId",new{characterId},tx,ct)==0)
                await ExecuteAsync(s,"INSERT INTO CharacterTeleportRocks(CharacterId,Revision,RegularJson,VipJson) VALUES(@characterId,@revision,@regular,@vip)",new{characterId,revision=after.Revision,regular=JsonSerializer.Serialize(after.Regular),vip=JsonSerializer.Serialize(after.Vip)},tx,ct);
            else Require(await ExecuteAsync(s,"UPDATE CharacterTeleportRocks SET Revision=@revision,RegularJson=@regular,VipJson=@vip WHERE CharacterId=@characterId AND Revision=@previous",new{characterId,revision=after.Revision,regular=JsonSerializer.Serialize(after.Regular),vip=JsonSerializer.Serialize(after.Vip),previous=before.Revision},tx,ct)==1,"teleport_revision_conflict");
        }
        string accountId=await CashAccountId(s,tx,characterId,ct);now=await NowAsync(s,tx,ct);
        var receipt=new CashPetReceipt(intent.OperationId,true,after.Revision==before.Revision?"Unchanged":"Applied",await ReadCashPet(s,tx,accountId,characterId,now,ct),await LoadAssets(s,tx,characterId,false,ct));
        await ExecuteAsync(s,"INSERT INTO CashPetOperations(OperationId,AccountId,CharacterId,RequestHash,ResultJson,CreatedAt) VALUES(@id,@accountId,@characterId,@hash,@result,@now)",new{id=intent.OperationId.ToString("N"),accountId,characterId,hash=CashPetHash(command),result=JsonSerializer.Serialize(receipt),now},tx,ct);
        await ValidateCombatOwner(s,tx,await NowAsync(s,tx,ct),command.Owner,command.Location,ct);return receipt;
    }
}
