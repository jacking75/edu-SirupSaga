using System.Text.Json;

namespace SirupSaga.Content;

/// <summary>전체 임시 배치를 계산한다. DB·네트워크·시각·권위 RNG의 소유권은 호출자에게 있다.</summary>
public sealed class ItemRules
{
    private readonly Dictionary<int, ItemDefinition> definitions;
    public string Version { get; }
    public IReadOnlyCollection<ItemDefinition> Definitions => definitions.Values;
    public bool ContainsDefinition(int itemId) => definitions.ContainsKey(itemId);
    private ItemRules(string version, ItemDefinition[] values)
    {
        Version = version;
        definitions = values.ToDictionary(v => v.ItemId);
        foreach (var d in values)
        {
            Require(d.ItemId / 1_000_000 == d.Category && d.Category is >= 1 and <= 5 &&
                d.StackMax is >= 1 and <= 32767 && (d.Category != 1 || d.StackMax == 1) &&
                d.UpgradeSlots is >= 0 and <= 255 && d.Hp >= 0 && d.Mp >= 0 &&
                d.HpPercent is >= 0 and <= 100 && d.MpPercent is >= 0 and <= 100 &&
                d.ScrollSuccess is >= 0 and <= 100 && d.ScrollCurse is >= 0 and <= 100 &&
                d.EquipSlots.Length <= 20 && d.EquipSlots.Distinct().Count() == d.EquipSlots.Length &&
                d.EquipSlots.All(v => v is >= -20 and <= -1) && (d.Category == 1 || d.EquipSlots.Length == 0) &&
                d.SellPrice is null or (>= 1 and <= int.MaxValue), "invalid_item_definition");
            ValidateStats(d.Stats);
            if(d.SpawnMobs is{} sack)
                Require(d.Category==2 && sack.Length is >=1 and <=16 && sack.Select(mob=>mob.MobId).Distinct().Count()==sack.Length &&
                    sack.All(mob=>mob.MobId>0 && mob.Probability is >=1 and <=100) &&
                    d.Hp==0 && d.Mp==0 && d.HpPercent==0 && d.MpPercent==0,"invalid_sack_definition");
            if (d.ScrollStats is not null) ValidateStats(d.ScrollStats);
            Require(d.Requirements.Level is >= 1 and <= 200 && d.Requirements.JobFamily is >= -1 and <= 5 &&
                new[] { d.Requirements.Strength,d.Requirements.Dexterity,d.Requirements.Intelligence,d.Requirements.Luck }.All(v => v is >= 0 and <= 32767), "invalid_item_requirements");
        }
    }
    public static ItemRules Load(string path)
    {
        using var doc = JsonDocument.Parse(File.ReadAllBytes(path));
        var root = doc.RootElement;
        Require(root.GetProperty("schemaVersion").GetInt32() == 1, "invalid_item_schema");
        var values = root.GetProperty("items").Deserialize<ItemDefinition[]>(ContentCatalog.JsonOptions)
            ?? throw new InventoryException("missing_item_definitions");
        Require(values.Length is > 0 and <= 20_000 && values.Select(v => v.ItemId).Distinct().Count() == values.Length, "invalid_item_catalog");
        return new(root.GetProperty("ruleVersion").GetString()!, values);
    }
    public ItemDefinition Definition(int itemId) => definitions.TryGetValue(itemId, out var value)
        ? value : throw new InventoryException("item_definition_missing");
    public static void ValidateIntent(InventoryAction action,Guid instanceId,int targetSlot,int quantity,Guid targetInstanceId,long mesosAmount)
    {
        bool item = instanceId != Guid.Empty, target = targetInstanceId != Guid.Empty;
        bool valid = action switch
        {
            InventoryAction.Move => item && !target && targetSlot is >=1 and <=255 && quantity is >=1 and <=32767 && mesosAmount==0,
            InventoryAction.Equip => item && !target && targetSlot is >=-20 and <=-1 && quantity==0 && mesosAmount==0,
            InventoryAction.Unequip => item && !target && targetSlot is >=0 and <=255 && quantity==0 && mesosAmount==0,
            InventoryAction.Use => item && !target && targetSlot==0 && quantity==0 && mesosAmount==0,
            InventoryAction.Scroll => item && target && instanceId!=targetInstanceId && targetSlot==0 && quantity==0 && mesosAmount==0,
            InventoryAction.DropItem => item && !target && targetSlot==0 && quantity is >=1 and <=32767 && mesosAmount==0,
            InventoryAction.DropMesos => !item && !target && targetSlot==0 && quantity==0 && mesosAmount>=1,
            _ => false
        };
        Require(valid,"invalid_inventory_intent");
    }
    public bool IsValidSlot(int category, int slot, InventoryCapacity capacity) =>
        category is >= 1 and <= 5 && slot >= 1 && slot <= capacity.For(category) || category == 1 && slot is >= -20 and <= -1;

