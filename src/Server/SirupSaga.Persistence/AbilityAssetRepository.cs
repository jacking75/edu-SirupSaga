using System.Data.Common;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private AbilityRules Abilities => abilityRules ?? throw new PersistenceException("ability_rules_not_configured");
    private static AbilityCharacterState AbilityState(AssetCharacterSnapshot asset, CharacterVitals? vitals = null) =>
        new(BaseStats(asset.BaseState), vitals ?? Vitals(asset.BaseState), asset.Inventory,
            asset.BaseState.Mesos, asset.Abilities ?? AbilitySnapshot.Empty);

    private CombatStats Effective(AbilityCharacterState state)
    {
        if (abilityRules is not null)
        {
            abilityRules.ValidateCharacterState(state);
            return abilityRules.EffectiveStats(state);
        }
        Require(state.Abilities.Skills.Length == 0 && state.Abilities.Buffs.Length == 0, "ability_rules_not_configured");
        return Items.EffectiveStats(state.BaseStats, state.Vitals, state.Inventory);
    }
    private CharacterVitals ClampAbilityVitals(AbilityCharacterState state)
    {
        var limit = Effective(state with { Vitals = new(0, 0) });
        return new(Math.Clamp(state.Vitals.Hp, 0, limit.MaxHp), Math.Clamp(state.Vitals.Mp, 0, limit.MaxMp));
    }
    private AssetCharacterSnapshot Asset(CharacterState state, InventorySnapshot inventory, AbilitySnapshot? abilities = null)
    {
        var snapshot = abilities ?? AbilitySnapshot.Empty;
        return new(state, Effective(new(BaseStats(state), Vitals(state), inventory, state.Mesos, snapshot)), inventory, snapshot);
    }
    private InventoryGrowth AddExperience(AssetCharacterSnapshot asset, CharacterVitals vitals, CombatRules combat, long amount, Func<int> variance)
    {
        if(abilityRules is null)return Items.AddExperience(BaseStats(asset.BaseState),vitals,asset.Inventory,combat,amount,variance);
        var plan=abilityRules.AddExperience(AbilityState(asset,vitals),combat,amount,variance).Character;
        return new(plan.BaseStats,plan.Vitals,Effective(plan));
    }

    // 이미 확정된 효과와 captured vitals를 검증한 뒤 같은 자산 TX 안에서 만료한다.
    // query는 호출하지 않으며 원래 operation semantic/revision을 외부에서 바꾸지 않는다.
    private async Task<(AssetCharacterSnapshot Asset, CharacterVitals Vitals)> ExpireAssets(
        DbSession session, DbTransaction transaction, string characterId, AssetCharacterSnapshot before,
        CharacterVitals captured, long now, CancellationToken ct)
    {
        var state = AbilityState(before, captured);
        var confirmed = Effective(state);
        if (abilityRules is not null) state = abilityRules.Expire(state, now).Character;
        var placement = Items.PlanExpire(state.Inventory, state.BaseStats, new(0, 0), now);
        state = state with { Inventory = placement.Snapshot };
        state = state with { Vitals = ClampAbilityVitals(state) };
        bool inventoryChanged = state.Inventory.Revision != before.Inventory.Revision;
        var oldAbilities = before.Abilities ?? AbilitySnapshot.Empty;
        bool abilityChanged = state.Abilities.SkillRevision != oldAbilities.SkillRevision || state.Abilities.EffectRevision != oldAbilities.EffectRevision;
        if (!inventoryChanged && !abilityChanged) return (before, captured);
        if (inventoryChanged) await WriteInventory(session, transaction, characterId, state.Inventory, ct);
        if (abilityChanged) await WriteAbilityState(session, transaction, characterId, oldAbilities, state.Abilities, ct);
        if (inventoryChanged || confirmed != Effective(state) || state.Vitals != Vitals(before.BaseState))
            await WriteVitals(session, transaction, characterId, state.Vitals, ct);
        var rows = await ReadAsync(session, "SELECT * FROM Characters WHERE CharacterId=@characterId", new { characterId }, transaction, ct);
        var current = Character(rows.Single()).State;
        return (Asset(current, state.Inventory, state.Abilities), state.Vitals);
    }
}
