using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static class BindingChecks
{
    internal static async Task Run(GameRepository repo,IDbSessionFactory sessions,NpcRules rules)
    {
        var player=await Checks.NewPlayer(repo);var opened=await Checks.Open(repo,player,rules,1001000);
        var original=opened.Snapshot;var oldUse=Checks.Work(player,original,NpcAction.Buy,quantity:1);
        Checks.Ensure(await repo.LoadNpcConversationAsync(new(player.Owner,Checks.Location,1,original.Conversation.ConversationId,2),rules) is null,
            "same_map_return_new_baseline_cannot_resume_old_dialog");
        var denied=await repo.ExecuteNpcAsync(oldUse with{BaselineId=2},rules);
        Checks.Ensure(!denied.Accepted&&denied.Code=="npc_binding_changed"&&denied.Snapshot.Character.Assets.BaseState.StatsRevision==0,"new_baseline_old_dialog_no_effect");
        var close=new NpcCloseCommand(player.Owner,Checks.Location,1,1,original.Conversation.ConversationId,original.Conversation.StepId);
        Checks.Ensure(await repo.CloseNpcConversationAsync(close)&&await repo.CloseNpcConversationAsync(close),"automatic_close_durable_idempotent");
        Checks.Ensure(await repo.LoadNpcConversationAsync(new(player.Owner,Checks.Location,1,original.Conversation.ConversationId,1),rules) is null,"closed_dialog_never_resumes_even_old_baseline");
        var newer=await Checks.Open(repo,player,rules,1001000,baselineId:2);
        Checks.Ensure(!await repo.CloseNpcConversationAsync(close with{ConversationId=newer.Snapshot.Conversation.ConversationId,ExpectedStepId=1}),"old_baseline_close_cannot_close_new_dialog");
        var genDenied=await repo.ExecuteNpcAsync(Checks.Work(player,newer.Snapshot,NpcAction.Buy,quantity:1) with{SessionGeneration=2},rules);
        Checks.Ensure(!genDenied.Accepted&&genDenied.Code=="npc_binding_changed","new_generation_old_dialog_no_effect");
        var current=await repo.LoadAssetCharacterAsync(player.Character.CharacterId);
        await repo.SaveAndReleaseAsync(player.Character.CharacterId,player.Owner.OwnerEpoch,current.BaseState,Guid.NewGuid().ToString("D"));
        var reentry=await Checks.Activate(repo,player.Character,1);var newOwnerDialog=await Checks.Open(repo,reentry,rules,1001000,generation:2,baselineId:4);
        await Checks.Reject(()=>repo.CloseNpcConversationAsync(close with{ConversationId=newOwnerDialog.Snapshot.Conversation.ConversationId,BaselineId=4,SessionGeneration=2}),"lease_lost");
        var semantic=new NpcOpenSemantic(opened.OperationId,original.Binding.ActorSlot,original.Binding.ActorGeneration);
        var query=await repo.QueryNpcAsync(new(reentry.Owner,Checks.Location,2,4,OpenIntent:semantic),rules);
        Checks.Ensure(query.Status=="Committed"&&query.Receipt!.Snapshot.Binding.BaselineId==1&&query.Snapshot!.Conversation.ConversationId==newOwnerDialog.Snapshot.Conversation.ConversationId,
            "current_owner_query_old_receipt_and_current_dialog_separated");

        var delayed=await Checks.NewPlayer(repo);
        await Checks.Exec(sessions,"UPDATE Characters SET Mesos=500 WHERE CharacterId=@id",new{id=Checks.Id(delayed.Character.CharacterId)});
        var pending=(await Checks.Open(repo,delayed,rules,1001000)).Snapshot;
        var capturedClose=new NpcCloseCommand(delayed.Owner,Checks.Location,1,1,pending.Conversation.ConversationId,pending.Conversation.StepId);
        // A baseline transition captures Step1 while this effect is pending.
        // Its callback cannot reinstall an old-baseline dialog, so the close
        // work must fence its opening identity and advance to committed Step2.
        var completed=await repo.ExecuteNpcAsync(Checks.Work(delayed,pending,NpcAction.Buy,quantity:1),rules);
        Checks.Ensure(completed.Accepted&&completed.Snapshot.Conversation.StepId==2&&await repo.CloseNpcConversationAsync(capturedClose),"captured_close_closes_newer_committed_step_same_binding");
        Checks.Ensure(await repo.LoadNpcConversationAsync(new(delayed.Owner,Checks.Location,1,pending.Conversation.ConversationId,1),rules) is null,"late_effect_cannot_leave_old_dialog_durably_active");
        var oldCancel=await repo.ExecuteNpcAsync(Checks.Work(delayed,pending,NpcAction.Cancel),rules);
        Checks.Ensure(!oldCancel.Accepted,"client_cancel_old_step_still_rejected");

        // Original GiveHP(-25) may reduce a living player to zero. Grant and
        // quest start still commit together; later operations reject dead HP.
        var low=await Checks.NewPlayer(repo);await Checks.Exec(sessions,"UPDATE Characters SET Hp=20,Level=10,Exp=200 WHERE CharacterId=@id",new{id=Checks.Id(low.Character.CharacterId)});
        var dialog=(await Checks.Open(repo,low,rules,2000)).Snapshot;
        foreach(var action in new[]{NpcAction.Choose,NpcAction.Next,NpcAction.Next})dialog=(await repo.ExecuteNpcAsync(Checks.Work(low,dialog,action),rules)).Snapshot;
        var started=await repo.ExecuteNpcAsync(Checks.Work(low,dialog,NpcAction.QuestStart),rules);
        Checks.Ensure(started.Accepted&&started.Snapshot.Character.Assets.BaseState is{Hp:0,Exp:200,StatsRevision:1}&&started.Snapshot.Character.Quests.Quests.Single() is{Status:1,Record:"1"}&&
            started.Snapshot.Character.Assets.Inventory.Items.Any(i=>i.ItemId==2010000&&i.Quantity==1),"roger_low_hp_death_item_quest_atomic");
        var repeat=await repo.ExecuteNpcAsync(Checks.Work(low,dialog,NpcAction.QuestStart) with{Intent=Checks.Work(low,dialog,NpcAction.QuestStart).Intent with{OperationId=started.OperationId}},rules);
        Checks.Ensure(repeat.Snapshot.Character.Assets.BaseState.Exp==200&&repeat.Snapshot.Character.Assets.Inventory.Items.Single(i=>i.ItemId==2010000).Quantity==1,"roger_resource_death_replay_keeps_exp_and_single_apple");
        await RecordBounds(repo,sessions,rules);
    }

    private static async Task RecordBounds(GameRepository repo,IDbSessionFactory sessions,NpcRules rules)
    {
        foreach(var (record,accepted) in new[]{(new string('한',1365)+"a",true),(new string('한',1366),false),(new string('a',2049),false)})
        {
            var player=await Checks.NewPlayer(repo);
            await Checks.Exec(sessions,"INSERT INTO CharacterQuests(CharacterId,QuestId,Status,Record,Generation,CompletedAt) VALUES(@id,900002,1,@record,1,0)",new{id=Checks.Id(player.Character.CharacterId),record});
            var dialog=(await Checks.Open(repo,player,rules,2000)).Snapshot;
            foreach(var action in new[]{NpcAction.Choose,NpcAction.Next,NpcAction.Next})dialog=(await repo.ExecuteNpcAsync(Checks.Work(player,dialog,action),rules)).Snapshot;
            var work=Checks.Work(player,dialog,NpcAction.QuestStart);
            if(accepted)
            {
                var result=await repo.ExecuteNpcAsync(work,rules);
                Checks.Ensure(result.Accepted&&result.Snapshot.Character.Quests.Quests.Single(q=>q.QuestId==900002).Record==record,"quest_record_maximum_utf8_roundtrip");
            }
            else
            {
                await Checks.Reject(()=>repo.ExecuteNpcAsync(work,rules),"invalid_quest_state");
                var state=await repo.LoadNpcCharacterAsync(player.Character.CharacterId);
                Checks.Ensure(state.Assets.BaseState is{Hp:50,Exp:0,StatsRevision:0}&&state.Assets.Inventory.Revision==0&&state.Quests.Revision==0&&state.Quests.Quests.Length==1&&
                    !state.Assets.Inventory.Items.Any(i=>i.ItemId==2010000)&&await repo.FindNpcOperationAsync(work.Intent.OperationId) is null,"oversized_quest_record_rolls_back_hp_item_quest_receipt");
            }
        }
    }
}
