namespace SirupSaga.Content;

public sealed record CharacterBaseStats(int Level, int Job, long Exp, int MaxHp, int MaxMp,
    int Ap, int Sp, int Strength, int Dexterity, int Intelligence, int Luck)
{
    public static CharacterBaseStats FromCombat(CombatStats value) => new(value.Level, value.Job, value.Exp,
        value.MaxHp, value.MaxMp, value.Ap, value.Sp, value.Strength, value.Dexterity, value.Intelligence, value.Luck);
    public CombatStats WithVitals(CharacterVitals vitals) => new(Level, Job, Exp, vitals.Hp, vitals.Mp,
        MaxHp, MaxMp, Ap, Sp, Strength, Dexterity, Intelligence, Luck);
}
public sealed record CharacterVitals(int Hp, int Mp);
public sealed record InventoryGrowth(CharacterBaseStats BaseStats, CharacterVitals Vitals, CombatStats EffectiveStats);
public sealed record ItemStats(int Strength = 0, int Dexterity = 0, int Intelligence = 0, int Luck = 0,
    int MaxHp = 0, int MaxMp = 0, int WeaponAttack = 0, int MagicAttack = 0, int PhysicalDefense = 0,
    int MagicDefense = 0, int Accuracy = 0, int Avoidability = 0, int Hands = 0, int Speed = 0, int Jump = 0)
{
    public int[] Values() => [Strength, Dexterity, Intelligence, Luck, MaxHp, MaxMp, WeaponAttack,
        MagicAttack, PhysicalDefense, MagicDefense, Accuracy, Avoidability, Hands, Speed, Jump];
    public static ItemStats FromValues(IReadOnlyList<int> values)
    {
        if (values.Count != 15) throw new InventoryException("invalid_item_stats");
        return new(values[0],values[1],values[2],values[3],values[4],values[5],values[6],values[7],
            values[8],values[9],values[10],values[11],values[12],values[13],values[14]);
    }
}
public sealed record InventoryItem(Guid InstanceId, int ItemId, int Category, int Slot, int Quantity,
    int Flags, long ExpiresAt, int UpgradeSlots, int ScrollLevel, ItemStats Stats);
public sealed record InventoryCapacity(int Equipment = 24, int Use = 24, int Setup = 24, int Etc = 24, int Cash = 24)
{
    public int For(int category) => category switch
    { 1 => Equipment, 2 => Use, 3 => Setup, 4 => Etc, 5 => Cash, _ => throw new InventoryException("invalid_item_category") };
}
public sealed record InventorySnapshot(long Revision, InventoryCapacity Capacity, InventoryItem[] Items);
public enum InventoryAction { Move, Equip, Unequip, Use, Scroll, DropItem, DropMesos }
public sealed record InventoryPlan(InventorySnapshot Snapshot, CharacterVitals? Vitals = null,
    InventoryItem? DroppedItem = null, string Outcome = "Applied");
public sealed record ItemRequirements(int Level = 1, int JobFamily = -1, int Strength = 0,
    int Dexterity = 0, int Intelligence = 0, int Luck = 0);
public sealed record SackMobDefinition(int MobId, int Probability);
public sealed record SackPlan(InventoryPlan Inventory, int Roll, int[] MobIds);
public sealed record ItemDefinition(int ItemId, string Name, int Category, int StackMax, int[] EquipSlots,
    ItemStats Stats, ItemRequirements Requirements, int UpgradeSlots = 0, bool RandomizeStats = false,
    int Hp = 0, int Mp = 0, int HpPercent = 0, int MpPercent = 0,
    int ScrollSuccess = 0, int ScrollCurse = 0, ItemStats? ScrollStats = null, bool CanDrop = true,
    SackMobDefinition[]? SpawnMobs = null, long? SellPrice = null);
public sealed class InventoryException(string code) : Exception(code)
{
    public string Code { get; } = code;
}
