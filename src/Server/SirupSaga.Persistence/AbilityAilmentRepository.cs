using System.Data.Common;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private static async Task<AbilityPoisonTickReceipt?> ReadPoisonTick(DbSession s,DbTransaction? tx,AbilityPoisonTickCommand command,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT CharacterId,RequestHash,ResultJson FROM AbilityPoisonOperations WHERE OperationId=@id",new{id=command.OperationId.ToString("N")},tx,ct);
        if(rows.Count==0)return null;
        Require(rows[0].Text("CharacterId")==command.Owner.CharacterId&&rows[0].Text("RequestHash")==CombatHash(command),"ability_payload_conflict");
        return JsonSerializer.Deserialize<AbilityPoisonTickReceipt>(rows[0].Text("ResultJson"))??throw new PersistenceException("ability_receipt_invalid");
    }
    public async Task<AbilityPoisonTickReceipt?> FindPoisonTickAsync(AbilityPoisonTickCommand command,CancellationToken ct=default)
    {command=command with{Owner=Normalize(command.Owner)};await using var s=await sessions.OpenAsync(ct);return await ReadPoisonTick(s,null,command,ct);}
    public async Task<AbilityPoisonTickReceipt> CommitPoisonTickAsync(AbilityPoisonTickCommand command,CancellationToken ct=default)
    {
        Require(command.OperationId!=Guid.Empty&&command.AilmentInstanceId!=Guid.Empty,"invalid_poison_tick");
        ValidateLocation(command.Location);command=command with{Owner=Normalize(command.Owner)};
        try
        {
            return await TransactionAsync(async(s,tx,now,token)=>
            {
                var known=await ReadPoisonTick(s,tx,command,token);if(known is not null)return known;
                await LockCombatOwner(s,tx,now,command.Owner,command.Location,token);
                known=await ReadPoisonTick(s,tx,command,token);if(known is not null)return known;
                var before=await LoadAssets(s,tx,command.Owner.CharacterId,false,token);var abilities=before.Abilities??AbilitySnapshot.Empty;
                Require(before.BaseState.StatsRevision==command.StatsRevision&&before.Inventory.Revision==command.InventoryRevision&&
                    abilities.SkillRevision==command.SkillRevision&&abilities.EffectRevision==command.EffectRevision,"ability_revision_conflict");
                now=await NowAsync(s,tx,token);var (asset,vitals)=await ExpireAssets(s,tx,command.Owner.CharacterId,before,command.CurrentVitals,now,token);
                var plan=Abilities.PoisonTick(AbilityState(asset,vitals),command.AilmentInstanceId,command.CapturedExpiresAt,command.CapturedNextAt,command.CapturedSequence,now);
                await WriteAbilityState(s,tx,command.Owner.CharacterId,asset.Abilities??AbilitySnapshot.Empty,plan.Character.Abilities,token);
                await WriteVitals(s,tx,command.Owner.CharacterId,plan.Character.Vitals,token);
                var result=new AbilityPoisonTickReceipt(command.OperationId,await ReadAbilityCharacter(s,tx,command.Owner.CharacterId,Abilities,token));
                await ExecuteAsync(s,"INSERT INTO AbilityPoisonOperations(OperationId,CharacterId,RequestHash,ResultJson,WorkJson,CreatedAt) VALUES(@id,@characterId,@hash,@result,@work,@now)",
                    new{id=command.OperationId.ToString("N"),characterId=command.Owner.CharacterId,hash=CombatHash(command),result=JsonSerializer.Serialize(result),work=JsonSerializer.Serialize(command),now},tx,token);
                await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),command.Owner,command.Location,token);return result;
            },ct);
        }
        catch(AbilityException error){throw new PersistenceException(error.Code);}
        catch(Exception error)when(sessions.Provider.IsUniqueViolation(error))
        {return await FindPoisonTickAsync(command,ct)??throw new PersistenceException("ability_operation_conflict");}
    }
}
