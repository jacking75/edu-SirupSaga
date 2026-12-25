using System.Data.Common;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private static async Task<AbilityPassiveRecoveryReceipt?> ReadPassiveRecovery(DbSession s,DbTransaction? tx,AbilityPassiveRecoveryCommand command,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT CharacterId,RequestHash,ResultJson FROM AbilityPassiveRecoveryOperations WHERE OperationId=@id",new{id=command.OperationId.ToString("N")},tx,ct);
        if(rows.Count==0)return null;
        Require(rows[0].Text("CharacterId")==command.Owner.CharacterId && rows[0].Text("RequestHash")==CombatHash(command),"ability_payload_conflict");
        return JsonSerializer.Deserialize<AbilityPassiveRecoveryReceipt>(rows[0].Text("ResultJson"))??throw new PersistenceException("ability_receipt_invalid");
    }
    public async Task<AbilityPassiveRecoveryReceipt?> FindPassiveRecoveryAsync(AbilityPassiveRecoveryCommand command,CancellationToken ct=default)
    {command=command with{Owner=Normalize(command.Owner)};await using var s=await sessions.OpenAsync(ct);return await ReadPassiveRecovery(s,null,command,ct);}
    public async Task<AbilityPassiveRecoveryReceipt> CommitPassiveRecoveryAsync(AbilityPassiveRecoveryCommand command,CancellationToken ct=default)
    {
        Require(command.OperationId!=Guid.Empty && command.MovementAction is "idle" or "walk" or "climb" or "jump" or "fall" or "swim","invalid_passive_recovery_work");
        ValidateLocation(command.Location);command=command with{Owner=Normalize(command.Owner)};
        try
        {
            return await TransactionAsync(async(s,tx,now,token)=>
            {
                var known=await ReadPassiveRecovery(s,tx,command,token);if(known is not null)return known;
                await LockCombatOwner(s,tx,now,command.Owner,command.Location,token);
                known=await ReadPassiveRecovery(s,tx,command,token);if(known is not null)return known;
                var before=await LoadAssets(s,tx,command.Owner.CharacterId,false,token);var abilities=before.Abilities??AbilitySnapshot.Empty;
                Require(before.BaseState.StatsRevision==command.StatsRevision && before.Inventory.Revision==command.InventoryRevision &&
                    abilities.SkillRevision==command.SkillRevision && abilities.EffectRevision==command.EffectRevision,"ability_revision_conflict");
                now=await NowAsync(s,tx,token);
                var (current,vitals)=await ExpireAssets(s,tx,command.Owner.CharacterId,before,command.CurrentVitals,now,token);
                var state=AbilityState(current,vitals);
                var plan=command.TimerInstanceId==Guid.Empty?Abilities.InitializeRecoveryTimers(state,now,command.OperationId):
                    Abilities.PassiveRecoveryTick(state,command.TimerInstanceId,command.CapturedNextRecoveryAt,command.CapturedTickSequence,now,command.MovementAction);
                await WriteAbilityState(s,tx,command.Owner.CharacterId,current.Abilities??AbilitySnapshot.Empty,plan.Character.Abilities,token);
                // 기본 회복(EffectRevision 불변)은 HP·MP만 쓰고 StatsRevision을 올리지 않는다. 사용자 요청의 기대 revision과 겹치지 않게 한다(CL34).
                if(plan.Character.Abilities.EffectRevision==state.Abilities.EffectRevision)
                    Require(await ExecuteAsync(s,"UPDATE Characters SET Hp=@hp,Mp=@mp WHERE CharacterId=@characterId",
                        new{characterId=command.Owner.CharacterId,hp=plan.Character.Vitals.Hp,mp=plan.Character.Vitals.Mp},tx,token)==1,"character_not_found");
                else await WriteVitals(s,tx,command.Owner.CharacterId,plan.Character.Vitals,token);
                var result=new AbilityPassiveRecoveryReceipt(command.OperationId,plan.Code,await ReadAbilityCharacter(s,tx,command.Owner.CharacterId,Abilities,token));
                await ExecuteAsync(s,"INSERT INTO AbilityPassiveRecoveryOperations(OperationId,CharacterId,RequestHash,ResultJson,WorkJson,CreatedAt) VALUES(@id,@characterId,@hash,@result,@work,@now)",
                    new{id=command.OperationId.ToString("N"),characterId=command.Owner.CharacterId,hash=CombatHash(command),result=JsonSerializer.Serialize(result),work=JsonSerializer.Serialize(command),now},tx,token);
                await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),command.Owner,command.Location,token);return result;
            },ct);
        }
        catch(AbilityException error){throw new PersistenceException(error.Code);}
        catch(Exception error)when(sessions.Provider.IsUniqueViolation(error))
        {return await FindPassiveRecoveryAsync(command,ct)??throw new PersistenceException("ability_operation_conflict");}
    }
}
