using System.Data.Common;
using System.Globalization;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    // 호출자가 월드, 정렬한 owner, GM 권한을 잠근 같은 TX 안에서만 호출한다.
    // 영수증 의미에는 captured revision/vitals를 넣지 않으며 재생은 현재 상태를 읽는다.
    private async Task<WorldAdminAssetOutcome?> ApplyWorldAdminAssetsAsync(
        DbSession s,DbTransaction tx,long now,WorldAdminCommand command,string target,
        AdminActor[] actors,ContentCatalog content,CancellationToken ct)
    {
        if(command.Name is not ("hp" or "mp" or "kill" or "revive" or "setMaxHP" or "setMaxMP" or "str" or "dex" or "int" or "luk" or
            "exp" or "gexp" or "ap" or "sp" or "level" or "levelup" or "job" or "item" or "mesos" or "nx" or
            "maplepoints" or "loadout" or "questFinish" or "questUntil" or "questReset" or "skillLv" or "maxSkills" or "resetSkills"))return null;
        var actor=actors.SingleOrDefault(a=>a.Owner.CharacterId==target);
        Require(actor is not null,"admin_target_owner_required");
        var original=await ReadNpcCharacter(s,tx,target,ct);
        var skills=original.Assets.Abilities??AbilitySnapshot.Empty;
        Require(original.Assets.BaseState.StatsRevision==actor!.StatsRevision && original.Assets.Inventory.Revision==actor.InventoryRevision &&
            skills.SkillRevision==actor.SkillRevision && skills.EffectRevision==actor.EffectRevision,"admin_target_revision_conflict");
        now=await NowAsync(s,tx,ct);
        var (asset,vitals)=await ExpireAssets(s,tx,target,original.Assets,actor.Vitals,now,ct);
        var before=await ReadNpcCharacter(s,tx,target,ct);
        var state=NpcState(before,vitals);
        string[] args=command.Arguments.Split(' ',StringSplitOptions.RemoveEmptyEntries);
        long Number(int index,long minimum,long maximum)
        {Require(index<args.Length && long.TryParse(args[index],NumberStyles.AllowLeadingSign,CultureInfo.InvariantCulture,out _),"admin_number_invalid");long value=long.Parse(args[index],CultureInfo.InvariantCulture);Require(value>=minimum&&value<=maximum,"admin_number_invalid");return value;}
        void Count(int minimum,int maximum)=>Require(args.Length>=minimum&&args.Length<=maximum,"admin_arguments_invalid");
        var random=new StableInventoryRandom(command.OperationId,"world-admin-assets");
        var b=state.BaseStats;
        var abilities=state.Abilities??AbilitySnapshot.Empty;
        bool cash=false;
        switch(command.Name)
        {
            case "hp":Count(1,1);int hp=(int)Number(0,0,32767);b=b with{MaxHp=Math.Max(b.MaxHp,hp)};state=state with{Vitals=state.Vitals with{Hp=hp}};break;
            case "mp":Count(1,1);int mp=(int)Number(0,0,32767);b=b with{MaxMp=Math.Max(b.MaxMp,mp)};state=state with{Vitals=state.Vitals with{Mp=mp}};break;
            case "kill":Count(0,0);state=state with{Vitals=state.Vitals with{Hp=0}};break;
            case "revive":Count(0,0);state=state with{Vitals=state.Vitals with{Hp=b.MaxHp}};break;
            case "setMaxHP":Count(1,1);b=b with{MaxHp=(int)Number(0,1,32767)};break;
            case "setMaxMP":Count(1,1);b=b with{MaxMp=(int)Number(0,0,32767)};break;
            case "str":case "dex":case "int":case "luk":
                Count(1,1);int stat=(int)Number(0,1,32767);
                b=command.Name switch{"str"=>b with{Strength=stat},"dex"=>b with{Dexterity=stat},"int"=>b with{Intelligence=stat},_=>b with{Luck=stat}};break;
            case "exp":Count(1,1);b=b with{Exp=Number(0,0,int.MaxValue)};break;
            case "gexp":
                Count(1,1);var growth=AddExperience(asset,state.Vitals,content.Combat,Number(0,0,int.MaxValue),()=>random.Next(3)+1);
                b=growth.BaseStats;state=state with{Vitals=growth.Vitals};break;
            case "ap":Count(1,1);b=b with{Ap=(int)Number(0,0,32767)};break;
            case "sp":Count(1,1);b=b with{Sp=(int)Number(0,0,32767)};break;
            case "level":Count(1,1);b=b with{Level=(int)Number(0,1,200)};break;
            case "levelup":
                Count(0,1);int levels=args.Length==0?1:(int)Number(0,1,199);
                Require(b.Level+levels<=200,"admin_level_limit");
                for(int i=0;i<levels;i++)
                {
                    // giveLevel과 같이 한 단계의 AP/SP/HP/MP 성장을 적용하고 기존 EXP를 보존한다.
                    var next=content.Combat.AddExperience(b.WithVitals(new(0,0)) with{Exp=0},content.Combat.ExpToNext(b.Level),()=>random.Next(3)+1);
                    b=CharacterBaseStats.FromCombat(next) with{Exp=b.Exp};state=state with{Vitals=new(next.MaxHp,next.MaxMp)};
                }break;
            case "job":Count(1,1);b=b with{Job=AdminJob(args[0])};break;
            case "mesos":Count(1,1);state=state with{Mesos=Number(0,0,int.MaxValue)};break;
            case "item":
                Count(1,2);int item=(int)Number(0,1,int.MaxValue);long quantity=args.Length==1?1:Number(1,1,32767);
                state=state with{Inventory=Items.PlanGrant(state.Inventory,item,quantity,random.NewId,random.Next,now).Snapshot};break;
            case "loadout":
                Count(0,0);
                int[] equips=[1372010,1402005,1422013,1412021,1382016,1432030,1442002,1302023,1322045,1312015,1332027,1332026,1462017,1472033,1452020,1092029,1092025];
                int[] etc=[4006001,4006000,4001017,4031179,4031059];
                var inventory=state.Inventory;
                foreach(int id in equips.Concat(etc))
                {
                    var definition=Items.Definition(id);
                    var grant=Items.CreateItem(id,definition.Category==1?1:100,random.NewId(),_=>0) with{Stats=definition.Stats};
                    inventory=Items.PlanGrant(inventory,grant,random.NewId,now).Snapshot;
                }
                state=state with{Inventory=inventory with{Revision=checked(state.Inventory.Revision+1)}};break;
            case "nx":case "maplepoints":
                Count(1,1);long increment=Number(0,-int.MaxValue,int.MaxValue);
                string account=await CashAccountId(s,tx,target,ct);await LockCashAccount(s,tx,account,target,ct);
                var balance=(await ReadAsync(s,"SELECT Revision,Nx,SyrupPoints FROM CashAccounts WHERE AccountId=@account",new{account},tx,ct)).Single();
                long nx=balance.Long("Nx"),points=balance.Long("SyrupPoints");
                if(command.Name=="nx")nx=checked(nx+increment);else points=checked(points+increment);
                Require(nx is>=0 and<=int.MaxValue && points is>=0 and<=int.MaxValue,"admin_cash_balance_limit");
                Require(await ExecuteAsync(s,"UPDATE CashAccounts SET Revision=Revision+1,Nx=@nx,SyrupPoints=@points WHERE AccountId=@account AND Revision=@revision",new{account,nx,points,revision=balance.Long("Revision")},tx,ct)==1,"cash_account_revision_changed");cash=true;break;
            case "questFinish":case "questUntil":case "questReset":
                Count(command.Name=="questUntil"?2:1,command.Name=="questUntil"?2:1);int quest=(int)Number(0,1,32767);
                var quests=state.Quests.Quests.ToList();var old=quests.FirstOrDefault(q=>q.QuestId==quest);
                if(old is not null)quests.Remove(old);
                int status=command.Name=="questFinish"?2:command.Name=="questUntil"?1:0;
                // reset은 generation tombstone을 남겨 이전 대화·처치 캡처가 다시 살아나지 않게 한다.
                quests.Add(new(quest,status,status==1?"p"+Number(1,0,9999):"",checked((old?.Generation??0)+1),status==2?now:0,[]));
                state=state with{Quests=new(checked(state.Quests.Revision+1),quests.OrderBy(q=>q.QuestId).ToArray())};break;
            case "skillLv":case "maxSkills":case "resetSkills":
                var learned=abilities.Skills.ToDictionary(v=>v.SkillId);
                if(command.Name=="skillLv")
                {
                    Count(2,2);int id=(int)Number(0,1,int.MaxValue);var definition=content.Abilities.Definitions.SingleOrDefault(v=>v.SkillId==id);
                    Require(definition is not null&&definition.Executable,"admin_skill_missing");int level=args[1]=="max"?definition!.MaximumLevel:(int)Number(1,0,definition!.MaximumLevel);
                    if(level==0)learned.Remove(id);else learned[id]=new(id,level);
                }
                else {Count(0,0);learned.Clear();if(command.Name=="maxSkills")foreach(var definition in content.Abilities.Definitions.Where(v=>v.Executable))learned.Add(definition.SkillId,new(definition.SkillId,definition.MaximumLevel));}
                // 스킬 변경 시 적용 효과/타이머도 제거해 삭제한 패시브나 낮춘 레벨 효과를 유지하지 않는다.
                abilities=abilities with{SkillRevision=checked(abilities.SkillRevision+1),EffectRevision=checked(abilities.EffectRevision+1),
                    Skills=learned.Values.OrderBy(v=>v.SkillId).ToArray(),Buffs=[],Cooldowns=[],RecoveryTimers=[],Ailments=[]};break;
        }
        state=state with{BaseStats=b,Abilities=abilities};
        state=state with{Vitals=ClampAbilityVitals(new(state.BaseStats,state.Vitals,state.Inventory,state.Mesos,abilities))};
        await WriteNpcCharacter(s,tx,target,before,NpcState(before),state,null,ct);
        // 능력만 바뀌어도 runtime asset 설치가 새 stats revision으로 현재 유효 스탯을 반영한다.
        if(abilities.SkillRevision!=(before.Assets.Abilities??AbilitySnapshot.Empty).SkillRevision &&
            (await LoadAssets(s,tx,target,false,ct)).BaseState.StatsRevision==before.Assets.BaseState.StatsRevision)
            await WriteVitals(s,tx,target,state.Vitals,ct);
        var current=await ReadNpcCharacter(s,tx,target,ct);
        await ValidateCombatOwner(s,tx,await NowAsync(s,tx,ct),actor.Owner,actor.Location,ct);
        return new([new(Guid.Parse(target),current.Assets,current)],cash?[new("cashRefresh",Guid.Parse(target))]:[],[$"{command.Name} 적용"]);
    }

    private static int AdminJob(string value)
    {
        string[] names=["Beginner","Warrior","Fighter","Crusader","Page","WhiteKnight","Spearman","DragonKnight","Magician","FirePoisonWizard","FirePoisonMage","IceLightWizard","IceLightMage","Cleric","Priest","Bowman","Hunter","Ranger","Crossbowman","Sniper","Thief","Assassin","Hermit","Bandit","ChiefBandit","Gm","SuperGm"];
        int[] ids=[0,100,110,111,120,121,130,131,200,210,211,220,221,230,231,300,310,311,320,321,400,410,411,420,421,500,510];
        if(int.TryParse(value,NumberStyles.None,CultureInfo.InvariantCulture,out int numeric)){Require(ids.Contains(numeric),"admin_job_invalid");return numeric;}
        int index=Array.FindIndex(names,name=>string.Equals(name,value,StringComparison.OrdinalIgnoreCase));Require(index>=0,"admin_job_invalid");return ids[index];
    }
}
