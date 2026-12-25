using System.Data.Common;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private static async Task<AbilityHitRecoveryReceipt?> ReadAbilityHitRecovery(DbSession s,DbTransaction? tx,AbilityHitRecoveryCommand command,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT CharacterId,RequestHash,ResultJson FROM AbilityHitRecoveryOperations WHERE OperationId=@id",new{id=command.OperationId.ToString("N")},tx,ct);
        if(rows.Count==0)return null;
        Require(rows[0].Text("CharacterId")==command.Owner.CharacterId&&rows[0].Text("RequestHash")==CombatHash(command),"ability_payload_conflict");
        return JsonSerializer.Deserialize<AbilityHitRecoveryReceipt>(rows[0].Text("ResultJson"))??throw new PersistenceException("ability_receipt_invalid");
    }
    public async Task<AbilityHitRecoveryReceipt?> FindAbilityHitRecoveryAsync(AbilityHitRecoveryCommand command,CancellationToken ct=default)
    {
        command=command with{Owner=Normalize(command.Owner)};
        await using var s=await sessions.OpenAsync(ct);return await ReadAbilityHitRecovery(s,null,command,ct);
    }
    public async Task<AbilityHitRecoveryReceipt> CommitAbilityHitRecoveryAsync(AbilityHitRecoveryCommand command,CancellationToken ct=default)
    {
        Require(command.OperationId!=Guid.Empty&&command.CastOperationId!=Guid.Empty&&command.ActualDamage>0&&
            (command.SkillId==4101005&&command.MpDrained==0||Abilities.Definition(command.SkillId).Effect==AbilityEffect.Magic&&command.MpDrained>0)&&
            command.Targets.Length is>=1 and<=128,"ability_hit_invalid");ValidateLocation(command.Location);
        command=command with{Owner=Normalize(command.Owner)};
        try
        {
            return await TransactionAsync(async(s,tx,now,ct)=>
            {
                var known=await ReadAbilityHitRecovery(s,tx,command,ct);if(known is not null)return known;
                await LockCombatOwner(s,tx,now,command.Owner,command.Location,ct);
                known=await ReadAbilityHitRecovery(s,tx,command,ct);if(known is not null)return known;
                var cast=await ReadAsync(s,"SELECT CharacterId,ResultJson FROM AbilityOperations WHERE OperationId=@castId",new{castId=command.CastOperationId.ToString("N")},tx,ct);
                Require(cast.Count==1&&cast[0].Text("CharacterId")==command.Owner.CharacterId,"ability_hit_cast_missing");
                var original=JsonSerializer.Deserialize<AbilityOperationReceipt>(cast[0].Text("ResultJson"));var effect=original?.RuntimeEffect;
                Require(original is{Accepted:true}&&effect is not null&&effect.SkillId==command.SkillId&&effect.SkillLevel==command.SkillLevel&&
                    effect.Location==command.Location&&effect.OwnerEpoch==command.Owner.OwnerEpoch&&command.Targets.All(target=>effect.Targets.Contains(target)),"ability_hit_cast_mismatch");
                var before=await LoadAssets(s,tx,command.Owner.CharacterId,false,ct);var abilities=before.Abilities??AbilitySnapshot.Empty;
                Require(before.BaseState.StatsRevision==command.StatsRevision&&before.Inventory.Revision==command.InventoryRevision&&abilities.SkillRevision==command.SkillRevision&&abilities.EffectRevision==command.EffectRevision,"ability_revision_conflict");
                now=await NowAsync(s,tx,ct);var (asset,vitals)=await ExpireAssets(s,tx,command.Owner.CharacterId,before,command.CurrentVitals,now,ct);
                var recovered=command.SkillId==4101005?Abilities.DrainVitals(AbilityState(asset,vitals),command.SkillLevel,command.ActualDamage):
                    Abilities.MpEaterVitals(AbilityState(asset,vitals),command.MpEaterSkillId,command.MpEaterLevel,command.MpDrained);
                Require(await ExecuteAsync(s,"UPDATE Characters SET Hp=@hp,Mp=@mp,StatsRevision=StatsRevision+1,Revision=Revision+1 WHERE CharacterId=@characterId AND StatsRevision=@revision AND StatsRevision<@maximum",
                    new{hp=recovered.Hp,mp=recovered.Mp,characterId=command.Owner.CharacterId,revision=asset.BaseState.StatsRevision,maximum=long.MaxValue},tx,ct)==1,"stats_revision_conflict");
                var result=new AbilityHitRecoveryReceipt(command.OperationId,recovered.Hp-vitals.Hp,await ReadAbilityCharacter(s,tx,command.Owner.CharacterId,Abilities,ct),recovered.Mp-vitals.Mp);
                await ExecuteAsync(s,"INSERT INTO AbilityHitRecoveryOperations(OperationId,CastOperationId,CharacterId,RequestHash,ResultJson,WorkJson,CreatedAt) VALUES(@id,@castId,@characterId,@hash,@result,@work,@now)",
                    new{id=command.OperationId.ToString("N"),castId=command.CastOperationId.ToString("N"),characterId=command.Owner.CharacterId,hash=CombatHash(command),result=JsonSerializer.Serialize(result),work=JsonSerializer.Serialize(command),now},tx,ct);
                await ValidateCombatOwner(s,tx,await NowAsync(s,tx,ct),command.Owner,command.Location,ct);return result;
            },ct);
        }
        catch(AbilityException error){throw new PersistenceException(error.Code);}
        catch(Exception error)when(sessions.Provider.IsUniqueViolation(error)){return await FindAbilityHitRecoveryAsync(command,ct)??throw new PersistenceException("ability_operation_conflict");}
    }
}
