using System.Data.Common;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private static string DoorHash(MysticDoorUseCommand command)=>CombatHash(new{command.OperationId,command.DoorInstanceId,
        CharacterId=Id(command.Owner.CharacterId),command.Location.WorldId,command.Location.ChannelId,command.Location.InstanceId});
    private static async Task<MysticDoorPair> WriteMysticDoor(DbSession s,DbTransaction tx,AbilityOperationCommand command,AbilityRuntimeEffect effect,CancellationToken ct)
    {
        var target=command.Door??throw new PersistenceException("ability_door_destination_invalid");
        Require(command.Location.InstanceId==Guid.Empty&&target.TownMapId>0&&target.TownMapId!=command.Location.MapId&&
            target.SourceX is>=-32768 and<=32768&&target.SourceY is>=-32768 and<=32768&&target.TownX is>=-32768 and<=32768&&target.TownY is>=-32768 and<=32768&&
            effect.ExpiresAt>effect.StartedAt,"ability_door_destination_invalid");
        var pair=new MysticDoorPair(effect.InstanceId,command.Owner.CharacterId,command.Location.WorldId,command.Location.ChannelId,
            command.Location.MapId,target.SourceX,target.SourceY,target.TownMapId,target.TownX,target.TownY,effect.StartedAt,effect.ExpiresAt);
        string owner=pair.OwnerCharacterId;
        await ExecuteAsync(s,"DELETE FROM MysticDoors WHERE OwnerCharacterId=@owner",new{owner},tx,ct);
        await ExecuteAsync(s,"INSERT INTO MysticDoors(OwnerCharacterId,InstanceId,WorldId,ChannelId,OwnerEpoch,SourceMapId,SourceX,SourceY,TownMapId,TownX,TownY,StartedAt,ExpiresAt,Active,PairJson) VALUES(@owner,@id,@world,@channel,@epoch,@source,@sx,@sy,@town,@txx,@ty,@start,@expiry,1,@json)",
            new{owner,id=pair.InstanceId.ToString("N"),world=pair.WorldId,channel=pair.ChannelId,epoch=command.Owner.OwnerEpoch,source=pair.SourceMapId,sx=pair.SourceX,sy=pair.SourceY,
                town=pair.TownMapId,txx=pair.TownX,ty=pair.TownY,start=pair.StartedAt,expiry=pair.ExpiresAt,json=JsonSerializer.Serialize(pair)},tx,ct);
        return pair;
    }
    private const string LiveDoorOwner="EXISTS(SELECT 1 FROM CharacterLeases l JOIN Characters c ON c.CharacterId=l.CharacterId JOIN ChannelAdmissions a ON a.AdmissionId=c.AdmissionId JOIN Accounts account ON account.AccountId=a.AccountId JOIN AuthSessions auth ON auth.AccountId=a.AccountId WHERE l.CharacterId=d.OwnerCharacterId AND l.OwnerEpoch=d.OwnerEpoch AND l.LeaseUntil>@now AND a.State='active' AND a.WorldId=d.WorldId AND a.ChannelId=d.ChannelId AND a.ExpiresAt>@now AND a.AuthRevision=account.AuthRevision AND auth.AuthRevision=account.AuthRevision AND auth.ExpiresAt>@now)";
    public async Task<MysticDoorPair[]> LoadMysticDoorsAsync(CombatLocation location,CancellationToken ct=default)
    {
        ValidateLocation(location);if(location.InstanceId!=Guid.Empty)return [];
        await using var s=await sessions.OpenAsync(ct);long now=await NowAsync(s,null,ct);
        var rows=await ReadAsync(s,"SELECT d.PairJson FROM MysticDoors d WHERE d.Active=1 AND d.ExpiresAt>@now AND d.WorldId=@world AND d.ChannelId=@channel AND (d.SourceMapId=@map OR d.TownMapId=@map) AND "+LiveDoorOwner,
            new{now,world=location.WorldId,channel=location.ChannelId,map=location.MapId},null,ct);
        return rows.Select(row=>JsonSerializer.Deserialize<MysticDoorPair>(row.Text("PairJson"))??throw new PersistenceException("door_data_invalid")).ToArray();
    }
    public async Task<MysticDoorUseReceipt?> FindMysticDoorUseAsync(MysticDoorUseCommand command,CancellationToken ct=default)
    {
        await using var s=await sessions.OpenAsync(ct);var receipt=await ReadDoorReceipt(s,null,command,ct);
        return receipt is null?null:receipt with{Character=await LoadAssetCharacterAsync(command.Owner.CharacterId,ct),Replayed=true};
    }
    private static async Task<MysticDoorUseReceipt?> ReadDoorReceipt(DbSession s,DbTransaction? tx,MysticDoorUseCommand command,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT CharacterId,RequestHash,ResultJson FROM MysticDoorOperations WHERE OperationId=@id",new{id=command.OperationId.ToString("N")},tx,ct);
        if(rows.Count==0)return null;
        Require(rows[0].Text("CharacterId")==Id(command.Owner.CharacterId)&&rows[0].Text("RequestHash")==DoorHash(command),"door_payload_conflict");
        return JsonSerializer.Deserialize<MysticDoorUseReceipt>(rows[0].Text("ResultJson"))??throw new PersistenceException("door_receipt_invalid");
    }
    public async Task<MysticDoorUseReceipt> UseMysticDoorAsync(MysticDoorUseCommand command,CancellationToken ct=default)
    {
        Require(command.OperationId!=Guid.Empty&&command.DoorInstanceId!=Guid.Empty&&command.CurrentVitals.Hp>0,"door_invalid");
        command=command with{Owner=Normalize(command.Owner)};ValidateLocation(command.Location);
        Require(command.Location.InstanceId==Guid.Empty,"door_instance_forbidden");
        try{return await TransactionAsync(async(s,tx,now,token)=>
        {
            var known=await ReadDoorReceipt(s,tx,command,token);
            if(known is not null)return known with{Character=await LoadAssets(s,tx,command.Owner.CharacterId,false,token),Replayed=true};
            // 현재 social world lock 뒤 owner row와 door row를 잡아 탈퇴/교체와 경합한다.
            await LockSocialWorld(s,tx,command.Location.WorldId,token);
            await LockCombatOwner(s,tx,now,command.Owner,command.Location,token);
            string doorId=command.DoorInstanceId.ToString("N");
            Require(await ExecuteAsync(s,"UPDATE MysticDoors SET Active=Active WHERE InstanceId=@doorId",new{doorId},tx,token)==1,"door_missing");
            now=await NowAsync(s,tx,token);
            var rows=await ReadAsync(s,"SELECT d.PairJson FROM MysticDoors d WHERE d.InstanceId=@doorId AND d.Active=1 AND d.ExpiresAt>@now AND "+LiveDoorOwner,new{doorId,now},tx,token);
            Require(rows.Count==1,"door_expired_or_owner_offline");
            var door=JsonSerializer.Deserialize<MysticDoorPair>(rows[0].Text("PairJson"))!;
            Require(door.WorldId==command.Location.WorldId&&door.ChannelId==command.Location.ChannelId,"door_world_mismatch");
            if(door.OwnerCharacterId!=command.Owner.CharacterId)
            {
                var social=await ReadSocialState(s,tx,command.Location.WorldId,token);
                Require(social.Parties.Any(party=>party.Members.Contains(Guid.Parse(door.OwnerCharacterId))&&party.Members.Contains(Guid.Parse(command.Owner.CharacterId))),"door_party_required");
            }
            bool fromSource=command.Location.MapId==door.SourceMapId;
            Require(fromSource||command.Location.MapId==door.TownMapId,"door_map_mismatch");
            int fromX=fromSource?door.SourceX:door.TownX,fromY=fromSource?door.SourceY:door.TownY;
            Require(Math.Abs((long)command.X-fromX)<=48&&Math.Abs((long)command.Y-fromY)<=96,"door_too_far");
            var before=await LoadAssets(s,tx,command.Owner.CharacterId,false,token);var abilities=before.Abilities??AbilitySnapshot.Empty;
            Require(before.BaseState.StatsRevision==command.StatsRevision&&before.Inventory.Revision==command.InventoryRevision&&abilities.SkillRevision==command.SkillRevision&&abilities.EffectRevision==command.EffectRevision,"door_revision_conflict");
            var after=await ExpireAssets(s,tx,command.Owner.CharacterId,before,command.CurrentVitals,now,token);
            int map=fromSource?door.TownMapId:door.SourceMapId,x=fromSource?door.TownX:door.SourceX,y=fromSource?door.TownY:door.SourceY;
            await RememberMapChange(s,tx,command.Owner.CharacterId,map,token);
            await ExecuteAsync(s,"UPDATE Characters SET MapId=@map,X=@x,Y=@y,FixedX=@fx,FixedY=@fy,Hp=@hp,Mp=@mp,Revision=Revision+1 WHERE CharacterId=@characterId",
                new{map,x,y,fx=x*256,fy=y*256,hp=after.Item2.Hp,mp=after.Item2.Mp,characterId=command.Owner.CharacterId},tx,token);
            var result=new MysticDoorUseReceipt(command.OperationId,door.InstanceId,command.Location.MapId,map,x,y,await LoadAssets(s,tx,command.Owner.CharacterId,false,token));
            await ExecuteAsync(s,"INSERT INTO MysticDoorOperations(OperationId,CharacterId,RequestHash,ResultJson,CreatedAt) VALUES(@id,@characterId,@hash,@json,@now)",
                new{id=command.OperationId.ToString("N"),characterId=command.Owner.CharacterId,hash=DoorHash(command),json=JsonSerializer.Serialize(result),now},tx,token);
            long finish=await NowAsync(s,tx,token);Require(door.ExpiresAt>finish,"door_expired_or_owner_offline");
            await ValidateCombatOwner(s,tx,finish,command.Owner,command.Location,token);return result;
        },ct);}catch(Exception error)when(sessions.Provider.IsUniqueViolation(error)){return await FindMysticDoorUseAsync(command,ct)??throw new PersistenceException("door_operation_conflict");}
    }
}
