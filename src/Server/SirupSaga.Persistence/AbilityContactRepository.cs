using System.Text.Json;
using System.Data.Common;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private static async Task<AbilityContactReceipt?> ReadAbilityContact(DbSession s,DbTransaction? tx,AbilityContactCommand command,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT CharacterId,RequestHash,ResultJson FROM AbilityContactOperations WHERE OperationId=@id",new{id=command.OperationId.ToString("N")},tx,ct);
        if(rows.Count==0)return null;
        Require(rows[0].Text("CharacterId")==command.Owner.CharacterId&&rows[0].Text("RequestHash")==CombatHash(command),"ability_payload_conflict");
        return JsonSerializer.Deserialize<AbilityContactReceipt>(rows[0].Text("ResultJson"))??throw new PersistenceException("ability_receipt_invalid");
    }
    public async Task<AbilityContactReceipt?> FindAbilityContactAsync(AbilityContactCommand command,CancellationToken ct=default)
    {
        command=command with{Owner=Normalize(command.Owner)};
        await using var s=await sessions.OpenAsync(ct);
        return await ReadAbilityContact(s,null,command,ct);
    }
    public async Task<AbilityContactReceipt> CommitAbilityContactAsync(AbilityContactCommand command,CancellationToken ct=default)
    {
        Require(command.OperationId!=Guid.Empty && command.Incoming>0,"ability_contact_invalid");ValidateLocation(command.Location);
        AbilityRules.ValidateMobAilments(command.Ailments??[]);
        command=command with{Owner=Normalize(command.Owner)};
        try
        {
            return await TransactionAsync(async(s,tx,now,token)=>
            {
                string id=command.OperationId.ToString("N"),hash=CombatHash(command);
                var known=await ReadAbilityContact(s,tx,command,token);if(known is not null)return known;
                await LockCombatOwner(s,tx,now,command.Owner,command.Location,token);
                known=await ReadAbilityContact(s,tx,command,token);if(known is not null)return known;
                var before=await LoadAssets(s,tx,command.Owner.CharacterId,false,token);var abilities=before.Abilities??AbilitySnapshot.Empty;
                Require(before.BaseState.StatsRevision==command.StatsRevision && before.Inventory.Revision==command.InventoryRevision &&
                    abilities.SkillRevision==command.SkillRevision && abilities.EffectRevision==command.EffectRevision,"ability_revision_conflict");
                now=await NowAsync(s,tx,token);
                var (asset,vitals)=await ExpireAssets(s,tx,command.Owner.CharacterId,before,command.CurrentVitals,now,token);
                var inflicted=Abilities.InflictAilments(AbilityState(asset,vitals),command.Ailments??[],command.OperationId,now);
                if((command.Ailments??[]).Length>0)
                    await WriteAbilityState(s,tx,command.Owner.CharacterId,asset.Abilities??AbilitySnapshot.Empty,inflicted.Abilities,token);
                var buffs=(asset.Abilities??AbilitySnapshot.Empty).Buffs;
                var meso=buffs.OrderByDescending(b=>b.MesoGuardPercent).FirstOrDefault();
                var guard=AbilityCombatRules.Guard(vitals,command.Incoming,
                    buffs.Select(b=>b.MagicGuardPercent).DefaultIfEmpty().Max(),buffs.Select(b=>b.InvinciblePercent).DefaultIfEmpty().Max(),
                    command.Magic?0:buffs.Select(b=>b.PowerGuardPercent).DefaultIfEmpty().Max(),asset.BaseState.Mesos,meso?.MesoGuardPercent??0,meso?.MesosPerAbsorbedHp??0);
                Require(await ExecuteAsync(s,"UPDATE Characters SET Hp=@hp,Mp=@mp,Mesos=Mesos-@mesos,StatsRevision=StatsRevision+1,Revision=Revision+1 WHERE CharacterId=@characterId AND StatsRevision=@revision AND Mesos>=@mesos AND StatsRevision<@maximum",
                    new{hp=guard.Vitals.Hp,mp=guard.Vitals.Mp,mesos=guard.MesosConsumed,characterId=command.Owner.CharacterId,revision=asset.BaseState.StatsRevision,maximum=long.MaxValue},tx,token)==1,"stats_revision_conflict");
                var result=new AbilityContactReceipt(command.OperationId,guard,await ReadAbilityCharacter(s,tx,command.Owner.CharacterId,Abilities,token));
                await ExecuteAsync(s,"INSERT INTO AbilityContactOperations(OperationId,CharacterId,RequestHash,ResultJson,WorkJson,CreatedAt) VALUES(@id,@characterId,@hash,@result,@work,@now)",
                    new{id,characterId=command.Owner.CharacterId,hash,result=JsonSerializer.Serialize(result),work=JsonSerializer.Serialize(command),now},tx,token);
                await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),command.Owner,command.Location,token);
                return result;
            },ct);
        }
        catch(AbilityException error){throw new PersistenceException(error.Code);}
        catch(Exception error)when(sessions.Provider.IsUniqueViolation(error))
        {return await FindAbilityContactAsync(command,ct)??throw new PersistenceException("ability_operation_conflict");}
    }
}
