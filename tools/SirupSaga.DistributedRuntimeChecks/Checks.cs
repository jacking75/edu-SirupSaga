using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static class Checks
{
    internal static void Check(bool condition, string code) { if (!condition) throw new PersistenceException("runtime_" + code); }
    internal static async Task<long> Sql(IDbSessionFactory sessions, string sql, object? args = null, bool scalar = false,CancellationToken ct=default)
    {
        await using var s = await sessions.OpenAsync(ct); await using var c = s.Connection.CreateCommand(); c.CommandText = sql;
        if (args is not null) foreach (var p in args.GetType().GetProperties()) { var parameter = c.CreateParameter(); parameter.ParameterName = "@" + p.Name; parameter.Value = p.GetValue(args) ?? DBNull.Value; c.Parameters.Add(parameter); }
        return scalar ? Convert.ToInt64(await c.ExecuteScalarAsync(ct)) : await c.ExecuteNonQueryAsync(ct);
    }
    static async Task Reject(Func<Task> action, params string[] codes)
    { try { await action(); } catch (PersistenceException e) when (codes.Contains(e.Code)) { return; } throw new PersistenceException("runtime_old_owner_write_allowed"); }
    public static async Task Run(GameRepository repo, IDbSessionFactory sessions, ContentCatalog content, Services services,bool crashes=false,bool routes=false,bool databaseOutage=false,bool instances=false,bool commitResponseHold=false,bool supersession=false)
    {
        for (int retry = 0; retry < 50 && await Sql(sessions, "SELECT COUNT(*) FROM MapLeases WHERE WorldId=1 AND MapId=100000000 AND ChannelId IN(1,2)", scalar: true) < 2; retry++) await Task.Delay(100);
        Check(await Sql(sessions, "SELECT COUNT(*) FROM MapLeases WHERE WorldId=1 AND ChannelId=1 AND MapId=100000000 AND OwnerNodeId='node-a'", scalar: true) == 1 && await Sql(sessions, "SELECT COUNT(*) FROM MapLeases WHERE WorldId=1 AND ChannelId=2 AND MapId=100000000 AND OwnerNodeId='node-b'", scalar: true) == 1, "configured_channel_map_owners");
        await using var a = new Player(); await using var b = new Player(); await a.Create("pa"); await b.Create("pb");
        var cid = Guid.Parse(a.Character.CharacterId).ToString("N");
        await Sql(sessions, "UPDATE Characters SET Hp=37,Mesos=123456 WHERE CharacterId=@cid", new { cid });
        var definition = content.Items.Definitions.First(d => d.Category == 1 && d.CanDrop && !new[] { 1040002, 1060002, 1072001, 1302000 }.Contains(d.ItemId));
        var gear = content.Items.CreateItem(definition.ItemId, 1, Guid.NewGuid(), _ => 0) with { Slot = 1, ScrollLevel = 2, UpgradeSlots = 2, Stats = new(Strength: 13, MaxHp: 7) };
        await Sql(sessions, "INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@instance,@cid,@item,1,1,1,@flags,@expires,2,2,@stats)", new { instance = gear.InstanceId.ToString("N"), cid, item = gear.ItemId, flags = gear.Flags, expires = gear.ExpiresAt, stats = JsonSerializer.Serialize(gear.Stats) });
        var skill = content.Abilities.Definitions.First(d => d.Executable && d.Effect == AbilityEffect.Buff && d.StackGroup.Length > 0);
        var clock = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var buff = new AbilityBuff(Guid.NewGuid(), a.Character.CharacterId, skill.SkillId, 1, skill.StackGroup, clock, clock + 300000, Guid.NewGuid(), content.Abilities.Version, new(PhysicalDefense: 9));
        await Sql(sessions, "INSERT INTO CharacterBuffs(CharacterId,InstanceId,SourceCharacterId,SkillId,Level,StackGroup,StartedAt,ExpiresAt,OperationId,RulesVersion,AppliedJson) VALUES(@cid,@instance,@cid,@skill,1,@stack,@started,@expires,@operation,@rules,@json)",
            new { cid, instance = buff.InstanceId.ToString("N"), skill = buff.SkillId, stack = buff.StackGroup, started = buff.StartedAt, expires = buff.ExpiresAt, operation = buff.OperationId.ToString("N"), rules = buff.RulesVersion, json = JsonSerializer.Serialize(buff) });
        await a.Join(content, 1); await b.Join(content, 2);
        Console.WriteLine("Runtime checkpoint: selected channel1/channel2 two-node entry");
        Check(a.Auth.ChannelId == 1 && b.Auth.ChannelId == 2 && a.Map.OwnerEpoch == a.Auth.OwnerEpoch && b.Map.OwnerEpoch == b.Auth.OwnerEpoch, "explicit_channel_entry");
        Check(a.Inventory.Stats.Hp == 37 && a.Inventory.Stats.Mesos == 123456 && a.Inventory.Items.Any(i => i.InstanceId == gear.InstanceId && i.Stats.Strength == 13 && i.ScrollLevel == 2), "initial_asset_fixture");
        Check(a.Ability.Buffs.Any(v => v.InstanceId == buff.InstanceId && v.OperationId == buff.OperationId), "initial_buff_fixture");
        Check((await services.NodeStatus(6503)).Sessions == 1 && (await services.NodeStatus(6505)).Sessions == 1, "initial_two_node_sessions");
        async Task Chat(Player sender, Player receiver, int scope, string text, string target = "")
        {
            var intent = sender.Chat(scope, text, target); await sender.Send(PacketId.SocialUse, sender.Use(intent));
            var result = await sender.Wait<SocialResult>(r => r.OperationId == intent.OperationId && r.Code != "Pending"); Check(result.Accepted, "chat_" + result.Code);
            var received = await receiver.Wait<SocialChat>(r => r.MessageId == intent.OperationId); Check(received.Text == text && received.SenderCharacterId == Guid.Parse(sender.Character.CharacterId), "cross_node_chat_authority");
            await receiver.Send(PacketId.SocialAck, new SocialAck { EventId = received.EventId, MapId = receiver.Map.MapId, BaselineId = receiver.Map.BaselineId, SessionGeneration = receiver.Auth.SessionGeneration, OwnerEpoch = receiver.Map.OwnerEpoch });
        }
        await Chat(a, b, 1, "노드간 월드 채팅이다."); await Chat(b, a, 2, "노드간 귓속말이다.", a.Character.Name);
        Console.WriteLine("Runtime checkpoint: cross-node world/whisper chat");
        var before = await repo.LoadAssetCharacterAsync(a.Character.CharacterId); long oldEpoch = a.Map.OwnerEpoch, oldBaseline = a.Map.BaselineId;
        var transferId = Guid.NewGuid();
        var responseGate=commitResponseHold?services.CoordinatorProxy.Arm("/internal/transfers/commit",response:true):null;
        long deferralsBefore=responseGate==null?0:await services.HeartbeatDeferrals(6503);
        await a.Send(PacketId.TransferUse, new TransferUse { TransferId = transferId, TargetChannelId = 2, TargetMapId = 0, MapId = a.Map.MapId, BaselineId = a.Map.BaselineId, SessionGeneration = a.Auth.SessionGeneration, OwnerEpoch = a.Map.OwnerEpoch });
        if(responseGate!=null)
        {
            await responseGate.Arrived.Task.WaitAsync(TimeSpan.FromSeconds(10));
            Check((await repo.QueryTransferAsync(transferId))!.State=="OwnerTransferred","SQL_commit_before_source_reply");
            bool observed=false;
            for(int i=0;i<60;i++)
            {observed=await services.HeartbeatDeferrals(6503)>deferralsBefore;if(observed)break;await Task.Delay(50);}
            Check(observed,"source_heartbeat_fence_callback_before_commit_response");services.CoordinatorProxy.Disarm(responseGate);
            Console.WriteLine("Runtime checkpoint: actual source heartbeat deferral counter increased before SQL commit HTTP response release");
        }
        TransferResult committed;
        try{committed=await a.Wait<TransferResult>(r=>r.TransferId==transferId&&r.Accepted&&r.State=="OwnerTransferred");}
        catch{var d=await repo.QueryTransferAsync(transferId);Console.WriteLine("Initial transfer diagnosis: "+(d?.State??"absent")+" wire="+string.Join(",",a.Seen.OfType<TransferResult>().Select(r=>r.State+":"+r.Code)));throw;}
        Check(committed.ChannelId == 2 && committed.OwnerEpoch > oldEpoch && committed.RouteEpoch >= 2, "committed_wire_owner_route");
        a.Map = await a.Wait<MapEnter>(m => m.ChannelId == 2 && m.OwnerEpoch == committed.OwnerEpoch);
        Check(a.Map.BaselineId > oldBaseline && a.Map.ContentHash == content.Hash, "same_socket_new_baseline");
        var targetActors = new List<ActorView>();
        for (int chunk = 0; chunk < a.Map.ChunkCount; chunk++)
            targetActors.AddRange((await a.Wait<SnapshotChunk>(s => s.SnapshotId == a.Map.SnapshotId && s.ChannelId == 2)).Actors);
        Check(targetActors.Count(v => v.Name == a.Character.Name) == 1 && targetActors.Count(v => v.Name == b.Character.Name) == 1, "target_baseline_exactly_one_actor_each");
        var activated = await a.Wait<TransferResult>(r => r.TransferId == transferId && r.Accepted && r.State == "Activated");
        Console.WriteLine("Runtime checkpoint: same WebSocket target Activated");
        Console.WriteLine($"Runtime activated fences: mapEpoch={a.Map.OwnerEpoch} resultEpoch={activated.OwnerEpoch} mapBaseline={a.Map.BaselineId} resultBaseline={activated.BaselineId} authGeneration={a.Auth.SessionGeneration} resultGeneration={activated.SessionGeneration}");
        Check(activated.OwnerEpoch == a.Map.OwnerEpoch && activated.BaselineId == a.Map.BaselineId && activated.SessionGeneration == a.Auth.SessionGeneration, "actor_installed_before_activated");
        await a.RequestAssets();
        Check(a.Inventory.Stats.Hp == 37 && a.Inventory.Stats.Mesos == 123456 && a.Inventory.Items.Any(i => i.InstanceId == gear.InstanceId && i.Stats.Strength == 13 && i.ScrollLevel == 2 && i.UpgradeSlots == 2), "handoff_HP_mesos_rolled_item_preserved");
        Check(a.Ability.Buffs.Any(v => v.InstanceId == buff.InstanceId && v.OperationId == buff.OperationId && v.ExpiresAt == buff.ExpiresAt && v.Bonuses.PhysicalDefense == 9), "handoff_buff_identity_and_expiry_preserved");
        var after = await repo.LoadAssetCharacterAsync(a.Character.CharacterId);
        Check(after.BaseState.Hp == 37 && after.BaseState.Mesos == 123456 && after.Inventory.Items.Single(i => i.InstanceId == gear.InstanceId) == before.Inventory.Items.Single(i => i.InstanceId == gear.InstanceId) && after.Abilities!.Buffs.Single().InstanceId == buff.InstanceId, "SQL_matches_target_full");
        var receipt = (await repo.QueryTransferAsync(transferId))!;
        Check(receipt.State == "Activated" && receipt.TargetOwnerEpoch == committed.OwnerEpoch && receipt.RouteEpoch == committed.RouteEpoch && receipt.TargetMap.Owner.NodeId == "node-b", "durable_target_receipt");
        Check(await Sql(sessions, "SELECT COUNT(*) FROM ChannelAdmissions WHERE CharacterId=@cid AND State='active'", new { cid }, true) == 1 && await Sql(sessions, "SELECT Active FROM Channels WHERE WorldId=1 AND ChannelId=1", scalar: true) == 0 && await Sql(sessions, "SELECT Active FROM Channels WHERE WorldId=1 AND ChannelId=2", scalar: true) == 2 && await Sql(sessions, "SELECT SUM(Pending) FROM Channels WHERE WorldId=1", scalar: true) == 0, "single_owner_and_atomic_channel_counts");
        for (int retry = 0; retry < 40 && (await services.NodeStatus(6503)).Sessions != 0; retry++) await Task.Delay(50);
        Check((await services.NodeStatus(6503)).Sessions == 0 && (await services.NodeStatus(6505)).Sessions == 2, "source_detached_target_single_actor_session");
        await Reject(() => repo.SaveAndReleaseAsync(a.Character.CharacterId, oldEpoch, before.BaseState, Guid.NewGuid().ToString("D")), "lease_lost");
        await a.Send(PacketId.Ping, new Ping { Label = "same WS after node handoff" }); await a.Wait<Pong>(p => p.Label == "same WS after node handoff");
        await Chat(a, b, 0, "인계 후 같은 채널 지역 채팅이다.");
        await services.KillNode(6503);
        await a.Send(PacketId.Ping, new Ping { Label = "source down after committed handoff" }); await a.Wait<Pong>(p => p.Label == "source down after committed handoff");
        await Chat(b, a, 1, "source 종료 뒤 target 대화다.");
        Check((await services.NodeStatus(6505)).Sessions == 2 && (await repo.QueryTransferAsync(transferId))!.State == "Activated", "source_crash_postcommit_target_still_authoritative");
        Console.WriteLine("Runtime checkpoint: actual source process kill after commit preserves target socket/actor/chat");
        if(crashes) await CrashChecks(repo,sessions,content,services,a,b,transferId,gear.InstanceId,buff.InstanceId);
        if(routes||databaseOutage||instances||supersession)
        {
            if(!crashes)
            {
                await services.RestartNode(6503);
                for(int i=0;i<250;i++)
                {if(await Sql(sessions,"SELECT COUNT(*) FROM MapLeases m JOIN GameNodes n ON n.NodeId=m.OwnerNodeId AND n.Incarnation=m.OwnerIncarnation WHERE m.ChannelId=1 AND m.MapId=100000000 AND n.NodeId='node-a' AND n.Incarnation<>@inc",new{inc=receipt.SourceMap.Owner.Incarnation.ToString("N")},true)==1)break;await Task.Delay(100);}
            }
            if(routes)await RouteChecks.Run(repo,sessions,content,services,a,b);
            if(databaseOutage)await DatabaseOutageChecks.Run(repo,sessions,content,services,a);
            if(instances)await InstanceChecks.Run(repo,sessions,content,services);
            if(supersession)await SupersessionChecks.Run(repo,sessions,content,services,a,b);
        }
        await a.Send(PacketId.LeaveWorld, new LeaveWorld()); Check((await a.Wait<LeaveResult>()).Saved, "target_saved_leave");
        await b.Send(PacketId.LeaveWorld, new LeaveWorld()); Check((await b.Wait<LeaveResult>()).Saved, "peer_saved_leave");
        Check(await Sql(sessions, "SELECT SUM(Active+Pending) FROM Channels WHERE WorldId=1", scalar: true) == 0, "end_counters_released");
    }
    static async Task CrashChecks(GameRepository repo,IDbSessionFactory sessions,ContentCatalog content,Services services,Player a,Player b,Guid transferId,Guid itemId,Guid buffId)
    {
        var old=(await repo.QueryTransferAsync(transferId))!;
        await services.KillNode(6505);a.ResetSocket();b.ResetSocket();
        await a.RejectResume(transferId,1,"transfer_recovery_channel_mismatch");
        await a.RejectResume(transferId,2,"transfer_target_still_live");
        await services.RestartNode(6505);
        for(int i=0;i<250;i++)
        {
            try{var route=await repo.ResolveMapRouteAsync(old.TargetMap.Location);if(route.Node.Identity.Incarnation!=old.TargetMap.Owner.Incarnation)break;}
            catch(PersistenceException e)when(e.Code=="no_available_node"){}
            await Task.Delay(100);
        }
        await services.KillGateway();await services.RestartGateway();
        var ticket=await a.IssueResume(transferId,2);
        Check(ticket.OwnerEpoch>old.TargetOwnerEpoch && ticket.RouteEpoch>old.RouteEpoch,"recovery_owner_route_advanced");
        try{await a.Authenticate(content,ticket.Ticket);}
        catch
        {
            Console.WriteLine("Resume diagnosis: claims="+await Sql(sessions,"SELECT COUNT(*) FROM TransferResumeClaims",scalar:true)+" consumed="+await Sql(sessions,"SELECT COUNT(*) FROM TransferResumeTickets WHERE ConsumedAt IS NOT NULL",scalar:true)+" owner="+await Sql(sessions,"SELECT OwnerEpoch FROM CharacterLeases WHERE CharacterId=@cid",new{cid=Guid.Parse(a.Character.CharacterId).ToString("N")},true)+" sessions="+(await services.NodeStatus(6505)).Sessions);
            throw;
        }
        var result=await a.Wait<TransferResult>(r=>r.TransferId==transferId&&r.State=="Activated"&&r.Accepted);
        Check(a.Auth.Accepted&&a.Map.ChannelId==2&&a.Map.OwnerEpoch==ticket.OwnerEpoch&&result.OwnerEpoch==ticket.OwnerEpoch,"resume_new_WS_activated");
        await a.RequestAssets();
        Check(a.Inventory.Stats.Hp==37&&a.Inventory.Stats.Mesos==123456&&a.Inventory.Items.Any(i=>i.InstanceId==itemId&&i.Stats.Strength==13)&&a.Ability.Buffs.Any(v=>v.InstanceId==buffId),"target_crash_assets_buff_preserved");
        await a.RejectResume(transferId,2,"resume_owner_already_claimed");
        await using(var replay=new Player()){await replay.RejectTicket(content,ticket.Ticket);}
        Check(await Sql(sessions,"SELECT COUNT(*) FROM TransferResumeClaims",scalar:true)==1,"resume_claim_single_after_real_WS_replay");
        await b.Join(content,2);
        Check((await services.NodeStatus(6505)).Sessions==2,"resume_one_actor_each");
        Console.WriteLine("Runtime checkpoint: actual target crash/new incarnation/explicit-channel resume/new WS/claim/asset preservation");
        await services.RestartNode(6503);
        var coord=await services.Signed<CoordinatorFence>("/internal/coordinator/fence",new {worldId=1});
        await services.KillWorld();
        await a.Send(PacketId.Ping,new Ping{Label="Coordinator process down existing owner"});await a.Wait<Pong>(p=>p.Label=="Coordinator process down existing owner");
        var nextId=Guid.NewGuid();var owner=a.Map.OwnerEpoch;
        await a.Send(PacketId.TransferUse,new TransferUse{TransferId=nextId,TargetChannelId=1,MapId=a.Map.MapId,BaselineId=a.Map.BaselineId,SessionGeneration=a.Auth.SessionGeneration,OwnerEpoch=owner});
        await services.RestartWorld();
        // 새 Coordinator는 죽은 프로세스의 lease가 만료된 뒤에야 소유자가 된다. health 응답만으로는 획득을 알 수 없다.
        CoordinatorFence nextCoord;var acquireDeadline=Environment.TickCount64+30_000;
        while(true)
        {
            try{nextCoord=await services.Signed<CoordinatorFence>("/internal/coordinator/fence",new {worldId=1});break;}
            catch(PersistenceException error)when(error.Code=="signed_service_409"&&Environment.TickCount64<acquireDeadline){await Task.Delay(250);}
        }
        Check(nextCoord.Owner.Incarnation!=coord.Owner.Incarnation&&nextCoord.OwnerEpoch>coord.OwnerEpoch,"coordinator_restart_fence_advanced");
        await Reject(()=>repo.RecoverTransfersAsync(coord),"coordinator_lease_lost","node_lease_lost");
        var next=await a.Wait<TransferResult>(r=>r.TransferId==nextId&&r.Accepted&&r.State=="Activated");
        a.Map=await a.Wait<MapEnter>(m=>m.ChannelId==1&&m.OwnerEpoch==next.OwnerEpoch);await a.RequestAssets();
        Check(a.Map.OwnerEpoch>owner&&a.Inventory.Stats.Mesos==123456&&a.Inventory.Items.Any(i=>i.InstanceId==itemId)&&a.Ability.Buffs.Any(v=>v.InstanceId==buffId),"coordinator_restart_pending_handoff_assets");
        Console.WriteLine("Runtime checkpoint: actual Coordinator crash/restart/fence advancement/pending same WS handoff recovery");
        await PrecommitCrash("Prepared",services.TargetProxy,"/internal/transfers/ready");
        await PrecommitCrash("TargetReady",services.CoordinatorProxy,"/internal/transfers/commit");
        async Task PrecommitCrash(string state,TransferProxy proxy,string path)
        {
            var id=Guid.NewGuid();var sourceEpoch=a.Map.OwnerEpoch;var gate=proxy.Arm(path);
            try
            {
                await a.Send(PacketId.TransferUse,new TransferUse{TransferId=id,TargetChannelId=2,MapId=a.Map.MapId,BaselineId=a.Map.BaselineId,SessionGeneration=a.Auth.SessionGeneration,OwnerEpoch=sourceEpoch});
                await gate.Arrived.Task.WaitAsync(TimeSpan.FromSeconds(12));
                var receipt=(await repo.QueryTransferAsync(id))!;Check(receipt.State==state,"actual_crash_gate_"+state);
                Check(await Sql(sessions,"SELECT SUM(Pending) FROM Channels WHERE WorldId=1",scalar:true)==1,"precommit_one_reservation_"+state);
                await services.KillNode(6503);a.ResetSocket();
                proxy.Disarm(gate);
                await services.RestartNode(6503);
                bool cancelled=false;
                for(int retry=0;retry<250;retry++)
                {
                    cancelled=(await repo.QueryTransferAsync(id))!.State=="Cancelled";
                    var registered=await Sql(sessions,"SELECT COUNT(*) FROM MapLeases m JOIN GameNodes n ON n.NodeId=m.OwnerNodeId AND n.Incarnation=m.OwnerIncarnation WHERE m.ChannelId=1 AND m.MapId=100000000 AND n.NodeId='node-a' AND n.Incarnation<>@inc",new{inc=receipt.SourceMap.Owner.Incarnation.ToString("N")},true)==1;
                    if(cancelled&&registered)break;await Task.Delay(100);
                }
                Check(cancelled&&await Sql(sessions,"SELECT SUM(Pending) FROM Channels WHERE WorldId=1",scalar:true)==0,"precommit_expired_reservation_returned_"+state);
                var assets=await repo.LoadAssetCharacterAsync(a.Character.CharacterId);
                Check(assets.BaseState.Hp==37&&assets.BaseState.Mesos==123456&&assets.Inventory.Items.Any(v=>v.InstanceId==itemId)&&assets.Abilities!.Buffs.Any(v=>v.InstanceId==buffId),"precommit_SQL_assets_preserved_"+state);
                await a.Join(content,1);
                Check(a.Map.ChannelId==1&&a.Map.OwnerEpoch>sourceEpoch&&(await services.NodeStatus(6503)).Sessions==1,"precommit_explicit_source_reentry_"+state);
                Check((await repo.QueryTransferAsync(id))!.State=="Cancelled"&&await Sql(sessions,"SELECT SUM(Active+Pending) FROM Channels WHERE WorldId=1",scalar:true)==2,"precommit_single_owner_counters_"+state);
                Console.WriteLine("Runtime checkpoint: actual "+state+" source crash/expiry rollback/new incarnation/explicit source reentry/assets");
            }
            finally{proxy.Disarm(gate);}
        }
    }
}
