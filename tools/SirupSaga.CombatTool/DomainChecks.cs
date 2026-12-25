using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Physics;

internal static class DomainChecks
{
    private static void CheckSyrupHuntingBoundary(ContentCatalog content, CombatRules rules, CombatStats stats)
    {
        var field = content.Preview().Maps.Single(map => map.MapId == SyrupCourse.MapId);
        var world = PhysicsWorld.FromMap(field);
        var key = new MapInstanceKey(1, 1, field.MapId, Guid.Empty);
        var practice = new CombatFighter(new(1, 1), stats, 7) { MapKey = key, X = -205, Y = 225 };
        var mobs = field.Spawns.Where(spawn => spawn.ContentId.StartsWith("mob:", StringComparison.Ordinal))
            .Select((spawn, index) => new CombatMob(new(index + 2, 1), rules.Mob(int.Parse(spawn.ContentId.AsSpan(4))),
                SyrupCourse.MobWorld(field.MapId, spawn.X, world), spawn.X, spawn.Y, (ulong)index + 1) { MapKey = key }).ToArray();
        for (long tick = 1; tick <= 120; ++tick)
            foreach (var mob in mobs) CombatSystem.StepMob(mob, [practice], tick);

        if (practice.Stats.Hp != stats.Hp || mobs.Any(mob => mob.Y >= 100 && mob.X < SyrupCourse.HuntingStartX))
            throw new InvalidDataException("시럽 연습길에 지상·중간 몹이 접근하여 피해를 줄 수 있다.");
        var hunter = new CombatFighter(new(20, 1), stats, 8) { MapKey = key, X = SyrupCourse.HuntingStartX, Y = 270 };
        foreach (var mob in mobs) CombatSystem.StepMob(mob, [hunter], 121);
        if (hunter.Stats.Hp >= stats.Hp)
            throw new InvalidDataException("동쪽 사냥터에서 정상 접촉 피해가 사라졌다.");
        var nearest = mobs.First(mob => mob.SpawnX == -90 && mob.SpawnY == 270);
        CombatSystem.Knockback(nearest, -1, 1000);
        if (nearest.X != SyrupCourse.HuntingStartX)
            throw new InvalidDataException("넉백된 몹이 연습길 쪽 순찰 경계를 넘었다.");
        var village = content.Preview().Maps.Single(map => map.MapId == SyrupCourse.VillageId);
        var snail = village.Spawns.Single(spawn => spawn.ContentId.StartsWith("mob:", StringComparison.Ordinal));
        var villageKey = key with { MapId = village.MapId };
        var villageMob = new CombatMob(new(2, 1), rules.Mob(100100),
            SyrupCourse.MobWorld(village.MapId, snail.X, PhysicsWorld.FromMap(village)), snail.X, snail.Y, 9) { MapKey = villageKey };
        var startingPlayer = new CombatFighter(new(1, 1), stats with { Hp = 1 }, 10) { MapKey = villageKey, X = 0, Y = 300 };
        for (long tick = 1; tick <= 120; ++tick) CombatSystem.StepMob(villageMob, [startingPlayer], tick);
        if (startingPlayer.Dead || villageMob.X > -31)
            throw new InvalidDataException("광장 입구의 체력 1 캐릭터를 서쪽 달팽이가 쓰러뜨렸다.");
        var villageHunter = new CombatFighter(new(3, 1), stats, 11) { MapKey = villageKey, X = villageMob.X, Y = 300 };
        CombatSystem.StepMob(villageMob, [villageHunter], 121);
        if (villageHunter.Stats.Hp >= stats.Hp)
            throw new InvalidDataException("광장 서쪽 달팽이의 기존 접촉 피해가 사라졌다.");
        Console.WriteLine("Syrup hunting boundary PASS: 근교 서쪽·광장 동쪽 안전, 사냥터 접촉 피해, 넉백 경계");
    }

