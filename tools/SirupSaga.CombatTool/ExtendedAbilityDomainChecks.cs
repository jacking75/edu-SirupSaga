using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Physics;

internal static class ExtendedAbilityDomainChecks
{
    public static void Run(ContentCatalog content,PhysicsWorld world,CombatRules rules,CombatStats basis)
    {
        static void Check(bool good,string message){if(!good)throw new InvalidOperationException("능력 운영 계산: "+message);}
        var rule=rules.Mob(100100) with {MaxHp=10000,WalkSpeed=40,PhysicalAttack=20};
        CombatMob Mob(int slot)=>new(new(slot,1),rule,world,540,300,17);
        CombatFighter Fighter(int slot)=>new(new(slot,1),basis with {Hp=100,MaxHp=100},23){X=540,Y=300};
        var manaMob=new CombatMob(new(70,1),rule with{MaxMp=10},world,540,300,1){Mp=4};
        var manaReservation=new MobMpReservation(manaMob,manaMob.Handle,6);
        CombatSystem.RefundReservedMp([manaReservation]);Check(manaMob.Mp==10,"실패한MP탈취예약이실자원으로환원되지않았다");
        manaMob.Mp=0;manaMob.Retired=true;manaMob.KillResolved=true;CombatSystem.Respawn(manaMob,new(70,2));
        Check(manaMob.Mp==10,"새세대mobMP가원래수치로복구되지않았다");manaMob.Mp=4;
        CombatSystem.RefundReservedMp([manaReservation]);Check(manaMob.Mp==4,"과거세대MP예약실패가새몹의MP를증가시켰다");
        var iceCharge=new AbilityBuff(Guid.NewGuid(),Guid.NewGuid().ToString("N"),1211005,1,"element-charge",1000,5000,Guid.NewGuid(),content.Abilities.Version,new());
        var iced=Mob(71);CombatSystem.ApplyChargeFreeze(iced,iceCharge,2000);
        Check(iced.Immobilized,"ice차지실타격이동결을설치하지않았다");iced.ExpireDebuffs(3000);Check(!iced.Immobilized,"ice차지동결이1초뒤만료되지않았다");
        CombatSystem.ApplyChargeFreeze(iced,iceCharge with{SkillId=1211003},2000);Check(!iced.Immobilized,"fire차지가ice동결을설치했다");
        var pushed=Mob(60);CombatSystem.Knockback(pushed,1,1000);
        Check(pushed.X==world.Bounds.X+world.Bounds.Width-world.HalfWidth,"넉백이 오른쪽 actor경계를 넘었다");
        CombatSystem.Knockback(pushed,-1,1000);CombatSystem.Knockback(pushed,-1,1000);
        Check(pushed.X==world.Bounds.X+world.HalfWidth,"넉백이 왼쪽 actor경계를 넘었다");
        pushed.Hp=0;int deadX=pushed.X;CombatSystem.Knockback(pushed,1,100);Check(pushed.X==deadX,"사망한 몬스터를 넉백 이동했다");
        var frozen=Mob(30);var victim=Fighter(31);
        frozen.Debuffs[2201004]=new(Guid.NewGuid(),long.MaxValue,Immobilized:true);
        int x=frozen.X;
        CombatSystem.StepMob(frozen,[victim],1);
        Check(frozen.X==x&&victim.Stats.Hp==100,"freeze가 이동 또는 접촉 공격을 막지 않았다");
        frozen.Debuffs[2201004]=frozen.Debuffs[2201004] with {ExpiresAt=0};
        CombatSystem.StepMob(frozen,[victim],2);
        Check(!frozen.Immobilized&&victim.Stats.Hp<100,"만료된 freeze가 접촉 공격을 계속 막았다");

        var silenced=Mob(32);var sealVictim=Fighter(33);
        silenced.Debuffs[2111004]=new(Guid.NewGuid(),long.MaxValue,Sealed:true);
        CombatSystem.StepMob(silenced,[sealVictim],1);
        Check(sealVictim.Stats.Hp==100,"seal된 몬스터가 공격했다");
        var slowed=Mob(34);var ordinary=Mob(35);
        slowed.Debuffs[2101003]=new(Guid.NewGuid(),long.MaxValue,SlowPercent:50);
        CombatSystem.StepMob(slowed,[],1);CombatSystem.StepMob(ordinary,[],1);
        Check(Math.Abs(slowed.Position.Vx)*2==Math.Abs(ordinary.Position.Vx)&&Math.Abs(slowed.X-540)<Math.Abs(ordinary.X-540),"slow가 실제 권위 이동에 적용되지 않았다");
        var replacement=Guid.NewGuid();
        slowed.Debuffs[2101003]=new(replacement,400,SlowPercent:25);
        slowed.ExpireDebuffs(200);
        Check(slowed.Debuffs[2101003].InstanceId==replacement&&slowed.SlowPercent==25,"과거 만료 시각이 재시전한 slow를 지웠다");
        slowed.ExpireDebuffs(400);Check(slowed.Debuffs.Count==0,"현재 효과의 만료 시각에 slow가 남았다");

        var weakened=Mob(36);var healthy=Mob(37);var weakVictim=Fighter(38);var normalVictim=Fighter(39);
        weakened.Debuffs[1311007]=new(Guid.NewGuid(),long.MaxValue,AttackReduction:50);
        CombatSystem.StepMob(weakened,[weakVictim],1);CombatSystem.StepMob(healthy,[normalVictim],1);
        Check(weakVictim.Stats.Hp>normalVictim.Stats.Hp,"PowerCrash가 접촉 공격력에 적용되지 않았다");
        var magicTarget=Mob(42);magicTarget.Debuffs[1211009]=new(Guid.NewGuid(),long.MaxValue,MagicDefenseReduction:50);
        var spell=content.Abilities.Definition(2001005);
        var mage=new AbilityDamageSpec(basis with {Job=200,Intelligence=100,Hp=50,Mp=50},new(),AbilityWeapon.Staff,spell,spell.Levels[0]);
        int defended=AbilityCombatRules.Damage(mage,magicTarget.Rule,100,0,_=>0);
        int crashed=AbilityCombatRules.Damage(mage,magicTarget.Rule,100*(100-magicTarget.MagicDefenseReduction)/100,0,_=>0);
        Check(crashed>defended&&magicTarget.DefenseReduction==0,"MagicCrash가 물리 방어를 대신 변경하거나 마법 피해에 적용되지 않았다");
        var paying=Fighter(44);var contactMob=Mob(45);
        paying.Abilities=new(0,1,0,[],[],[new(Guid.NewGuid(),Guid.NewGuid().ToString("N"),4211005,30,"skill:4211005",1,long.MaxValue,
            Guid.NewGuid(),content.Abilities.Version,new(),MesoGuardPercent:50,MesosPerAbsorbedHp:1)]);
        CombatSystem.StepMob(contactMob,[paying],1);
        var pending=paying.AbilityContact;
        Check(pending is not null&&paying.AssetPending&&paying.Stats.Hp==100&&paying.Contacts.Count==0,"MesoGuard가 SQL 확정 전에 HP 또는 무료 흡수를 적용했다");
        CombatSystem.StepMob(contactMob,[paying],100);
        Check(paying.AbilityContact==pending,"SQL 대기 중 새 접촉이 원래 가드 operation을 덮어썼다");

        var empty=new InventorySnapshot(0,new(),[]);
        var bow=content.Items.CreateItem(1452000,1,Guid.NewGuid(),_=>0) with {Slot=-11,Stats=new(WeaponAttack:100)};
        int Shoot(AbilitySnapshot abilities,out long next)
        {
            var attacker=Fighter(40);attacker.Stats=attacker.Stats with {Job=310,Strength=50,Dexterity=100};
            attacker.Inventory=empty with {Items=[bow]};attacker.EquippedWeapon=BasicWeapon.Bow;
            attacker.EquipmentBonuses=bow.Stats;attacker.Abilities=abilities;
            var target=Mob(41);attacker.QueueAttack(new(Guid.NewGuid(),1,target.Handle,1,1));
            CombatSystem.Attack(attacker,[target],1,rules.Policy);next=attacker.NextAttackTick;
            return attacker.Attacks.Single().Damage;
        }
        int plain=Shoot(AbilitySnapshot.Empty,out long plainNext);
        foreach(var (job,itemId,skillId) in new[]{(311,1452000,3110001),(321,1462000,3210001)})
        {
            var attacker=Fighter(74);attacker.Stats=attacker.Stats with{Job=job,Dexterity=100};
            var equipped=bow with{ItemId=itemId,Stats=new(WeaponAttack:1)};
            attacker.Inventory=empty with{Items=[equipped]};attacker.EquippedWeapon=job==311?BasicWeapon.Bow:BasicWeapon.BareHands;
            attacker.EquipmentBonuses=equipped.Stats;attacker.Abilities=AbilitySnapshot.Empty with{Skills=[new(skillId,20)]};
            var mortal=new CombatMob(new(75,1),rule with{MaxHp=1000,PhysicalDefense=0},world,540,300,17){Hp=190};
            attacker.QueueAttack(new(Guid.NewGuid(),1,mortal.Handle,1,1));CombatSystem.Attack(attacker,[mortal],1,rules.Policy);
            Check(mortal.Hp==0&&attacker.Attacks.Single().Damage==190,"bow/crossbow기본타격이Mortal을거절하거나마무리하지않았다");
        }
        int mastered=Shoot(new(1,0,0,[new(3100000,20)],[],[]),out _);
        Check(mastered>plain,"활 mastery가 운영 기본 공격력에 적용되지 않았다");
        string actor=Guid.NewGuid().ToString("N");
        var boost=new AbilityBuff(Guid.NewGuid(),actor,3101002,1,"booster",1,long.MaxValue,Guid.NewGuid(),content.Abilities.Version,new(),Booster:2);
        Shoot(new(0,1,0,[],[],[boost]),out long boostedNext);
        Shoot(new(0,1,0,[],[],[boost with {ExpiresAt=2}]),out long expiredNext);
        Check(boostedNext<plainNext&&expiredNext==plainNext,"booster가 적용되지 않거나 만료 후에도 기본 공격 간격을 단축했다");
        Console.WriteLine("능력 운영 계산 PASS: freeze/seal/slow·재시전 만료·공격력 감소·respawn 상태 제거·활 mastery·booster 만료다.");
    }
}
