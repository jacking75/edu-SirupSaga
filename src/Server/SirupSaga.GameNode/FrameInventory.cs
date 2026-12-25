using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

namespace SirupSaga.GameNode;

public sealed partial class FrameRuntime
{
    private static InventorySemantic Semantic(InventoryIntent value) => new(value.OperationId, value.ExpectedRevision,
        (InventoryAction)value.Action, value.InstanceId, value.TargetSlot, value.Quantity, value.TargetInstanceId, value.MesosAmount);

    private void AcceptInventory(RuntimeSession session, InventoryUse request)
    {
        if (!CombatFence(session, request.MapId, request.BaselineId, request.SessionGeneration, request.OwnerEpoch)) return;
        var intent = Semantic(request.Intent); var fighter = session.Fighter!;
        if (intent.OperationId == Guid.Empty) { InventoryReply(session, intent, false, "InvalidOperation", "Rejected"); return; }
        if (_assetOperations.TryGetValue(intent.OperationId,out var pending))
        {
            bool matches=pending.InventoryIntent==intent && pending.Participants.Any(p=>ReferenceEquals(p.Session,session));
            InventoryReply(session,intent,false,matches?"Pending":"inventory_payload_conflict",matches?"Pending":"Rejected"); return;
        }
        if (session.AssetOperation is not null || fighter.DeathId is not null || fighter.AbilityContact is not null || fighter.AbilityHitRecovery is not null || fighter.AbilityComboHit is not null || fighter.AbilityDropHit is not null)
        { InventoryReply(session, intent, false, "AssetBusy", "Pending"); return; }
        var command = new InventoryOperationCommand(intent, Owner(session), Location(fighter.MapKey),
            new(fighter.Stats.Hp, fighter.Stats.Mp), fighter.StatsRevision, Guid.NewGuid(), fighter.X, fighter.Y,
            _nodeMembership?.Lease(Location(fighter.MapKey))?.Fence,
            Math.Min(256,_combatMaps.TryGetValue(fighter.MapKey,out var currentMap)?currentMap.Mobs.Count(value=>value.Mob.Hp>0):0));
        var query = new InventoryOperationQuery(intent, command.Owner, command.Location);
        async Task<object?> Find()
        {
            var known = await _repository.QueryInventoryAsync(query);
            return known.Receipt is{} receipt?receipt with{Replayed=true}:null;
        }
        Reserve(new(intent.OperationId, "inventory", [Participant(session)],
            async () => await _repository.ExecuteInventoryAsync(command,sackContent:_content), Find)
        { Map = fighter.MapKey, InventoryIntent = intent });
    }

    private void AcceptInventoryQuery(RuntimeSession session, InventoryQuery request)
    {
        if (!CombatFence(session, request.MapId, request.BaselineId, request.SessionGeneration, request.OwnerEpoch)) return;
        var intent = Semantic(request.Intent); var fighter = session.Fighter!;
        if (intent.OperationId == Guid.Empty) { InventoryReply(session, intent, false, "InvalidOperation", "Rejected"); return; }
        if (_assetOperations.TryGetValue(intent.OperationId, out var pending))
        {
            bool matches = pending.InventoryIntent == intent && pending.Participants.Any(p => ReferenceEquals(p.Session, session));
            InventoryReply(session, intent, false, matches ? "Pending" : "inventory_payload_conflict", matches ? "Pending" : "Rejected");
            return;
        }
        if (session.AssetOperation is not null || fighter.DeathId is not null || fighter.AbilityContact is not null || fighter.AbilityHitRecovery is not null || fighter.AbilityComboHit is not null || fighter.AbilityDropHit is not null)
        { InventoryReply(session, intent, false, "AssetBusy", "Pending"); return; }
        var query = new InventoryOperationQuery(intent, Owner(session), Location(fighter.MapKey));
        Reserve(new(intent.OperationId, "inventory-query", [Participant(session)],
            async () => await _repository.QueryInventoryAsync(query), async () => await _repository.QueryInventoryAsync(query))
        { Map = fighter.MapKey, InventoryIntent = intent });
    }

