using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Physics;
using SirupSaga.Protocol;
using SirupSaga.Transport;

namespace SirupSaga.GameNode;

public sealed partial class FrameRuntime
{
    private sealed class CombatMap
    {
        public readonly List<(ActorSeed Seed, CombatMob Mob)> Mobs = [];
        public readonly Dictionary<Guid, CombatDrop> Drops = [];
        // A late SQL load cannot resurrect a drop picked up after that load began.
        public readonly HashSet<Guid> RemovedDrops = [];
        public bool Loaded, Loading;
        public long NextLoad;
    }
    private sealed record AssetParticipant(RuntimeSession Session, CombatFighter Fighter, long Generation, long Epoch);
    private sealed class AssetOperation(Guid id, string kind, AssetParticipant[] participants, Func<Task<object>> work, Func<Task<object?>> find)
    {
        public readonly Guid Id = id;
        public readonly string Kind = kind;
        public readonly AssetParticipant[] Participants = participants;
        public readonly Func<Task<object>> Work = work;
        public readonly Func<Task<object?>> Find = find;
        public CombatMob? Mob;
        public MapInstanceKey Map;
        public Guid DropId;
        public Guid? Attempt;
        public long RetryAt;
        public InventorySemantic? InventoryIntent;
    }
    private sealed record AssetCompletion(object? Receipt, string? KnownError);
    private sealed record CombatSection(CombatFighter[] Fighters, CombatMob[] Mobs, CombatFighter[] Neighbors, CombatMob[] NeighborMobs);
    private readonly Dictionary<MapInstanceKey, CombatMap> _combatMaps = [];
    private readonly Dictionary<CombatFighter, RuntimeSession> _combatSessions = [];
    private readonly Dictionary<Guid, AssetOperation> _assetOperations = [];
    private readonly Dictionary<CombatMob, long> _rewardRetry = [];
    private sealed record PartyRewardPlan(Guid RewardId, CombatContribution[] Original, PartyRewardFence? Fence);
    private readonly Dictionary<CombatMob, PartyRewardPlan> _partyRewards = [];
    private CombatSection[] _combatSections = [];

