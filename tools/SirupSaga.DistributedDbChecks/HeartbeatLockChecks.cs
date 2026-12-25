using System.Data.Common;
using System.Diagnostics;
using Mmo.Data;
using SirupSaga.Persistence;

internal static class HeartbeatLockChecks
{
    static async Task<long> Command(DbSession session,DbTransaction transaction,string sql,object values,bool scalar=false)
    {
        await using var command=session.Connection.CreateCommand();command.Transaction=transaction;command.CommandText=sql;
        foreach(var property in values.GetType().GetProperties())
        {var parameter=command.CreateParameter();parameter.ParameterName="@"+property.Name;parameter.Value=property.GetValue(values)??DBNull.Value;command.Parameters.Add(parameter);}
        return scalar?Convert.ToInt64(await command.ExecuteScalarAsync()):await command.ExecuteNonQueryAsync();
    }
    static async Task ObserveOwnWait(IDbSessionFactory db,long holder,Task pending)
    {
        var timer=Stopwatch.StartNew();
        while(timer.ElapsedMilliseconds<2000)
        {
            long waits=await Checks.Sql(db,"SELECT COUNT(*) FROM performance_schema.data_lock_waits w JOIN performance_schema.threads b ON b.THREAD_ID=w.BLOCKING_THREAD_ID WHERE b.PROCESSLIST_ID=@holder",new{holder},true);
            if(waits>0){Checks.Ensure(!pending.IsCompleted,"heartbeat_owned_row_wait_observed");return;}
            Checks.Ensure(!pending.IsCompleted,"heartbeat_must_wait_for_owned_row");await Task.Delay(10);
        }
        throw new PersistenceException("check_heartbeat_owned_row_wait_not_observed");
    }
    public static async Task Run(GameRepository repo,IDbSessionFactory db)
    {
        if(db.Provider.Name!="mysql")return;
        async Task<(NodeIdentity Node,MapLeaseView Map)> Fixture(string label,int map)
        {
            var node=new NodeIdentity(label,Guid.NewGuid());await repo.RegisterNodeAsync(new(node,"127.0.0.1",6201,"http://127.0.0.1:6202"));
            return(node,await repo.AcquireMapLeaseAsync(node,new(1,1,map,Guid.Empty)));
        }
        var first=await Fixture("heartbeat-shared",100000013);
        await using(var held=await db.OpenAsync(CancellationToken.None))
        await using(var tx=await held.Connection.BeginTransactionAsync())
        using(var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(4)))
        {
            await Command(held,tx,"SELECT WorldId FROM SocialWorldState WHERE WorldId=1 FOR SHARE",new{},true);
            // 같은 world의 projection 공유 잠금을 유지한 상태에서도 lease 갱신이 끝나야 한다.
            await Task.WhenAll(repo.RenewNodeAsync(first.Node,timeout.Token),repo.RenewMapLeaseAsync(first.Map.Fence,timeout.Token));
            await tx.RollbackAsync();
        }
        var second=await Fixture("heartbeat-node-wait",100000014);
        await using(var held=await db.OpenAsync(CancellationToken.None))
        await using(var tx=await held.Connection.BeginTransactionAsync())
        using(var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(4)))
        {
            long holder=await Command(held,tx,"SELECT CONNECTION_ID()",new{},true);
            await Command(held,tx,"UPDATE GameNodes SET HeartbeatUntil=0 WHERE NodeId=@node",new{node=second.Node.NodeId});
            var pending=repo.RenewNodeAsync(second.Node,timeout.Token);
            await ObserveOwnWait(db,holder,pending);await tx.CommitAsync();
            await Checks.Reject(()=>pending,"node_lease_lost");
            Checks.Ensure(await Checks.Sql(db,"SELECT HeartbeatUntil FROM GameNodes WHERE NodeId=@node",new{node=second.Node.NodeId},true)==0,"waiting_expired_node_not_resurrected");
        }
        var third=await Fixture("heartbeat-map-wait",100000015);
        await using(var held=await db.OpenAsync(CancellationToken.None))
        await using(var tx=await held.Connection.BeginTransactionAsync())
        using(var timeout=new CancellationTokenSource(TimeSpan.FromSeconds(4)))
        {
            long holder=await Command(held,tx,"SELECT CONNECTION_ID()",new{},true);
            await Command(held,tx,"UPDATE MapLeases SET LeaseUntil=0 WHERE WorldId=1 AND ChannelId=1 AND MapId=@map AND InstanceId=@instance",new{map=third.Map.Location.MapId,instance=Guid.Empty.ToString("N")});
            var pending=repo.RenewMapLeaseAsync(third.Map.Fence,timeout.Token);
            await ObserveOwnWait(db,holder,pending);await tx.CommitAsync();
            await Checks.Reject(()=>pending,"map_lease_lost");
            Checks.Ensure(await Checks.Sql(db,"SELECT LeaseUntil FROM MapLeases WHERE WorldId=1 AND ChannelId=1 AND MapId=@map AND InstanceId=@instance",new{map=third.Map.Location.MapId,instance=Guid.Empty.ToString("N")},true)==0,"waiting_expired_map_not_resurrected");
        }
        var fourth=await Fixture("heartbeat-drain",100000016);
        await Task.WhenAll((Task)repo.RenewNodeAsync(fourth.Node),repo.RenewMapLeaseAsync(fourth.Map.Fence),repo.SetNodeDrainingAsync(fourth.Node,true));
        Checks.Ensure((await repo.RenewNodeAsync(fourth.Node)).Draining&&(await repo.RenewMapLeaseAsync(fourth.Map.Fence)).OwnerEpoch==fourth.Map.OwnerEpoch,"drain_existing_owner_renew_epoch_preserved");
        await Checks.Reject(()=>repo.AcquireMapLeaseAsync(fourth.Node,new(1,1,100000017,Guid.Empty)),"node_draining");
        Console.WriteLine("Heartbeat SQL PASS: projection 공유 잠금 중 갱신·관찰한 node/map 행 대기 후 만료 거절·drain과 갱신 경합·epoch 보존");
    }
}