    private void AcceptInventoryRequest(RuntimeSession session, InventoryRequest request)
    {
        if (!CombatFence(session, request.MapId, request.BaselineId, request.SessionGeneration, request.OwnerEpoch) ||
            Environment.TickCount64 < session.NextInventoryRequest) return;
        session.NextInventoryRequest = Environment.TickCount64 + 1000;
        session.InventoryNeedsFull = true;
    }

    private void AcceptPickupQuery(RuntimeSession session, PickupQuery request)
    {
        if (!CombatFence(session, request.MapId, request.BaselineId, request.SessionGeneration, request.OwnerEpoch)) return;
        if (request.OperationId == Guid.Empty || request.DropId == Guid.Empty)
        { PickupReply(session,request.OperationId,request.DropId,false,"InvalidPickup",status:"Rejected"); return; }
        if (_assetOperations.TryGetValue(request.OperationId, out var pending))
        {
            bool matches = pending.Kind is "pickup" or "pickup-query" && pending.DropId == request.DropId &&
                pending.Participants.Any(p => ReferenceEquals(p.Session,session));
            PickupReply(session,request.OperationId,request.DropId,false,matches ? "Pending" : "pickup_query_conflict",status:matches ? "Pending" : "Rejected");
            return;
        }
        if (session.AssetOperation is not null || session.Fighter!.DeathId is not null)
        { PickupReply(session,request.OperationId,request.DropId,false,"AssetBusy",status:"Pending"); return; }
        var query = new PickupOperationQuery(request.OperationId,request.DropId,Owner(session),Location(session.Fighter.MapKey));
        Reserve(new(request.OperationId,"pickup-query",[Participant(session)],async () => await _repository.QueryPickupAsync(query),
            async () => await _repository.QueryPickupAsync(query)) {Map=session.Fighter.MapKey,DropId=request.DropId});
    }

    private void AdminInventory()
    {
        AdminSacks();
        long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        foreach (var session in _sessions.Values)
        {
            if (session.Closing || session.TransferFrozen || session.Lease is null || session.LeaseFailed || session.AssetOperation is not null ||
                session.Fighter is not { Inventory: { } inventory } fighter || fighter.DeathId is not null ||
                fighter.AbilityContact is not null || fighter.AbilityHitRecovery is not null || fighter.AbilityComboHit is not null || fighter.AbilityDropHit is not null ||
                Environment.TickCount64 < session.NextInventoryExpiry || !inventory.Items.Any(i => i.ExpiresAt > 0 && i.ExpiresAt <= now)) continue;
            session.NextInventoryExpiry = Environment.TickCount64 + 1000;
            var command = new InventoryExpireCommand(Owner(session), Location(fighter.MapKey), new(fighter.Stats.Hp, fighter.Stats.Mp), fighter.StatsRevision);
            Guid id = Guid.NewGuid();
            async Task<object?> FindExpired()
            {
                var current = await _repository.LoadAssetCharacterAsync(command.Owner.CharacterId);
                return current.Inventory.Items.Any(i => i.ExpiresAt > 0 && i.ExpiresAt <= now) ? null : current;
            }
            Reserve(new(id, "inventory-expire", [Participant(session)], async () => await _repository.ExpireInventoryAsync(command),
                FindExpired) { Map = fighter.MapKey });
        }
    }

