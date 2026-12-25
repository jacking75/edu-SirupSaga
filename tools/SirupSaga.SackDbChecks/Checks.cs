using System.Text.Json;
using System.Diagnostics;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static class Checks
{
    static void Ensure(bool value,string code){if(!value)throw new PersistenceException("check_"+code);}
    static async Task Reject(Func<Task> action,string code)
    {try{await action();}catch(PersistenceException e)when(e.Code==code){return;}throw new PersistenceException("expected_"+code);}
    static async Task<long> Sql(IDbSessionFactory sessions,string sql,object? args=null,bool scalar=false)
    {
        await using var s=await sessions.OpenAsync(CancellationToken.None);await using var c=s.Connection.CreateCommand();c.CommandText=sql;
        if(args is not null)foreach(var p in args.GetType().GetProperties()){var v=c.CreateParameter();v.ParameterName="@"+p.Name;v.Value=p.GetValue(args)??DBNull.Value;c.Parameters.Add(v);}
        return scalar?Convert.ToInt64(await c.ExecuteScalarAsync()):await c.ExecuteNonQueryAsync();
    }
    static async Task SetItems(IDbSessionFactory sessions,string character,IEnumerable<InventoryItem> items)
    {
        string cid=Guid.Parse(character).ToString("N");await Sql(sessions,"DELETE FROM InventoryItems WHERE CharacterId=@cid",new{cid});
        foreach(var item in items)await Sql(sessions,"INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@id,@cid,@itemId,@category,@slot,@quantity,@flags,@expires,@upgrades,@scroll,@stats)",
            new{id=item.InstanceId.ToString("N"),cid,itemId=item.ItemId,category=item.Category,slot=item.Slot,quantity=item.Quantity,flags=item.Flags,expires=item.ExpiresAt,upgrades=item.UpgradeSlots,scroll=item.ScrollLevel,stats=JsonSerializer.Serialize(item.Stats)});
    }
    public static async Task Run(GameRepository repo,IDbSessionFactory sessions,ContentCatalog content,DbOptions database)
    {
        var location=new CombatLocation(1,1,100000000,Guid.Empty);
        InventoryItem Bag(int id=2100000,int qty=5,int slot=1)=>content.Items.CreateItem(id,qty,Guid.NewGuid(),_=>0) with{Slot=slot};
        async Task<(CombatOwner Owner,InventoryItem Bag)> Player(int item=2100000,bool distributed=false,MapLeaseFence? fence=null)
        {
            string name="sa"+Guid.NewGuid().ToString("N")[..10],password=Guid.NewGuid().ToString("N");
            var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);
            var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);await repo.ConsumeTicketAsync(ticket.Ticket,1);
            var active=distributed?await repo.ActivateDistributedAndLoadAsync(ticket.AdmissionId,fence!.Owner,fence):await repo.ActivateAndLoadAsync(ticket.AdmissionId,"sack-check");
            var bag=Bag(item);await SetItems(sessions,character.CharacterId,[bag]);
            return(new(character.CharacterId,ticket.AdmissionId,active.Lease.OwnerNodeId,active.Lease.OwnerEpoch),bag);
        }
        async Task<InventoryOperationCommand> Work(CombatOwner owner,InventoryItem bag,MapLeaseFence? fence=null)
        {
            var asset=await repo.LoadAssetCharacterAsync(owner.CharacterId);
            return new(new(Guid.NewGuid(),asset.Inventory.Revision,InventoryAction.Use,bag.InstanceId,0,0,Guid.Empty,0),owner,location,
                new(asset.EffectiveStats.Hp,asset.EffectiveStats.Mp),asset.BaseState.StatsRevision,Guid.NewGuid(),0,300,fence);
        }
        Task<InventoryOperationReceipt> Commit(InventoryOperationCommand c)=>repo.ExecuteInventoryAsync(c,sackContent:content);
        long calls=0;var one=Bag();var snapshot=new InventorySnapshot(0,new(),[one]);
        foreach(int roll in new[]{0,1,99})
        {
            calls=0;var plan=content.Items.PlanSack(snapshot,one.InstanceId,new(40,40),0,max=>{calls++;Ensure(max==100,"roll_bound");return roll;});
            Ensure(calls==1 && plan.Roll==roll && plan.MobIds.SequenceEqual(roll<=1?new[]{100100,5100001}:new[]{100100}) && plan.Inventory.Snapshot.Items.Single().Quantity==4,"inclusive_shared_one_roll_"+roll);
        }
        var zero=Bag(2100001);var zeroPlan=content.Items.PlanSack(new(0,new(),[zero]),zero.InstanceId,new(40,40),0,_=>99);
        Ensure(zeroPlan.MobIds.Length==0&&zeroPlan.Inventory.Snapshot.Items.Single().Quantity==4,"zero_spawn_still_consumes_one");
        Console.WriteLine("S5 one-roll inclusive0/1/99 multi-selection/zero-consume PASS");

        var p=await Player();var command=await Work(p.Owner,p.Bag);
        var results=await Task.WhenAll(Enumerable.Range(0,4).Select(_=>Commit(command)));
        var first=results.Single(r=>!r.Replayed);var seeds=first.Sack!.Seeds;
        Ensure(results.All(r=>r.Accepted&&r.Sack!.Roll==first.Sack.Roll&&r.Character.Inventory.Items.Single().Quantity==4)&&seeds.Length>=1,
            "concurrent_same_id_roll_once_consume_once");
        Ensure(await Sql(sessions,"SELECT COUNT(*) FROM SackMobSeeds WHERE OperationId=@op",new{op=command.Intent.OperationId.ToString("N")},true)==seeds.Length,"fixed_seed_once");
        await Reject(()=>Commit(command with{Intent=command.Intent with{ExpectedRevision=99}}),"inventory_payload_conflict");
        var second=await Commit(await Work(p.Owner,p.Bag));var query=await repo.QueryInventoryAsync(new(command.Intent,p.Owner,location));
        Ensure(query.Status=="Committed"&&query.Receipt!.Character.Inventory.Items.Single().Quantity==4&&query.Character.Inventory.Items.Single().Quantity==3&&
            (await Commit(command)).Replayed,"original_receipt_current_query_no_consumption");
        var race=await Work(p.Owner,p.Bag);var raced=await Task.WhenAll(Commit(race),Commit(race with{Intent=race.Intent with{OperationId=Guid.NewGuid()}}));
        Ensure(raced.Count(r=>r.Accepted)==1&&raced.Count(r=>!r.Accepted&&r.Code=="inventory_revision_conflict"&&r.Sack is null)==1,"same_revision_one_consume");
        Console.WriteLine("S5 concurrent receipt/current-query/revision CAS PASS");
        if(!content.Items.ContainsDefinition(2100002))Console.WriteLine("S5 SKIP missing-mob-content: 운영 콘텐츠에 몬스터 정의가 빠진 소환가방이 없다.");

        foreach(string rejection in new[]{"missing","full","dead","stale","expired"}.Where(name=>name!="missing"||content.Items.ContainsDefinition(2100002)))
        {
            var bad=await Player(rejection=="missing"?2100002:2100000);var work=await Work(bad.Owner,bad.Bag);
            if(rejection=="full")work=work with{SackLiveMobCount=256};
            if(rejection=="dead")work=work with{CurrentVitals=new(0,40)};
            if(rejection=="stale")work=work with{ExpectedStatsRevision=99};
            if(rejection=="expired")await SetItems(sessions,bad.Owner.CharacterId,[bad.Bag with{ExpiresAt=1}]);
            var result=await Commit(work);var after=await repo.LoadAssetCharacterAsync(bad.Owner.CharacterId);
            Ensure(!result.Accepted&&result.Sack is null&&await Sql(sessions,"SELECT COUNT(*) FROM SackMobSeeds WHERE OperationId=@op",new{op=work.Intent.OperationId.ToString("N")},true)==0,
                rejection+"_no_seed");
            Ensure(rejection=="expired"?after.Inventory.Items.Length==0:after.Inventory.Items.Single().Quantity==5,rejection+"_no_consume_or_expiry_cleanup");
            Ensure(result.Code==(rejection switch{"missing"=>"sack_mob_content_missing","full"=>"sack_map_full","dead"=>"item_not_sack",_=>"inventory_revision_conflict"}),rejection+"_code");
        }
        Console.WriteLine("S5 missing-content/full/dead/stale/expiry rollback PASS");

        var seed=seeds.First(s=>s.TemplateId==100100);var asset=await repo.LoadAssetCharacterAsync(p.Owner.CharacterId);
        var kill=new KillRewardCommand(Guid.NewGuid(),Guid.NewGuid(),location,seed.TemplateId,
            [new(p.Owner,content.Combat.Mob(seed.TemplateId).MaxHp,asset.EffectiveStats.Hp,asset.EffectiveStats.Mp,asset.BaseState.StatsRevision)],[],SackSpawnId:seed.SpawnId);
        await Reject(()=>repo.CommitKillRewardAsync(kill with{Participants=[kill.Participants.Single() with{ExpectedStatsRevision=99}]},content.Combat),"stats_revision_conflict");
        Ensure(await Sql(sessions,"SELECT COUNT(*) FROM SackMobSeeds WHERE SpawnId=@id AND Status='Alive'",new{id=seed.SpawnId.ToString("N")},true)==1,"failed_kill_keeps_alive");
        var reward=await repo.CommitKillRewardAsync(kill,content.Combat);var replay=await repo.CommitKillRewardAsync(kill,content.Combat);
        Ensure(reward.Characters.Single().State.Exp==replay.Characters.Single().State.Exp&&await Sql(sessions,"SELECT COUNT(*) FROM CombatKills WHERE KillRewardId=@id",new{id=kill.KillRewardId.ToString("N")},true)==1,"kill_reward_replay_once");
        var current=await repo.LoadAssetCharacterAsync(p.Owner.CharacterId);
        await Reject(()=>repo.CommitKillRewardAsync(kill with{KillRewardId=Guid.NewGuid(),Participants=[kill.Participants.Single() with{ExpectedStatsRevision=current.BaseState.StatsRevision}]},content.Combat),"sack_spawn_already_killed");
        var live=await new GameRepository(sessions,content.Items,content.Abilities).LoadLocalSackMobSeedsAsync(p.Owner,location);
        Ensure(!live.Any(s=>s.SpawnId==seed.SpawnId)&&live.Length>0,"restart_alive_only_killed_no_respawn");
        Console.WriteLine("S5 seed kill/EXP atomic replay/new-id denial/repository-restart PASS");

        var node=new NodeIdentity("sack-node",Guid.NewGuid());await repo.RegisterNodeAsync(new(node,"127.0.0.1",6691,"http://127.0.0.1:6692"));
        var map=await repo.AcquireMapLeaseAsync(node,location);var dp=await Player(distributed:true,fence:map.Fence);var dw=await Work(dp.Owner,dp.Bag,map.Fence);
        await Reject(()=>Commit(dw with{SackMapFence=null}),"sack_map_fence_required");
        await Reject(()=>Commit(dw with{SackMapFence=map.Fence with{OwnerEpoch=map.OwnerEpoch+1}}),"map_lease_lost");
        var spawned=await Commit(dw);Ensure(spawned.Sack!.Seeds.All(s=>s.SourceNodeId==node.OwnerId&&s.SourceMapEpoch==map.OwnerEpoch),"source_fence_persisted");
        Ensure((await repo.LoadSackMobSeedsAsync(map.Fence)).Any(s=>s.SpawnId==spawned.Sack.Seeds[0].SpawnId),"current_map_load");
        await Sql(sessions,"UPDATE GameNodes SET HeartbeatUntil=0 WHERE NodeId=@id",new{id=node.NodeId});
        var replacement=new NodeIdentity(node.NodeId,Guid.NewGuid());await repo.RegisterNodeAsync(new(replacement,"127.0.0.1",6691,"http://127.0.0.1:6692"));
        var nextMap=await repo.AcquireMapLeaseAsync(replacement,location);
        await Reject(()=>repo.LoadSackMobSeedsAsync(map.Fence),"node_lease_lost");
        var recovered=await repo.LoadSackMobSeedsAsync(nextMap.Fence);
        Ensure(nextMap.OwnerEpoch==map.OwnerEpoch+1&&recovered.Any(s=>s.SpawnId==spawned.Sack.Seeds[0].SpawnId)&&!recovered.Any(s=>s.SpawnId==seed.SpawnId),"new_incarnation_same_alive_seeds");
        Console.WriteLine("S5 distributed required fence/old epoch/new incarnation restore PASS");

        if(Environment.GetEnvironmentVariable("SackLegacyWriterDll") is{} writer)
        {
            var legacy=await Player();var state=await repo.LoadAssetCharacterAsync(legacy.Owner.CharacterId);
            var legacyCommand=new KillRewardCommand(Guid.NewGuid(),Guid.NewGuid(),location,100100,
                [new(legacy.Owner,3,state.EffectiveStats.Hp,state.EffectiveStats.Mp,state.BaseState.StatsRevision)],[]);
            var start=new ProcessStartInfo("dotnet"){UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true,RedirectStandardError=true};
            start.ArgumentList.Add(Path.GetFullPath(writer));
            start.Environment["SackLegacyConnection"]=database.ConnectionString;
            start.Environment["SackLegacyProvider"]=sessions.Provider.Name=="mysql"?"MySql":"Sqlite";
            start.Environment["SackLegacyContent"]=Path.GetFullPath(Environment.GetEnvironmentVariable("SackContentRoot")??"content");
            start.Environment["SackLegacyCommand"]=JsonSerializer.Serialize(legacyCommand);
            using var process=Process.Start(start)??throw new PersistenceException("legacy_writer_start_failed");
            var output=process.StandardOutput.ReadToEndAsync();var error=process.StandardError.ReadToEndAsync();
            try{await process.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(15));}
            catch{if(!process.HasExited)process.Kill(true);throw;}
            var diagnostic=await error;
            if(process.ExitCode!=0)
                foreach(var line in diagnostic.Split('\n').Where(line=>line.StartsWith("S5 legacy FAIL",StringComparison.Ordinal)||line.TrimStart().StartsWith("at ",StringComparison.Ordinal)))
                    Console.Error.WriteLine(line.TrimEnd());
            Ensure(process.ExitCode==0,"legacy_writer_exit");Console.Write(await output);
            var before=await repo.LoadAssetCharacterAsync(legacy.Owner.CharacterId);
            var old=await repo.CommitKillRewardAsync(legacyCommand,content.Combat);
            var after=await repo.LoadAssetCharacterAsync(legacy.Owner.CharacterId);
            Ensure(before.BaseState==after.BaseState&&before.Inventory.Revision==after.Inventory.Revision&&old.Characters.Single().State.Exp==before.BaseState.Exp,
                "pre_sack_hash_original_receipt_no_reward_again");
            Console.WriteLine("S5 old 026/027 DLL receipt -> current DLL original-ID replay/hash/assets preserved PASS");
        }
    }
}
