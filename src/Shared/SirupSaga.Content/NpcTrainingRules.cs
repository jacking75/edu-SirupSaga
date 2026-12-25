namespace SirupSaga.Content;

public sealed partial class NpcRules
{
    private static readonly NpcTrainingCourse[] TrainingCourses =
    [
        new(100,4031008,[108000300,108000301,108000302],102020300,"전사 전직 교관","전사","바위 협곡 마을"),
        new(200,4031009,[108000200,108000201,108000202],101020000,"마법사 전직 교관","마법사","깊은 숲 마을"),
        new(300,4031010,[108000100,108000101,108000102],106010000,"궁수 전직 교관","궁수","숲 마을"),
        new(400,4031011,[108000400,108000401,108000402],102040000,"도적 전직 교관","도적","뒷골목 도시")
    ];
    private static readonly int[] TrainingTickets=[4031036,4031037,4031038];
    private static readonly int[] TrainingTicketMaps=[910360000,910360100,910360200];
    private void ValidateTrainingProgram(NpcDefinition definition)
    {
        Require(definition.Kind=="training"?definition.NpcId is >=1072000 and <=1072007:
            definition.Kind=="training-timed"?definition.NpcId==1052007:
            definition.Kind=="training-partial"&&definition.NpcId==1061014,"npc_training_program_missing");
        int[] required=definition.NpcId==1052007?[..TrainingTickets,4031711]:definition.NpcId==1061014?[]:
            [TrainingCourse(definition.NpcId).LetterItemId,4031013,4031012];
        foreach(int id in required)_=items.Definition(id);
    }
    private static NpcTrainingCourse TrainingCourse(int npcId)=>npcId is >=1072000 and <=1072007
        ?TrainingCourses[(npcId-1072000)%4]:throw new NpcException("npc_training_program_missing");
    private static int TrainingCount(NpcCharacterState state,int itemId,long now)=>checked(state.Inventory.Items
        .Where(item=>item.ItemId==itemId&&item.Slot>0&&item.Quantity>0&&(item.ExpiresAt==0||item.ExpiresAt>now)).Sum(item=>item.Quantity));
    private static bool TrainingQualified(int npcId,NpcCharacterState state,long now)
    {
        var course=TrainingCourse(npcId);int marbles=TrainingCount(state,4031013,now);
        return state.BaseStats.Job==course.JobId&&state.BaseStats.Level>=30&&TrainingCount(state,course.LetterItemId,now)>=1&&
            TrainingCount(state,4031012,now)==0&&(npcId==1072003?marbles==0:marbles<30);
    }
    private static bool TrainingConstructionQuest(NpcCharacterState state)=>
        state.Quests.Quests.Any(quest=>quest.QuestId==1600&&quest.Status>0)&&
        !state.Quests.Quests.Any(quest=>quest.QuestId==1602&&quest.Status>=2);
    private static string OpenTraining(int npcId,NpcCharacterState state,long now)=>npcId switch
    {
        >=1072000 and <=1072003=>TrainingQualified(npcId,state,now)?"training-intro":"training-unqualified",
        1072004=>"training-collect",
        >=1072005 and <=1072007=>TrainingCount(state,4031013,now)>=30?"training-complete":"training-collect",
        1052007=>"training-ticket-menu",
        1061014=>state.BaseStats.Level>=65?"training-balrog-menu":"training-balrog-level",
        _=>throw new NpcException("npc_training_program_missing")
    };
    private static (string Text,NpcAction[] Actions,NpcChoice[] Choices) RenderTraining(
        NpcConversation conversation,NpcCharacterState state,long now)
    {
        string key=conversation.NodeKey;
        if(key=="training-intro")
        {
            var course=TrainingCourse(conversation.NpcId);
            return($"음... 틀림없이 #b{course.Instructor}#k의 편지로군. {course.JobName}(으)로 2차 전직을 하려고 시험을 보러 여기까지 왔다는 거지? 좋아, 시험을 설명해 주지. 그리 복잡하지 않으니 너무 긴장하지 마.",[NpcAction.Next],[]);
        }
        if(key=="training-complete")return($"오오... 검은 구슬 30개를 전부 모았구나!! 쉽지 않았을 텐데 정말 대단해! 좋아, 시험에 합격했으니 #b영웅의 증표#k를 주지. 이걸 가지고 {TrainingCourse(conversation.NpcId).Town}(으)로 돌아가.",
            conversation.NpcId==1072004&&conversation.History.Length>0?[NpcAction.Next,NpcAction.Back]:[NpcAction.Next],[]);
        if(key=="training-ticket-menu")return("목적지를 고르세요. #b",[NpcAction.Choose],
            [..(TrainingConstructionQuest(state)?new[]{new NpcChoice(0,"지하철 공사장")}:Array.Empty<NpcChoice>()),
                new(1,"뒷골목 도시 지하철 (박쥐와 유령을 조심하세요!)"),new(2,"뒷골목 광장 쇼핑센터 (지하철 탑승)"),
                new(3,"공사장 들어가기"),new(4,"새잎 도시")]);
        if(key=="training-ticket-select")return("승차권 판독기예요. 바로 들여보내 드려요. 어떤 승차권을 쓰시겠어요? #b",[NpcAction.Choose],
            TrainingTickets.Select((id,index)=>new NpcChoice(index,$"공사장 지하 {index+1}층",id)).Where(choice=>TrainingCount(state,choice.Value,now)>0).ToArray());
        if(key=="training-nlc-select")return("승차권 판독기예요. 바로 들여보내 드려요. 어떤 승차권을 쓰시겠어요?",[NpcAction.Choose],[new(1,"새잎 도시 (일반)")]);
        return key switch
        {
            "training-unqualified"=>(conversation.NpcId==1072002?"안녕하세요. 저한테 볼일이라도 있나요?...":"뭐야?... 나한테 볼일 있어?...",[NpcAction.Next],[]),
            "training-hidden"=>("숨겨진 맵으로 보내 주지. 평소에 못 보던 몬스터들이 있을 거야. 겉모습은 보통 몬스터와 같지만 성질은 완전히 달라. 그놈들을 잡아도 경험치도 아이템도 얻을 수 없어.",[NpcAction.Next,NpcAction.Back],[]),
            "training-marbles"=>("그 몬스터들을 쓰러뜨리면 #b#t4031013##k(이)라는 구슬을 얻을 수 있어. 놈들의 사악한 마음이 뭉쳐 생긴 특별한 구슬이지. 30개를 모아 안에 있는 내 동료에게 말을 걸면 시험 통과야.",[NpcAction.Next,NpcAction.Back],[]),
            "training-confirm"=>("한번 들어가면 임무를 마치기 전에는 나올 수 없어. 죽으면 경험치가 깎이니 단단히 각오해 둬... 자, 지금 들어가겠어?",[NpcAction.Yes,NpcAction.No],[]),
            "training-declined"=>("그래? 좀 더 생각해 봐야겠다고? 천천히 해. 가볍게 정할 일이 아니니까... 마음을 정하면 다시 말을 걸어.",[NpcAction.Next],[]),
            "training-full"=>("미안하지만 지금은 시험장이 모두 차 있어. 안에 있는 사람들이 전직 시험을 마칠 때까지 기다려야 해.",[NpcAction.Next],[]),
            "training-advice"=>("안의 몬스터를 쓰러뜨려 검은 구슬 30개를 모은 뒤 내 동료에게 말을 걸어. 시험에 합격했다는 증거로 #b영웅의 증표#k를 줄 거야. 행운을 빌지.",[NpcAction.Next],[]),
            "training-collect"=>("#b#t4031013# 30개#k를 모아 와야 해. 행운을 빌어.",[NpcAction.Next],[]),
            "training-letter-required"=>("시험에 사용한 직업의 편지1개가 필요하다.",[NpcAction.Next],[]),
            "training-ticket-required"=>("승차권 판독기예요. 승차권이 없으면 들어갈 수 없어요.",[NpcAction.Next],[]),
            "training-q1600-missing"=>("현재 이 목적지는 이용할 수 없다. 다른 메뉴를 선택한다.",[NpcAction.Next],[]),
            "training-square-missing" or "training-subway-missing"=>("현재 이 노선은 이용할 수 없다. 다른 메뉴를 선택한다.",[NpcAction.Next],[]),
            "training-balrog-menu"=>("#e<보스: 그림자 마왕>#n\n저 너머에 그림자 마왕이 갇혀 있다. 오래전 늙은 검객과 옛 영웅이 봉인한 어둠의 군주지. 그런데 요즘 힘을 되찾기 시작해 봉인이 흔들리고 있다. 한시라도 빨리 봉인을 다시 다져야 한다...\n(모든 채널 / Lv. 65 이상 / 1~6명)",[NpcAction.Choose],[new(0,"<보스: 그림자 마왕> 입장 신청")]),
            "training-balrog-level"=>("이곳에 갇힌 그림자 마왕은 몹시 위험하다. 이름난 용사만 #e<보스: 그림자 마왕>#n 원정대에 들어갈 수 있다. Lv. 65 이상이어야 한다.",[NpcAction.Next],[]),
            "training-balrog-leader"=>("입장은 파티장만 신청할 수 있다.",[NpcAction.Next],[]),
            "training-balrog-party"=>("파티원이 모두 같은 맵에 있어야 입장할 수 있다.",[NpcAction.Next],[]),
            "training-balrog-member-level"=>("파티원은 모두 Lv. 65 이상이어야 한다.",[NpcAction.Next],[]),
            "training-balrog-missing"=>("현재 이 보스 입장은 이용할 수 없다.",[NpcAction.Next],[]),
            _=>throw new NpcException("npc_training_node_missing")
        };
    }
    private (NpcConversation Conversation,NpcCharacterState Character,NpcWarp? Warp,bool Effect,NpcTimedWarpPlan? TimedWarp) AdvanceTraining(
        NpcConversation next,NpcIntent intent,NpcCharacterState state,Func<Guid> newId,Func<int,int> random,long now)
    {
        var result=AdvanceTrainingCore(next,intent,state,newId,random,now);
        NpcTimedWarpPlan? timed=next.NpcId==1052007&&result.Warp?.MapId==103020010
            ?new("alley-square",103020010,10000,TrainingPortalWarp(103020020,0)):null;
        return(result.Conversation,result.Character,result.Warp,result.Effect,timed);
    }
    private (NpcConversation Conversation,NpcCharacterState Character,NpcWarp? Warp,bool Effect) AdvanceTrainingCore(
        NpcConversation next,NpcIntent intent,NpcCharacterState state,Func<Guid> newId,Func<int,int> random,long now)
    {
        NpcConversation Go(string key)=>next with{NodeKey=key};
        switch(next.NodeKey)
        {
            case "training-intro":return(Go("training-hidden"),state,null,false);
            case "training-hidden":return(Go("training-marbles"),state,null,false);
            case "training-marbles":return(Go("training-confirm"),state,null,false);
            case "training-confirm":
            {
                if(intent.Action==NpcAction.No)return(Go("training-declined"),state,null,false);
                if(!TrainingQualified(next.NpcId,state,now))return(Go("training-unqualified"),state,null,false);
                var rooms=TrainingCourse(next.NpcId).ChamberMaps;
                var population=state.MapPopulation??throw new NpcException("npc_training_population_missing");
                Require(rooms.All(map=>population.Count(value=>value.MapId==map)==1)&&population.All(value=>value.PlayerCount>=0),"npc_training_population_invalid");
                int destination=rooms.FirstOrDefault(map=>population.Single(value=>value.MapId==map).PlayerCount==0);
                return destination==0?(Go("training-full"),state,null,false):(Go("training-advice"),state,new(destination,0,300),true);
            }
            case "training-collect" when next.NpcId==1072004&&TrainingCount(state,4031013,now)>=30:
                return(Go("training-complete"),state,null,false);
            case "training-complete":
            {
                var course=TrainingCourse(next.NpcId);
                if(TrainingCount(state,4031013,now)<30)return(Go("training-collect"),state,null,false);
                if(TrainingCount(state,course.LetterItemId,now)<1)return(Go("training-letter-required"),state,null,false);
                // 1072005의 원본9999는 Go removeItemsByID가 보유량 전체를 먼저 차감한 뒤 false를 반환한다.
                int quantity=next.NpcId==1072005?Math.Min(9999,TrainingCount(state,4031013,now)):30;
                var inventory=RemoveById(state.Inventory,4031013,quantity,now);
                inventory=RemoveById(inventory,course.LetterItemId,1,now);
                inventory=items.PlanGrant(inventory,4031012,1,newId,random,now).Snapshot;
                return(next with{State=NpcConversationStatus.Closed},state with{Inventory=inventory},new(course.ReturnMapId,0,300),true);
            }
            case "training-ticket-menu":
                Require(intent.Choice is >=0 and <=4,"npc_choice_invalid");
                if(intent.Choice==0){Require(TrainingConstructionQuest(state),"npc_choice_invalid");return(Go("training-q1600-missing"),state,null,false);}
                if(intent.Choice==1)return(next with{State=NpcConversationStatus.Closed},state,TrainingPortalWarp(103020100,2),true);
                if(intent.Choice==2)return(next with{State=NpcConversationStatus.Closed},state,TrainingPortalWarp(103020010,0),true);
                if(intent.Choice==3)return(Go(TrainingTickets.Any(id=>TrainingCount(state,id,now)>0)?"training-ticket-select":"training-ticket-required"),state,null,false);
                return(Go(TrainingCount(state,4031711,now)>0?"training-nlc-select":"training-ticket-required"),state,null,false);
            case "training-ticket-select":
                Require(intent.Choice is >=0 and <=2,"npc_choice_invalid");
                var ticket=TrainingTickets[intent.Choice];
                if(TrainingCount(state,ticket,now)<1)return(Go("training-ticket-required"),state,null,false);
                return(next with{State=NpcConversationStatus.Closed},state with{Inventory=RemoveById(state.Inventory,ticket,1,now)},TrainingPortalWarp(TrainingTicketMaps[intent.Choice],0),true);
            case "training-nlc-select":
                Require(intent.Choice==1,"npc_choice_invalid");
                return(Go(TrainingCount(state,4031711,now)>0?"training-subway-missing":"training-ticket-required"),state,null,false);
            case "training-balrog-menu":
                Require(intent.Choice==0,"npc_choice_invalid");
                if(state.BaseStats.Level<65)return(Go("training-balrog-level"),state,null,false);
                var party=state.TrainingParty??throw new NpcException("npc_training_party_missing");
                if(!party.IsLeader)return(Go("training-balrog-leader"),state,null,false);
                if(party.PartySize is <1 or >6||party.MembersOnMap!=party.PartySize||party.MemberLevels.Length!=party.PartySize)
                    return(Go("training-balrog-party"),state,null,false);
                return(Go(party.MemberLevels.Any(level=>level<65)?"training-balrog-member-level":"training-balrog-missing"),state,null,false);
            default:return(next with{State=NpcConversationStatus.Closed},state,null,false);
        }
    }
    private NpcWarp TrainingPortalWarp(int mapId,int portalIndex)=>ResolveDialogueWarp(
        new("training-warp","","warp",null,[],MapId:mapId,WarpPortalId:portalIndex));
    private NpcWarp[] TrainingWarpDestinations(NpcConversation conversation,NpcIntent intent)
    {
        if(conversation.State!=NpcConversationStatus.Active||conversation.ConversationId!=intent.ConversationId||conversation.StepId!=intent.ExpectedStepId)return [];
        return (conversation.NodeKey,intent.Action) switch
        {
            ("training-confirm",NpcAction.Yes)=>TrainingCourse(conversation.NpcId).ChamberMaps.Select(map=>new NpcWarp(map,0,300)).ToArray(),
            ("training-complete",NpcAction.Next)=>[new(TrainingCourse(conversation.NpcId).ReturnMapId,0,300)],
            ("training-ticket-menu",NpcAction.Choose) when intent.Choice==1=>[TrainingPortalWarp(103020100,2)],
            ("training-ticket-menu",NpcAction.Choose) when intent.Choice==2=>[TrainingPortalWarp(103020010,0),TrainingPortalWarp(103020020,0)],
            ("training-ticket-select",NpcAction.Choose) when intent.Choice is >=0 and <=2=>[TrainingPortalWarp(TrainingTicketMaps[intent.Choice],0)],
            _=>[]
        };
    }
}
