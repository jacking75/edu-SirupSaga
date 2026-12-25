using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static class Checks
{
    static long _socialRevision;
    internal static void Check(bool value,string code){if(!value)throw new PersistenceException("event_runtime_"+code);}
    internal static async Task<long> Sql(IDbSessionFactory sessions,string sql,object? args=null,bool scalar=false)
    {
        await using var s=await sessions.OpenAsync(CancellationToken.None);await using var c=s.Connection.CreateCommand();c.CommandText=sql;
        if(args is not null)foreach(var p in args.GetType().GetProperties()){var v=c.CreateParameter();v.ParameterName="@"+p.Name;v.Value=p.GetValue(args)??DBNull.Value;c.Parameters.Add(v);}
        return scalar?Convert.ToInt64(await c.ExecuteScalarAsync()):await c.ExecuteNonQueryAsync();
    }
    public static async Task Run(GameRepository repo,IDbSessionFactory sessions,ContentCatalog content,Services services,bool abandoned=false,bool portalExit=false)
    {
        var players=Enumerable.Range(0,4).Select(_=>new Player()).ToArray();var states=new Dictionary<Player,EventFull>();var npcs=new Dictionary<Player,ActorView>();
        try
        {
            await using(var warm=new Player())
            {
                await warm.Create("pw");await Sql(sessions,"UPDATE Characters SET MapId=103000890 WHERE CharacterId=@cid",new{cid=Guid.Parse(warm.Character.CharacterId).ToString("N")});
                await warm.Join(content,1);await warm.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await warm.Wait<LeaveResult>()).Saved,"normal_exit_map_prewarm_saved");
            }
            for(int i=0;i<players.Length;i++)
            {
                var p=players[i];await p.Create("pq");var cid=Guid.Parse(p.Character.CharacterId).ToString("N");
                await Sql(sessions,"UPDATE Characters SET MapId=103000000,X=250,Y=300,Level=25,Hp=40,Mp=20,Mesos=3333 WHERE CharacterId=@cid",new{cid});
                var item=content.Items.CreateItem(i==0?4001008:4001007,i==0?3:50,Guid.NewGuid(),_=>0) with{Slot=1};
                await Sql(sessions,"INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@id,@cid,@item,@category,1,@quantity,@flags,@expires,@upgrades,@scroll,@stats)",
                    new{id=item.InstanceId.ToString("N"),cid,item=item.ItemId,category=item.Category,quantity=item.Quantity,flags=item.Flags,expires=item.ExpiresAt,upgrades=item.UpgradeSlots,scroll=item.ScrollLevel,stats=JsonSerializer.Serialize(item.Stats)});
                await p.Join(content,1);npcs[p]=(await Actors(p)).Single(v=>v.ContentId=="npc:9020000");
            }
            var leader=players[0];await Social(leader,4);
            for(int i=1;i<4;i++){var invitation=await Social(leader,5,players[i]);await Social(players[i],6,invite:invitation);}
            foreach(var p in players){await RefreshSocial(p);Check(p.Social.PartyMembers.Length==4,"party_four_members");}
            Console.WriteLine("Event checkpoint: actual SocialUse party creation and three invitations/accepts");
            long eventRevision=1;var topology=await services.Topology(6503);var enter=Guid.NewGuid();var initialEpochs=players.Select(p=>p.Map.OwnerEpoch).ToArray();
            Console.WriteLine("Event resource baseline maps="+topology.Maps+" sections="+topology.Sections);
            await leader.Send(PacketId.EventUse,Use(leader,new(){OperationId=enter,Action=0,Kind=0,ActorSlot=npcs[leader].Slot,ActorGeneration=npcs[leader].Generation}));
            foreach(var p in players)
            {
                var activated=await p.Wait<TransferResult>(v=>v.InstanceId==enter&&v.State=="Activated");p.Map=await p.Wait<MapEnter>(v=>v.InstanceId==enter&&v.OwnerEpoch==activated.OwnerEpoch);
                Check(p.Map.ChannelId==1&&p.Map.MapId==103000800&&p.Map.OwnerEpoch>initialEpochs[Array.IndexOf(players,p)],"same_WS_event_entry_owner_channel");
                npcs[p]=(await Actors(p)).Single(v=>v.ContentId=="npc:9020001");await Refresh(p);await RefreshSocial(p);Check(states[p].EventId==enter&&states[p].Participants.Length==4,"entry_full_checkpoint_members");
            }
            Check((await services.NodeStatus(6503)).Sessions==4&&(await services.NodeStatus(6505)).Sessions==0,"one_runtime_actor_each");
            Check(await Sql(sessions,"SELECT SUM(Active+Pending) FROM Channels WHERE WorldId=1",scalar:true)==4&&await Sql(sessions,"SELECT COUNT(*) FROM MapLeases WHERE InstanceId=@id AND LeaseUntil>0",new{id=enter.ToString("N")},true)==EventRules.Maps(PartyEventKind.Alley).Length,"entry_pinned_map_leases_capacity");
            Console.WriteLine("Event checkpoint: actual four-session same-WS instance entry and six pinned Alley maps");
            var far=Guid.NewGuid();await leader.Send(PacketId.EventUse,Use(leader,Intent(leader,far,1)));
            Check((await leader.Wait<EventResult>(v=>v.OperationId==far)).Code=="event_npc_out_of_range","stage_NPC_distance_fenced");
            foreach(var p in players)await Place(p,103000800,enter,250,300);
            for(int i=1;i<4;i++)
            {
                await Refresh(players[i]);var id=Guid.NewGuid();await players[i].Send(PacketId.EventUse,Use(players[i],Intent(players[i],id,2,(int)EventPersonalRewardKind.CouponPass)));
                var result=await players[i].Wait<EventResult>(v=>v.OperationId==id&&v.Code!="Pending");Check(result.Accepted,"coupon_personal_"+result.Code);eventRevision=result.StageRevision;
                players[i].Inventory=await players[i].Wait<InventoryFull>(v=>v.OperationId==id);Check(players[i].Inventory.Items.Any(v=>v.ItemId==4001008&&v.Quantity==1),"coupon_pass_current_full");
                foreach(var p in players)await Refresh(p);
            }
            var stage=Guid.NewGuid();var before=await repo.LoadAssetCharacterAsync(leader.Character.CharacterId);
            await leader.Send(PacketId.EventUse,Use(leader,Intent(leader,stage,1)));var clear=await leader.Wait<EventResult>(v=>v.OperationId==stage&&v.Code!="Pending");Check(clear.Accepted,"stage_clear_"+clear.Code);eventRevision=clear.StageRevision;
            foreach(var p in players)
            {
                p.Inventory=await p.Wait<InventoryFull>(v=>v.OperationId==stage);var sql=await repo.LoadAssetCharacterAsync(p.Character.CharacterId);
                Check(p.Inventory.Stats.Exp==100&&sql.BaseState.Exp==100&&p.Inventory.Stats.Hp==40&&p.Inventory.Stats.Mesos==3333,"stage_each_full_EXP_SQL_assets");await Refresh(p);
                Check(states[p].ClearedMaps.Contains(103000800),"stage_checkpoint_native_full");
            }
            Check(await Sql(sessions,"SELECT COUNT(*) FROM PartyEventRewards WHERE EventId=@id",new{id=enter.ToString("N")},true)==4,"stage_reward_semantic_once");
            var current=await repo.LoadAssetCharacterAsync(leader.Character.CharacterId);var replay=Guid.NewGuid();await leader.Send(PacketId.EventUse,Use(leader,Intent(leader,replay,1)));
            Check((await leader.Wait<EventResult>(v=>v.OperationId==replay&&v.Code!="Pending")).Code=="StageAlreadyCleared","new_request_same_stage_no_extra_reward");
            await leader.Send(PacketId.EventRequest,Request(leader,stage));Check((await leader.Wait<EventResult>(v=>v.OperationId==stage&&v.Code!="Pending")).Accepted,"historical_receipt_query");
            var inv=await leader.Wait<InventoryFull>(v=>v.OperationId==stage);var ability=await leader.Wait<AbilityFull>(v=>v.OperationId==stage);var full=await leader.Wait<EventFull>(v=>v.LastOperationId==stage&&v.BaselineId==leader.Map.BaselineId);
            var queried=await repo.LoadAssetCharacterAsync(leader.Character.CharacterId);Check(inv.Stats.Exp==100&&queried.BaseState.StatsRevision==current.BaseState.StatsRevision&&queried.Inventory.Revision==current.Inventory.Revision&&ability.OwnerEpoch==leader.Map.OwnerEpoch&&full.StageRevision==states[leader].StageRevision,"query_original_ID_current_full_no_extra_effect");
            Console.WriteLine("Event checkpoint: authoritative NPC distance, three coupon/pass transactions, full EXP100 per member, stage replay/current full query");
            if(portalExit)
            {
                foreach(var p in players)
                {
                    await Place(p,103000800,enter,750,300);var id=Guid.NewGuid();
                    await p.Send(PacketId.TransferUse,new TransferUse{TransferId=id,TargetChannelId=1,TargetMapId=103000801,PortalId="next",MapId=p.Map.MapId,BaselineId=p.Map.BaselineId,OwnerEpoch=p.Map.OwnerEpoch,SessionGeneration=p.Auth.SessionGeneration});
                    var activated=await p.Wait<TransferResult>(v=>v.TransferId==id&&v.State=="Activated");p.Map=await p.Wait<MapEnter>(v=>v.MapId==103000801&&v.OwnerEpoch==activated.OwnerEpoch);
                    npcs[p]=(await Actors(p)).Single(v=>v.ContentId=="npc:9020001");await RefreshSocial(p);await Refresh(p);
                }
                Check(await Sql(sessions,"SELECT COUNT(*) FROM CharacterRoutes WHERE MapId=103000801 AND InstanceId=@id",new{id=enter.ToString("N")},true)==4,"portal_four_actual_source_target_routes");
                Console.WriteLine("Event checkpoint: four actual next portals into stage2 before leader leave");
            }
            Player? reentered=null;
            if(abandoned)
            {
                var lost=players[1];var cid=Guid.Parse(lost.Character.CharacterId).ToString("N");
                await Sql(sessions,"UPDATE CharacterLeases SET LeaseUntil=0 WHERE CharacterId=@cid",new{cid});
                await Sql(sessions,"UPDATE ChannelAdmissions SET ExpiresAt=0 WHERE CharacterId=@cid AND State='active'",new{cid});
                await lost.ExpectClosed();Check((await services.NodeStatus(6503)).Sessions>=3,"event_owner_alive_member_lease_fenced");
                lost.ResetSocket();await lost.RejectAdmission(2,"event_reentry_channel_mismatch");await lost.Join(content,1);reentered=lost;
                Check(lost.Map.ChannelId==1&&lost.Map.InstanceId==Guid.Empty&&lost.Map.MapId==103000890&&lost.Inventory.Stats.Exp==100,"abandoned_normal_reentry_original_channel_exit_assets");
                await lost.Send(PacketId.EventRequest,Request(lost,stage));Check((await lost.Wait<EventResult>(v=>v.OperationId==stage&&v.Code!="Pending")).Accepted,"abandoned_original_stage_query");
                Check((await lost.Wait<InventoryFull>(v=>v.OperationId==stage)).Stats.Exp==100,"abandoned_old_receipt_current_normal_assets");
                Check((await lost.Wait<EventFull>(v=>v.LastOperationId==stage&&v.BaselineId==lost.Map.BaselineId)).Status=="Closed","abandoned_closed_checkpoint_query");
                Console.WriteLine("Event checkpoint: one member expired/actual old WS closed/live event node/explicit same-channel normal reentry/current historical receipt");
            }
            else{await Refresh(leader);var leave=Guid.NewGuid();await leader.Send(PacketId.EventUse,Use(leader,Intent(leader,leave,3)));}
            foreach(var p in players)
            {
                if(p!=reentered){var result=await p.Wait<TransferResult>(v=>v.MapId==103000890&&v.InstanceId==Guid.Empty&&v.State=="Activated");p.Map=await p.Wait<MapEnter>(v=>v.MapId==103000890&&v.OwnerEpoch==result.OwnerEpoch);}await p.RequestAssets();
                Check(p.Map.ChannelId==1&&!p.Inventory.Items.Any(v=>v.ItemId is 4001007 or 4001008)&&p.Inventory.Stats.Exp==100,"leader_leave_cleanup_exit_channel_EXP");
            }
            await Eventually(async()=>await Sql(sessions,"SELECT COUNT(*) FROM PartyEventExits WHERE EventId=@id AND Acknowledged=1",new{id=enter.ToString("N")},true)==4,"all_exit_acknowledged");
            await Eventually(async()=>await Sql(sessions,"SELECT COUNT(*) FROM MapLeases WHERE InstanceId=@id AND LeaseUntil>0",new{id=enter.ToString("N")},true)==0&&await services.Topology(6503)==topology,"all_event_maps_unpinned_retired");
            Console.WriteLine("Event resource restored maps="+(await services.Topology(6503)).Maps+" sections="+(await services.Topology(6503)).Sections);
            foreach(var p in players){await p.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await p.Wait<LeaveResult>()).Saved,"normal_saved_leave");}
            Check(await Sql(sessions,"SELECT SUM(Active+Pending) FROM Channels WHERE WorldId=1",scalar:true)==0,"last_capacity_zero");
            Console.WriteLine("Event checkpoint: actual leader leave, four durable exits/acks, six instance map leases retired and topology restored");

            async Task Refresh(Player p){await p.Send(PacketId.EventRequest,Request(p));states[p]=await p.Wait<EventFull>(v=>v.BaselineId==p.Map.BaselineId&&v.OwnerEpoch==p.Map.OwnerEpoch&&v.EventId==enter&&v.StageRevision>=eventRevision);}
            EventIntent Intent(Player p,Guid id,int action,int answer=0)=>new(){OperationId=id,Action=action,Kind=0,EventId=enter,InstanceGeneration=states[p].InstanceGeneration,StageRevision=states[p].StageRevision,ActorSlot=npcs[p].Slot,ActorGeneration=npcs[p].Generation,Answer=answer};
            async Task Place(Player p,int map,Guid instance,int x,int y)
            {
                using var queued=await services.SignedAt<JsonDocument>(6503,"/internal/world/place",new{operationId=Guid.NewGuid(),characterId=Guid.Parse(p.Character.CharacterId),ownerEpoch=p.Map.OwnerEpoch,mapId=map,x,y,instanceId=instance});
                Check(queued.RootElement.GetProperty("code").GetString()=="placement_queued","position_fixture_queued");
                var positioned=await p.Wait<MoveAck>(v=>v.BaselineId>=p.Map.BaselineId&&v.OwnerEpoch==p.Map.OwnerEpoch&&v.MapId==map&&v.InstanceId==instance&&Math.Abs(v.State.X/256-x)<3&&Math.Abs(v.State.Y/256-y)<3);
                if(positioned.BaselineId!=p.Map.BaselineId){p.Map=await p.Wait<MapEnter>(v=>v.BaselineId==positioned.BaselineId);npcs[p]=(await Actors(p)).Single(v=>v.ContentId=="npc:9020001");}
            }
        }
        finally{foreach(var p in players)await p.DisposeAsync();}
    }
    static async Task<Guid> Social(Player p,int action,Player? target=null,Guid invite=default)
    {
        await RefreshSocial(p);var id=Guid.NewGuid();await p.Send(PacketId.SocialUse,p.Use(new(){OperationId=id,Action=action,TargetName=target?.Character.Name??"",InvitationId=invite,ExpectedRevision=p.Social.Revision}));
        var result=await p.Wait<SocialResult>(v=>v.OperationId==id&&v.Code!="Pending");Check(result.Accepted,"social_"+result.Code);_socialRevision=result.Revision;p.Social=await p.Wait<SocialFull>(v=>v.Revision==result.Revision);return id;
    }
    static async Task RefreshSocial(Player p){await p.Send(PacketId.SocialRequest,new SocialRequest{MapId=p.Map.MapId,BaselineId=p.Map.BaselineId,OwnerEpoch=p.Map.OwnerEpoch,SessionGeneration=p.Auth.SessionGeneration});p.Social=await p.Wait<SocialFull>(v=>v.BaselineId==p.Map.BaselineId&&v.Revision>=_socialRevision);}
    static EventUse Use(Player p,EventIntent intent)=>new(){Intent=intent,MapId=p.Map.MapId,BaselineId=p.Map.BaselineId,OwnerEpoch=p.Map.OwnerEpoch,SessionGeneration=p.Auth.SessionGeneration};
    static EventRequest Request(Player p,Guid pending=default)=>new(){PendingOperationId=pending,MapId=p.Map.MapId,BaselineId=p.Map.BaselineId,OwnerEpoch=p.Map.OwnerEpoch,SessionGeneration=p.Auth.SessionGeneration};
    static async Task<ActorView[]> Actors(Player p){var actors=new List<ActorView>();for(int i=0;i<p.Map.ChunkCount;i++)actors.AddRange((await p.Wait<SnapshotChunk>(v=>v.SnapshotId==p.Map.SnapshotId)).Actors);return actors.ToArray();}
    static async Task Eventually(Func<Task<bool>> condition,string code){for(int i=0;i<160;i++){if(await condition())return;await Task.Delay(100);}Check(false,code);}
}
