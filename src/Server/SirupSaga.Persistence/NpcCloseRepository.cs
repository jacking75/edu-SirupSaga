using System.Text.Json;
using SirupSaga.Content;
using SqlKata;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    // The runtime captures the opening binding before clearing its dialog.
    // This IO work may finish after a map transition, but it cannot close a
    // different baseline or owner's conversation. Its captured step is a
    // lower bound: an already-pending effect may commit a newer step while
    // this automatic close waits for the character lock.
    public Task<bool> CloseNpcConversationAsync(NpcCloseCommand command,CancellationToken ct=default)
    {
        var owner=Normalize(command.Owner);ValidateLocation(command.Location);
        Require(command.SessionGeneration>0 && command.BaselineId>0 && command.ConversationId!=Guid.Empty && command.ExpectedStepId>0,"invalid_npc_close");
        return TransactionAsync(async(s,tx,now,token)=>
        {
            // Validate even an already-closed row: an old owner must not obtain
            // authority by replaying another owner's completed close work.
            await LockCombatOwner(s,tx,now,owner,command.Location,token);
            var row=(await SelectAsync(s,new Query("NpcConversations").Where("ConversationId",command.ConversationId.ToString("N")).Where("CharacterId",owner.CharacterId),tx,token)).SingleOrDefault();
            if(row is null)return false;
            var (conversation,binding)=NpcConversationOf(row);
            if(!NpcBindingCurrent(binding,owner,command.Location,command.SessionGeneration,command.BaselineId))return false;
            if(conversation.StepId<command.ExpectedStepId)return false;
            if(conversation.State==NpcConversationStatus.Closed)return true;
            var closed=conversation with{State=NpcConversationStatus.Closed,History=[]};
            bool applied=await ExecuteAsync(s,"UPDATE NpcConversations SET State='closed',ConversationJson=@json WHERE ConversationId=@conversation AND CharacterId=@characterId AND StepId=@step AND State='active'",
                new{conversation=command.ConversationId.ToString("N"),characterId=owner.CharacterId,step=conversation.StepId,json=JsonSerializer.Serialize(closed)},tx,token)==1;
            await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,command.Location,token);
            return applied;
        },ct);
    }
}
