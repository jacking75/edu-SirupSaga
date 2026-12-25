using Mmo.Core;
using SirupSaga.Persistence;
using SirupSaga.Transport;

namespace SirupSaga.GameNode;

public sealed partial class FrameRuntime
{
    private sealed record WorldAdminForwardRequest(WorldAdminForwardCommand Command,TaskCompletionSource<WorldAdminExecution> Completion);
    private sealed class WorldAdminForwardWork(WorldAdminForwardCommand command,TaskCompletionSource<WorldAdminExecution> completion)
    {
        public readonly WorldAdminForwardCommand Command=command;
        public readonly List<TaskCompletionSource<WorldAdminExecution>> Waiters=[completion];
    }
    private readonly MpscInbox<WorldAdminForwardRequest> _adminForwardInput=new(128);
    private readonly Dictionary<Guid,WorldAdminForwardWork> _adminForwardWorks=[];
    public bool TryEnqueueWorldAdmin(WorldAdminForwardCommand command,TaskCompletionSource<WorldAdminExecution> completed)
        =>_adminForwardInput.TryEnqueue(new(command,completed));
    private static bool SameForward(WorldAdminForwardCommand a,WorldAdminForwardCommand b)=>a.SourceOwner==b.SourceOwner&&a.SourceLocation==b.SourceLocation&&a.Command==b.Command&&a.TargetOwner==b.TargetOwner&&a.TargetLocation==b.TargetLocation;
    private void AdminForwardedCommands()
    {
        int count=Math.Min(_adminForwardInput.ApproxCount,128);
        for(int index=0;index<count&&_adminForwardInput.TryDequeue(out var request);++index)
        {
            var command=request.Command;Guid operation=command.Command.OperationId;
            if(_adminForwardWorks.TryGetValue(operation,out var pending))
            {if(!SameForward(pending.Command,command))request.Completion.TrySetException(new PersistenceException("p14_payload_conflict"));else if(pending.Waiters.Count<8)pending.Waiters.Add(request.Completion);else request.Completion.TrySetException(new PersistenceException("admin_asset_busy"));continue;}
            var target=_sessions.Values.Where(p=>p.Lease is not null&&!p.Closing&&!p.TransferFrozen&&!p.LeaseFailed&&p.Fighter is not null&&
                p.Binding.CharacterId==Guid.Parse(command.TargetOwner.CharacterId)&&p.Lease.OwnerEpoch==command.TargetOwner.OwnerEpoch&&p.Binding.AdmissionId==Guid.Parse(command.TargetOwner.AdmissionId)&&command.TargetOwner.NodeId==_nodeId&&Location(p.Fighter.MapKey)==command.TargetLocation).MaxBy(p=>p.Binding.SessionGeneration);
            if(target is null){request.Completion.TrySetException(new PersistenceException("admin_target_route_conflict"));continue;}
            if(target.AssetOperation is not null||target.PendingIo is not null||target.Fighter!.AbilityContact is not null||target.Fighter.AbilityHitRecovery is not null||target.Fighter.AbilityComboHit is not null||target.Fighter.AbilityDropHit is not null||HasUnresolvedKill(target.Fighter)||NpcTransitionPending(target)||_assetOperations.ContainsKey(operation))
            {request.Completion.TrySetException(new PersistenceException("admin_asset_busy"));continue;}
            var fighter=target.Fighter;var actor=new AdminActor(Owner(target),Location(fighter.MapKey),new(fighter.Stats.Hp,fighter.Stats.Mp),fighter.StatsRevision,fighter.Inventory!.Revision,fighter.Abilities.SkillRevision,fighter.Abilities.EffectRevision,fighter.X,fighter.Y);
            _adminForwardWorks.Add(operation,new(command,request.Completion));
            Reserve(new(operation,"world-admin",[Participant(target)],async()=>await _repository.ExecuteWorldAdminAsync(command.SourceOwner,command.SourceLocation,command.Command,[actor],_content,mapCapture:command.SourceMap),async()=>await _repository.QueryWorldAdminOperationAsync(operation,command.SourceOwner,command.SourceLocation)){Map=fighter.MapKey});
        }
    }
    private bool ApplyForwardedAdmin(AssetOperation operation,WorldAdminExecution execution)
    {
        if(!_adminForwardWorks.Remove(operation.Id,out var work))return false;
        if(!execution.Replayed&&execution.Receipt.Accepted)foreach(var effect in execution.Receipt.Effects)_worldAdminEffects.Enqueue((operation.Id,effect));
        foreach(var waiter in work.Waiters)waiter.TrySetResult(execution);
        return true;
    }
    private bool RejectForwardedAdmin(Guid operation,string code)
    {
        if(!_adminForwardWorks.Remove(operation,out var work))return false;
        foreach(var waiter in work.Waiters)waiter.TrySetException(new PersistenceException(code));return true;
    }
    private async Task<WorldAdminExecution> ForwardWorldAdmin(CombatOwner owner,CombatLocation location,WorldAdminCommand command,WorldAdminMapCapture capture)
    {
        var route=await _repository.ResolveWorldAdminTargetAsync(owner,location,command);
        if(route.Owner.NodeId==_nodeId)throw new PersistenceException("admin_target_owner_required");
        try{return await _coordinatorClient.PostAsync<WorldAdminExecution>(route.Node.HttpBase,"/internal/admin/execute",new WorldAdminForwardCommand(owner,location,command,route.Owner,route.Location,capture with{Mobs=[]}))??throw new IOException("admin_forward_missing_result");}
        catch(ServiceResponseException error)when(error.Code is not("service_unavailable" or "node_not_ready" or "admin_forward_queue_full")){throw new PersistenceException(error.Code);}
    }
}