    private void InstallInventory(CombatFighter fighter, InventorySnapshot inventory)
    {
        _content.Items.Validate(inventory);
        fighter.Inventory = inventory;
        fighter.EquipmentBonuses = _content.Abilities.EffectiveBonuses(new(fighter.BaseStats, new(fighter.Stats.Hp, fighter.Stats.Mp), inventory, fighter.Mesos, fighter.Abilities));
        int weapon = inventory.Items.FirstOrDefault(i => i.Category == 1 && i.Slot == -11)?.ItemId ?? 0;
        fighter.EquippedWeapon = (weapon / 10000) switch { 130 => BasicWeapon.Sword, 145 => BasicWeapon.Bow, _ => BasicWeapon.BareHands };
    }
    private static ActorEquipment[] Equipment(CombatFighter fighter) => fighter.Inventory!.Items.Where(i => i.Category == 1 && i.Slot < 0)
        .OrderBy(i => i.Slot).Select(i => new ActorEquipment { Slot = i.Slot, ItemId = i.ItemId }).ToArray();

    private async Task<object> EnrichAssetReceipt(object receipt)
    {
        async Task<CombatCharacter> Character(CombatCharacter value)
        {
            if (value.Inventory is not null && value.Abilities is not null) return value;
            var current = await _repository.LoadAssetCharacterAsync(value.CharacterId);
            return new(value.CharacterId,current.BaseState,current.EffectiveStats,current.BaseState.StatsRevision,current.Inventory,current.Abilities);
        }
        if (receipt is KillRewardReceipt reward)
        {
            var characters = new List<CombatCharacter>();
            foreach (var value in reward.Characters) characters.Add(await Character(value));
            return reward with { Characters = characters.ToArray() };
        }
        if (receipt is DropPickupReceipt pickup) return pickup with { Character = await Character(pickup.Character) };
        if (receipt is DeathCombatReceipt death) return death with { Character = await Character(death.Character) };
        if (receipt is ReviveCombatReceipt revive) return revive with { Character = await Character(revive.Character) };
        return receipt;
    }

    private bool ApplyAssetCharacter(RuntimeSession session, AssetCharacterSnapshot assets, Guid operationId, string reason)
    {
        var fighter = session.Fighter!;
        var abilities = assets.Abilities ?? fighter.Abilities;
        bool statsChanged = assets.BaseState.StatsRevision > fighter.StatsRevision;
        bool abilityChanged = abilities.SkillRevision > fighter.Abilities.SkillRevision || abilities.EffectRevision > fighter.Abilities.EffectRevision;
        if (!statsChanged && !abilityChanged) return false;
        if (assets.BaseState.StatsRevision < fighter.StatsRevision || abilities.SkillRevision < fighter.Abilities.SkillRevision || abilities.EffectRevision < fighter.Abilities.EffectRevision) return false;
        var position = session.Character!;
        fighter.BaseStats = CharacterBaseStats.FromCombat(Stats(assets.BaseState));
        fighter.Abilities = abilities;
        InstallInventory(fighter, assets.Inventory);
        fighter.Stats = statsChanged ? assets.EffectiveStats : assets.EffectiveStats with { Hp = Math.Min(fighter.Stats.Hp, assets.EffectiveStats.MaxHp), Mp = Math.Min(fighter.Stats.Mp, assets.EffectiveStats.MaxMp) };
        fighter.StatsRevision = assets.BaseState.StatsRevision; fighter.Mesos = assets.BaseState.Mesos;
        if (!fighter.Dead) fighter.DeathId = null;
        session.Character = assets.BaseState with { MapId = position.MapId, X = position.X, Y = position.Y, FixedX = position.FixedX, FixedY = position.FixedY };
        session.InventoryOperationId = operationId;
        session.InventoryNeedsFull |= abilityChanged;
        session.CombatOperationId = operationId; session.CombatReason = reason;
        return true;
    }

    private static void InventoryReply(RuntimeSession session, InventorySemantic intent, bool accepted, string code, string status)
    {
        if (session.InventoryReplies.Count >= 8) return;
        if(status=="Rejected")session.InventoryNeedsFull=true;
        session.InventoryReplies.Add(new InventoryResult { OperationId = intent.OperationId, Action = (int)intent.Action,
            Accepted = accepted, Code = code, Status = status });
    }

