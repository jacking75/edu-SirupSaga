using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static partial class Checks
{
    static void Check(bool value,string code){if(!value)throw new PersistenceException("p14_actual_"+code);}
    static async Task<long> Sql(IDbSessionFactory sessions,string sql,object? args=null,bool scalar=false)
    {
        await using var s=await sessions.OpenAsync(CancellationToken.None);await using var c=s.Connection.CreateCommand();c.CommandText=sql;
        if(args is not null)foreach(var p in args.GetType().GetProperties()){var v=c.CreateParameter();v.ParameterName="@"+p.Name;v.Value=p.GetValue(args)??DBNull.Value;c.Parameters.Add(v);}
        return scalar?Convert.ToInt64(await c.ExecuteScalarAsync()):await c.ExecuteNonQueryAsync();
    }
    public static async Task Run(GameRepository repo,IDbSessionFactory sessions,ContentCatalog content,Services services)
    {
        await using var a=new Player();await using var b=new Player();await using var watch=new Player();await using var cross=new Player();
        foreach(var p in new[]{a,b,watch,cross})
        {
            await p.Create("p14");await Sql(sessions,"UPDATE Characters SET MapId=103000000,X=450,Y=300,Level=25,Hp=500,MaxHp=500 WHERE CharacterId=@id",new{id=Guid.Parse(p.Character.CharacterId).ToString("N")});
        }
        Guid A=Guid.Parse(a.Character.CharacterId),B=Guid.Parse(b.Character.CharacterId),W=Guid.Parse(watch.Character.CharacterId),C=Guid.Parse(cross.Character.CharacterId);
        await Sql(sessions,"INSERT INTO AccountSkillAuthorities(AccountId,Revision,CanUseGmSkills,ExpiresAt) VALUES(@account,1,1,@until)",new{account=Guid.Parse(a.Character.AccountId).ToString("N"),until=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()+240000});
        await a.Join(content,1);await b.Join(content,1);await watch.Join(content,1);await cross.Join(content,2);
        if(Environment.GetEnvironmentVariable("P14RuntimeGuidRecovery")=="1")
        {await AdminGuidCrash(repo,sessions,content,services,a,b,watch,cross);return;}
        if(Environment.GetEnvironmentVariable("P14RuntimeEventRecovery")=="1")
        {await AdminEventCrash(repo,sessions,content,services,a,b,watch,cross);return;}
        if(Environment.GetEnvironmentVariable("P14RuntimeRecovery")=="1")
        {
            await AdminCrashRecovery(repo,sessions,content,services,a,b,watch,cross);return;
        }
        if(Environment.GetEnvironmentVariable("P14RuntimeLifecycle")=="1")
        {
            await AdminLifecycle(repo,sessions,content,services,a,b,watch,cross);
            foreach(var p in new[]{a,b,watch,cross}){await p.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await p.Wait<LeaveResult>()).Saved,"lifecycle_final_save");}
            await repo.CleanupExpiredAsync();Check(await Sql(sessions,"SELECT SUM(Pending+Active) FROM Channels",scalar:true)==0,"lifecycle_counters_clean");return;
        }
        if(Environment.GetEnvironmentVariable("P14RuntimeOnlyAdmin")=="1")
        {
            await AdminRuntime(repo,sessions,content,services,a,watch,cross);
            foreach(var p in new[]{a,b,watch,cross}){await p.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await p.Wait<LeaveResult>()).Saved,"gm_only_final_save");}
            await repo.CleanupExpiredAsync();Check(await Sql(sessions,"SELECT SUM(Pending+Active) FROM Channels",scalar:true)==0,"gm_only_counters_clean");return;
        }
        RoomUse RoomUse(Player p,RoomIntent i,bool read=false,bool full=false)=>new(){Intent=i,ReadOnly=read,RequestFull=full,MapId=p.Map.MapId,BaselineId=p.Map.BaselineId,SessionGeneration=p.Auth.SessionGeneration,OwnerEpoch=p.Map.OwnerEpoch};
        CommunityUse CommunityUse(Player p,CommunityIntent i,bool read=false,bool full=false)=>new(){Intent=i,ReadOnly=read,RequestFull=full,MapId=p.Map.MapId,BaselineId=p.Map.BaselineId,SessionGeneration=p.Auth.SessionGeneration,OwnerEpoch=p.Map.OwnerEpoch};
        WorldAdminUse AdminUse(Player p,WorldAdminIntent i,bool read=false,bool full=false)=>new(){Intent=i,ReadOnly=read,RequestFull=full,MapId=p.Map.MapId,BaselineId=p.Map.BaselineId,SessionGeneration=p.Auth.SessionGeneration,OwnerEpoch=p.Map.OwnerEpoch};
        async Task<RoomFull> Rooms(Player p)
        {await Task.Delay(120);await p.Send(PacketId.RoomUse,RoomUse(p,new(),full:true));return await p.Wait<RoomFull>(f=>f.OwnerEpoch==p.Map.OwnerEpoch&&f.BaselineId==p.Map.BaselineId);}
        async Task<RoomResult> Room(Player p,RoomIntent intent,bool query=false)
        {await Task.Delay(100);await p.Send(PacketId.RoomUse,RoomUse(p,intent,query));return await p.Wait<RoomResult>(r=>r.OperationId==intent.OperationId);}
        async Task<MiniGameRoomView> Current(Player p,Guid room)
        {long revision=await Sql(sessions,"SELECT Revision FROM MiniGameRooms WHERE RoomId=@id",new{id=room.ToString("N")},true);var full=await Rooms(p);if(!full.Rooms.Any(r=>r.RoomId==room&&r.Revision>=revision))full=await p.Wait<RoomFull>(f=>f.Rooms.Any(r=>r.RoomId==room&&r.Revision>=revision));return full.Rooms.Single(r=>r.RoomId==room);}
        async Task<RoomResult> Do(Player p,Guid room,RoomAction action,int x=0,int y=0,int card=0,Guid target=default,bool accept=false,string password="")
        {var current=await Current(p,room);return await Room(p,new(){OperationId=Guid.NewGuid(),Action=(int)action,RoomId=room,Generation=current.Generation,ExpectedRevision=current.Revision,X=x,Y=y,Card=card,TargetId=target,Accept=accept,Password=password});}
        var initial=await Rooms(a);Check(initial.Rooms.Length==0,"initial_full");var create=new RoomIntent{OperationId=Guid.NewGuid(),Action=0,Kind=0,Title="실제 오목",Password="pw"};var made=await Room(a,create);Check(made.Accepted,"create_"+made.Code);Guid rid=made.RoomId;
        Check((await Do(a,rid,RoomAction.Invite,target:B)).Accepted,"invite");await b.Wait<RoomFull>(f=>f.Invitations.Any(i=>i.RoomId==rid));Check((await Do(b,rid,RoomAction.Join,password:"pw")).Accepted,"join");Check((await Do(watch,rid,RoomAction.Watch,password:"pw")).Accepted,"watch");
        Check(!(await Do(watch,rid,RoomAction.Start)).Accepted,"watch_cannot_start");Check((await Do(b,rid,RoomAction.Ready)).Accepted,"ready");Check((await Do(a,rid,RoomAction.Start)).Accepted,"start");
        var s=await Current(a,rid);var move=new RoomIntent{OperationId=Guid.NewGuid(),Action=(int)RoomAction.Move,RoomId=rid,Generation=s.Generation,ExpectedRevision=s.Revision,X=0,Y=0};Check((await Room(a,move)).Accepted,"first_move");var replay=await Room(a,move);Check(replay.Accepted&&replay.Replayed,"original_move_replay");
        await a.Send(PacketId.RoomUse,RoomUse(a,move,read:true));var queried=await a.Wait<RoomResult>(r=>r.OperationId==move.OperationId&&r.Replayed);var queryFull=await a.Wait<RoomFull>(f=>f.LastOperationId==move.OperationId);Check(queried.Accepted&&queryFull.Rooms.Single(r=>r.RoomId==rid).Board[0].Cells[0]==1,"readonly_current_full");
        var stale=new RoomIntent{OperationId=Guid.NewGuid(),Action=(int)RoomAction.Move,RoomId=rid,Generation=s.Generation,ExpectedRevision=s.Revision,X=1,Y=0};Check((await Room(b,stale)).Code=="room_revision_conflict","past_turn");Check(!(await Do(watch,rid,RoomAction.Move,2,2)).Accepted,"watch_cannot_move");
        for(int i=1;i<5;i++){Check((await Do(b,rid,RoomAction.Move,i-1,1)).Accepted,"guest_move_"+i);Check((await Do(a,rid,RoomAction.Move,i,0)).Accepted,"owner_move_"+i);}
        var won=await a.Wait<RoomFull>(f=>f.Rooms.Any(r=>r.RoomId==rid&&!r.Active&&r.Winner==0));Check(won.Wins==1,"native_win_record");await Room(a,move);Check(await Sql(sessions,"SELECT Wins FROM MiniGameRecords WHERE CharacterId=@id",new{id=A.ToString("N")},true)==1,"sql_win_once");
        await Do(a,rid,RoomAction.Leave);
        Console.WriteLine("P14 actual checkpoint: create/invite/join/watch/ready/turn/immutable move/read-only Full/5line win/score once PASS");
        create=new(){OperationId=Guid.NewGuid(),Action=0,Kind=1,BoardType=0,Title="실제 카드"};made=await Room(a,create);Check(made.Accepted,"cards_create");rid=made.RoomId;await Do(b,rid,RoomAction.Join);await Do(b,rid,RoomAction.Ready);await Do(a,rid,RoomAction.Start);
        await using(var db=await sessions.OpenAsync(CancellationToken.None))
        {
            await using var q=db.Connection.CreateCommand();q.CommandText="SELECT StateJson FROM MiniGameRooms WHERE RoomId=@id";var p=q.CreateParameter();p.ParameterName="@id";p.Value=rid.ToString("N");q.Parameters.Add(p);var room=System.Text.Json.JsonSerializer.Deserialize<RoomState>((string)(await q.ExecuteScalarAsync())!)!;
            foreach(var pair in room.Deck.Select((v,i)=>(v,i)).GroupBy(c=>c.v)){int[] ids=pair.Select(c=>c.i).ToArray();Check((await Do(a,rid,RoomAction.PickCard,card:ids[0])).Accepted,"card_first");Check(!(await Do(a,rid,RoomAction.PickCard,card:ids[0])).Accepted,"same_card_reject");Check((await Do(a,rid,RoomAction.PickCard,card:ids[1])).Accepted,"card_match");}
        }
        await a.Wait<RoomFull>(f=>f.Rooms.Any(r=>r.RoomId==rid&&!r.Active&&r.Winner==0));await Do(a,rid,RoomAction.Leave);
        Console.WriteLine("P14 actual checkpoint: hidden card/first reveal/same-card denial/6pairs terminal PASS");
        async Task<CommunityResult> Community(Player p,CommunityIntent i,bool query=false)
        {await Task.Delay(130);await p.Send(PacketId.CommunityUse,CommunityUse(p,i,query));return await p.Wait<CommunityResult>(r=>r.OperationId==i.OperationId);}
        var window=await Community(a,new(){OperationId=Guid.NewGuid(),Action=0});Check(window.Accepted,"window_create");Guid wid=window.WindowId;
        async Task<CommunityResult> Window(Player p,CommunityAction action,Guid target=default,string text="")
        {long revision=await Sql(sessions,"SELECT Revision FROM CommunicationRooms WHERE RoomId=@id",new{id=wid.ToString("N")},true);await a.Send(PacketId.CommunityUse,CommunityUse(a,new(),full:true));var current=await a.Wait<CommunityFull>(f=>f.Windows.Any(w=>w.WindowId==wid&&w.Revision>=revision));return await Community(p,new(){OperationId=Guid.NewGuid(),Action=(int)action,WindowId=wid,ExpectedRevision=current.Windows.Single(w=>w.WindowId==wid).Revision,TargetId=target,Text=text});}
        await Window(a,CommunityAction.InviteWindow,C);await cross.Wait<CommunityFull>(f=>f.Invitations.Any(i=>i.RoomId==wid));Check((await Window(cross,CommunityAction.JoinWindow)).Accepted,"cross_window_join");Check((await Window(cross,CommunityAction.WindowChat,text:"서로 다른 노드 대화")).Accepted,"cross_chat");await a.Wait<CommunityFull>(f=>f.Windows.Any(w=>w.Chats.Any(c=>c.Text=="서로 다른 노드 대화")));
        var fame=new CommunityIntent{OperationId=Guid.NewGuid(),Action=7,TargetId=B};var f=await Community(a,fame);Check(f.Accepted&&f.Fame==1,"fame_up");Check((await Community(a,fame,true)).Replayed,"fame_original_query");await b.Wait<CommunityFull>(v=>v.Fame.Any(f=>f.CharacterId==B&&f.Fame==1));Check(!(await Community(a,new(){OperationId=Guid.NewGuid(),Action=8,TargetId=B})).Accepted,"fame_daily_native");
        Console.WriteLine("P14 actual checkpoint: communication cross-node invitation/chat/full and fame +/-daily/original query PASS");
        async Task<WorldAdminResult> Admin(Player p,WorldAdminIntent i,bool query=false)
        {await Task.Delay(150);await p.Send(PacketId.WorldAdminUse,AdminUse(p,i,query));return await p.Wait<WorldAdminResult>(r=>r.OperationId==i.OperationId);}
        var admin=await a.Wait<WorldAdminFull>(f=>f.Authorized);Check(!(await Admin(b,new(){OperationId=Guid.NewGuid(),Name="rate",Arguments="exp 2",ExpectedSettingsVersion=admin.SettingsVersion})).Accepted,"ordinary_gm_denied_native");
        var rate=new WorldAdminIntent{OperationId=Guid.NewGuid(),Name="rate",Arguments="exp 2",ExpectedSettingsVersion=admin.SettingsVersion};Check((await Admin(a,rate)).Accepted,"rate_native");await cross.Wait<WorldAdminFull>(f=>f.ExpPermille==2000&&f.SettingsVersion>admin.SettingsVersion);Check((await Admin(a,rate,true)).Replayed,"rate_original_query_native");
        Check((await Admin(a,new(){OperationId=Guid.NewGuid(),Name="notice",Arguments="노드 간 실제 공지"})).Accepted,"world_notice_native");await cross.Wait<WorldAdminFull>(f=>f.Notices.Any(n=>n.Text=="노드 간 실제 공지"));
        await AdminRuntime(repo,sessions,content,services,a,watch,cross);
        create=new(){OperationId=Guid.NewGuid(),Action=0,Kind=0,Title="접속 종료"};made=await Room(a,create);rid=made.RoomId;await Do(b,rid,RoomAction.Join);await Do(b,rid,RoomAction.Ready);await Do(a,rid,RoomAction.Start);
        await b.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await b.Wait<LeaveResult>()).Saved,"disconnect_saved_leave");await a.Wait<RoomFull>(f=>f.Rooms.Any(r=>r.RoomId==rid&&!r.Active&&r.Players.Length==1&&r.Winner==0));Check(await Sql(sessions,"SELECT Losses FROM MiniGameRecords WHERE CharacterId=@id",new{id=B.ToString("N")},true)==3,"disconnect_one_forfeit");
        Check((await Admin(a,new(){OperationId=Guid.NewGuid(),Name="ban",Arguments="perm actual",TargetId=W})).Accepted,"ban_native");await watch.ExpectClosed();Check(await Sql(sessions,"SELECT COUNT(*) FROM AccountSanctions WHERE RevokedAt IS NULL",scalar:true)==1,"actual_ban_sql");
        await Do(a,rid,RoomAction.Leave);foreach(var p in new[]{a,cross}){await p.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await p.Wait<LeaveResult>()).Saved,"final_saved_leave");}
        await repo.CleanupExpiredAsync();Check(await Sql(sessions,"SELECT SUM(Pending+Active) FROM Channels",scalar:true)==0,"counter_release_all");
        foreach(var p in new[]{a,b,watch,cross})await p.DisposeAsync();
        for(int i=0;i<50;i++){var left=await services.NodeStatus(6503);var right=await services.NodeStatus(6505);if(left.Sessions==0&&right.Sessions==0)break;await Task.Delay(100);}
        var finalA=await services.NodeStatus(6503);var finalB=await services.NodeStatus(6505);
        Check(finalA.Sessions==0&&finalB.Sessions==0,"single_owner_nodes_clean_"+finalA.Sessions+"_"+finalB.Sessions);
        Console.WriteLine("P14 actual checkpoint: World settings two-node propagation/originalID/ordinary permission/notice/SavedLeave forfeit/ban closes realWS/counters clean PASS");
    }
}
