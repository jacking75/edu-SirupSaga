namespace SirupSaga.Content;

public sealed partial class NpcRules
{
    private static int PetLetter(int npcId)=>npcId switch{1012007=>4031035,2040033=>4031128,_=>throw new NpcException("npc_pet_program_missing")};
    private static NpcPetContext PetContext(NpcCharacterState state)=>state.Pet??throw new NpcException("npc_pet_context_missing");
    private static bool HasPetLetter(int npcId,NpcCharacterState state,long now)=>state.Inventory.Items.Any(item=>
        item.ItemId==PetLetter(npcId)&&item.Slot>0&&item.Quantity>0&&(item.ExpiresAt==0||item.ExpiresAt>now));
    private static string OpenPet(int npcId,NpcCharacterState state,long now)
    {
        _=PetContext(state);_=PetLetter(npcId);
        // 원문 notice 뒤 return이 없다. 거리 실패/훈련 거절로 바꾸지 않는다.
        return npcId==1012007&&state.PositionY>-1586?"pet-position-notice":HasPetLetter(npcId,state,now)?"pet-intro":"pet-no-letter";
    }
    private static (string Text,NpcAction[] Actions,NpcChoice[] Choices) RenderPet(NpcConversation conversation)=>conversation.NodeKey switch
    {
        "pet-position-notice"=>("조련사 형한테서 너무 멀리 있어요. 좀 더 가까이 와요.",[NpcAction.Next],[]),
        "pet-no-letter"=>("형이 펫 장애물 코스를 맡아 두라고 했는데... 형이 멀리 있으니까 자꾸 딴짓하고 싶어지네요. 헤헤, 안 보이는 김에 몇 분만 쉬어야지.",[NpcAction.Next],[]),
        "pet-intro"=>("어, 그거 형이 보낸 편지네요! 또 일 안 한다고 혼내는 거겠지... 응? 아하... 형 말대로 펫이랑 훈련하면서 여기까지 올라왔군요? 대단해요!! 고생해서 왔으니 펫과의 친밀도를 올려 줄게요.",[NpcAction.Next],[]),
        "pet-done"=>("어때요? 펫이랑 훨씬 가까워진 것 같지 않아요? 시간 나면 이 장애물 코스에서 또 훈련해요... 물론 형한테 허락받고요.",[NpcAction.Next],[]),
        "pet-no-pet" or "pet-final"=>("흠... 정말 펫이랑 같이 온 거 맞아요? 여긴 펫을 위한 장애물 코스라고요. 펫도 없이 뭐 하러 왔어요?? 어서 나가요!",[NpcAction.Next],[]),
        "pet-letter-required"=>("편지1개가 필요하다. 편지를 소비하지 않고 친밀도를 올릴 수 없다.",[NpcAction.Next],[]),
        _=>throw new NpcException("npc_pet_node_missing")
    };
    private (NpcConversation Conversation,NpcCharacterState Character,NpcPetMutation? Mutation) AdvancePet(
        NpcConversation next,NpcIntent intent,NpcCharacterState state,Func<int,int> nextInt,long now)
    {
        Require(intent.Action==NpcAction.Next,"npc_action_unavailable");
        var context=PetContext(state);
        NpcConversation Go(string key)=>next with{NodeKey=key};
        switch(next.NodeKey)
        {
            case "pet-position-notice":return(Go(HasPetLetter(next.NpcId,state,now)?"pet-intro":"pet-no-letter"),state,null);
            case "pet-no-letter":return(Go("pet-intro"),state,null);
            case "pet-intro":
            {
                // wrapper 누락을 typed 계약으로 보완한다. 비용 실패 뒤 친밀도만 주는 원문 빈틈은 허용하지 않는다.
                if(context.Pets.Length==0)return(Go("pet-no-pet"),state,null);
                Require(context.Pets.Select(pet=>pet.InstanceId).Distinct().Count()==context.Pets.Length&&context.Revision>=0,"npc_pet_context_invalid");
                Require(context.Pets.All(pet=>pet.Equipped&&pet.InstanceId!=Guid.Empty&&pet.Generation>0&&pet.ExpiresAt>now&&pet.Closeness is >=0 and <=30000),"npc_pet_unavailable");
                if(!HasPetLetter(next.NpcId,state,now))return(Go("pet-letter-required"),state,null);
                int roll=nextInt(9);Require(roll is >=0 and <9,"npc_pet_random_invalid");int delta=roll+1;
                var trained=context.Pets.Select(pet=>{int closeness=Math.Min(30000,pet.Closeness+delta);return pet with{Closeness=closeness,Level=CashPetRules.PetLevel(closeness)};}).ToArray();
                var after=state with{Inventory=RemoveById(state.Inventory,PetLetter(next.NpcId),1,now),Pet=new(checked(context.Revision+1),trained)};
                var primary=context.Pets[0];
                return(Go("pet-done"),after,new(context.Revision,primary.InstanceId,primary.Generation,delta));
            }
            // 원본2040033은 성공 후에도 마지막 sendNextPrev를 실행한다. 표시만 이어가며 효과를 반복하지 않는다.
            case "pet-done" when next.NpcId==2040033:return(Go("pet-final"),state,null);
            default:return(next with{State=NpcConversationStatus.Closed},state,null);
        }
    }
}
