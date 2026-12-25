using SqlKata;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    // The owner supplies captured dead-state vitals. Return map/position are
    // server policy values, never coordinates accepted from the wire client.
    public async Task<ReviveCombatReceipt> ReviveCombatAsync(ReviveCombatCommand command, CancellationToken ct = default)
    {
        Require(command.CurrentHp == 0, "character_alive");
        Require(command.IntentId != Guid.Empty && command.ExpectedStatsRevision >= 0 && command.CurrentMp is >= 0 and <= 32767 &&
            command.ReturnMapId > 0 && command.X is >= -32768 and <= 32768 && command.Y is >= -32768 and <= 32768, "invalid_revive");
        ValidateLocation(command.Location); command = command with { Owner = Normalize(command.Owner) };
        string operationId = command.IntentId.ToString("N"), hash = CombatHash(command);
        try
        {
            await using(var lookup=await sessions.OpenAsync(ct))
            {
                var known=await Receipt<ReviveCombatReceipt>(lookup,null,operationId,"revive",hash,ct);
                if(known is not null) return known;
            }
            return await TransactionAsync(async (session, tx, now, token) =>
            {
                var receipt = await Receipt<ReviveCombatReceipt>(session, tx, operationId, "revive", hash, token);
                if (receipt is not null) return receipt;
                await LockCombatOwner(session, tx, now, command.Owner, command.Location, token);
                receipt = await Receipt<ReviveCombatReceipt>(session, tx, operationId, "revive", hash, token);
                if (receipt is not null) return receipt;
                var (asset,vitals)=await PrepareCombatAssets(session,tx,command.Owner.CharacterId,command.ExpectedStatsRevision,new(0,command.CurrentMp),token);
                var effective=Effective(AbilityState(asset,vitals));
                int hp = Math.Min(effective.MaxHp, 50);
                Require(hp > 0, "invalid_combat_vitals");
                await RememberMapChange(session,tx,command.Owner.CharacterId,command.ReturnMapId,token);
                await ExecuteAsync(session, "UPDATE Characters SET Hp=@hp,Mp=@mp,MapId=@map,X=@x,Y=@y,FixedX=@fixedX,FixedY=@fixedY,StatsRevision=StatsRevision+1,Revision=Revision+1 WHERE CharacterId=@characterId",
                    new { hp, mp = vitals.Mp, map = command.ReturnMapId, x = command.X, y = command.Y, fixedX = command.X * 256, fixedY = command.Y * 256, characterId = command.Owner.CharacterId }, tx, token);
                var result = new ReviveCombatReceipt(command.IntentId, CombatCharacterOf(command.Owner.CharacterId,await LoadAssets(session,tx,command.Owner.CharacterId,false,token)));
                now = await NowAsync(session, tx, token);
                await StoreReceipt(session, tx, operationId, "revive", hash, result, now, token);
                await ValidateCombatOwner(session,tx,await NowAsync(session,tx,token),command.Owner,command.Location,token);
                return result;
            }, ct);
        }
        catch (Exception error) when (sessions.Provider.IsUniqueViolation(error))
        {
            await using var session = await sessions.OpenAsync(ct);
            return await Receipt<ReviveCombatReceipt>(session, null, operationId, "revive", hash, ct) ?? throw new PersistenceException("revive_operation_conflict");
        }
    }
    public Task<ReviveCombatReceipt?> FindReviveCombatAsync(Guid intentId, CancellationToken ct = default)
        => FindCombatReceipt<ReviveCombatReceipt>(intentId, "revive", ct);
}