    private bool ApplyInventoryReceipt(AssetOperation operation, object receipt)
    {
        if (operation.Kind is not ("inventory" or "inventory-query" or "inventory-expire")) return false;
        foreach (var p in operation.Participants.Where(p => Matching(p, operation.Id)))
        {
            if (receipt is InventoryOperationReceipt applied)
            {
                // 사용 효과의 아이템 ID는 확정 snapshot 설치 전 인벤토리에서 읽는다. 사용으로 사라진 묶음도 표시할 수 있다.
                int usedItem = operation.InventoryIntent is { Action: InventoryAction.Use } use
                    ? p.Fighter.Inventory?.Items.FirstOrDefault(item => item.InstanceId == use.InstanceId)?.ItemId ?? 0 : 0;
                bool updated=ApplyAssetCharacter(p.Session, applied.Character, operation.Id, "inventory");
                if (updated && applied.Accepted && !applied.Replayed && usedItem > 0 && p.Fighter.MapKey == operation.Map)
                    p.Fighter.Effects.Add(new(Guid.Empty, p.Fighter.Handle, ActorEffectKinds.ItemUse, 0, 0, 0, usedItem, [], _tick));
                if(updated && !applied.Replayed && applied.Sack is{} sack && p.Fighter.MapKey==operation.Map)
                    foreach(var seed in sack.Seeds)InstallSackSeed(seed);
                if (updated && applied.Drop is { PickedBy:null } drop && Location(operation.Map)==drop.Location && p.Fighter.MapKey==operation.Map &&
                    _combatMaps[operation.Map].Drops.TryAdd(drop.DropId, drop))
                    RecordDropEvent(operation.Map, drop, DropEventPhase.Spawn, p.Fighter.X, p.Fighter.Y);
                if (!applied.Accepted) p.Session.InventoryNeedsFull = true;
                InventoryReply(p.Session, operation.InventoryIntent!, applied.Accepted, applied.Code, applied.Accepted ? "Committed" : "Rejected");
            }
            else if (receipt is InventoryQueryResult query)
            {
                ApplyAssetCharacter(p.Session, query.Character, operation.Id, "inventory-query");
                p.Session.InventoryOperationId=operation.Id;
                p.Session.InventoryNeedsFull = true;
                var ability=AbilityState(p.Session);ability.OperationId=operation.Id;ability.NeedsFull=true;
                InventoryReply(p.Session, operation.InventoryIntent!, query.Receipt?.Accepted ?? false, query.Receipt?.Code ?? query.Status, query.Status);
            }
            else if (receipt is AssetCharacterSnapshot expired)
                ApplyAssetCharacter(p.Session, expired, operation.Id, "inventory-expire");
            else throw new InvalidOperationException("인벤토리 자산 완료 계약이 잘못되었다.");
        }
        return true;
    }