    public InventoryItem CreateItem(int itemId, int quantity, Guid instanceId, Func<int,int> nextInt)
    {
        var d = Definition(itemId);
        Require(instanceId != Guid.Empty && quantity >= 1 && quantity <= d.StackMax, "invalid_item_quantity");
        var stats = d.Stats;
        if (d.RandomizeStats)
            stats = ItemStats.FromValues(stats.Values().Select(v => v == 0 ? 0 :
                Math.Clamp(v + Bounded(nextInt, Math.Max(1, v / 10) * 2 + 1) - Math.Max(1, v / 10), 0, 32767)).ToArray());
        return new(instanceId, itemId, d.Category, 1, quantity, 0, 0, d.UpgradeSlots, 0, stats);
    }
    public void Validate(InventorySnapshot snapshot)
    {
        Require(snapshot.Revision >= 0 && snapshot.Items.Length <= 1310 &&
            Enumerable.Range(1,5).All(c => snapshot.Capacity.For(c) is >= 1 and <= 255), "invalid_inventory");
        Require(snapshot.Items.Select(i => i.InstanceId).Distinct().Count() == snapshot.Items.Length &&
            snapshot.Items.Select(i => (i.Category,i.Slot)).Distinct().Count() == snapshot.Items.Length, "inventory_identity_or_slot_conflict");
        foreach (var i in snapshot.Items)
        {
            var d = Definition(i.ItemId);
            Require(i.InstanceId != Guid.Empty && i.Category == d.Category && IsValidSlot(i.Category,i.Slot,snapshot.Capacity) &&
                i.Quantity >= 1 && i.Quantity <= d.StackMax && i.Flags is >= 0 and <= 32767 && i.ExpiresAt >= 0 &&
                i.UpgradeSlots is >= 0 and <= 255 && i.ScrollLevel is >= 0 and <= 255 &&
                (i.Slot > 0 || d.EquipSlots.Contains(i.Slot)), "invalid_inventory_item");
            ValidateStats(i.Stats);
            Require(i.Category == 1 || i.Stats == new ItemStats() && i.UpgradeSlots == 0 && i.ScrollLevel == 0, "invalid_stackable_stats");
        }
    }
    public ItemStats Bonuses(InventorySnapshot snapshot)
    {
        Validate(snapshot);
        var totals = new int[15];
        foreach (var item in snapshot.Items.Where(i => i.Slot < 0))
        {
            var values = item.Stats.Values();
            for (int n=0;n<15;n++) totals[n] = checked(totals[n]+values[n]);
        }
        return ItemStats.FromValues(totals);
    }
    public CombatStats EffectiveStats(CharacterBaseStats basis, CharacterVitals vitals, InventorySnapshot snapshot)
    {
        var b = Bonuses(snapshot);
        Require(basis.Level is >= 1 and <= 200 && basis.Job >= 0 && basis.Exp >= 0 && basis.MaxHp is >= 1 and <= 32767 &&
            basis.MaxMp is >= 0 and <= 32767 && basis.Ap >= 0 && basis.Sp >= 0 &&
            new[] {basis.Strength,basis.Dexterity,basis.Intelligence,basis.Luck}.All(v => v is >= 1 and <= 32767), "invalid_base_stats");
        int hp=Cap(basis.MaxHp,b.MaxHp), mp=Cap(basis.MaxMp,b.MaxMp);
        Require(vitals.Hp >= 0 && vitals.Hp <= hp && vitals.Mp >= 0 && vitals.Mp <= mp, "invalid_effective_vitals");
        return new(basis.Level,basis.Job,basis.Exp,vitals.Hp,vitals.Mp,hp,mp,basis.Ap,basis.Sp,
            Cap(basis.Strength,b.Strength),Cap(basis.Dexterity,b.Dexterity),Cap(basis.Intelligence,b.Intelligence),Cap(basis.Luck,b.Luck));
    }
    public InventoryGrowth AddExperience(CharacterBaseStats basis,CharacterVitals vitals,InventorySnapshot snapshot,
        CombatRules combat,long amount,Func<int> nextVariance)
    {
        _=EffectiveStats(basis,vitals,snapshot);
        var growth=combat.AddExperience(basis.WithVitals(new(0,0)),amount,nextVariance);
        var after=CharacterBaseStats.FromCombat(growth);
        // 원본은 levelUp에서 새 기본 max까지 회복한다. 비레벨업은 장비 HP/MP를 그대로 보존한다.
        var next=growth.Level==basis.Level?vitals:new CharacterVitals(growth.MaxHp,growth.MaxMp);
        return new(after,next,EffectiveStats(after,next,snapshot));
    }
    public CharacterBaseStats ApplyDeath(CharacterBaseStats basis,CombatRules combat) =>
        CharacterBaseStats.FromCombat(combat.ApplyDeath(basis.WithVitals(new(0,0))));
    public InventoryPlan PlanImport(InventorySnapshot snapshot, IReadOnlyDictionary<int,long> balances,
        Func<Guid> newId, Func<int,int> nextInt, long now)
    {
        Validate(snapshot); var result=snapshot;
        foreach (var (itemId,quantity) in balances.OrderBy(v=>v.Key))
            result=PlanGrant(result with {Revision=snapshot.Revision},itemId,quantity,newId,nextInt,now).Snapshot;
        // Import is one transaction/revision regardless of the number of old balance rows.
        return Finish(snapshot,result.Items);
    }
    public InventoryPlan PlanGrant(InventorySnapshot snapshot,int itemId,long quantity,Func<Guid> newId,Func<int,int> nextInt,long now)
    {
        Validate(snapshot); Require(quantity is >= 1 and <= 1_000_000_000,"invalid_grant_quantity");
        var items=snapshot.Items.ToList(); var d=Definition(itemId);
        while(quantity>0)
        {
            // Fill compatible stacks using the updated virtual state before allocating more slots.
            var stack = items.FirstOrDefault(i=>i.ItemId==itemId && i.Slot>0 && d.Category!=1 && i.Quantity<d.StackMax &&
                i.Flags==0 && i.ExpiresAt==0 && i.Stats==d.Stats);
            if(stack is not null)
            {
                int add=(int)Math.Min(quantity,d.StackMax-stack.Quantity);
                items[items.IndexOf(stack)]=stack with {Quantity=stack.Quantity+add}; quantity-=add; continue;
            }
            int slot=FreeSlot(items,d.Category,snapshot.Capacity), count=(int)Math.Min(quantity,d.StackMax);
            var item=CreateItem(itemId,count,newId(),nextInt) with {Slot=slot};
            items.Add(item); quantity-=count;
        }
        return Finish(snapshot,items);
    }
    public InventoryPlan PlanGrant(InventorySnapshot snapshot,InventoryItem grant,Func<Guid> newId,long now)
    {
        Validate(snapshot); Live(grant,now); var d=Definition(grant.ItemId);
        Require(grant.Category==d.Category && grant.Quantity is >=1 and <=32767,"invalid_grant_item");
        ValidateStats(grant.Stats); var items=snapshot.Items.ToList(); int left=grant.Quantity;
        foreach(var stack in items.Where(i=>i.Slot>0 && Compatible(i,grant) && i.Quantity<d.StackMax).OrderBy(i=>i.Slot).ToArray())
        {
            int add=Math.Min(left,d.StackMax-stack.Quantity);
            items[items.IndexOf(stack)]=stack with {Quantity=stack.Quantity+add}; left-=add;
            if(left==0) break;
        }
        bool first=true;
        while(left>0)
        {
            int count=Math.Min(left,d.StackMax), slot=FreeSlot(items,d.Category,snapshot.Capacity);
            items.Add(grant with {InstanceId=first?grant.InstanceId:newId(),Slot=slot,Quantity=count});
            first=false; left-=count;
        }
        return Finish(snapshot,items);
    }
    public InventoryPlan PlanMove(InventorySnapshot snapshot,Guid instance,int targetSlot,int quantity,Func<Guid> newId,long now)
    {
        var source=Find(snapshot,instance,now); Require(source.Slot>0 && targetSlot>=1 && targetSlot<=snapshot.Capacity.For(source.Category) &&
            targetSlot!=source.Slot && quantity>=1 && quantity<=source.Quantity,"invalid_move");
        var items=snapshot.Items.ToList(); var target=items.FirstOrDefault(i=>i.Category==source.Category && i.Slot==targetSlot);
        if(target is not null)
        {
            Live(target,now);
            if(Compatible(source,target))
            {
                Require(target.Quantity+quantity<=Definition(source.ItemId).StackMax,"stack_overflow");
                items[items.IndexOf(target)]=target with {Quantity=target.Quantity+quantity}; Consume(items,source,quantity);
            }
            else
            {
                Require(quantity==source.Quantity,"partial_swap");
                items[items.IndexOf(target)]=target with {Slot=source.Slot}; items[items.IndexOf(source)]=source with {Slot=targetSlot};
            }
        }
        else if(quantity==source.Quantity) items[items.IndexOf(source)]=source with {Slot=targetSlot};
        else { Consume(items,source,quantity); items.Add(source with {InstanceId=newId(),Slot=targetSlot,Quantity=quantity}); }
        return Finish(snapshot,items);
    }
    public InventoryPlan PlanEquip(InventorySnapshot snapshot,Guid instance,int targetSlot,CharacterBaseStats basis,long now)
    {
        var item=Find(snapshot,instance,now); var d=Definition(item.ItemId); var r=d.Requirements;
        Require(item.Category==1 && item.Slot>0 && d.EquipSlots.Contains(targetSlot),"invalid_equip_slot");
        Require(basis.Level>=r.Level && (r.JobFamily<0 || basis.Job/100==r.JobFamily) && basis.Strength>=r.Strength &&
            basis.Dexterity>=r.Dexterity && basis.Intelligence>=r.Intelligence && basis.Luck>=r.Luck,"equipment_requirements");
        var items=snapshot.Items.ToList(); var previous=items.FirstOrDefault(i=>i.Category==1 && i.Slot==targetSlot);
        if(previous is not null) { Live(previous,now); items[items.IndexOf(previous)]=previous with {Slot=item.Slot}; }
        items[items.IndexOf(item)]=item with {Slot=targetSlot}; return Finish(snapshot,items);
    }
    public InventoryPlan PlanUnequip(InventorySnapshot snapshot,Guid instance,int bagSlot,long now)
    {
        var item=Find(snapshot,instance,now); Require(item.Category==1 && item.Slot<0,"invalid_unequip");
        var items=snapshot.Items.ToList(); if(bagSlot==0) bagSlot=FreeSlot(items,1,snapshot.Capacity);
        Require(bagSlot>=1 && bagSlot<=snapshot.Capacity.Equipment && !items.Any(i=>i.Category==1 && i.Slot==bagSlot),"inventory_full");
        items[items.IndexOf(item)]=item with {Slot=bagSlot}; return Finish(snapshot,items);
    }
    public InventoryPlan PlanUse(InventorySnapshot snapshot,Guid instance,CharacterBaseStats basis,CharacterVitals vitals,long now)
        => PlanUse(snapshot,instance,basis,vitals,now,EffectiveStats(basis,vitals,snapshot));
    public InventoryPlan PlanUse(InventorySnapshot snapshot,Guid instance,CharacterBaseStats basis,CharacterVitals vitals,long now,CombatStats effective,int recoveryPercent=100)
    {
        _=EffectiveStats(basis,new(0,0),snapshot);
        Require(effective.Level==basis.Level && effective.MaxHp is >=1 and <=32767 && effective.MaxMp is >=0 and <=32767 &&
            vitals.Hp>=0 && vitals.Hp<=effective.MaxHp && vitals.Mp>=0 && vitals.Mp<=effective.MaxMp,"invalid_effective_vitals");
        var item=Find(snapshot,instance,now); var d=Definition(item.ItemId);
        Require(item.Category==2 && item.Slot>0 && vitals.Hp>0 && (d.Hp>0 || d.Mp>0 || d.HpPercent>0 || d.MpPercent>0),"item_not_usable");
        Require(recoveryPercent is >=100 and <=200,"invalid_recovery_percent");
        int hp=Heal(vitals.Hp,effective.MaxHp,d.Hp,d.HpPercent,recoveryPercent), mp=Heal(vitals.Mp,effective.MaxMp,d.Mp,d.MpPercent,recoveryPercent);
        var items=snapshot.Items.ToList(); Consume(items,item,1);
        return Finish(snapshot,items,new(hp,mp),outcome:"Consumed");
    }
    public SackPlan PlanSack(InventorySnapshot snapshot,Guid instance,CharacterVitals vitals,long now,Func<int,int> nextInt)
    {
        Validate(snapshot);
        var item=Find(snapshot,instance,now);var definition=Definition(item.ItemId);
        Require(item.Category==2 && item.Slot>0 && vitals.Hp>0 && definition.SpawnMobs is{Length:>0},"item_not_sack");
        int roll=Bounded(nextInt,100);
        var mobs=definition.SpawnMobs!.Where(mob=>mob.Probability>=roll).OrderBy(mob=>mob.MobId).Select(mob=>mob.MobId).ToArray();
        var items=snapshot.Items.ToList();Consume(items,item,1);
        return new(Finish(snapshot,items,outcome:"SackConsumed"),roll,mobs);
    }
    public InventoryPlan PlanScroll(InventorySnapshot snapshot,Guid scrollId,Guid targetId,CharacterBaseStats basis,
        CharacterVitals vitals,Func<int,int> nextInt,long now)
        => PlanScroll(snapshot,scrollId,targetId,basis,vitals,nextInt,now,EffectiveStats(basis,vitals,snapshot),
            (after,current)=>ClampVitals(basis,current,after));
    public InventoryPlan PlanScroll(InventorySnapshot snapshot,Guid scrollId,Guid targetId,CharacterBaseStats basis,
        CharacterVitals vitals,Func<int,int> nextInt,long now,CombatStats effective,
        Func<InventorySnapshot,CharacterVitals,CharacterVitals> clamp)
    {
        _=EffectiveStats(basis,new(0,0),snapshot);
        Require(vitals.Hp>=0 && vitals.Hp<=effective.MaxHp && vitals.Mp>=0 && vitals.Mp<=effective.MaxMp,"invalid_effective_vitals");
        var scroll=Find(snapshot,scrollId,now); var target=Find(snapshot,targetId,now); var d=Definition(scroll.ItemId);
        Require(vitals.Hp>0 && scroll.Category==2 && scroll.Slot>0 && target.Category==1 && target.UpgradeSlots>0 &&
            d.ScrollSuccess>0 && d.ScrollStats is not null && (target.ItemId/10000%100)*100==scroll.ItemId%10000-scroll.ItemId%100,"invalid_scroll_target");
        var items=snapshot.Items.ToList(); Consume(items,scroll,1);
        bool success=Bounded(nextInt,100)<d.ScrollSuccess, destroyed=!success && Bounded(nextInt,100)<d.ScrollCurse;
        if(destroyed) items.Remove(target);
        else
        {
            var stats=target.Stats;
            if(success)
            {
                Require(target.ScrollLevel<255,"scroll_level_overflow");
                var values=stats.Values().Zip(d.ScrollStats!.Values(),(a,b)=>checked(a+b)).ToArray();
                stats=ItemStats.FromValues(values); ValidateStats(stats);
            }
            items[items.IndexOf(target)]=target with {Stats=stats,UpgradeSlots=target.UpgradeSlots-1,ScrollLevel=target.ScrollLevel+(success?1:0)};
        }
        var result=Finish(snapshot,items,outcome:success?"ScrollSuccess":destroyed?"ScrollDestroyed":"ScrollFailed");
        return result with {Vitals=clamp(result.Snapshot,vitals)};
    }
    public InventoryPlan PlanDrop(InventorySnapshot snapshot,Guid instance,int quantity,Func<Guid> newId,long now)
    {
        var item=Find(snapshot,instance,now);
        Require(Definition(item.ItemId).CanDrop && item.Flags==0 && item.Slot>0 && quantity>=1 && quantity<=item.Quantity,"item_not_droppable");
        var items=snapshot.Items.ToList(); Consume(items,item,quantity);
        var dropped=item with {InstanceId=quantity==item.Quantity?item.InstanceId:newId(),Slot=1,Quantity=quantity};
        Require(dropped.InstanceId!=Guid.Empty && !items.Any(i=>i.InstanceId==dropped.InstanceId),"inventory_identity_or_slot_conflict");
        return Finish(snapshot,items,dropped:dropped,outcome:"Dropped");
    }
    public InventoryPlan PlanExpire(InventorySnapshot snapshot,CharacterBaseStats basis,CharacterVitals vitals,long now)
    {
        Validate(snapshot); Require(now>=0,"invalid_inventory_time");
        var live=snapshot.Items.Where(i=>i.ExpiresAt==0 || i.ExpiresAt>now).ToArray();
        if(live.Length==snapshot.Items.Length) return new(snapshot,vitals,Outcome:"Unchanged");
        var result=Finish(snapshot,live,outcome:"Expired");
        return result with {Vitals=ClampVitals(basis,vitals,result.Snapshot)};
    }
    public CharacterVitals ClampVitals(CharacterBaseStats basis,CharacterVitals vitals,InventorySnapshot snapshot)
    {
        var b=Bonuses(snapshot);
        return new(Math.Clamp(vitals.Hp,0,Cap(basis.MaxHp,b.MaxHp)),Math.Clamp(vitals.Mp,0,Cap(basis.MaxMp,b.MaxMp)));
    }
    private InventoryItem Find(InventorySnapshot snapshot,Guid id,long now)
    {
        Validate(snapshot); var item=snapshot.Items.SingleOrDefault(i=>i.InstanceId==id) ?? throw new InventoryException("item_missing");
        Live(item,now); return item;
    }
    private InventoryPlan Finish(InventorySnapshot before,IEnumerable<InventoryItem> items,CharacterVitals? vitals=null,InventoryItem? dropped=null,string outcome="Applied")
    {
        Require(before.Revision<long.MaxValue,"inventory_revision_overflow");
        var after=new InventorySnapshot(before.Revision+1,before.Capacity,items.OrderBy(i=>i.Category).ThenBy(i=>i.Slot).ToArray());
        Validate(after); return new(after,vitals,dropped,outcome);
    }
    private static void Consume(List<InventoryItem> items,InventoryItem source,int quantity)
    { if(quantity==source.Quantity) items.Remove(source); else items[items.IndexOf(source)]=source with {Quantity=source.Quantity-quantity}; }
    private static bool Compatible(InventoryItem a,InventoryItem b) => a.Category!=1 && a.ItemId==b.ItemId && a.Flags==b.Flags &&
        a.ExpiresAt==b.ExpiresAt && a.Stats==b.Stats && a.UpgradeSlots==b.UpgradeSlots && a.ScrollLevel==b.ScrollLevel;
    private static int FreeSlot(IReadOnlyCollection<InventoryItem> items,int category,InventoryCapacity capacity)
    { for(int slot=1;slot<=capacity.For(category);slot++) if(!items.Any(i=>i.Category==category && i.Slot==slot)) return slot; throw new InventoryException("inventory_full"); }
    private static int Cap(int basis,int bonus) => (int)Math.Min(32767,(long)basis+bonus);
    private static int Heal(int current,int maximum,int flat,int percent,int recoveryPercent=100) => (int)Math.Min(maximum,(long)current+((long)flat+(percent==0?0:Math.Max(1,(long)maximum*percent/100)))*recoveryPercent/100);
    private static void Live(InventoryItem item,long now) { Require(now>=0 && (item.ExpiresAt==0 || item.ExpiresAt>now),"item_expired"); }
    private static int Bounded(Func<int,int> next,int bound) { int v=next(bound); Require(v>=0 && v<bound,"invalid_inventory_rng"); return v; }
    private static void ValidateStats(ItemStats stats) => Require(stats.Values().All(v=>v is >=0 and <=32767),"item_stat_overflow");
    private static void Require(bool value,string code) { if(!value) throw new InventoryException(code); }
}
