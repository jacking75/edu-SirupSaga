using SqlKata;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    public async Task<DeathCombatReceipt> DeathCombatAsync(DeathCombatCommand command, CombatRules rules, CancellationToken ct = default)
    {
        Require(command.CurrentHp == 0, "character_alive");
        Require(command.DeathId != Guid.Empty && command.CurrentMp is >= 0 and <= 32767 && command.ExpectedStatsRevision >= 0, "invalid_death");
        ValidateLocation(command.Location); command = command with { Owner = Normalize(command.Owner) };
        string operationId = command.DeathId.ToString("N"), hash = CombatHash(new { command, rules.Version });
        try
        {
            await using(var lookup=await sessions.OpenAsync(ct))
            {
                var known=await Receipt<DeathCombatReceipt>(lookup,null,operationId,"death",hash,ct);
                if(known is not null) return known;
            }
            return await TransactionAsync(async (session, tx, now, token) =>
            {
                var receipt = await Receipt<DeathCombatReceipt>(session, tx, operationId, "death", hash, token);
                if (receipt is not null) return receipt;
                await LockCombatOwner(session, tx, now, command.Owner, command.Location, token);
                receipt = await Receipt<DeathCombatReceipt>(session, tx, operationId, "death", hash, token);
                if (receipt is not null) return receipt;
                var (before,vitals)=await PrepareCombatAssets(session,tx,command.Owner.CharacterId,command.ExpectedStatsRevision,new(0,command.CurrentMp),token);
                var stats=Items.ApplyDeath(BaseStats(before.BaseState),rules);
                // 캐시 안전 부적의 일회성 보호를 death receipt와 같은 TX에서 소비한다.
                if(await ExecuteAsync(session,"UPDATE CharacterPets SET SafetyCharm=0 WHERE CharacterId=@characterId AND SafetyCharm=1",new{characterId=command.Owner.CharacterId},tx,token)==1)
                    stats=stats with{Exp=before.BaseState.Exp};
                await ExecuteAsync(session, "UPDATE Characters SET Hp=0,Mp=@mp,Exp=@exp,StatsRevision=StatsRevision+1,Revision=Revision+1 WHERE CharacterId=@characterId",
                    new { mp = vitals.Mp, exp = stats.Exp, characterId = command.Owner.CharacterId }, tx, token);
                var result = new DeathCombatReceipt(command.DeathId,
                    CombatCharacterOf(command.Owner.CharacterId,await LoadAssets(session,tx,command.Owner.CharacterId,false,token)), before.BaseState.Exp - stats.Exp);
                now = await NowAsync(session, tx, token);
                await StoreReceipt(session, tx, operationId, "death", hash, result, now, token);
                await ValidateCombatOwner(session,tx,await NowAsync(session,tx,token),command.Owner,command.Location,token);
                return result;
            }, ct);
        }
        catch (Exception error) when (sessions.Provider.IsUniqueViolation(error))
        {
            await using var session = await sessions.OpenAsync(ct);
            return await Receipt<DeathCombatReceipt>(session, null, operationId, "death", hash, ct) ?? throw new PersistenceException("death_operation_conflict");
        }
    }
    public Task<DeathCombatReceipt?> FindDeathCombatAsync(Guid deathId, CancellationToken ct = default)
        => FindCombatReceipt<DeathCombatReceipt>(deathId, "death", ct);
}
