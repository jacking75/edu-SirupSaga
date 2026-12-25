using Mmo.Core;
using System.Security.Cryptography;
using System.Text;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

namespace SirupSaga.GameNode;

public sealed partial class FrameRuntime
{
    private sealed class AbilitySession
    {
        public Guid OperationId;
        public bool NeedsFull = true;
        public long KnownBaseline, KnownStats = -1, KnownInventory = -1, KnownSkills = -1, KnownEffects = -1;
        public long NextRequest;
        public readonly List<AbilityResult> Replies = [];
        public readonly List<AbilityEvent> Events = [];
    }
    private sealed record AbilityWork(AbilityIntent Intent, RuntimeSession Session, MapInstanceKey Map,
        ActorHandle Source, long Generation, long Epoch, long Baseline, int ProjectileAttack = 0);
    private sealed class LiveAbility(AbilityWork work, AbilityRuntimeEffect effect, AbilityDefinition skill, AbilityLevel level)
    {
        public readonly AbilityWork Work = work;
        public readonly AbilityRuntimeEffect Effect = effect;
        public readonly AbilityDefinition Skill = skill;
        public readonly AbilityLevel Level = level;
        public readonly long ExpiresAt = effect.ExpiresAt;
        public readonly Random Random = new(BitConverter.ToInt32(effect.RandomSeed.ToByteArray()));
        public ActorHandle? Handle;
        public bool Applied, Remove;
        public int PuppetHp;
        public long NextTick;
        public readonly HashSet<ActorHandle> PoisonTargets=[];
        public int X = work.Session.Fighter!.X, Y = work.Session.Fighter!.Y;
    }
    private readonly Dictionary<RuntimeSession, AbilitySession> _abilitySessions = [];
    private sealed class AbilityMapResource : SharedResource { }
    private readonly Dictionary<Guid, AbilityWork> _abilityWorks = [];
    private readonly List<LiveAbility> _liveAbilities = [];
    private readonly Guid _abilitySpawnGeneration=Guid.NewGuid();
    private readonly Dictionary<MapInstanceKey, SharedResource> _abilityMapResources = [];
    private AbilitySession AbilityState(RuntimeSession session)
    {
        if (!_abilitySessions.TryGetValue(session, out var value)) _abilitySessions.Add(session, value = new());
        return value;
    }
    private static AbilityIntent AbilitySemantic(AbilityInputIntent intent) => new(intent.OperationId, (AbilityAction)intent.Action,
        (AbilityStat)intent.Stat, intent.SkillId, intent.Amount, intent.CastSequence, intent.Direction,
        intent.Targets.Select(t => new AbilityTarget(t.Slot, t.Generation)).ToArray(), intent.BuffInstanceId,
        intent.ExpectedStatsRevision, intent.ExpectedInventoryRevision, intent.ExpectedSkillRevision, intent.ExpectedEffectRevision);
    private static bool SameAbility(AbilityIntent first, AbilityIntent second) => (first with { Targets = second.Targets }) == second && first.Targets.SequenceEqual(second.Targets);
    private void AbilityReply(RuntimeSession session, AbilityIntent intent, bool accepted, string code, string status)
    {
        var state = AbilityState(session);
        if (state.Replies.Count >= 8) return;
        state.Replies.Add(new() { OperationId = intent.OperationId, Action = (int)intent.Action, Accepted = accepted, Code = code, Status = status });
        if (status is "Committed" or "Rejected" or "NotFound") { state.OperationId = intent.OperationId; state.NeedsFull = true; session.InventoryNeedsFull = true; }
    }
    // 시전 접수(0). 순서: 소유권 확인 → 접수 거절 → ① 검증 → ② 투사체 계산 → ③ 저장 명령 구성 → ④ 저장 요청.
    // 상태는 여기서 바꾸지 않는다. 비용·효과의 반영은 ④의 완료를 다음 0에서 적용할 때 일어난다.
    private void AcceptAbility(RuntimeSession session, AbilityInputIntent input, int map, long baseline, long generation, long epoch, bool query)
    {
        if(session.TransferFrozen)return;
        if (!CombatFence(session, map, baseline, generation, epoch)) return;
        var intent = AbilitySemantic(input); var fighter = session.Fighter!;
        try { AbilityRules.ValidateIntent(intent); }
        catch (AbilityException error) { AbilityReply(session, intent, false, error.Code, "Rejected"); return; }
        if (_assetOperations.TryGetValue(intent.OperationId, out var pending))
        {
            bool same = _abilityWorks.TryGetValue(intent.OperationId, out var old) && ReferenceEquals(old.Session, session) && SameAbility(old.Intent, intent);
            AbilityReply(session, intent, false, same ? "Pending" : "ability_payload_conflict", same ? "Pending" : "Rejected"); return;
        }
        if (session.AssetOperation is not null || fighter.AbilityContact is not null || fighter.AbilityHitRecovery is not null || fighter.AbilityComboHit is not null || fighter.AbilityDropHit is not null || fighter.DeathId is not null || NpcTransitionPending(session))
        { AbilityReply(session, intent, false, "AssetBusy", query ? "Pending" : "Rejected"); return; }
        if (!query && fighter.Dead) { AbilityReply(session, intent, false, "Dead", "Rejected"); return; }
        var work = new AbilityWork(intent, session, fighter.MapKey, fighter.Handle, generation, epoch, baseline);
        var lookup = new AbilityOperationQuery(intent, Owner(session), Location(fighter.MapKey), baseline, generation);
        if (query)
        {
            _abilityWorks.Add(intent.OperationId, work);
            Reserve(new(intent.OperationId, "ability-query", [Participant(session)], async () => await _repository.QueryAbilityAsync(lookup),
                async () => await _repository.QueryAbilityAsync(lookup)) { Map = fighter.MapKey }); return;
        }
        int projectile = 0; bool soul = false;
        try
        {
            if (intent.Action == AbilityAction.Cast)
            {
                ValidateCast(fighter, intent);
                (projectile, soul) = SelectProjectile(fighter);
                work = work with { ProjectileAttack = projectile == 0 ? 0 : _content.Items.Definition(projectile).Stats.WeaponAttack };
            }
        }
        catch (AbilityException error) { AbilityReply(session, intent, false, error.Code, "Rejected"); return; }
        var weapon = fighter.Inventory!.Items.FirstOrDefault(i => i.Category == 1 && i.Slot == -11)?.InstanceId ?? Guid.Empty;
        var command = new AbilityOperationCommand(intent, Owner(session), Location(fighter.MapKey), baseline, generation,
            new(fighter.Stats.Hp, fighter.Stats.Mp), Guid.NewGuid(), _content.Hash, _content.Abilities.Version, weapon, projectile, soul);
        if (!TryAddSkillTargets(session, intent, ref command, out var partySessions)) return;
        _abilityWorks.Add(intent.OperationId, work);
        ReserveCast(session, fighter.MapKey, command, lookup, partySessions);
    }
    // ① 검증: 0에서 보는 상태만으로 거절할 수 있는 것을 거른다. 상태를 바꾸지 않고 AbilityException을 던진다.
    // 대상·사거리는 클라이언트가 본 revision이 지금과 같을 때만 검사한다. 다르면 저장 단계가 revision 충돌로 거절한다.
    private void ValidateCast(CombatFighter fighter, AbilityIntent intent)
    {
        var skill = _content.Abilities.Definition(intent.SkillId);
        AbilityCombatRules.ValidateWeapon(skill, AbilityCombatRules.Weapon(fighter.Inventory!));
        bool fresh = intent.ExpectedStatsRevision == fighter.StatsRevision && intent.ExpectedInventoryRevision == fighter.Inventory!.Revision &&
            intent.ExpectedSkillRevision == fighter.Abilities.SkillRevision && intent.ExpectedEffectRevision == fighter.Abilities.EffectRevision;
        if (!fresh || skill.Effect is not (AbilityEffect.Melee or AbilityEffect.Ranged or AbilityEffect.Magic or AbilityEffect.Debuff)) return;
        int learned = fighter.Abilities.Skills.FirstOrDefault(s => s.SkillId == skill.SkillId)?.Level ?? 0;
        if (learned == 0 || learned > skill.Levels.Length) throw new AbilityException("ability_not_learned");
        var level = skill.Levels[learned - 1];
        if (intent.Targets.Length == 0) throw new AbilityException("ability_target_required");
        foreach (var target in intent.Targets)
        {
            var mob = _combatMaps[fighter.MapKey].Mobs.Select(p => p.Mob).FirstOrDefault(m => m.Handle == new ActorHandle(target.Slot, target.Generation));
            if (mob is null || mob.Hp == 0 || mob.Retired || mob.MapKey != fighter.MapKey) throw new AbilityException("ability_stale_target");
            if (!DirectRange(fighter, mob, level, intent.Direction)) throw new AbilityException("ability_target_out_of_range");
        }
    }
    // ② 계산: 무기에 맞는 첫 번째 탄과 Soul Arrow 여부를 고른다. 수량 차감은 저장 단계가 한다.
    private static (int Projectile, bool Soul) SelectProjectile(CombatFighter fighter)
    {
        long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var weaponKind = AbilityCombatRules.Weapon(fighter.Inventory!);
        bool soul = weaponKind is AbilityWeapon.Bow or AbilityWeapon.Crossbow && fighter.Abilities.Buffs.Any(b => b.SoulArrow && b.ExpiresAt > now);
        int projectile = fighter.Inventory!.Items.Where(i => i.Category == 2 && i.Quantity > 0 && (i.ExpiresAt == 0 || i.ExpiresAt > now) &&
            (weaponKind == AbilityWeapon.Bow && i.ItemId / 1000 == 2060 || weaponKind == AbilityWeapon.Crossbow && i.ItemId / 1000 == 2061 || weaponKind == AbilityWeapon.Claw && i.ItemId / 10000 == 207))
            .OrderBy(i => i.Slot).FirstOrDefault()?.ItemId ?? 0;
        return (projectile, soul);
    }
    // ③ 명령 구성: 기술별로 더 필요한 대상(문 위치, 터뜨릴 메소, 파티원)을 붙인다. 거절했으면 false다.
    private bool TryAddSkillTargets(RuntimeSession session, AbilityIntent intent, ref AbilityOperationCommand command, out RuntimeSession[] partySessions)
    {
        var fighter = session.Fighter!;
        partySessions = [];
        if(intent.Action==AbilityAction.Cast&&intent.SkillId==2311002)
        {
            try{command=command with{Door=DoorPlacement(fighter)};}
            catch(AbilityException error){AbilityReply(session,intent,false,error.Code,"Rejected");return false;}
        }
        if(intent.Action==AbilityAction.Cast&&intent.SkillId==4211006)
        {
            int learned=fighter.Abilities.Skills.FirstOrDefault(v=>v.SkillId==4211006)?.Level??0;
            var skill=_content.Abilities.Definition(4211006);var level=learned>0&&learned<=skill.Levels.Length?skill.Levels[learned-1]:null;
            long now=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            command=command with{CurrentX=fighter.X,CurrentY=fighter.Y,MesoDrops=level is null?[]:
                _combatMaps[fighter.MapKey].Drops.Values.Where(drop=>drop.IsMesos&&Guid.Parse(drop.OwnerCharacterId)==session.Binding.CharacterId&&drop.ExpiresAt>now&&
                    Math.Abs((long)drop.X-fighter.X)<=level.RangeX&&Math.Abs((long)drop.Y-fighter.Y)<=level.RangeY)
                    .OrderBy(drop=>drop.DropId).Take(20).Select(drop=>drop.DropId).ToArray()};
        }
        partySessions = AbilityPartySessions(session, intent);
        if(partySessions.Length>127){AbilityReply(session,intent,false,"ability_map_target_limit","Rejected");return false;}
        if (partySessions.Length > 0)
        {
            command = command with { PartyTargets = partySessions.Select(target => new AbilityPartyTarget(Owner(target),
                new(target.Fighter!.Stats.Hp,target.Fighter.Stats.Mp),target.Fighter.StatsRevision,target.Fighter.Inventory!.Revision,
                target.Fighter.Abilities.SkillRevision,target.Fighter.Abilities.EffectRevision)).ToArray() };
            if(!AbilityRules.IsMapGmSkill(intent.SkillId))
            {
                var projection=_social[session].Projection!;
                command=command with{Party=new(projection.PartyId,projection.Revision,[session.Binding.CharacterId,..partySessions.Select(target=>target.Binding.CharacterId)])};
            }
        }
        return true;
    }
    // ④ 외부 효과 요청: 시전자와 영향을 받는 파티원의 자산을 예약하고 worker에서 저장한다. 결과가 모호하면 조회로 확정한다.
    private void ReserveCast(RuntimeSession session, MapInstanceKey map, AbilityOperationCommand command, AbilityOperationQuery lookup, RuntimeSession[] partySessions)
    {
        Reserve(new(command.Intent.OperationId, "ability-use", [Participant(session),..partySessions.Select(Participant)], async () => await _repository.ExecuteAbilityAsync(command),
            async () => (await _repository.QueryAbilityAsync(lookup)).Receipt) { Map = map });
    }
    private RuntimeSession[] AbilityPartySessions(RuntimeSession source, AbilityIntent intent)
    {
        bool mapGm=AbilityRules.IsMapGmSkill(intent.SkillId);
        if(intent.Action!=AbilityAction.Cast)return [];
        SocialProjection? projection=null;
        if(!mapGm&&(!AbilityRules.SharesWithParty(intent.SkillId)||!_social.TryGetValue(source,out var social)||social.Projection is not{} found||found.PartyId==Guid.Empty))return [];
        if(!mapGm)projection=_social[source].Projection;
        var fighter=source.Fighter!; var skill=_content.Abilities.Definition(intent.SkillId);
        int learned=fighter.Abilities.Skills.FirstOrDefault(s=>s.SkillId==intent.SkillId)?.Level??0;
        if(learned==0 || learned>skill.Levels.Length)return [];
        var level=skill.Levels[learned-1];
        return _combatSessions.Where(pair=>pair.Key!=fighter && (mapGm||projection!.PartyMembers.Any(member=>member.CharacterId==pair.Value.Binding.CharacterId)) &&
            pair.Key.MapKey==fighter.MapKey && (AbilityRules.IsResurrection(intent.SkillId)?pair.Key.Dead&&pair.Key.DeathId is null:intent.SkillId==5101000?!pair.Key.Dead||pair.Key.DeathId is null:!pair.Key.Dead) && pair.Key.AbilityContact is null && pair.Key.AbilityHitRecovery is null && pair.Key.AbilityComboHit is null && pair.Key.AbilityDropHit is null && pair.Value.AssetOperation is null && !pair.Value.Closing && !pair.Value.LeaseFailed && !pair.Value.TransferFrozen &&
            pair.Value.Lease is not null && !NpcTransitionPending(pair.Value) &&
            (mapGm||Math.Abs((long)pair.Key.X-fighter.X)<=level.RangeX && Math.Abs((long)pair.Key.Y-fighter.Y)<=level.RangeY))
            .Select(pair=>pair.Value).OrderBy(target=>target.Binding.CharacterId).Take(mapGm?128:5).ToArray();
    }
    private void AcceptAbilityRequest(RuntimeSession session, AbilityRequest request)
    {
        if (!CombatFence(session, request.MapId, request.BaselineId, request.SessionGeneration, request.OwnerEpoch)) return;
        var state = AbilityState(session);
        if (Environment.TickCount64 < state.NextRequest) return;
        state.NextRequest = Environment.TickCount64 + 1000; state.NeedsFull = true;
    }
    private void AdminAbility()
    {
        long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        foreach (var session in _sessions.Values)
        {
            if(session.Fighter is{} ailmentFighter)session.Movement?.SetWeakness(AbilityRules.HasAilment(ailmentFighter.Abilities,PlayerAilmentKind.Weakness,now));
            if (session.Closing && session.Fighter?.AbilityContact is null && session.Fighter?.AbilityHitRecovery is null && session.Fighter?.AbilityComboHit is null && session.Fighter?.AbilityDropHit is null || session.TransferFrozen || session.Lease is null || session.LeaseFailed || session.AssetOperation is not null || session.Fighter is not { } fighter || fighter.DeathId is not null) continue;
            var abilities = fighter.Abilities;
            if(fighter.AbilityDropHit is{} drops)
            {
                var command=new AbilityDropHitCommand(drops.OperationId,drops.SourceOperationId,drops.SkillId,Owner(session),Location(fighter.MapKey),
                    _abilitySpawnGeneration,drops.Targets.Select(t=>new SirupSaga.Persistence.AbilityDropHitTarget(t.Target,t.ActualDamage,t.X,t.Y)).ToArray(),
                    drops.PickpocketInstanceId,new(fighter.Stats.Hp,fighter.Stats.Mp),fighter.StatsRevision,fighter.Inventory!.Revision,abilities.SkillRevision,abilities.EffectRevision);
                Reserve(new(drops.OperationId,"ability-drop-hit",[Participant(session)],async()=>await _repository.CommitAbilityDropHitAsync(command),
                    async()=>await _repository.FindAbilityDropHitAsync(command)){Map=fighter.MapKey});continue;
            }
            if(fighter.AbilityHitRecovery is{} hitRecovery)
            {
                var command=new AbilityHitRecoveryCommand(hitRecovery.OperationId,hitRecovery.CastOperationId,Owner(session),Location(fighter.MapKey),
                    hitRecovery.SkillId,hitRecovery.SkillLevel,hitRecovery.Targets,hitRecovery.ActualDamage,new(fighter.Stats.Hp,fighter.Stats.Mp),
                    fighter.StatsRevision,fighter.Inventory!.Revision,abilities.SkillRevision,abilities.EffectRevision,
                    hitRecovery.MpDrained,hitRecovery.MpEaterSkillId,hitRecovery.MpEaterLevel);
                Reserve(new(hitRecovery.OperationId,"ability-hit-recovery",[Participant(session)],async()=>await _repository.CommitAbilityHitRecoveryAsync(command),
                    async()=>await _repository.FindAbilityHitRecoveryAsync(command)){Map=fighter.MapKey});continue;
            }
            if(fighter.AbilityComboHit is{} combo)
            {
                var command=new AbilityComboHitCommand(combo.OperationId,combo.SourceOperationId,combo.SkillId,Owner(session),Location(fighter.MapKey),combo.Targets,
                    combo.ActualDamage,combo.ComboInstanceId,combo.CapturedCount,new(fighter.Stats.Hp,fighter.Stats.Mp),fighter.StatsRevision,fighter.Inventory!.Revision,abilities.SkillRevision,abilities.EffectRevision);
                Reserve(new(combo.OperationId,"ability-combo-hit",[Participant(session)],async()=>await _repository.CommitComboHitAsync(command),
                    async()=>await _repository.FindComboHitAsync(command)){Map=fighter.MapKey});continue;
            }
            if(fighter.AbilityContact is{} contact)
            {
                var command=new AbilityContactCommand(contact.OperationId,Owner(session),Location(fighter.MapKey),contact.Incoming,
                    new(fighter.Stats.Hp,fighter.Stats.Mp),fighter.StatsRevision,fighter.Inventory!.Revision,abilities.SkillRevision,abilities.EffectRevision,contact.Ailments,contact.Magic);
                Reserve(new(contact.OperationId,"ability-contact",[Participant(session)],async()=>await _repository.CommitAbilityContactAsync(command),
                    async()=>await _repository.FindAbilityContactAsync(command)){Map=fighter.MapKey});continue;
            }
            var expired = abilities.Buffs.FirstOrDefault(b => b.ExpiresAt <= now);
            if (expired is not null || abilities.Cooldowns.Any(c => c.ReadyAt <= now)||(abilities.Ailments??[]).Any(ailment=>ailment.ExpiresAt<=now))
            {
                var command = new AbilityExpireCommand(Owner(session), Location(fighter.MapKey), new(fighter.Stats.Hp, fighter.Stats.Mp),
                    fighter.StatsRevision, fighter.Inventory!.Revision, abilities.SkillRevision, abilities.EffectRevision, expired?.InstanceId, expired?.ExpiresAt,
                    abilities.Cooldowns.Where(c => c.ReadyAt <= now).ToArray(),(abilities.Ailments??[]).Where(ailment=>ailment.ExpiresAt<=now).ToArray());
                Guid id = Guid.NewGuid();
                Reserve(new(id, "ability-expire", [Participant(session)], async () => await _repository.ExpireAbilityAsync(command),
                    async () => await _repository.FindAbilityExpiryAsync(command)) { Map = fighter.MapKey }); continue;
            }
            var poison=(abilities.Ailments??[]).FirstOrDefault(ailment=>ailment.Kind==PlayerAilmentKind.Poison&&ailment.NextTickAt<=now&&ailment.ExpiresAt>now);
            if(poison is not null&&!fighter.Dead)
            {
                Guid id=Guid.NewGuid();
                var command=new AbilityPoisonTickCommand(id,Owner(session),Location(fighter.MapKey),new(fighter.Stats.Hp,fighter.Stats.Mp),
                    fighter.StatsRevision,fighter.Inventory!.Revision,abilities.SkillRevision,abilities.EffectRevision,
                    poison.InstanceId,poison.ExpiresAt,poison.NextTickAt,poison.TickSequence);
                Reserve(new(id,"ability-poison-tick",[Participant(session)],async()=>await _repository.CommitPoisonTickAsync(command),
                    async()=>await _repository.FindPoisonTickAsync(command)){Map=fighter.MapKey});continue;
            }
            var recovery = abilities.Buffs.FirstOrDefault(b => (b.RecoveryHp > 0||b.SkillId==1311008) && b.NextRecoveryAt <= now && b.ExpiresAt > now);
            if (recovery is not null && !fighter.Dead)
            {
                Guid id = Guid.NewGuid();
                var command = new AbilityRecoveryCommand(id, Owner(session), Location(fighter.MapKey), session.WorldBaseline, session.Binding.SessionGeneration,
                    recovery.InstanceId, recovery.ExpiresAt, recovery.NextRecoveryAt, new(fighter.Stats.Hp, fighter.Stats.Mp),
                    fighter.StatsRevision, fighter.Inventory!.Revision, abilities.SkillRevision, abilities.EffectRevision);
                Reserve(new(id, "ability-recovery", [Participant(session)], async () => await _repository.RecoveryTickAsync(command),
                    async () => await _repository.FindRecoveryAsync(command)) { Map = fighter.MapKey });
                continue;
            }
            if(!fighter.Dead)
            {
                var state=new AbilityCharacterState(fighter.BaseStats,new(fighter.Stats.Hp,fighter.Stats.Mp),fighter.Inventory!,fighter.Mesos,abilities);
                // CL34 기본 회복 timer는 쉬는 중(idle/climb)이고 마지막 활동 뒤 10초가 지났으며 회복할 HP·MP가 있을 때만 예약한다.
                // 그 밖에는 기한이 지나도 저장하지 않고 기다린다(저장마다 StatsRevision·EffectRevision이 올라 사용자 요청과 겹칠 수 있다).
                string action=session.Movement?.State.Action??"idle";
                bool resting=action is "idle" or "climb" && now-fighter.LastActiveAt>=AbilityRules.PassiveRecoveryPeriodMs &&
                    (fighter.Stats.Hp<fighter.Stats.MaxHp||fighter.Stats.Mp<fighter.Stats.MaxMp);
                var timer=(abilities.RecoveryTimers??[]).FirstOrDefault(timer=>timer.NextRecoveryAt<=now&&(resting||timer.SkillId!=AbilityRules.BaseRecoverySkillId));
                bool initialize=_content.Abilities.NeedsRecoveryTimers(state)||resting&&!AbilityRules.HasBaseRecoveryTimer(state);
                if(initialize || timer is not null)
                {
                    Guid id=Guid.NewGuid();
                    var command=new AbilityPassiveRecoveryCommand(id,Owner(session),Location(fighter.MapKey),state.Vitals,
                        fighter.StatsRevision,fighter.Inventory!.Revision,abilities.SkillRevision,abilities.EffectRevision,
                        action,initialize?Guid.Empty:timer!.InstanceId,
                        initialize?0:timer!.NextRecoveryAt,initialize?0:timer!.TickSequence);
                    Reserve(new(id,"ability-passive-recovery",[Participant(session)],async()=>await _repository.CommitPassiveRecoveryAsync(command),
                        async()=>await _repository.FindPassiveRecoveryAsync(command)){Map=fighter.MapKey});
                }
            }
        }
    }
    private void RejectAbilityOperation(AssetOperation operation, string code)
    {
        if(operation.Kind=="ability-hit-recovery")
            foreach(var participant in operation.Participants)
            {
                var pending=participant.Fighter.AbilityHitRecovery;
                if(pending?.OperationId!=operation.Id)continue;
                CombatSystem.RefundReservedMp(pending.MobReservations??[]);
                participant.Fighter.AbilityHitRecovery=null;
            }
        foreach (var p in operation.Participants.Where(p => Matching(p, operation.Id)))
        {
            if (_abilityWorks.TryGetValue(operation.Id, out var work) && ReferenceEquals(work.Session,p.Session)) AbilityReply(p.Session, work.Intent, false, code, "Rejected");
            AbilityState(p.Session).NeedsFull = true;
            if(operation.Kind=="ability-hit-recovery")p.Fighter.AbilityHitRecovery=null;
            if(operation.Kind=="ability-combo-hit")p.Fighter.AbilityComboHit=null;
            if(operation.Kind=="ability-drop-hit")p.Fighter.AbilityDropHit=null;
            if(operation.Kind=="ability-contact" && p.Fighter.AbilityContact is{} contact)
            {
                // 알려진 거부는 흡수를 취소한다. 피해까지 소실되어 무적이 되는
                // 경로를 만들지 않으며, 모호한 I/O는 기존 receipt 재조회로 복구한다.
                int damage=Math.Min(p.Fighter.Stats.Hp,contact.Incoming);
                p.Fighter.Stats=p.Fighter.Stats with{Hp=p.Fighter.Stats.Hp-damage};
                p.Fighter.Contacts.Add(new(contact.Source,damage,p.Fighter.Stats.Hp,contact.Tick));
                if(p.Fighter.Dead)p.Fighter.DeathId??=Guid.NewGuid();
                p.Fighter.AbilityContact=null;
            }
            if (code == "lease_lost") { p.Session.LeaseFailed = true; p.Session.Closing = true; CloseSocketSession(p.Session); }
        }
    }
    private bool ApplyAbilityReceipt(AssetOperation operation, object receipt)
    {
        if (!operation.Kind.StartsWith("ability-", StringComparison.Ordinal)) return false;
        foreach (var p in operation.Participants.Where(p => Matching(p, operation.Id)))
        {
            var session = p.Session;
            if (receipt is AbilityOperationReceipt applied)
            {
                var work = _abilityWorks[operation.Id];
                bool caster=ReferenceEquals(work.Session,session);
                var character=caster?applied.Character:applied.PartyCharacters?.SingleOrDefault(c=>c.CharacterId==session.Binding.CharacterId)?.Character;
                if(character is null)continue;
                bool updated = ApplyAssetCharacter(session, character.Assets with { Abilities = character.Abilities }, operation.Id, "ability");
                if(!caster){AbilityState(session).NeedsFull=true;continue;}
                AbilityReply(session, work.Intent, applied.Accepted, applied.Code, applied.Accepted ? "Committed" : "Rejected");
                if (updated && applied.Accepted && operation.Kind == "ability-use" && applied.RuntimeEffect is { } effect && SourceCurrent(work) && session.WorldBaseline == work.Baseline)
                {
                    if(effect.Door is{} door)InstallMysticDoor(door);
                    foreach(var consumed in effect.ConsumedDropIds??[])
                    {
                        if(_combatMaps[work.Map].Drops.Remove(consumed,out var exploded))RecordDropEvent(work.Map,exploded,DropEventPhase.Expired);
                        _combatMaps[work.Map].RemovedDrops.Add(consumed);
                    }
                    var skill = _content.Abilities.Definition(effect.SkillId); var level = skill.Levels[effect.SkillLevel - 1];
                    if (effect.ExpiresAt == 0 || effect.ExpiresAt > DateTimeOffset.UtcNow.ToUnixTimeMilliseconds())
                    {
                        // player.go addSummon은 주인당 공격 소환 하나를 교체한다.
                        // web 재시전도 이전 주인의 같은 DOT를 중복 유지하지 않는다.
                        foreach(var previous in _liveAbilities.Where(previous=>ReferenceEquals(previous.Work.Session,session)&&
                            (skill.Effect==AbilityEffect.Summon&&previous.Skill.Effect==AbilityEffect.Summon&&
                                IsPuppet(skill.SkillId)==IsPuppet(previous.Skill.SkillId) ||
                            skill.SkillId==4111003&&previous.Skill.SkillId==4111003 ||
                            skill.SkillId==2101005&&previous.Skill.SkillId==2101005&&previous.Effect.Targets.Intersect(effect.Targets).Any()))) previous.Remove=true;
                        _liveAbilities.Add(new(work, effect, skill, level));
                    }
                }
            }
            else if (receipt is AbilityQueryResult query)
            {
                ApplyAssetCharacter(session, query.Character.Assets with { Abilities = query.Character.Abilities }, operation.Id, "ability-query");
                AbilityReply(session, _abilityWorks[operation.Id].Intent, query.Receipt?.Accepted ?? false, query.Receipt?.Code ?? query.Status, query.Status);
            }
            else if (receipt is AbilityRecoveryReceipt recovery)
                ApplyAssetCharacter(session, recovery.Character.Assets with { Abilities = recovery.Character.Abilities }, operation.Id, "recovery");
            else if(receipt is AbilityPassiveRecoveryReceipt passive)
            {
                // 기본 회복은 revision을 올리지 않으므로 timer와 HP·MP를 직접 반영한다. 저장 중에는 접촉·공격이 막혀(AssetPending) 메모리 HP가 그대로다.
                var fighter=session.Fighter!;var stats=passive.Character.Assets.EffectiveStats;
                if(!ApplyAssetCharacter(session,passive.Character.Assets with{Abilities=passive.Character.Abilities},operation.Id,"passive-recovery")&&
                    passive.Character.Abilities is{} recovered&&recovered.SkillRevision==fighter.Abilities.SkillRevision&&recovered.EffectRevision==fighter.Abilities.EffectRevision)
                {
                    fighter.Abilities=recovered;
                    fighter.Stats=fighter.Stats with{Hp=Math.Min(fighter.Stats.MaxHp,stats.Hp),Mp=Math.Min(fighter.Stats.MaxMp,stats.Mp)};
                    session.CombatOperationId=operation.Id;session.CombatReason="passive-recovery";
                }
            }
            else if(receipt is AbilityPoisonTickReceipt poison)
                ApplyAssetCharacter(session,poison.Character.Assets with{Abilities=poison.Character.Abilities},operation.Id,"poison-tick");
            else if(receipt is AbilityHitRecoveryReceipt hitRecovery)
            {
                ApplyAssetCharacter(session,hitRecovery.Character.Assets with{Abilities=hitRecovery.Character.Abilities},operation.Id,"hit-recovery");
                p.Fighter.AbilityHitRecovery=null;
            }
            else if(receipt is AbilityContactReceipt contact)
            {
                var pending=p.Fighter.AbilityContact;
                bool contactApplied=ApplyAssetCharacter(session,contact.Character.Assets with{Abilities=contact.Character.Abilities},operation.Id,"ability-contact");
                if(contactApplied && pending is not null)
                {
                    p.Fighter.Contacts.Add(new(pending.Source,contact.Guard.HpDamage,p.Fighter.Stats.Hp,pending.Tick));
                    if(contact.Guard.ReflectedDamage>0)p.Fighter.AbilityReflection=new(operation.Id,pending.Source,contact.Guard.ReflectedDamage);
                    if(p.Fighter.Dead)p.Fighter.DeathId??=Guid.NewGuid();
                }
                p.Fighter.AbilityContact=null;
            }
            else if(receipt is AbilityComboHitReceipt combo)
            {
                ApplyAssetCharacter(session,combo.Character.Assets with{Abilities=combo.Character.Abilities},operation.Id,"ability-combo-hit");
                p.Fighter.AbilityComboHit=null;
            }
            else if(receipt is AbilityDropHitReceipt drops)
            {
                ApplyAssetCharacter(session,drops.Character.Assets with{Abilities=drops.Character.Abilities},operation.Id,"ability-drop-hit");
                foreach(var drop in drops.Drops)
                    if(!_combatMaps[operation.Map].RemovedDrops.Contains(drop.DropId)&&_combatMaps[operation.Map].Drops.TryAdd(drop.DropId,drop))
                        RecordDropEvent(operation.Map,drop,DropEventPhase.Spawn);
                p.Fighter.AbilityDropHit=null;
            }
            else if (receipt is AbilityCharacterSnapshot expiry)
                ApplyAssetCharacter(session, expiry.Assets with { Abilities = expiry.Abilities }, operation.Id, "ability-expire");
            else throw new InvalidOperationException("능력 자산 완료 계약이 잘못되었다.");
            AbilityState(session).NeedsFull = true;
        }
        return true;
    }
    private bool SourceCurrent(AbilityWork work) => _sessions.TryGetValue(work.Session.Binding.SessionId, out var current) && ReferenceEquals(current, work.Session) &&
        !current.Closing && !current.TransferFrozen && !current.LeaseFailed && current.Lease?.OwnerEpoch == work.Epoch && current.Binding.SessionGeneration == work.Generation &&
        current.Fighter is { Dead: false } fighter && fighter.MapKey == work.Map && fighter.Handle == work.Source;
    private void RunMapAbilities()
    {
        foreach (var group in _liveAbilities.Where(e => e.Skill.Scope == AbilityScope.Map).GroupBy(e => e.Work.Map))
        {
            if (!_abilityMapResources.TryGetValue(group.Key, out var resource)) _abilityMapResources.Add(group.Key, resource = new AbilityMapResource());
            var effects = group.ToArray();
            ExclusiveTask.Run(_ =>
            {
                var mobs=_combatMaps[group.Key].Mobs.Select(p=>p.Mob).ToArray();
                foreach(var mob in mobs){mob.Puppet=null;mob.PuppetContacts.Clear();}
                foreach (var effect in effects) StepAbility(effect,mobs);
            }, null, _latch, resource);
        }
    }
    private void StepNearbyAbilities(int section)
    {
        if (section >= _combatSections.Length) return;
        foreach (var effect in _liveAbilities.Where(e => e.Skill.Scope == AbilityScope.Nearby && e.Work.Session.Section == section))
            StepAbility(effect, _combatSections[section].NeighborMobs);
    }
    private void StepAbility(LiveAbility effect, IReadOnlyCollection<CombatMob> mobs)
    {
        if (effect.Remove || !SourceCurrent(effect.Work)) { effect.Remove = true; return; }
        long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        bool web = effect.Skill.SkillId == 4111003;
        bool poison=effect.Skill.SkillId==2101005;
        bool puppet=IsPuppet(effect.Skill.SkillId);
        bool persistent = effect.Skill.Effect is AbilityEffect.Summon or AbilityEffect.Mist || web || poison;
        if ((persistent||effect.Skill.SkillId>=5001000) && now >= effect.ExpiresAt) { effect.Remove = true; return; }
        if (effect.Applied && (!persistent || !puppet&&_tick < effect.NextTick)) return;
        var fighter = effect.Work.Session.Fighter!;
        if(puppet)
        {
            if(!effect.Applied)
            {
                effect.PuppetHp=100+20*effect.Effect.SkillLevel;
                var world=mobs.FirstOrDefault()?.World;
                effect.X=world is null?fighter.X:(int)Math.Clamp((long)fighter.X+effect.Work.Intent.Direction*200,
                    world.Bounds.X+world.HalfWidth,world.Bounds.X+world.Bounds.Width-world.HalfWidth);
                effect.Y=fighter.Y;effect.Applied=true;
            }
            if(effect.PuppetHp<=0){effect.Remove=true;return;}
            foreach(var mob in mobs.Where(m=>!m.Retired&&m.Hp>0&&!m.Rule.IsBoss&&Math.Abs((long)m.X-effect.X)<=effect.Level.RangeX&&Math.Abs((long)m.Y-effect.Y)<=effect.Level.RangeY))
                mob.Puppet=new(effect.Effect.InstanceId,effect.X,effect.Y,effect.ExpiresAt);
            return;
        }
        bool firstApplication = !effect.Applied;
        var targets = mobs.Where(m => m.MapKey == effect.Work.Map && m.Hp > 0 && !m.Retired &&
            (poison&&effect.Applied?effect.PoisonTargets.Contains(m.Handle):
            Math.Abs((long)m.X - (persistent ? effect.X : fighter.X)) <= effect.Level.RangeX &&
            Math.Abs((long)m.Y - (persistent ? effect.Y : fighter.Y)) <= effect.Level.RangeY &&
            (persistent || DirectRange(fighter, m, effect.Level, effect.Work.Intent.Direction)) &&
            (persistent && !web&&!poison || effect.Effect.Targets.Any(t => m.Handle == new ActorHandle(t.Slot, t.Generation)))))
            .OrderBy(m => m.Handle.Slot).Take(effect.Level.MaximumTargets).ToArray();
        if (effect.Skill.Effect == AbilityEffect.Teleport)
        {
            effect.Work.Session.Movement!.Teleport(effect.Work.Intent.Direction, effect.Level.RangeX);
        }
        else if(poison&&effect.Applied)
        {
            foreach(var target in targets)
            {
                if(target.Hp<=1){effect.PoisonTargets.Remove(target.Handle);continue;}
                int damage=Math.Min(Math.Max(1,target.Rule.MaxHp/Math.Max(1,70-effect.Effect.SkillLevel)),Math.Max(0,target.Hp-1));
                int applied=CombatSystem.ApplyAbilityDamage(fighter,target,damage,effect.Effect.OperationId,_tick);
                fighter.Attacks.Add(new(effect.Effect.OperationId,target.Handle,true,"PoisonBreath",applied,target.Hp,_tick,1,effect.Work.Intent.Direction));
            }
        }
        else if (effect.Skill.Effect == AbilityEffect.Debuff)
        {
            foreach (var target in targets)
            {
                if (!effect.Applied) InstallMobDebuff(effect, target, now);
                if (web)
                {
                    int damage = Math.Min(Math.Max(1, target.Rule.MaxHp / Math.Max(1, 70 - effect.Effect.SkillLevel)), Math.Max(0, target.Hp - 1));
                    int applied = CombatSystem.ApplyAbilityDamage(fighter, target, damage, effect.Effect.OperationId, _tick);
                    fighter.Attacks.Add(new(effect.Effect.OperationId, target.Handle, true, "Web", applied, target.Hp, _tick, 1, effect.Work.Intent.Direction));
                }
            }
        }
        else if (effect.Skill.Effect == AbilityEffect.Mist)
        {
            // monster.go applyBuff/update: poison is nonlethal and credits its owner.
            foreach (var target in targets)
            {
                int damage = Math.Min(Math.Max(1, Math.Max(target.Rule.MaxHp / Math.Max(1, 70 - effect.Effect.SkillLevel), effect.Level.MagicAttack)), Math.Max(0, target.Hp - 1));
                int applied = CombatSystem.ApplyAbilityDamage(fighter, target, damage, effect.Effect.OperationId, _tick);
                fighter.Attacks.Add(new(effect.Effect.OperationId, target.Handle, true, "Poison", applied, target.Hp, _tick, 1, effect.Work.Intent.Direction));
            }
        }
        else if (effect.Skill.Effect is AbilityEffect.Melee or AbilityEffect.Ranged or AbilityEffect.Magic or AbilityEffect.Summon)
        {
            int drainDamage=0,mpDrained=0,assaultDistance=0,comboDamage=0;var drainTargets=new List<AbilityTarget>();var comboTargets=new List<AbilityTarget>();var mpReservations=new List<MobMpReservation>();
            var dropTargets=new Dictionary<AbilityTarget,AbilityDropHitTarget>();
            var mpEater=effect.Skill.Effect==AbilityEffect.Magic?_content.Abilities.LearnedMpEater(
                new(fighter.BaseStats,new(fighter.Stats.Hp,fighter.Stats.Mp),fighter.Inventory!,fighter.Mesos,fighter.Abilities)):null;
            var spec = new AbilityDamageSpec(fighter.Stats, fighter.EquipmentBonuses, AbilityCombatRules.Weapon(fighter.Inventory!), effect.Skill, effect.Level, effect.Work.ProjectileAttack, fighter.Abilities,now,effect.Effect.CapturedChargeId,effect.Effect.CapturedChargeLevel,effect.Effect.CapturedComboCount,effect.Effect.CapturedMesos);
            for (int i = 0; i < targets.Length; ++i)
                for (int hit = 0; hit < effect.Level.AttackCount && targets[i].Hp > 0; ++hit)
                {
                    targets[i].ExpireDebuffs(now);
                    var rule = targets[i].EffectiveRule with { PhysicalDefense = targets[i].EffectiveRule.PhysicalDefense * (100 - targets[i].DefenseReduction) / 100 };
                    int magicDefense=targets[i].EffectiveRule.MagicDefense*(100-targets[i].MagicDefenseReduction)/100;
                    int damage = AbilityCombatRules.Damage(spec, rule, magicDefense, i, effect.Random.Next);
                    if(effect.Skill.Effect==AbilityEffect.Ranged)
                        damage=AbilityCombatRules.MortalBlowDamage(damage,targets[i].Hp,rule,fighter.Stats.Job,spec.Weapon,fighter.Abilities,effect.Random.Next);
                    int applied = CombatSystem.ApplyAbilityDamage(fighter, targets[i], damage, effect.Effect.OperationId, _tick);
                    if(applied>0&&effect.Skill.Effect is AbilityEffect.Melee or AbilityEffect.Ranged)
                    {
                        var key=new AbilityTarget(targets[i].Handle.Slot,targets[i].Handle.Generation);
                        int sum=(int)Math.Min(int.MaxValue,(long)applied+(dropTargets.GetValueOrDefault(key)?.ActualDamage??0));
                        dropTargets[key]=new(key,sum,targets[i].X,targets[i].Y);
                    }
                    if(applied>0&&effect.Skill.Effect==AbilityEffect.Melee&&!AbilityRules.IsComboFinisher(effect.Skill.SkillId))
                    {
                        comboDamage=(int)Math.Min(int.MaxValue,(long)comboDamage+applied);var handle=new AbilityTarget(targets[i].Handle.Slot,targets[i].Handle.Generation);
                        if(!comboTargets.Contains(handle))comboTargets.Add(handle);
                    }
                    if(applied>0&&poison)effect.PoisonTargets.Add(targets[i].Handle);
                    if(applied>0&&effect.Skill.SkillId==4211002)assaultDistance=(int)Math.Min(effect.Level.RangeX,Math.Abs((long)targets[i].X-fighter.X)+40);
                    if(applied>0&&effect.Skill.Effect==AbilityEffect.Melee&&effect.Skill.SkillId!=1211002)
                        CombatSystem.ApplyChargeFreeze(targets[i],AbilityElementRules.Charge(fighter.Abilities,spec.Weapon,now),now);
                    if((effect.Skill.SkillId==4101005||mpEater is not null)&&applied>0)
                    {
                        drainDamage=(int)Math.Min(int.MaxValue,(long)drainDamage+applied);
                        var handle=new AbilityTarget(targets[i].Handle.Slot,targets[i].Handle.Generation);
                        if(!drainTargets.Contains(handle))drainTargets.Add(handle);
                        if(mpEater is not null)
                        {
                            int amount=AbilityRules.MpEaterAmount(targets[i].Rule.MaxMp,targets[i].Mp,mpEater.Level);
                            amount=Math.Min(amount,int.MaxValue-mpDrained);
                            if(amount>0){targets[i].Mp-=amount;mpDrained+=amount;mpReservations.Add(new(targets[i],targets[i].Handle,amount));}
                        }
                    }
                    if(applied>0&&effect.Skill.SkillId is 3101003 or 3201003&&effect.Random.Next(100)<effect.Level.Probability)
                        CombatSystem.Knockback(targets[i],effect.Work.Intent.Direction,Math.Clamp(effect.Level.X==0?50+effect.Effect.SkillLevel:effect.Level.X,1,1000));
                    if (applied > 0 && effect.Skill.SkillId is 2201004 or 2211002 or 1111008 or 1311006 or 3101005 or 3111005 or 3211005 or 3211003 or 1211002 or 4211002 or 1111003 or 1111004 or 1111005 or 1111006 && effect.Random.Next(100) < effect.Level.Probability)
                        InstallMobDebuff(effect, targets[i], now);
                    fighter.Attacks.Add(new(effect.Effect.OperationId, targets[i].Handle, true, "Ability", applied, targets[i].Hp, _tick, effect.Skill.Effect == AbilityEffect.Melee ? 0 : 1, effect.Work.Intent.Direction));
                    // 소환은 주인의 쉐도우 파트너로 복제하지 않는다. 확정된 원타격의
                    // 피해 비율만 사용하며 추가 타격마다 별도 RNG를 굴리지 않는다.
                    if (effect.Skill.Effect == AbilityEffect.Ranged && targets[i].Hp > 0)
                    {
                        var shadow = fighter.Abilities.Buffs.Where(b => b.ExpiresAt > now && b.ShadowExtraHits > 0)
                            .OrderByDescending(b => b.ShadowDamagePercent).FirstOrDefault();
                        if (shadow is not null)
                            for (int extra = 0; extra < Math.Min(2, shadow.ShadowExtraHits) && targets[i].Hp > 0; ++extra)
                            {
                                int copied = (int)Math.Min(int.MaxValue, (long)damage * shadow.ShadowDamagePercent / 100);
                                int actual = CombatSystem.ApplyAbilityDamage(fighter, targets[i], copied, effect.Effect.OperationId, _tick);
                                fighter.Attacks.Add(new(effect.Effect.OperationId, targets[i].Handle, true, "ShadowPartner", actual, targets[i].Hp, _tick, 1, effect.Work.Intent.Direction));
                            }
                    }
                }
            if(assaultDistance>0)effect.Work.Session.Movement!.Teleport(effect.Work.Intent.Direction,assaultDistance);
            if(comboDamage>0)CombatSystem.QueueCombo(fighter,effect.Effect.OperationId,effect.Skill.SkillId,comboTargets.ToArray(),comboDamage,now);
            if(dropTargets.Count>0)CombatSystem.QueueAbilityDrop(fighter,effect.Effect.OperationId,effect.Skill.SkillId,dropTargets.Values.ToArray(),now);
            if(drainDamage>0&&(effect.Skill.SkillId==4101005||mpDrained>0))
            {
                Guid id=new(SHA256.HashData(Encoding.UTF8.GetBytes(effect.Effect.OperationId.ToString("N")+":hit-recovery"))[..16]);
                fighter.AbilityHitRecovery=new(id,effect.Effect.OperationId,effect.Skill.SkillId,effect.Effect.SkillLevel,drainTargets.ToArray(),drainDamage,
                    mpDrained,mpEater?.SkillId??0,mpEater?.Level??0,mpReservations.ToArray());
                fighter.AssetPending=true;
            }
        }
        effect.Applied = true; effect.NextTick = _tick + 20;
        // 표현 효과는 이번 tick에 이 operation이 남긴 피해 줄을 대상별로 묶는다. 지속 효과는 피해가 있을 때만 다시 방송한다.
        var lines = fighter.Attacks.Where(a => a.AttackId == effect.Effect.OperationId && a.Tick == _tick && a.Target.Slot != 0).ToArray();
        if (firstApplication || lines.Length > 0)
            fighter.Effects.Add(new(effect.Effect.OperationId, fighter.Handle, ActorEffectKinds.Skill, effect.Skill.Effect == AbilityEffect.Melee ? 0 : 1,
                effect.Work.Intent.Direction is -1 or 1 ? effect.Work.Intent.Direction : 0, effect.Skill.SkillId, effect.Effect.SkillLevel,
                lines.GroupBy(l => l.Target).Select(g => new ActorEffectHit(g.Key, g.Select(l => l.Damage).ToArray(), 0, false)).ToArray(), _tick));
        var state = AbilityState(effect.Work.Session);
        if (state.Events.Count < 32) state.Events.Add(new() { OperationId = effect.Effect.OperationId, CastSequence = effect.Effect.CastSequence,
            SkillId = effect.Skill.SkillId, SkillLevel = effect.Effect.SkillLevel, Effect = (int)effect.Skill.Effect, Direction = effect.Work.Intent.Direction,
            EffectInstanceId = effect.Effect.InstanceId, SourceSlot = fighter.Handle.Slot, SourceGeneration = fighter.Handle.Generation,
            Targets = targets.Select(m => new AbilityTargetView { Slot = m.Handle.Slot, Generation = m.Handle.Generation }).ToArray() });
        if (!persistent) effect.Remove = true;
    }
    private static void InstallMobDebuff(LiveAbility effect, CombatMob target, long now)
    {
        if(effect.Skill.SkillId==2311005&&target.Rule.IsBoss)return;
        // 몬스터 handle/generation은 시전 확정 뒤 다시 검사한다. 동일 skill 재시전은
        // 새 instance/expiry로 교체되므로 과거 만료가 새 상태를 제거하지 않는다.
        int amount = Math.Clamp(effect.Level.X == 0 ? 20 + effect.Effect.SkillLevel : effect.Level.X, 0, 90);
        long expires = checked(now + Math.Max(1000, effect.Level.DurationMs));
        var status = new CombatMob.Debuff(effect.Effect.InstanceId, expires);
        status = effect.Skill.SkillId switch
        {
            1201006 => status with { DefenseReduction = amount, MagicDefenseReduction = amount },
            4001002 => status with { AttackReduction = amount, DefenseReduction = amount },
            1111007 => status with { DefenseReduction = amount },
            1211009 => status with { MagicDefenseReduction = amount },
            1311007 => status with { AttackReduction = amount },
            2101003 or 2201003 => status with { SlowPercent = amount },
            2111004 or 2211004 => status with { Sealed = true },
            2311005 => status with{Doom=true},
            1111003 or 1111004 => status with{BlindPercent=100},
            1111005 or 1111006 => status with{Immobilized=true},
            4111003 or 2201004 or 2211002 or 1111008 or 1311006 or 3101005 or 3111005 or 3211005 or 3211003 or 1211002 or 4211002 => status with { Immobilized = true },
            _ => throw new InvalidOperationException("지원하지 않는 몬스터 상태 효과다.")
        };
        target.Debuffs[effect.Skill.SkillId] = status;
    }
    private void PublishAbilities()
    {
        foreach (var effect in _liveAbilities)
        {
            if(IsPuppet(effect.Skill.SkillId))
            {
                long incoming=_combatMaps[effect.Work.Map].Mobs.SelectMany(p=>p.Mob.PuppetContacts).Where(hit=>hit.InstanceId==effect.Effect.InstanceId).Sum(hit=>(long)hit.Damage);
                effect.PuppetHp=(int)Math.Max(0,effect.PuppetHp-incoming);
                if(effect.Applied&&effect.PuppetHp==0)effect.Remove=true;
            }
            if (!SourceCurrent(effect.Work) || effect.ExpiresAt > 0 && DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() >= effect.ExpiresAt) effect.Remove = true;
            if (effect.Remove) { if (effect.Handle is { } handle) _world.RetireActor(effect.Work.Map, handle); continue; }
            if (effect.Applied && effect.Handle is null && effect.Skill.Effect is AbilityEffect.Summon or AbilityEffect.Mist)
                effect.Handle = _world.SpawnActor(effect.Work.Map, new("ability-" + effect.Effect.InstanceId.ToString("N"),
                    effect.Skill.Effect == AbilityEffect.Summon ? "ability:summon" : "ability:mist", effect.X, effect.Y, 0),
                    effect.Skill.Effect == AbilityEffect.Summon ? 4 : 5, effect.Skill.Name, 0, 0, "ability");
            if(IsPuppet(effect.Skill.SkillId)&&effect.Handle is{} puppetHandle)
                _world.UpdateActor(effect.Work.Map,puppetHandle,new(effect.X,effect.Y,effect.PuppetHp,100+20*effect.Effect.SkillLevel,"idle",[]));
        }
        _liveAbilities.RemoveAll(e => e.Remove);
    }
    private static bool IsPuppet(int skill)=>skill is 3111002 or 3211002;
    private void ForgetAbility(RuntimeSession session){_abilitySessions.Remove(session);ForgetDoors(session);ForgetCashPets(session);}
    private static bool DirectRange(CombatFighter source, CombatMob target, AbilityLevel level, int direction) =>
        direction is -1 or 1 && Math.Abs((long)target.X - source.X) <= level.RangeX && Math.Abs((long)target.Y - source.Y) <= level.RangeY &&
        ((long)target.X - source.X) * direction >= 0;
    private void CollectAbilityOutputs(RuntimeSession session)
    {
        if (session.Closing || session.Lease is null || session.Projection is not { } projection || session.Fighter is not { } fighter) return;
        var state = AbilityState(session); var key = projection.Key; var snapshot = fighter.Abilities;
        foreach (var reply in state.Replies)
        {
            reply.WorldId = key.WorldId; reply.ChannelId = key.ChannelId; reply.MapId = key.MapId; reply.InstanceId = key.InstanceId;
            reply.BaselineId = session.WorldBaseline; reply.OwnerEpoch = session.Lease.OwnerEpoch; reply.SessionGeneration = session.Binding.SessionGeneration;
            reply.ServerTick = _tick; reply.CharacterId = session.Binding.CharacterId; reply.ContentHash = _content.Hash;
            reply.StatsRevision = fighter.StatsRevision; reply.InventoryRevision = fighter.Inventory!.Revision; reply.SkillRevision = snapshot.SkillRevision; reply.EffectRevision = snapshot.EffectRevision;
            session.Results.Add((PacketId.AbilityResult, 0, reply));
        }
        state.Replies.Clear();
        foreach (var effect in state.Events)
        {
            effect.WorldId = key.WorldId; effect.ChannelId = key.ChannelId; effect.MapId = key.MapId; effect.InstanceId = key.InstanceId;
            effect.BaselineId = session.WorldBaseline; effect.OwnerEpoch = session.Lease.OwnerEpoch; effect.SessionGeneration = session.Binding.SessionGeneration;
            effect.ServerTick = _tick; effect.ContentHash = _content.Hash; session.Results.Add((PacketId.AbilityEvent, 0, effect));
        }
        state.Events.Clear();
        bool changed = state.NeedsFull || state.KnownBaseline != session.WorldBaseline || state.KnownStats != fighter.StatsRevision ||
            state.KnownInventory != fighter.Inventory!.Revision || state.KnownSkills != snapshot.SkillRevision || state.KnownEffects != snapshot.EffectRevision;
        if (!changed) return;
        int chunks = Math.Max(1, Math.Max((snapshot.Skills.Length + 31) / 32, Math.Max((snapshot.Cooldowns.Length + 31) / 32, (snapshot.Buffs.Length + 15) / 16)));
        Guid id = Guid.NewGuid();
        long serverNow = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        for (int i = 0; i < chunks; ++i)
            session.Results.Add((PacketId.AbilityFull, 0, new AbilityFull { OperationId = state.OperationId, WorldId = key.WorldId, ChannelId = key.ChannelId, MapId = key.MapId,
                InstanceId = key.InstanceId, BaselineId = session.WorldBaseline, OwnerEpoch = session.Lease.OwnerEpoch, SessionGeneration = session.Binding.SessionGeneration,
                ServerTick = _tick, ServerNow = serverNow, CharacterId = session.Binding.CharacterId, ContentHash = _content.Hash, RulesVersion = _content.Abilities.Version,
                SnapshotId = id, ChunkIndex = i, ChunkCount = chunks, TotalSkills = snapshot.Skills.Length, TotalCooldowns = snapshot.Cooldowns.Length, TotalBuffs = snapshot.Buffs.Length,
                StatsRevision = fighter.StatsRevision, InventoryRevision = fighter.Inventory!.Revision, SkillRevision = snapshot.SkillRevision, EffectRevision = snapshot.EffectRevision,
                LastCastSequence = snapshot.LastCastSequence, BaseStats = BaseAbilityView(fighter.BaseStats), EffectiveStats = Growth(fighter),
                Skills = snapshot.Skills.Skip(i * 32).Take(32).Select(s => new LearnedAbilityView { SkillId = s.SkillId, Level = s.Level }).ToArray(),
                Cooldowns = snapshot.Cooldowns.Skip(i * 32).Take(32).Select(c => new AbilityCooldownView { SkillId = c.SkillId, ReadyAt = c.ReadyAt, OperationId = c.OperationId }).ToArray(),
                Buffs = snapshot.Buffs.Skip(i * 16).Take(16).Select(BuffView).ToArray(),
                Ailments=(snapshot.Ailments??[]).Select(ailment=>new AbilityAilmentView{InstanceId=ailment.InstanceId,MobSkillId=ailment.MobSkillId,
                    Level=ailment.Level,Kind=(int)ailment.Kind,Amount=ailment.Amount,StartedAt=ailment.StartedAt,ExpiresAt=ailment.ExpiresAt,OperationId=ailment.OperationId}).ToArray() }));
        state.KnownBaseline = session.WorldBaseline; state.KnownStats = fighter.StatsRevision; state.KnownInventory = fighter.Inventory!.Revision;
        state.KnownSkills = snapshot.SkillRevision; state.KnownEffects = snapshot.EffectRevision; state.NeedsFull = false; state.OperationId = Guid.Empty;
    }
    private static AbilityBaseStatsView BaseAbilityView(CharacterBaseStats s) => new() { Level = s.Level, Job = s.Job, Exp = s.Exp, MaxHp = s.MaxHp, MaxMp = s.MaxMp,
        Ap = s.Ap, Sp = s.Sp, Strength = s.Strength, Dexterity = s.Dexterity, Intelligence = s.Intelligence, Luck = s.Luck };
    private static AbilityBuffView BuffView(AbilityBuff b) => new() { InstanceId = b.InstanceId, SourceCharacterId = Guid.Parse(b.SourceCharacterId), SkillId = b.SkillId, Level = b.Level,
        StackGroup = b.StackGroup, StartedAt = b.StartedAt, ExpiresAt = b.ExpiresAt, OperationId = b.OperationId, RulesVersion = b.RulesVersion, Bonuses = AbilityBonus(b.Bonuses),
        MaxHpPercent = b.MaxHpPercent, MaxMpPercent = b.MaxMpPercent, MagicGuardPercent = b.MagicGuardPercent, InvinciblePercent = b.InvinciblePercent,
        PowerGuardPercent = b.PowerGuardPercent, DarkSight = b.DarkSight, SoulArrow = b.SoulArrow, Booster = b.Booster, MesoGuardPercent = b.MesoGuardPercent,
        MesosPerAbsorbedHp = b.MesosPerAbsorbedHp, HolySymbolPercent = b.HolySymbolPercent, RecoveryHp = b.RecoveryHp, RecoveryPeriodMs = b.RecoveryPeriodMs,
        NextRecoveryAt = b.NextRecoveryAt, LastRecoveryTick = b.LastRecoveryTick, ShadowDamagePercent = b.ShadowDamagePercent, ShadowExtraHits = b.ShadowExtraHits,ComboCount=b.ComboCount };
    private static AbilityBonusView AbilityBonus(ItemStats v) => new() { Strength=v.Strength,Dexterity=v.Dexterity,Intelligence=v.Intelligence,Luck=v.Luck,
        MaxHp=v.MaxHp,MaxMp=v.MaxMp,WeaponAttack=v.WeaponAttack,MagicAttack=v.MagicAttack,PhysicalDefense=v.PhysicalDefense,MagicDefense=v.MagicDefense,
        Accuracy=v.Accuracy,Avoidability=v.Avoidability,Hands=v.Hands,Speed=v.Speed,Jump=v.Jump };
}