    public static void Run(CombatRules rules)
    {
        static void Check(bool condition, string code)
        { if (!condition) throw new InvalidDataException("운영 전투 계산 회귀 FAIL: " + code); }
        var content = ContentCatalog.Load(Path.GetFullPath("content"));
        var world = PhysicsWorld.FromMap(content.Preview().Maps[0]);
        var stats = new CombatStats(1, 0, 0, 50, 50, 50, 50, 0, 0, 12, 5, 4, 4);
        CheckSyrupHuntingBoundary(content, rules, stats);
        var first = new CombatFighter(new(4, 1), stats, 17) { X=540, Y=300 };
        var second = new CombatFighter(new(5, 1), stats, 19) { X=550, Y=300 };
        var mob = new CombatMob(new(3, 1), rules.Mob(100100), world, 600, 300, 23);
        long sequence = 0;
        BasicAttackIntent? last = null;
        for (long tick=1; tick<200 && mob.Hp>0; tick+=10)
        {
            var fighter = tick % 20 == 1 ? first : second;
            last = new(Guid.NewGuid(), ++sequence, mob.Handle, 1, 0);
            Check(fighter.QueueAttack(last)=="Queued", "정상 입력이 queue에 들어간다");
            CombatSystem.Attack(fighter, [mob], tick, rules.Policy);
            int hp = mob.Hp;
            Check(fighter.QueueAttack(last)=="Replay", "같은 AttackId 재전송이 receipt를 반환한다");
            CombatSystem.Attack(fighter, [mob], tick+1, rules.Policy);
            Check(mob.Hp==hp, "재전송이 추가 피해를 발생시키지 않는다");
        }
        Check(mob.Hp==0 && mob.Kill is { Contributors.Length:2 }, "실제 두 공격자의 기여를 한 kill로 만든다");
        Check(!first.AssetPending && !second.AssetPending, "B가 과거 기여자의 footprint 밖 live 상태를 수정하지 않는다");
        Check(CombatSystem.ReserveReward(mob, fighter=>fighter.Active && fighter.MapKey==mob.MapKey)==RewardReservation.Reserved, "0에서 참여자를 원자 예약한다");
        Check(mob.Kill!.Contributors.All(c=>c.Fighter.AssetPending) && !mob.RewardCommitted && mob.RespawnAtTick==long.MaxValue,
            "SQL 확정 전 모든 참가자 vitals를 동결하고 respawn하지 않는다");
        int before = first.Stats.Hp;
        var other = new CombatMob(new(6,1), rules.Mob(100100), world, 540, 300, 29);
        CombatSystem.StepMob(other, [first], 300);
        Check(first.Stats.Hp==before, "보상 IO 진행 중 접촉 피해가 old vitals와 경합하지 않는다");
        Check(second.QueueAttack(new(Guid.NewGuid(), ++sequence, other.Handle, 1, 0))=="AssetBusy", "보상 IO 중 새 공격을 보류한다");
        CombatSystem.CommitReward(mob, 300, mob.Kill.RewardId);
        Check(mob.RespawnAtTick==400 && !first.AssetPending && !second.AssetPending, "확정 이후에만 보상 잠금 해제·respawn 예약");
        mob.Retired=true; var previous=mob.Handle;
        mob.Debuffs[2201004]=new(Guid.NewGuid(),long.MaxValue,Immobilized:true);
        mob.Debuffs[2311005]=new(Guid.NewGuid(),long.MaxValue,Doom:true);
        mob.Puppet=new(Guid.NewGuid(),mob.X,mob.Y,long.MaxValue);mob.NextPuppetContact=9999;mob.PuppetContacts.Add(new(mob.Puppet.InstanceId,1));
        CombatSystem.Respawn(mob, new(previous.Slot, previous.Generation+1));
        Check(mob.Hp==8 && mob.Kill is null, "respawn이 체력과 기여도를 새 생명으로 초기화한다");
        Check(mob.Debuffs.Count==0&&!mob.Doomed&&mob.EffectiveRule==mob.Rule,"죽기 전 freeze/변신이 새 generation의 몬스터에 남았다");
        Check(mob.Puppet is null&&mob.PuppetContacts.Count==0&&mob.NextPuppetContact==0,"이전 generation의 puppet 피격/유인 timer가 respawn 몬스터에 남았다");
        first.QueueAttack(new(Guid.NewGuid(), ++sequence, previous, 1, 0));
        CombatSystem.Attack(first, [mob], 500, rules.Policy);
        Check(first.Attacks[^1].Code=="StaleTarget" && mob.Hp==8, "이전 generation 공격이 새 몹을 때리지 않는다");
        first.QueueAttack(new(Guid.NewGuid(), ++sequence, mob.Handle, 1, 1));
        CombatSystem.Attack(first, [], 600, rules.Policy);
        Check(first.Attacks[^1].Code=="StaleTarget" && mob.Hp==8, "B의 이웃 footprint에 없는 몹을 접근하지 않는다");
        first.ResetMap(first.Handle, 540, 300);
        Check(first.QueueAttack(new(Guid.NewGuid(), 1, mob.Handle, 1, 0))=="StaleAttack", "맵 변경 후에도 과거 sequence를 거절한다");
        CombatSystem.StepMob(other, [first], 700);
        Check(first.Stats.Hp<before, "권위 접촉 피해를 적용한다");
        int damaged=first.Stats.Hp;
        CombatSystem.StepMob(other, [first], 701);
        Check(first.Stats.Hp==damaged, "매tick 접촉 피해 대신 피격 cooldown을 지킨다");
        for(int i=0;i<10;i++) CombatSystem.StepMob(other,[first],800+i*20);
        Check(first.Dead, "접촉으로 HP0 사망에 도달하고 음수 HP를 만들지 않는다");
        first.QueueAttack(new(Guid.NewGuid(), ++sequence, mob.Handle, 1, 0));
        CombatSystem.Attack(first,[mob],1000,rules.Policy);
        Check(first.Attacks[^1].Code=="Dead", "사망한 캐릭터의 공격을 거절한다");
        var reserver = new CombatFighter(new(7,1), stats with { Strength=100 }, 31) { X=540,Y=300 };
        var killA = new CombatMob(new(8,1),rules.Mob(100100) with { MaxHp=1 },world,600,300,37);
        var intentA = new BasicAttackIntent(Guid.NewGuid(),1,killA.Handle,1,0);
        reserver.QueueAttack(intentA); CombatSystem.Attack(reserver,[killA],1,rules.Policy);
        Check(CombatSystem.ReserveReward(killA,_=>false)==RewardReservation.Empty && !reserver.AssetPending,
            "참여자가없는kill을SQL무한재시도하지않고명시Empty로구분");
        Check(CombatSystem.ReserveReward(killA,_=>true)==RewardReservation.Reserved,
            "참여자가생긴뒤처음예약");
        Check(CombatSystem.ReserveReward(killA,_=>true)==RewardReservation.AlreadyReserved,
            "같은kill의예약중복이새로운operation을만들지않는다");
        Check(CombatSystem.ReserveReward(killA,_=>false)==RewardReservation.AlreadyReserved && reserver.AssetPending,
            "이미예약된참여자가떠나도inflight원래payload를Empty로폐기하지않는다");
        Guid rewardA=killA.Kill!.RewardId;
        Check(CombatSystem.CommitReward(killA,10,rewardA),"첫보상확정");
        long respawnA=killA.RespawnAtTick;
        var killB = new CombatMob(new(9,1),rules.Mob(100100) with { MaxHp=1 },world,600,300,41);
        reserver.QueueAttack(new(Guid.NewGuid(),2,killB.Handle,1,0)); CombatSystem.Attack(reserver,[killB],20,rules.Policy);
        Check(CombatSystem.ReserveReward(killB,_=>true)==RewardReservation.Reserved,"두번째kill예약");
        Guid rewardB=killB.Kill!.RewardId;
        Check(CombatSystem.CommitReward(killA,30,rewardA) && reserver.AssetPending && reserver.AssetOperationId==rewardB && killA.RespawnAtTick==respawnA,
            "첫kill의중복완료가두번째operation예약과기존respawn시각을변경하지않는다");
        Check(!CombatSystem.CommitReward(killB,30,Guid.NewGuid()) && reserver.AssetPending,"다른RewardId의완료를폐기한다");
        Check(CombatSystem.CommitReward(killB,30,rewardB) && !reserver.AssetPending,"현재matchingoperation만예약해제");
        reserver.MapKey=new(1,2,100000001,Guid.Empty); reserver.ResetMap(new(7,2),540,300);
        Check(reserver.QueueAttack(intentA)=="StaleMap" && reserver.Attacks.Count==0,
            "다른맵/채널/새sourcegeneration에옛피해Replay를투영하지않는다");
        var empty = new CombatMob(new(10,1),rules.Mob(100100) with { MaxHp=1 },world,600,300,43) { MapKey=reserver.MapKey };
        reserver.QueueAttack(new(Guid.NewGuid(),3,empty.Handle,1,0)); CombatSystem.Attack(reserver,[empty],50,rules.Policy);
        Check(CombatSystem.ReserveReward(empty,_=>false)==RewardReservation.Empty && CombatSystem.DiscardReward(empty,60,empty.Kill!.RewardId),
            "모든참여자가떠난kill은지급없이종료한다");
        Check(empty.KillResolved && !empty.RewardCommitted && empty.RespawnAtTick==160,"discard를SQL지급완료로보고하지않는다");
        empty.Retired=true; CombatSystem.Respawn(empty,new(empty.Handle.Slot,2));
        Check(empty.Hp==1 && !empty.KillResolved,"discard한몹도새generation으로복구한다");
        var emptyBag = new InventorySnapshot(0, new(), []);
        var unarmed = new CombatFighter(new(11,1), stats, 53) { X=540,Y=300,Inventory=emptyBag };
        var trainingTarget = new CombatMob(new(12,1), rules.Mob(100100) with { MaxHp=1000 }, world,600,300,59);
        unarmed.QueueAttack(new(Guid.NewGuid(),1,trainingTarget.Handle,1,1));
        CombatSystem.Attack(unarmed,[trainingTarget],1,rules.Policy);
        Check(unarmed.Attacks[^1].Code=="WeaponRequired" && trainingTarget.Hp==1000,
            "운영 인벤토리의 활 없는 원거리 명령이 테스트 활을 사용하지 않는다");
        int BowDamage(int attack)
        {
            var bow=content.Items.CreateItem(1452000,1,Guid.NewGuid(),_=>0) with {Slot=-11,Stats=new(WeaponAttack:attack)};
            var attacker=new CombatFighter(new(13,1),stats with {Strength=50,Dexterity=50},61)
            {X=540,Y=300,Inventory=emptyBag with {Items=[bow]},EquipmentBonuses=bow.Stats,EquippedWeapon=BasicWeapon.Bow};
            var target=new CombatMob(new(14,1),rules.Mob(100100) with {MaxHp=1000},world,600,300,67);
            attacker.QueueAttack(new(Guid.NewGuid(),1,target.Handle,1,1));
            CombatSystem.Attack(attacker,[target],1,rules.Policy);
            return attacker.Attacks[^1].Damage;
        }
        Check(BowDamage(20)>BowDamage(10),"같은 서버 RNG에서 실제 장비 공격력 증가를 전투가 사용한다");
        var armored=new CombatFighter(new(15,1),stats,71) {X=540,Y=300,Inventory=emptyBag,EquipmentBonuses=new(PhysicalDefense:8)};
        var exposed=new CombatFighter(new(16,1),stats,73) {X=540,Y=300,Inventory=emptyBag};
        var contactMob=new CombatMob(new(17,1),rules.Mob(100100),world,540,300,79);
        CombatSystem.StepMob(contactMob,[armored,exposed],1);
        Check(armored.Stats.Hp-exposed.Stats.Hp==4,"장비 방어가 권위 접촉 피해에 반영된다");
        ExtendedAbilityDomainChecks.Run(content,world,rules,stats);
        Console.WriteLine("운영 전투 계산 PASS: 두 기여자·중복·generation·footprint·사망·보상 pending·respawn·장비 공격력/방어/활 조건이다.");
    }
}