    private void EnsureCombatMaps()
    {
        foreach (var key in _world.MapKeys())
        {
            if (_combatMaps.ContainsKey(key)) continue;
            var map = new CombatMap(); _combatMaps.Add(key, map);
            var definition = _content.Preview().Maps.Single(m => m.MapId == key.MapId);
            foreach (var seed in _world.ActorSeeds(key).Where(s => s.Kind == 3))
            {
                var actor = _content.Preview().Actors.Single(a => a.ContentId == seed.Spawn.ContentId);
                var world = PhysicsWorld.FromMap(definition) with { HalfWidth = actor.CollisionBounds.Width / 2, Height = actor.CollisionBounds.Height };
                world = SyrupCourse.MobWorld(key.MapId, seed.Spawn.X, world);
                var mob = new CombatMob(seed.Handle, _content.Combat.Mob(int.Parse(seed.Spawn.ContentId.AsSpan(4))), world,
                    seed.Spawn.X, seed.Spawn.Y, RandomSeed($"mob:{key.WorldId}:{key.ChannelId}:{key.MapId}:{key.InstanceId:N}:{seed.Spawn.Id}")) { MapKey = key };
                map.Mobs.Add((seed, mob));
            }
        }
    }
    private readonly ulong? _verificationSeed;
    private ulong RandomSeed(string actor)
    {
        if(_verificationSeed is not {} seed)return BitConverter.ToUInt64(System.Security.Cryptography.RandomNumberGenerator.GetBytes(8));
        return BitConverter.ToUInt64(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(
            seed.ToString(System.Globalization.CultureInfo.InvariantCulture)+":"+actor)));
    }
    private void RegisterCombat(RuntimeSession session)
    {
        EnsureCombatMaps();
        var state = session.Character!; var projection = session.Projection!;
        session.Fighter = new(projection.Handle, Stats(state), RandomSeed("character:"+session.Binding.CharacterId.ToString("N")))
        { MapKey = projection.Key, X = state.X, Y = state.Y, Mesos = state.Mesos, StatsRevision = state.StatsRevision };
        var assets = session.InitialAssets ?? throw new ProtocolViolationException("입장 자산 snapshot이 누락되었다.");
        session.Fighter.BaseStats = CharacterBaseStats.FromCombat(Stats(assets.BaseState));
        session.Fighter.Abilities = assets.Abilities ?? AbilitySnapshot.Empty;
        InstallInventory(session.Fighter, assets.Inventory);
        session.Fighter.Stats = assets.EffectiveStats;
        session.Character = assets.BaseState;
        session.InitialAssets = null;
        session.InventoryNeedsFull = true;
        _world.UpdateActor(projection.Key, projection.Handle, new(state.X,state.Y,assets.EffectiveStats.Hp,assets.EffectiveStats.MaxHp,"idle", Equipment(session.Fighter)));
        _combatSessions.Add(session.Fighter, session); session.CombatReason = "full";
    }
    private void ForgetCombat(RuntimeSession session)
    {
        if (session.Fighter is { } fighter) _combatSessions.Remove(fighter);
        session.Fighter = null; session.AssetOperation = null; session.CombatReplies.Clear();
        session.InventoryReplies.Clear(); session.InventoryKnown = null; session.InventoryKnownBaseline = 0;
        session.InventoryNeedsFull = true; session.InventoryOperationId = Guid.Empty; session.InitialAssets = null;
    }
    private static CombatStats Stats(CharacterState s) => new(s.Level, s.Job, s.Exp, s.Hp, s.Mp, s.MaxHp, s.MaxMp,
        s.Ap, s.Sp, s.Strength, s.Dexterity, s.Intelligence, s.Luck);
    private static CombatLocation Location(MapInstanceKey key) => new(key.WorldId, key.ChannelId, key.MapId, key.InstanceId);
    private CombatOwner Owner(RuntimeSession session) => new(session.Lease!.CharacterId, session.Binding.AdmissionId.ToString("D"), _nodeId, session.Lease.OwnerEpoch);
    private bool CombatFence(RuntimeSession session, int mapId, long baseline, long generation, long epoch) =>
        !session.Closing && session.Lease is not null && session.Projection is not null && session.Fighter is not null &&
        session.Projection.Key.MapId == mapId && session.WorldBaseline == baseline && session.Binding.SessionGeneration == generation && session.Lease.OwnerEpoch == epoch;
    private void AcceptAttack(RuntimeSession session, AttackUse request)
    {
        if (!CombatFence(session, request.MapId, request.BaselineId, request.SessionGeneration, request.OwnerEpoch))
        { AttackTrace.Write("N3.accept", session.Binding.SessionGeneration, request.AttackId, _tick, "result=FenceRejected"); return; }
        var fighter = session.Fighter!;
        if (fighter.Attacks.Count >= 8) return;
        var intent = new BasicAttackIntent(request.AttackId, request.AttackSequence, new(request.TargetSlot, request.TargetGeneration), request.Direction, request.Kind);
        string result = fighter.QueueAttack(intent);
        AttackTrace.Write("N3.accept", session.Binding.SessionGeneration, request.AttackId, _tick, "result=" + result);
        if (result == "Queued") RegisterSyrupAttack(session, request);
        if (result is not ("Queued" or "Replay") && fighter.Attacks.Count < 8)
            fighter.Attacks.Add(new(request.AttackId, intent.Target, false, result, 0, 0, _tick, request.Kind, request.Direction));
    }
    private AssetParticipant Participant(RuntimeSession session) => new(session, session.Fighter!, session.Binding.SessionGeneration, session.Lease!.OwnerEpoch);
    private bool Matching(AssetParticipant p, Guid id) =>
        _sessions.TryGetValue(p.Session.Binding.SessionId, out var actual) && ReferenceEquals(actual, p.Session) &&
        p.Session.Binding.SessionGeneration == p.Generation && p.Session.Lease?.OwnerEpoch == p.Epoch &&
        p.Session.AssetOperation == id && ReferenceEquals(p.Session.Fighter, p.Fighter);
    private void Reserve(AssetOperation operation)
    {
        long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        foreach (var p in operation.Participants)
        {
            p.Session.AssetOperation = operation.Id; p.Fighter.AssetOperationId = operation.Id; p.Fighter.AssetPending = true;
            if (operation.Kind != "ability-passive-recovery") p.Fighter.LastActiveAt = now;
        }
        _assetOperations.Add(operation.Id, operation);
    }
    private void ReleaseAsset(AssetOperation operation)
    {
        foreach (var p in operation.Participants)
        {
            if (p.Fighter.AssetOperationId == operation.Id) { p.Fighter.AssetOperationId = null; p.Fighter.AssetPending = false; }
            if (Matching(p, operation.Id)) p.Session.AssetOperation = null;
        }
        _assetOperations.Remove(operation.Id);
        ForgetNpcOperation(operation.Id);
        _abilityWorks.Remove(operation.Id);
        _doorRequests.Remove(operation.Id);
        _cashPetRequests.Remove(operation.Id);
        ForgetEventOperation(operation.Id);
        _reactorWorks.Remove(operation.Id);
        _worldNpcWorks.Remove(operation.Id);
        _boatWorks.Remove(operation.Id);
    }
    private void AcceptPickup(RuntimeSession session, DropPickup request)
    {
        if (!CombatFence(session, request.MapId, request.BaselineId, request.SessionGeneration, request.OwnerEpoch)) return;
        if (_assetOperations.TryGetValue(request.OperationId,out var pending))
        {
            bool matches=pending.Kind is "pickup" or "pickup-query" && pending.DropId==request.DropId &&
                pending.Participants.Any(p=>ReferenceEquals(p.Session,session));
            PickupReply(session,request.OperationId,request.DropId,false,matches?"Pending":"pickup_query_conflict",status:matches?"Pending":"Rejected"); return;
        }
        if (session.AssetOperation is not null || session.Fighter!.Dead)
        { PickupReply(session, request.OperationId, request.DropId, false, "AssetBusy"); return; }
        if (request.OperationId == Guid.Empty || request.DropId == Guid.Empty) { PickupReply(session, request.OperationId, request.DropId, false, "InvalidPickup"); return; }
        var fighter = session.Fighter; var command = new DropPickupCommand(request.OperationId, request.DropId, Owner(session), Location(fighter.MapKey),
            fighter.X, fighter.Y, fighter.Stats.Hp, fighter.Stats.Mp, fighter.StatsRevision);
        var characterId = session.Binding.CharacterId;
        async Task<object?> FindPickup()
        {
            var receipt = await _repository.FindDropPickupAsync(command.OperationId);
            if (receipt is not null && (receipt.DropId != command.DropId || Guid.Parse(receipt.Character.CharacterId) != characterId))
                throw new PersistenceException("combat_payload_conflict");
            return receipt;
        }
        var operation = new AssetOperation(request.OperationId, "pickup", [Participant(session)],
            async () => await FindPickup() ?? await _repository.PickupCombatDropAsync(command), FindPickup)
        { Map = fighter.MapKey, DropId = request.DropId };
        Reserve(operation);
    }
    private void AcceptRevive(RuntimeSession session, ReviveUse request)
    {
        if (!CombatFence(session, request.MapId, request.BaselineId, request.SessionGeneration, request.OwnerEpoch)) return;
        if (request.IntentId == Guid.Empty || session.AssetOperation is not null || _assetOperations.ContainsKey(request.IntentId) ||
            !session.Fighter!.Dead || session.Fighter.DeathId is not null)
        { session.CombatReplies.Add(new ReviveResult { IntentId = request.IntentId, Code = "ReviveUnavailable" }); return; }
        var fighter = session.Fighter;
        var target = _content.Preview().Maps.First();
        var boat=_content.Events?.World.Boats.SingleOrDefault(route=>route.TicketId!=0 &&
            (route.DepartureMapId==fighter.MapKey.MapId || route.FlightMapId==fighter.MapKey.MapId || route.CabinMapId==fighter.MapKey.MapId));
        // NX 귀환맵이 없는 선박 부활은 현재 배 안을 유지해 영속 승객을 고립시키지 않는다.
        if(boat is not null)target=_content.Preview().Maps.Single(map=>map.MapId==
            (fighter.MapKey.MapId==boat.DepartureMapId?boat.DepartureMapId:boat.CabinMapId!=0?boat.CabinMapId:boat.FlightMapId));
        var spawn = target.Spawns.First(s => s.ContentId == "character:test");
        var command = new ReviveCombatCommand(request.IntentId, Owner(session), Location(fighter.MapKey), fighter.StatsRevision,
            fighter.Stats.Hp, fighter.Stats.Mp, target.MapId, spawn.X, spawn.Y);
        Reserve(new(request.IntentId, "revive", [Participant(session)], async () => await _repository.ReviveCombatAsync(command),
            async () => await _repository.FindReviveCombatAsync(command.IntentId)) { Map = fighter.MapKey });
    }
    private void AdminCombat()
    {
        EnsureCombatMaps();
        // Death must settle before a later kill contribution can grant growth
        // from SQL's previous experience and undo the death penalty.
        foreach (var (fighter, session) in _combatSessions)
        {
            if (fighter.DeathId is not { } deathId || session.AssetOperation is not null || session.Lease is null || !fighter.Dead) continue;
            var command = new DeathCombatCommand(deathId, Owner(session), Location(fighter.MapKey), 0, fighter.Stats.Mp, fighter.StatsRevision);
            Reserve(new(deathId, "death", [Participant(session)], async () => await _repository.DeathCombatAsync(command, _content.Combat),
                async () => await _repository.FindDeathCombatAsync(deathId)) { Map = fighter.MapKey });
        }
        foreach (var (key, map) in _combatMaps)
        {
            if (!map.Loaded && !map.Loading && Environment.TickCount64 >= map.NextLoad)
            {
                map.Loading = true; var context = new IoContext(Guid.Empty, 0, 0, Guid.NewGuid());
                if (!_io.Begin(context, () => _repository.LoadCombatDropsAsync(Location(key)), completion =>
                {
                    map.Loading = false;
                    if (completion.Error is null && completion.Result is CombatDrop[] drops)
                    {
                        foreach (var drop in drops) if (!map.RemovedDrops.Contains(drop.DropId)) map.Drops.TryAdd(drop.DropId, drop);
                        map.Loaded = true; map.RemovedDrops.Clear();
                    }
                    else map.NextLoad = Environment.TickCount64 + 1000;
                })) { map.Loading = false; map.NextLoad = Environment.TickCount64 + 100; }
            }
            long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            foreach (var expired in map.Drops.Values.Where(d => d.ExpiresAt <= now).ToArray())
            { map.Drops.Remove(expired.DropId); RecordDropEvent(key, expired, DropEventPhase.Expired); }
            foreach (var (_, mob) in map.Mobs)
            {
                if (mob.Kill is null || mob.KillResolved || _assetOperations.ContainsKey(mob.Kill.RewardId) ||
                    _rewardRetry.TryGetValue(mob, out long retry) && Environment.TickCount64 < retry) continue;
                if(!_worldRewardRates.TryGetValue(mob.MapKey.WorldId,out var worldRates))continue;
                PreparePartyReward(mob);
                var reserved = CombatSystem.ReserveReward(mob, fighter => _combatSessions.TryGetValue(fighter, out var s) &&
                    s.Lease is not null && !s.LeaseFailed && s.Fighter == fighter && fighter.MapKey == mob.MapKey);
                if (reserved == RewardReservation.Empty) { CombatSystem.DiscardReward(mob, _tick, mob.Kill.RewardId); continue; }
                if (reserved != RewardReservation.Reserved) continue;
                var kill = mob.Kill;
                AttackTrace.Write("N7.reward-reserved", 0, kill.AttackId, _tick, "reward=" + kill.RewardId.ToString("N"));
                var participants = kill.Contributors.Select(c => Participant(_combatSessions[c.Fighter])).ToArray();
                var grants = CreateDropGrants(kill,worldRates.DropPermille/1000.0);
                var command = new KillRewardCommand(kill.RewardId, kill.AttackId, Location(mob.MapKey), mob.Rule.MobId,
                    kill.Contributors.Select(c => new CombatParticipant(Owner(_combatSessions[c.Fighter]), c.Experience,
                        c.Fighter.Stats.Hp, c.Fighter.Stats.Mp, c.Fighter.StatsRevision)).ToArray(), grants, _partyRewards.GetValueOrDefault(mob)?.Fence,worldRates,_adminSpawnIds.GetValueOrDefault(mob),_sackMobSeeds.GetValueOrDefault(mob)?.SpawnId??Guid.Empty);
                Reserve(new(command.KillRewardId, "kill", participants, async () =>
                    {var receipt=await _repository.CommitKillRewardAsync(command,_content.Combat,questRules:_content.Npcs);await _repository.CreditGuildPointsForKillAsync(command.KillRewardId,command.Location.WorldId);return receipt;},
                    async () =>
                    {var receipt=await _repository.FindKillRewardAsync(command.KillRewardId);if(receipt is not null)await _repository.CreditGuildPointsForKillAsync(command.KillRewardId,command.Location.WorldId);return receipt;}) { Mob = mob, Map = mob.MapKey });
            }
        }
        foreach (var operation in _assetOperations.Values.ToArray())
        {
            if (operation.Attempt is not null || Environment.TickCount64 < operation.RetryAt) continue;
            var context = new IoContext(Guid.Empty, 0, 0, Guid.NewGuid()); operation.Attempt = context.RequestToken;
            if (!_io.Begin(context, async () =>
            {
                try { return new AssetCompletion(await EnrichAssetReceipt(await operation.Work()), null); }
                catch (Exception error)
                {
                    // An ambiguous commit is resolved before any retry or release.
                    object? receipt;
                    try { receipt = await operation.Find(); }
                    catch (PersistenceException conflict)
                    { return new AssetCompletion(null, conflict.Code); }
                    catch (InventoryException conflict) { return new AssetCompletion(null, conflict.Code); }
                    if (receipt is not null) return new AssetCompletion(await EnrichAssetReceipt(receipt), null);
                    if (error is PersistenceException known) return new AssetCompletion(null, known.Code);
                    if (error is InventoryException inventoryError) return new AssetCompletion(null, inventoryError.Code);
                    throw;
                }
            }, completion => ApplyAsset(operation, completion))) { operation.Attempt = null; operation.RetryAt = Environment.TickCount64 + 100; }
        }
        ProfiledInstallCombatSections();
    }
    private void PreparePartyReward(CombatMob mob)
    {
        var kill = mob.Kill!;
        if (_partyRewards.TryGetValue(mob, out var known) && known.RewardId == kill.RewardId) return;
        var original = kill.Contributors;
        _partyRewards[mob] = new(kill.RewardId, original, null);
        if (!_combatSessions.TryGetValue(kill.Killer, out var source) || !_social.TryGetValue(source, out var social) || social.Projection is not { PartyId: var partyId } party || partyId == Guid.Empty) return;
        var memberIds = party.PartyMembers.Select(v => v.CharacterId).ToHashSet();
        var live = _combatSessions.Where(p => memberIds.Contains(p.Value.Binding.CharacterId) && p.Value.Lease is not null && !p.Value.Closing && !p.Value.LeaseFailed &&
            p.Key.Active && !p.Key.Dead && p.Key.MapKey == mob.MapKey).ToArray();
        if (live.Length < 2 || !live.Any(p => ReferenceEquals(p.Key, kill.Killer))) return;
        var pool = original.Where(c => _combatSessions.TryGetValue(c.Fighter, out var s) && memberIds.Contains(s.Binding.CharacterId)).ToArray();
        long total = pool.Sum(c => c.Experience);
        var players = live.Select(p => new SocialMember(p.Value.Binding.CharacterId, "", true, mob.MapKey.ChannelId, mob.MapKey.MapId, mob.MapKey.InstanceId,
            p.Key.Stats.Hp, p.Key.Stats.MaxHp, p.Key.Stats.Level, p.Key.Stats.Job)).ToArray();
        var shares = WorldSocialRules.SplitExperience(total, source.Binding.CharacterId, memberIds.ToArray(), players);
        var outside = original.Except(pool).ToArray();
        if (outside.Length + shares.Count > 32) return;
        var distributed = live.Where(p => shares.ContainsKey(p.Value.Binding.CharacterId)).Select(p => new CombatContribution(p.Key,
            pool.FirstOrDefault(c => ReferenceEquals(c.Fighter, p.Key))?.Damage ?? 0, shares[p.Value.Binding.CharacterId])).ToArray();
        mob.Kill = kill with { Contributors = [..outside, ..distributed] };
        _partyRewards[mob] = new(kill.RewardId, original, new(partyId, party.Revision, shares.Keys.Order().ToArray()));
    }
    private bool HasUnresolvedKill(CombatFighter fighter) => _combatMaps.Values.Any(map =>
        map.Mobs.Any(pair => !pair.Mob.KillResolved && pair.Mob.Kill is { } kill && kill.Contributors.Any(c => ReferenceEquals(c.Fighter, fighter))));
    private CombatDropGrant[] CreateDropGrants(CombatKill kill,double dropRate=1)
    {
        var contributors = kill.Contributors.Select(c => _combatSessions[c.Fighter]).OrderBy(s => s.Binding.CharacterId).ToArray();
        var owner = contributors.FirstOrDefault(s => ReferenceEquals(s.Fighter, kill.Killer)) ?? contributors
            .OrderByDescending(s => kill.Contributors.Single(c => ReferenceEquals(c.Fighter, s.Fighter)).Damage).ThenBy(s => s.Binding.CharacterId).First();
        var result = new List<CombatDropGrant>(); var policy = _content.Combat.Policy;
        // 원본 player.allowsQuestDrop은 killer의 진행 중 quest를 확인한다.
        // 0페이즈의 현재 snapshot을 고정하고 재시도에는 확정된 drop payload를 재사용한다.
        var activeQuests=_npcSessions.TryGetValue(owner,out var npc)&&npc.Character is{} character
            ?character.Quests.Quests.Where(quest=>quest.Status==1).Select(quest=>quest.QuestId).ToHashSet():[];
        foreach (var drop in _content.Combat.RollDrops(kill.Mob.Rule.MobId, kill.Mob.Random.Next,dropRate,activeQuests.Contains))
        {
            result.Add(new(Guid.NewGuid(), owner.Lease!.CharacterId, drop.ItemId, drop.IsMesos, drop.Quantity, kill.Mob.X, kill.Mob.Y, policy.DropExpiryMs, policy.DropOwnerMs));
        }
        return result.ToArray();
    }
    private void ApplyAsset(AssetOperation operation, IoCompletion completion)
    {
        if (operation.Attempt != completion.Context.RequestToken || !_assetOperations.ContainsKey(operation.Id)) return;
        operation.Attempt = null;
        if (completion.Error is not null) { operation.RetryAt = Environment.TickCount64 + 1000; return; }
        var result = (AssetCompletion)completion.Result!;
        if (result.Receipt is null)
        {
            if(operation.Kind=="world-admin"){RejectWorldAdmin(operation,result.KnownError??"admin_failed");ReleaseAsset(operation);return;}
            if(operation.Kind=="door"){RejectDoorOperation(operation,result.KnownError??"door_failed");ReleaseAsset(operation);return;}
            if(operation.Kind=="chair"){RejectChair(operation,result.KnownError??"chair_failed");ReleaseAsset(operation);return;}
            if(operation.Kind=="syrup-episode"){RejectSyrupOperation(operation,result.KnownError??"syrup_save_failed");ReleaseAsset(operation);return;}
            if(operation.Kind=="local-portal"){RejectLocalPortal(operation,result.KnownError??"portal_failed");ReleaseAsset(operation);return;}
            if(operation.Kind=="cashpet"){RejectCashPet(operation,result.KnownError??"cash_failed");ReleaseAsset(operation);return;}
            if(operation.Kind=="reactor"){RejectReactor(operation,result.KnownError??"reactor_failed");ReleaseAsset(operation);return;}
            if(operation.Kind=="world-npc"){RejectWorldNpc(operation,result.KnownError??"world_npc_failed");ReleaseAsset(operation);return;}
            if(operation.Kind is "boat" or "boat-auto"){RejectBoat(operation,result.KnownError??"boat_failed");ReleaseAsset(operation);return;}
            if(operation.Kind=="event"){RejectEventOperation(operation,result.KnownError??"event_failed");ReleaseAsset(operation);return;}
            if(operation.Kind=="timed-npc"){RejectTimedNpc(operation,result.KnownError??"npc_timed_failed");ReleaseAsset(operation);return;}
            if(operation.Kind=="economy") {RejectEconomy(operation,result.KnownError??"EconomyFailed");ReleaseAsset(operation);return;}
            if (operation.Kind.StartsWith("ability-", StringComparison.Ordinal))
            { RejectAbilityOperation(operation, result.KnownError ?? "AbilityFailed"); ReleaseAsset(operation); return; }
            if(operation.Kind.StartsWith("npc-",StringComparison.Ordinal))
            {RejectNpcOperation(operation,result.KnownError??"NpcFailed");ReleaseAsset(operation);return;}
            if (operation.Kind == "death" && result.KnownError != "lease_lost")
            {
                // Never claim death settled by dropping its ID on a rejected
                // durable write. Keep the exact request and block later assets.
                operation.RetryAt = Environment.TickCount64 + 1000; return;
            }
            if (operation.Kind == "kill")
            {
                if (result.KnownError == "party_reward_membership_conflict")
                {
                    // 전체 transaction rollback과 영수증 부재를 확인한 뒤에만
                    // 원래 기여도로 돌아가 새 멤버십에서 분배를 다시 계획한다.
                    var partyMob = operation.Mob!; ReleaseAsset(operation);
                    var original = _partyRewards.GetValueOrDefault(partyMob)?.Original ?? partyMob.Kill!.Contributors;
                    partyMob.Kill = partyMob.Kill! with { RewardId = Guid.NewGuid(), Contributors = original };
                    _partyRewards.Remove(partyMob);
                    foreach (var p in operation.Participants)
                        if (_social.TryGetValue(p.Session, out var state)) { state.Projection = null; state.NextPoll = 0; }
                    _rewardRetry[partyMob] = Environment.TickCount64 + 1200; return;
                }
                if (result.KnownError != "lease_lost") { operation.RetryAt = Environment.TickCount64 + 1000; return; }
                // The worker proved the old receipt absent after the fenced
                // transaction failed. Re-evaluate only after heartbeat results.
                var mob = operation.Mob!; ReleaseAsset(operation);
                foreach (var p in operation.Participants) p.Session.NextHeartbeat = 0;
                var previous = _partyRewards.GetValueOrDefault(mob)?.Original ?? mob.Kill!.Contributors;
                mob.Kill = mob.Kill! with { RewardId = Guid.NewGuid(), Contributors = previous };
                _partyRewards.Remove(mob);
                _rewardRetry[mob] = Environment.TickCount64 + 3000; return;
            }
            foreach (var p in operation.Participants.Where(p => Matching(p, operation.Id)))
                if (operation.Kind.StartsWith("inventory", StringComparison.Ordinal))
                {
                    if (operation.InventoryIntent is { } intent) InventoryReply(p.Session, intent, false, result.KnownError ?? "InventoryFailed", "Rejected");
                    if (result.KnownError == "lease_lost") { p.Session.LeaseFailed = true; p.Session.Closing = true; CloseSocketSession(p.Session); }
                }
                else if (operation.Kind == "pickup") PickupReply(p.Session, operation.Id, operation.DropId, false, result.KnownError ?? "PickupFailed");
                else if (operation.Kind == "pickup-query") PickupReply(p.Session, operation.Id, operation.DropId, false, result.KnownError ?? "PickupQueryFailed", status: "Rejected");
                else if (operation.Kind == "death")
                {
                    p.Fighter.DeathId = null; // owner was definitively lost
                    p.Session.Closing = true; CloseSocketSession(p.Session);
                }
                else p.Session.CombatReplies.Add(new ReviveResult { IntentId = operation.Id, Code = result.KnownError ?? "ReviveFailed" });
            ReleaseAsset(operation); return;
        }
        if (ApplySyrupOperation(operation,result.Receipt,_tick)) {ReleaseAsset(operation);return;}
        if (ApplyWorldAdminReceipt(operation,result.Receipt)) {ReleaseAsset(operation);return;}
        if (ApplyReactorReceipt(operation,result.Receipt)) {ReleaseAsset(operation);return;}
        if (ApplyWorldNpc(operation,result.Receipt)) {ReleaseAsset(operation);return;}
        if (ApplyBoat(operation,result.Receipt)) {ReleaseAsset(operation);return;}
        if (TryApplyDoorOperation(operation,result.Receipt)) {ReleaseAsset(operation);return;}
        if (ApplyChair(operation,result.Receipt)) {ReleaseAsset(operation);return;}
        if (ApplyLocalPortal(operation,result.Receipt)) {ReleaseAsset(operation);return;}
        if (ApplyCashPet(operation,result.Receipt)) {ReleaseAsset(operation);return;}
        if (ApplyEventReceipt(operation,result.Receipt)) {ReleaseAsset(operation);return;}
        if (ApplyTimedNpc(operation,result.Receipt)) {if(!HasNpcWarp(operation.Id))ReleaseAsset(operation);return;}
        if (ApplyEconomyReceipt(operation,result.Receipt)) {ReleaseAsset(operation);return;}
        if (ApplyNpcReceipt(operation,result.Receipt)) {if(!HasNpcWarp(operation.Id))ReleaseAsset(operation);return;}
        if (ApplyAbilityReceipt(operation,result.Receipt)) { ReleaseAsset(operation); return; }
        if (ApplyInventoryReceipt(operation, result.Receipt)) { ReleaseAsset(operation); return; }
        if (result.Receipt is PickupQueryResult pickupQuery)
        {
            foreach (var p in operation.Participants.Where(p => Matching(p, operation.Id)))
            {
                ApplyAssetCharacter(p.Session, pickupQuery.Character, operation.Id, "pickup-query");
                p.Session.InventoryNeedsFull = true;
                PickupReply(p.Session, operation.Id, operation.DropId, pickupQuery.Receipt is not null,
                    pickupQuery.Receipt is not null ? "Accepted" : "NotFound", pickupQuery.Receipt, pickupQuery.Status);
            }
            ReleaseAsset(operation); return;
        }
        if (result.Receipt is KillRewardReceipt reward)
        {
            foreach (var p in operation.Participants)
            {
                var character = reward.Characters.SingleOrDefault(c => Guid.Parse(c.CharacterId) == p.Session.Binding.CharacterId);
                if (character is not null && Matching(p, operation.Id))
                {
                    ApplyCombatCharacter(p.Session, character, operation.Id, "kill");
                    if(reward.QuestUpdates?.SingleOrDefault(q=>Guid.Parse(q.CharacterId)==p.Session.Binding.CharacterId) is {} quests)
                        InstallNpcQuestCredit(p.Session,quests.Quests,operation.Id);
                }
            }
            foreach (var drop in reward.Drops)
                if (_combatMaps[operation.Map].Drops.TryAdd(drop.DropId, drop))
                    RecordDropEvent(operation.Map, drop, DropEventPhase.Spawn, operation.Mob!.X, operation.Mob.Y);
            if (operation.Mob!.Kill is { } committed) AttackTrace.Write("N8.reward-applied", 0, committed.AttackId, _tick, "reward=" + operation.Id.ToString("N"));
            CombatSystem.CommitReward(operation.Mob!, _tick, operation.Id);
        }
        else if (result.Receipt is DeathCombatReceipt death)
        {
            foreach (var p in operation.Participants.Where(p => Matching(p, operation.Id)))
            {
                ApplyCombatCharacter(p.Session, death.Character, operation.Id, "death");
                if (p.Fighter.DeathId == operation.Id) p.Fighter.DeathId = null;
            }
        }
        else if (result.Receipt is DropPickupReceipt pickup)
        {
            var map = _combatMaps[operation.Map];
            if (map.Drops.Remove(pickup.DropId, out var picked))
                RecordDropEvent(operation.Map, picked, DropEventPhase.PickedUp, picker: operation.Participants.FirstOrDefault(p => p.Fighter.MapKey == operation.Map)?.Fighter.Handle);
            if (!map.Loaded) map.RemovedDrops.Add(pickup.DropId);
            foreach (var p in operation.Participants.Where(p => Matching(p, operation.Id)))
            {
                ApplyCombatCharacter(p.Session, pickup.Character, operation.Id, "pickup");
                PickupReply(p.Session, operation.Id, pickup.DropId, true, "Accepted", pickup);
            }
        }
        else if (result.Receipt is ReviveCombatReceipt revive)
        {
            foreach (var p in operation.Participants.Where(p => Matching(p, operation.Id)))
            {
                bool updated = ApplyCombatCharacter(p.Session, revive.Character, operation.Id, "revive");
                if (!updated)
                {
                    p.Session.CombatReplies.Add(new ReviveResult { IntentId = operation.Id, Accepted = true, Code = "Replay" });
                    continue;
                }
                var state = p.Session.Character!; var projection = p.Session.Projection;
                if (BeginAssetTransfer(p.Session, operation.Id, state.MapId, state.X, state.Y))
                {
                    p.Session.CombatReplies.Add(new ReviveResult { IntentId = operation.Id, Accepted = true, Code = "Accepted" }); continue;
                }
                p.Session.Movement!.ResetForTransition(state.MapId, state.X, state.Y, state.FixedX, state.FixedY);
                if (projection is not null)
                {
                    _world.Relocate(projection, state.MapId, state.X, state.Y); projection.NeedsBaseline = true;
                    p.Fighter.ResetMap(projection.Handle, state.X, state.Y); p.Fighter.MapKey = projection.Key;
                    SynchronizeTopology(); SetSection(p.Session, _world.Section(projection));
                }
                p.Session.CombatReplies.Add(new ReviveResult { IntentId = operation.Id, Accepted = true, Code = "Accepted" });
            }
        }
        ReleaseAsset(operation);
    }
    private bool ApplyCombatCharacter(RuntimeSession session, CombatCharacter character, Guid operationId, string reason)
    {
        var fighter = session.Fighter!;
        if (character.StatsRevision <= fighter.StatsRevision) return false;
        fighter.BaseStats = CharacterBaseStats.FromCombat(Stats(character.State));
        fighter.Abilities = character.Abilities ?? fighter.Abilities;
        InstallInventory(fighter, character.Inventory ?? throw new InvalidOperationException("전투 자산 snapshot이 누락되었다."));
        fighter.Stats = character.Stats; fighter.StatsRevision = character.StatsRevision; fighter.Mesos = character.State.Mesos;
        if (fighter.Stats.Hp > 0) fighter.DeathId = null;
        var position = session.Character!;
        session.Character = reason == "revive" ? character.State : character.State with
        { MapId = position.MapId, X = position.X, Y = position.Y, FixedX = position.FixedX, FixedY = position.FixedY };
        session.CombatOperationId = operationId; session.CombatReason = reason;
        session.InventoryOperationId = operationId;
        return true;
    }
    private static void PickupReply(RuntimeSession session, Guid id, Guid dropId, bool accepted, string code, DropPickupReceipt? receipt = null, string? status = null)
    {
        if (session.CombatReplies.Count >= 8) return;
        session.CombatReplies.Add(new PickupResult { OperationId = id, DropId = dropId, Accepted = accepted, Code = code,
            Status = status ?? (accepted ? "Committed" : code == "AssetBusy" ? "Pending" : "Rejected"),
            IsMesos = receipt?.IsMesos ?? false, ItemId = receipt?.ItemId ?? 0, Quantity = receipt?.Quantity ?? 0, ItemBalance = receipt?.ItemBalance ?? 0 });
    }
    private void InstallCombatSections()
    {
        var fighters = Enumerable.Range(0, _world.SectionCount).Select(_ => new List<CombatFighter>()).ToArray();
        var mobs = Enumerable.Range(0, _world.SectionCount).Select(_ => new List<CombatMob>()).ToArray();
        foreach (var (fighter, session) in _combatSessions)
        {
            fighter.Active = !session.Closing && !session.TransferFrozen && session.Projection is not null;
            if (!fighter.Active) continue;
            var projection = session.Projection!; var state = session.Character!;
            if (fighter.MapKey != projection.Key || fighter.Handle != projection.Handle) fighter.ResetMap(projection.Handle, state.X, state.Y);
            fighter.MapKey = projection.Key; fighter.X = state.X; fighter.Y = state.Y;
            fighters[_world.SectionAt(fighter.MapKey, fighter.X, fighter.Y)].Add(fighter);
        }
        foreach (var map in _combatMaps.Values)
            foreach (var (_, mob) in map.Mobs)
                if (!mob.Retired) mobs[_world.SectionAt(mob.MapKey, mob.X, mob.Y)].Add(mob);
        _combatSections = Enumerable.Range(0, _world.SectionCount).Select(section =>
        {
            var neighbors = _world.OwnedNeighborSections(section);
            return new CombatSection([.. fighters[section]], [.. mobs[section]], neighbors.SelectMany(s => fighters[s]).ToArray(), neighbors.SelectMany(s => mobs[s]).ToArray());
        }).ToArray();
    }
    private void StepCombat(int section)
    {
        if (section >= _combatSections.Length) return;
        var owned = _combatSections[section];
        foreach (var fighter in owned.Fighters)
        {
            var traced = AttackTrace.Enabled ? fighter.Attack : null;
            CombatSystem.Attack(fighter, owned.NeighborMobs, _tick, _content.Combat.Policy);
            if (traced is not null) TraceSpatial(fighter, traced, section, owned.NeighborMobs);
        }
        foreach (var mob in owned.Mobs) CombatSystem.StepMob(mob, owned.Neighbors, _tick);
    }
    // B의 병렬 섹션에서 읽기만 한다. 처치가 났으면 보상 ID까지 남긴다.
    private void TraceSpatial(CombatFighter fighter, BasicAttackIntent intent, int section, CombatMob[] mobs)
    {
        var outcome = fighter.Attacks.LastOrDefault(a => a.AttackId == intent.AttackId);
        if (outcome is null || !_combatSessions.TryGetValue(fighter, out var session)) return;
        var kill = mobs.FirstOrDefault(m => m.MapKey == fighter.MapKey && m.Handle == intent.Target)?.Kill;
        AttackTrace.Write("N4.spatial", session.Binding.SessionGeneration, intent.AttackId, _tick,
            $"section={section} code={outcome.Code} damage={outcome.Damage} hp={outcome.RemainingHp}" + (kill is null ? "" : $" reward={kill.RewardId:N}"));
    }
    private void PublishCombat()
    {
        EnsureCombatMaps();
        foreach (var (fighter, session) in _combatSessions)
        {
            var state = session.Character!;
            if (fighter.Dead) session.Movement?.Freeze();
            session.Character = state with { Hp = fighter.Stats.Hp, Mp = fighter.Stats.Mp };
            if (session.Projection is { } projection)
            {
                if (fighter.MapKey != projection.Key || fighter.Handle != projection.Handle) fighter.ResetMap(projection.Handle, state.X, state.Y);
                fighter.MapKey = projection.Key; fighter.X = state.X; fighter.Y = state.Y;
                // 이번 프레임에 수락된 공격 방향이 이동 입력 방향보다 우선한다.
                if (fighter.Attacks.LastOrDefault(a => a.Accepted && a.Direction is -1 or 1) is { } facingAttack) session.Movement?.Face(facingAttack.Direction);
                _world.UpdateActor(projection.Key, projection.Handle, new(state.X, state.Y, fighter.Stats.Hp, fighter.Stats.MaxHp,
                    fighter.Dead ? "dead" : fighter.Abilities.Buffs.Any(buff=>buff.SkillId==5101004 && buff.ExpiresAt>DateTimeOffset.UtcNow.ToUnixTimeMilliseconds())
                        ?"gm-hide":ChairActionFor(session,session.Movement?.State.Action ?? "idle"), Equipment(fighter), Facing: session.Movement?.Facing));
            }
        }
        foreach (var (key, map) in _combatMaps)
            foreach (var (seed, mob) in map.Mobs)
            {
                if (!mob.Retired)
                {
                    _world.UpdateActor(key, mob.Handle, new(mob.X, mob.Y, mob.Hp, mob.Rule.MaxHp, mob.Action, Facing: mob.Direction is -1 or 1 ? mob.Direction : null));
                    if (mob.Hp == 0 && _tick - mob.DeathTick >= 2) { _world.RetireActor(key, mob.Handle); mob.Retired = true; }
                }
                if (mob.Retired && mob.KillResolved && !_eventMobSources.ContainsKey(mob) && _tick >= mob.RespawnAtTick)
                {
                    var handle = _world.SpawnActor(key, seed.Spawn, 3, seed.Name, mob.Rule.MaxHp, mob.Rule.MaxHp);
                    CombatSystem.Respawn(mob, handle); _rewardRetry.Remove(mob);
                }
            }
    }
    private void CollectCombatOutputs(RuntimeSession session)
    {
        if (session.Closing || session.Lease is null || session.Projection is not { } projection || session.Fighter is not { } fighter) return;
        var key = projection.Key;
        if (AttackTrace.Enabled)
            foreach (var attack in fighter.Attacks) AttackTrace.Write("N5.deliver", session.Binding.SessionGeneration, attack.AttackId, _tick, "code=" + attack.Code);
        foreach (var attack in fighter.Attacks)
            session.Results.Add((PacketId.AttackResult, 0, new AttackResult { AttackId = attack.AttackId, Kind = attack.Kind, Direction = attack.Direction,
                Accepted = attack.Accepted, Code = attack.Code, WorldId = key.WorldId, ChannelId = key.ChannelId, MapId = key.MapId, InstanceId = key.InstanceId,
                BaselineId = session.WorldBaseline, OwnerEpoch = session.Lease.OwnerEpoch, SessionGeneration = session.Binding.SessionGeneration,
                ServerTick = attack.Tick, SourceSlot = projection.Handle.Slot, SourceGeneration = projection.Handle.Generation,
                TargetSlot = attack.Target.Slot, TargetGeneration = attack.Target.Generation, Damage = attack.Damage, TargetHp = attack.RemainingHp,
                Killed = attack.Accepted && attack.Target.Slot != 0 && attack.RemainingHp == 0, Critical = attack.Critical, Miss = attack.Miss,
                KillRewardId = attack.Target.Slot == 0 ? Guid.Empty : _combatMaps[key].Mobs.FirstOrDefault(m => m.Mob.Handle == attack.Target).Mob?.Kill?.RewardId ?? Guid.Empty }));
        foreach (var contact in fighter.Contacts)
            session.Results.Add((PacketId.AttackResult, 0, new AttackResult { Kind = 2, Accepted = true, Code = "Contact", WorldId = key.WorldId,
                ChannelId = key.ChannelId, MapId = key.MapId, InstanceId = key.InstanceId, BaselineId = session.WorldBaseline,
                OwnerEpoch = session.Lease.OwnerEpoch, SessionGeneration = session.Binding.SessionGeneration, ServerTick = contact.Tick,
                SourceSlot = contact.Source.Slot, SourceGeneration = contact.Source.Generation, TargetSlot = projection.Handle.Slot,
                TargetGeneration = projection.Handle.Generation, Damage = contact.Damage, TargetHp = contact.RemainingHp, Killed = contact.RemainingHp == 0 }));
        fighter.Attacks.Clear(); fighter.Contacts.Clear();
        foreach (var reply in session.CombatReplies)
        {
            if (reply is PickupResult pickup)
            {
                pickup.WorldId = key.WorldId; pickup.ChannelId = key.ChannelId; pickup.MapId = key.MapId; pickup.InstanceId = key.InstanceId;
                pickup.BaselineId = session.WorldBaseline; pickup.OwnerEpoch = session.Lease.OwnerEpoch; pickup.SessionGeneration = session.Binding.SessionGeneration; pickup.ServerTick = _tick;
                session.Results.Add((PacketId.PickupResult, 0, pickup));
            }
            else if (reply is ReviveResult revive)
            {
                revive.WorldId = key.WorldId; revive.ChannelId = key.ChannelId; revive.MapId = key.MapId; revive.InstanceId = key.InstanceId;
                revive.BaselineId = session.WorldBaseline; revive.OwnerEpoch = session.Lease.OwnerEpoch; revive.SessionGeneration = session.Binding.SessionGeneration; revive.ServerTick = _tick;
                session.Results.Add((PacketId.ReviveResult, 0, revive));
            }
        }
        session.CombatReplies.Clear();
        // Full vitals and bounded drop chunks recover lost combat packets without
        // applying incremental rewards twice. Dead/respawn remains explicit.
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var drops = _combatMaps[key].Drops.Values.Where(d => d.PickedBy is null && d.ExpiresAt > now &&
            Math.Abs((long)d.X - fighter.X) <= 600 && Math.Abs((long)d.Y - fighter.Y) <= 400).OrderBy(d => d.DropId).Take(8192).ToArray();
        // 변경/확정 결과/새 baseline은 즉시 게시한다. 동일한 full을 매 50ms마다
        // 재전송하지 않고 주기 snapshot으로 유실 회복을 유지한다.
        bool changed=session.CombatKnownBaseline!=session.WorldBaseline || session.CombatKnownStats!=fighter.Stats ||
            session.CombatKnownStatsRevision!=fighter.StatsRevision || session.CombatKnownMesos!=fighter.Mesos ||
            session.CombatKnownInventory!=fighter.Inventory!.Revision || session.CombatKnownSkills!=fighter.Abilities.SkillRevision ||
            session.CombatKnownEffects!=fighter.Abilities.EffectRevision || !session.CombatKnownDrops.SequenceEqual(drops);
        if(!changed && session.CombatOperationId==Guid.Empty && session.CombatReason=="full" && _tick<session.NextCombatFullTick)return;
        Guid snapshot = Guid.NewGuid(); int chunks = Math.Max(1, (drops.Length + 127) / 128);
        for (int i = 0; i < chunks; ++i)
            session.Results.Add((PacketId.CombatFull, 0, new CombatFull { WorldId = key.WorldId, ChannelId = key.ChannelId, MapId = key.MapId, InstanceId = key.InstanceId,
                BaselineId = session.WorldBaseline, OwnerEpoch = session.Lease.OwnerEpoch, SessionGeneration = session.Binding.SessionGeneration, ServerTick = _tick,
                CharacterId = session.Binding.CharacterId, OperationId = session.CombatOperationId, Reason = session.CombatReason, ContentHash = _content.Preview().ContentHash,
                InventoryRevision = fighter.Inventory!.Revision,
                SkillRevision = fighter.Abilities.SkillRevision, EffectRevision = fighter.Abilities.EffectRevision,
                Stats = Growth(fighter), DropSnapshotId = snapshot, DropChunkIndex = i, DropChunkCount = chunks,
                Drops = drops.Skip(i * 128).Take(128).Select(d => new WorldDropView { DropId = d.DropId, OwnerCharacterId = Guid.Parse(d.OwnerCharacterId),
                    IsMesos = d.IsMesos, ItemId = d.ItemId, Quantity = d.Quantity, X = d.X, Y = d.Y, OwnerUntil = d.OwnerUntil, ExpiresAt = d.ExpiresAt }).ToArray() }));
        session.CombatReason = "full"; session.CombatOperationId = Guid.Empty;
        session.CombatKnownBaseline=session.WorldBaseline;session.CombatKnownStats=fighter.Stats;session.CombatKnownStatsRevision=fighter.StatsRevision;
        session.CombatKnownMesos=fighter.Mesos;session.CombatKnownInventory=fighter.Inventory!.Revision;
        session.CombatKnownSkills=fighter.Abilities.SkillRevision;session.CombatKnownEffects=fighter.Abilities.EffectRevision;
        session.CombatKnownDrops=drops;session.NextCombatFullTick=_tick+20;
    }
    private GrowthState Growth(CombatFighter fighter) => new() { Level = fighter.Stats.Level, Job = fighter.Stats.Job, Exp = fighter.Stats.Exp,
        ExpToNext = _content.Combat.ExpToNext(fighter.Stats.Level), Mesos = fighter.Mesos, Hp = fighter.Stats.Hp, Mp = fighter.Stats.Mp,
        MaxHp = fighter.Stats.MaxHp, MaxMp = fighter.Stats.MaxMp, Ap = fighter.Stats.Ap, Sp = fighter.Stats.Sp, Strength = fighter.Stats.Strength,
        Dexterity = fighter.Stats.Dexterity, Intelligence = fighter.Stats.Intelligence, Luck = fighter.Stats.Luck, StatsRevision = fighter.StatsRevision };
}
