using SirupSaga.Content;

var rules = CombatRules.Load(Path.GetFullPath(args.Length == 0 ? "content/rules/combat.json" : args[0]));
var start = new CombatStats(1, 0, 14, 12, 13, 50, 50, 0, 0, 12, 5, 4, 4);
static void Require(bool condition, string code)
{ if (!condition) throw new InvalidDataException("전투 계산 회귀 FAIL: " + code); }
var boundary = rules.AddExperience(start, 1, () => 1);
Require(boundary is { Level:2, Exp:0, Ap:5, Sp:1, Hp:63, MaxHp:63, Mp:61, MaxMp:61 }, "경험치 경계·AP/SP·회복");
var multiple = rules.AddExperience(start with { Exp=0 }, 500, () => 1);
Require(multiple is { Level:6, Exp:167, Ap:25, Sp:5, MaxHp:115, MaxMp:105 }, "여러 레벨을 올리는 보상의 잔여 경험치");
var advancementBoundary = rules.AddExperience(start with { Level=9, Exp=0 }, rules.ExpToNext(9)+rules.ExpToNext(10), () => 1);
Require(advancementBoundary is { Level:11, Sp:4 }, "기존 레벨9→10의SP1과10→11의SP3");
var maximum = rules.AddExperience(start with { Level=199, Exp=0, MaxHp=32760, MaxMp=32760 }, rules.ExpToNext(199)+3, () => 3);
Require(maximum is { Level:200, Exp:3, MaxHp:32767, MaxMp:32767 } && rules.ExpToNext(200)==0,
    "최대 레벨·int16 overflow 방지·사용하지 않는 원본200번째 entry");
try { rules.AddExperience(start with { Exp=long.MaxValue-1 }, 2, () => 1); throw new InvalidDataException("overflow 허용"); }
catch (ArgumentOutOfRangeException) { }
var snail = rules.Mob(100100);
Require(CombatRules.Damage(start, snail, BasicWeapon.BareHands, 0, 0, 0, 5_000_000, 0)==2 &&
    CombatRules.Damage(start, snail, BasicWeapon.BareHands, 0, 0, 0, 9_999_999, 0)==4,
    "원본 맨손 최소·최대 사이의 서버 damage roll");
Require(CombatRules.Damage(start, snail with { Avoidability=20 }, BasicWeapon.BareHands, 0, 0, 0, 5_000_000, 0)==0,
    "명중률이 낮은 공격의 miss");
Require(!CombatRules.RollDrop(400_000,1,400_000) && CombatRules.RollDrop(400_000,1,399_999) &&
    !CombatRules.RollDrop(0,100,0) && CombatRules.RollDrop(1_000_000,1,999_999), "드롭 백만분율의 경계·0·100퍼센트");
Require(rules.Drops(100100).Single(d=>d.IsMesos) is { Min:0, Max:5 } &&
    rules.Drops(100100).Single(d=>d.ItemId==4000019).Chance==400_000, "원본 드롭 로드");
DomainChecks.Run(rules);
var maximumDrops = rules.RollDrops(100100, bound => bound - 1);
Require(maximumDrops.Single(d=>d.IsMesos).Quantity==5 && !maximumDrops.Any(d=>!d.IsMesos), "메소 chance무시·inclusive max 및 일반아이템 chance실패");
var minimumDrops = rules.RollDrops(100100, _=>0);
Require(!minimumDrops.Any(d=>d.IsMesos) && minimumDrops.Single(d=>d.ItemId==4000019).Quantity==1,
    "메소0을생성하지않고원본item0수량을1로보정");
Require(rules.ApplyDeath(start with { Hp=0,Level=9,Exp=200 }).Exp==200 &&
    rules.ApplyDeath(start with { Hp=0,Level=10,Exp=200,Luck=4 }).Exp==180 &&
    rules.ApplyDeath(start with { Hp=0,Level=10,Exp=200,Luck=80 }).Exp==190 &&
    rules.ApplyDeath(start with { Hp=0,Level=10,Exp=1 }).Exp==0 &&
    rules.ApplyDeath(start with { Hp=0,Level=10,Exp=200 },true).Exp==200,
    "원본사망경험치·LUK·최소1차감·SafetyCharm보존");
Console.WriteLine("전투 계산 PASS: 경험치·AP/SP 경계·여러 레벨·최대 레벨·overflow·서버 damage/miss·원본 드롭 확률이다. DB/운영 전투 검증은 별도다.");
