using System.Data.Common;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private static async Task<AbilityComboHitReceipt?> ReadComboHit(DbSession s,DbTransaction? tx,AbilityComboHitCommand command,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT CharacterId,RequestHash,ResultJson FROM AbilityComboHitOperations WHERE OperationId=@id",new{id=command.OperationId.ToString("N")},tx,ct);
        if(rows.Count==0)return null;
        Require(rows[0].Text("CharacterId")==command.Owner.CharacterId&&rows[0].Text("RequestHash")==CombatHash(command),"ability_payload_conflict");
        return JsonSerializer.Deserialize<AbilityComboHitReceipt>(rows[0].Text("ResultJson"))??throw new PersistenceException("ability_receipt_invalid");
    }
    public async Task<AbilityComboHitReceipt?> FindComboHitAsync(AbilityComboHitCommand command,CancellationToken ct=default)
    {command=command with{Owner=Normalize(command.Owner)};await using var s=await sessions.OpenAsync(ct);return await ReadComboHit(s,null,command,ct);}
    public async Task<AbilityComboHitReceipt> CommitComboHitAsync(AbilityComboHitCommand command,CancellationToken ct=default)
    {
        Require(command.OperationId!=Guid.Empty&&command.SourceOperationId!=Guid.Empty&&command.ActualDamage>0&&command.CapturedCount is>=0 and<=9&&
            command.Targets.Length is>=1 and<=128&&!AbilityRules.IsComboFinisher(command.SkillId),"ability_combo_invalid");
        ValidateLocation(command.Location);command=command with{Owner=Normalize(command.Owner)};
        try
        {
            return await TransactionAsync(async(s,tx,now,ct)=>
            {
                var known=await ReadComboHit(s,tx,command,ct);if(known is not null)return known;
                await LockCombatOwner(s,tx,now,command.Owner,command.Location,ct);known=await ReadComboHit(s,tx,command,ct);if(known is not null)return known;
                if(command.SkillId!=0)
                {
                    var casts=await ReadAsync(s,"SELECT CharacterId,ResultJson FROM AbilityOperations WHERE OperationId=@id",new{id=command.SourceOperationId.ToString("N")},tx,ct);
                    var cast=casts.Count==1?JsonSerializer.Deserialize<AbilityOperationReceipt>(casts[0].Text("ResultJson")):null;var effect=cast?.RuntimeEffect;
                    Require(casts.Count==1&&casts[0].Text("CharacterId")==command.Owner.CharacterId&&cast is{Accepted:true}&&effect is{Effect:AbilityEffect.Melee}&&
                        effect.SkillId==command.SkillId&&effect.Location==command.Location&&effect.OwnerEpoch==command.Owner.OwnerEpoch&&command.Targets.All(effect.Targets.Contains),"ability_combo_cast_mismatch");
                }
                // SkillId0의 basic 결과는 B의 trusted명중work다. 외부에 이 command입력 경로는 없다.
                var before=await LoadAssets(s,tx,command.Owner.CharacterId,false,ct);var abilities=before.Abilities??AbilitySnapshot.Empty;
                Require(before.BaseState.StatsRevision==command.StatsRevision&&before.Inventory.Revision==command.InventoryRevision&&
                    abilities.SkillRevision==command.SkillRevision&&abilities.EffectRevision==command.EffectRevision,"ability_revision_conflict");
                now=await NowAsync(s,tx,ct);var (asset,vitals)=await ExpireAssets(s,tx,command.Owner.CharacterId,before,command.CurrentVitals,now,ct);
                var plan=Abilities.GainCombo(AbilityState(asset,vitals),command.ComboInstanceId,command.CapturedCount,now);
                await WriteAbilityState(s,tx,command.Owner.CharacterId,asset.Abilities??AbilitySnapshot.Empty,plan.Character.Abilities,ct);
                if(vitals!=Vitals(asset.BaseState))await WriteVitals(s,tx,command.Owner.CharacterId,vitals,ct);
                var result=new AbilityComboHitReceipt(command.OperationId,await ReadAbilityCharacter(s,tx,command.Owner.CharacterId,Abilities,ct));
                await ExecuteAsync(s,"INSERT INTO AbilityComboHitOperations(OperationId,SourceOperationId,CharacterId,RequestHash,ResultJson,WorkJson,CreatedAt) VALUES(@id,@source,@characterId,@hash,@result,@work,@now)",
                    new{id=command.OperationId.ToString("N"),source=command.SourceOperationId.ToString("N"),characterId=command.Owner.CharacterId,hash=CombatHash(command),result=JsonSerializer.Serialize(result),work=JsonSerializer.Serialize(command),now},tx,ct);
                await ValidateCombatOwner(s,tx,await NowAsync(s,tx,ct),command.Owner,command.Location,ct);return result;
            },ct);
        }
        catch(AbilityException error){throw new PersistenceException(error.Code);}
        catch(Exception error)when(sessions.Provider.IsUniqueViolation(error)){return await FindComboHitAsync(command,ct)??throw new PersistenceException("ability_operation_conflict");}
    }
}