    private void CollectInventoryOutputs(RuntimeSession session)
    {
        if (session.Closing || session.Lease is null || session.Projection is not { } projection || session.Fighter is not { Inventory: { } inventory } fighter) return;
        var key = projection.Key;
        foreach (var reply in session.InventoryReplies)
        {
            reply.WorldId = key.WorldId; reply.ChannelId = key.ChannelId; reply.MapId = key.MapId; reply.InstanceId = key.InstanceId;
            reply.BaselineId = session.WorldBaseline; reply.OwnerEpoch = session.Lease.OwnerEpoch; reply.SessionGeneration = session.Binding.SessionGeneration;
            reply.ServerTick = _tick; reply.CharacterId = session.Binding.CharacterId; reply.ContentHash = _content.Hash;
            reply.InventoryRevision = inventory.Revision; reply.StatsRevision = fighter.StatsRevision;
            session.Results.Add((PacketId.InventoryResult, 0, reply));
        }
        session.InventoryReplies.Clear();
        var previous = session.InventoryKnown;
        bool full = session.InventoryNeedsFull || previous is null || session.InventoryKnownBaseline != session.WorldBaseline;
        var upserts = inventory.Items.Where(item => previous is null || !previous.Items.Any(old => old == item)).ToArray();
        var removes = previous?.Items.Where(old => !inventory.Items.Any(item => item.InstanceId == old.InstanceId)).Select(old => old.InstanceId).ToArray() ?? [];
        full |= upserts.Length > 128 || removes.Length > 128;
        if (full)
        {
            Guid snapshotId = Guid.NewGuid(); int chunks = Math.Max(1, (inventory.Items.Length + 127) / 128);
            for (int i = 0; i < chunks; ++i)
                session.Results.Add((PacketId.InventoryFull, 0, new InventoryFull { WorldId = key.WorldId, ChannelId = key.ChannelId, MapId = key.MapId,
                    InstanceId = key.InstanceId, BaselineId = session.WorldBaseline, OwnerEpoch = session.Lease.OwnerEpoch,
                    SessionGeneration = session.Binding.SessionGeneration, ServerTick = _tick, CharacterId = session.Binding.CharacterId,
                    ContentHash = _content.Hash, OperationId = session.InventoryOperationId, SnapshotId = snapshotId, ChunkIndex = i, ChunkCount = chunks,
                    TotalItems = inventory.Items.Length, Revision = inventory.Revision, Capacity = Capacity(inventory.Capacity), Stats = Growth(fighter),
                    SkillRevision = fighter.Abilities.SkillRevision, EffectRevision = fighter.Abilities.EffectRevision,
                    Items = inventory.Items.Skip(i * 128).Take(128).Select(ItemView).ToArray() }));
        }
        else if (inventory.Revision != previous!.Revision)
            session.Results.Add((PacketId.InventoryDelta, 0, new InventoryDelta { WorldId = key.WorldId, ChannelId = key.ChannelId, MapId = key.MapId,
                InstanceId = key.InstanceId, BaselineId = session.WorldBaseline, OwnerEpoch = session.Lease.OwnerEpoch,
                SessionGeneration = session.Binding.SessionGeneration, ServerTick = _tick, CharacterId = session.Binding.CharacterId,
                ContentHash = _content.Hash, OperationId = session.InventoryOperationId, FromRevision = previous.Revision, ToRevision = inventory.Revision,
                Capacity = Capacity(inventory.Capacity), Stats = Growth(fighter), SkillRevision = fighter.Abilities.SkillRevision, EffectRevision = fighter.Abilities.EffectRevision,
                Upserts = upserts.Select(ItemView).ToArray(), Removes = removes }));
        session.InventoryKnown = inventory; session.InventoryKnownBaseline = session.WorldBaseline; session.InventoryNeedsFull = false; session.InventoryOperationId = Guid.Empty;
    }
    private static InventoryCapacityView Capacity(InventoryCapacity value) => new()
    { Equipment = value.Equipment, Use = value.Use, Setup = value.Setup, Etc = value.Etc, Cash = value.Cash };
    private static InventoryItemView ItemView(InventoryItem value) => new()
    { InstanceId = value.InstanceId, ItemId = value.ItemId, Category = value.Category, Slot = value.Slot, Quantity = value.Quantity,
        Flags = value.Flags, ExpiresAt = value.ExpiresAt, UpgradeSlots = value.UpgradeSlots, ScrollLevel = value.ScrollLevel, Stats = ItemStatsView(value.Stats) };
    private static ItemStatsView ItemStatsView(ItemStats v) => new()
    { Strength=v.Strength,Dexterity=v.Dexterity,Intelligence=v.Intelligence,Luck=v.Luck,MaxHp=v.MaxHp,MaxMp=v.MaxMp,WeaponAttack=v.WeaponAttack,
        MagicAttack=v.MagicAttack,PhysicalDefense=v.PhysicalDefense,MagicDefense=v.MagicDefense,Accuracy=v.Accuracy,Avoidability=v.Avoidability,
        Hands=v.Hands,Speed=v.Speed,Jump=v.Jump };
}
