using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static partial class Checks
{
    static void Check(bool value,string code){if(!value)throw new PersistenceException("p14_check_"+code);}
    static async Task Reject(Func<Task> action,string code){try{await action();}catch(PersistenceException e)when(e.Code==code){return;}throw new PersistenceException("p14_expected_"+code);}
    internal static async Task<long> Sql(IDbSessionFactory sessions,string sql,object? args=null,bool scalar=false)
    {
        await using var s=await sessions.OpenAsync(CancellationToken.None);await using var c=s.Connection.CreateCommand();c.CommandText=sql;
        if(args is not null)foreach(var p in args.GetType().GetProperties()){var parameter=c.CreateParameter();parameter.ParameterName="@"+p.Name;parameter.Value=p.GetValue(args)??DBNull.Value;c.Parameters.Add(parameter);}
        return scalar?Convert.ToInt64(await c.ExecuteScalarAsync()):await c.ExecuteNonQueryAsync();
    }
    public static async Task Run(GameRepository repo,IDbSessionFactory sessions,ContentCatalog content)
    {
        var loc=new CombatLocation(1,1,100000000,Guid.Empty);
        var credentials=new Dictionary<Guid,(string Name,string Password)>();
        async Task<CombatOwner> Player(int channel=1)
        {
            string name="p14"+Guid.NewGuid().ToString("N")[..10],password=Guid.NewGuid().ToString("N");var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);
            var c=await repo.CreateCharacterAsync(account.AccountId,name,1,new());var ticket=await repo.IssueTicketAsync(account.AccountId,1,c.CharacterId,channel);await repo.ConsumeTicketAsync(ticket.Ticket,channel);var activated=await repo.ActivateAndLoadAsync(ticket.AdmissionId,"p14-check");
            var owner=new CombatOwner(c.CharacterId,ticket.AdmissionId,activated.Lease.OwnerNodeId,activated.Lease.OwnerEpoch);string id=Guid.Parse(c.CharacterId).ToString("N");credentials.Add(Guid.Parse(c.CharacterId),(name,password));long until=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()+120000;
            await Sql(sessions,"UPDATE Characters SET Level=25 WHERE CharacterId=@id",new{id});await Sql(sessions,"UPDATE CharacterLeases SET LeaseUntil=@until WHERE CharacterId=@id",new{id,until});await Sql(sessions,"UPDATE ChannelAdmissions SET ExpiresAt=@until WHERE CharacterId=@id AND State='active'",new{id,until});await repo.UpdateSocialPresenceAsync(owner,loc with{ChannelId=channel},50,50,25,0);return owner;
        }
        var a=await Player();var b=await Player();var observer=await Player();var cross=await Player(2);Guid A=Guid.Parse(a.CharacterId),B=Guid.Parse(b.CharacterId),O=Guid.Parse(observer.CharacterId),C=Guid.Parse(cross.CharacterId);
        long idleRevision=await Sql(sessions,"SELECT Revision FROM P14WorldState WHERE WorldId=1",scalar:true);
        Guid emptyClose=Guid.NewGuid();await repo.CloseP14MembershipAsync(emptyClose,observer,loc);
        await repo.CloseP14MembershipAsync(emptyClose,observer,loc);
        Check(await Sql(sessions,"SELECT Revision FROM P14WorldState WHERE WorldId=1",scalar:true)==idleRevision&&
            await Sql(sessions,"SELECT COUNT(*) FROM P14Operations WHERE OperationId=@id AND Kind='p14leave'",new{id=emptyClose.ToString("N")},scalar:true)==1,"empty_leave_keeps_world_projection_revision_receipt_once");
        RoomCommand Create(MiniGameKind kind=MiniGameKind.Omok,int board=0)=>new(Guid.NewGuid(),RoomAction.Create,Guid.Empty,0,0,kind,board,"검증 방","pw");
        async Task<RoomState> State(Guid room)
        {
            await using var s=await sessions.OpenAsync(CancellationToken.None);await using var q=s.Connection.CreateCommand();q.CommandText="SELECT StateJson FROM MiniGameRooms WHERE RoomId=@id";var p=q.CreateParameter();p.ParameterName="@id";p.Value=room.ToString("N");q.Parameters.Add(p);return JsonSerializer.Deserialize<RoomState>((string)(await q.ExecuteScalarAsync())!)!;
        }
        async Task<RoomExecution> Do(CombatOwner owner,Guid room,RoomAction action,int x=0,int y=0,int card=0,Guid target=default,bool accept=false,string password="")
        {
            var s=await State(room);return await repo.ExecuteRoomAsync(owner,loc,new(Guid.NewGuid(),action,room,s.Generation,s.Revision,Password:password,TargetId:target,X:x,Y:y,Card:card,Accept:accept));
        }
        var creation=Create();var created=await Task.WhenAll(Enumerable.Range(0,3).Select(_=>repo.ExecuteRoomAsync(a,loc,creation)));Guid room=creation.OperationId;
        Check(created.All(e=>e.Receipt.Accepted)&&await Sql(sessions,"SELECT COUNT(*) FROM MiniGameRooms",scalar:true)==1,"concurrent_create_one");await Reject(()=>repo.ExecuteRoomAsync(a,loc,creation with{Title="changed"}),"p14_payload_conflict");
        Check(!(await Do(b,room,RoomAction.Join,password:"wrong")).Receipt.Accepted,"password_guard");Check((await Do(a,room,RoomAction.Invite,target:B)).Receipt.Accepted,"invite");Check((await repo.LoadRoomsAsync(b,loc)).Invitations.Length==1,"target_invitation");
        Check((await Do(b,room,RoomAction.Join,password:"pw")).Receipt.Accepted,"guest_join");Check((await Do(observer,room,RoomAction.Watch,password:"pw")).Receipt.Accepted,"watch_join");
        Check(!(await Do(observer,room,RoomAction.Start)).Receipt.Accepted,"watch_cannot_start");Check((await Do(b,room,RoomAction.Ready)).Receipt.Accepted,"ready");Check((await Do(a,room,RoomAction.Start)).Receipt.Accepted,"start");
        var started=await State(room);Check(started.Turn==0&&started.Generation==2,"owner_start_generation");Check(!(await Do(b,room,RoomAction.Move,0,0)).Receipt.Accepted&&!(await Do(observer,room,RoomAction.Move,0,0)).Receipt.Accepted,"turn_and_watch_no_mutation");
        var move=new RoomCommand(Guid.NewGuid(),RoomAction.Move,room,started.Generation,started.Revision,X:0,Y:0);var first=await repo.ExecuteRoomAsync(a,loc,move);var replay=await repo.ExecuteRoomAsync(a,loc,move);Check(replay.Replayed&&first.Receipt==replay.Receipt&&(await State(room)).Moves.Length==1,"move_replay_once");
        var stale=await repo.ExecuteRoomAsync(b,loc,move with{OperationId=Guid.NewGuid()});Check(!stale.Receipt.Accepted&&stale.Receipt.Code=="room_revision_conflict","past_turn_rejected");
        for(int i=1;i<5;i++){await Do(b,room,RoomAction.Move,i-1,1);await Do(a,room,RoomAction.Move,i,0);}
        var won=await State(room);var recordA=(await repo.LoadRoomsAsync(a,loc)).Record;Check(!won.Active&&won.Winner==0&&recordA.Wins==1&&recordA.Rating==1016,"five_in_row_score_once");await repo.ExecuteRoomAsync(a,loc,move);Check((await repo.LoadRoomsAsync(a,loc)).Record==recordA,"old_move_no_score_again");
        await Do(b,room,RoomAction.Ready);await Do(a,room,RoomAction.Start);Check((await State(room)).Turn==1,"alternating_start");await Do(a,room,RoomAction.RequestTie);await Do(b,room,RoomAction.ReplyTie,accept:true);Check((await repo.LoadRoomsAsync(a,loc)).Record.Draws==1,"draw_scores_once");
        await Do(b,room,RoomAction.Ready);await Do(a,room,RoomAction.Start);await Do(a,room,RoomAction.Move,4,4);await Do(a,room,RoomAction.RequestUndo);await Do(b,room,RoomAction.ReplyUndo,accept:true);Check((await State(room)).Board.All(x=>x==0)&&(await State(room)).Turn==0,"undo_current_turn");
        await Do(b,room,RoomAction.RequestExit);await Do(b,room,RoomAction.Forfeit);Check((await State(room)).Players.Length==1,"exit_after_forfeit");await Do(a,room,RoomAction.Leave);Check((await State(room)).Closed,"owner_close_watchers");
        Console.WriteLine("P14 named omok/password/invite/watch/turn/CAS/immutable replay/score/undo/draw/exit PASS");
        var fullCreate=Create();room=fullCreate.OperationId;await repo.ExecuteRoomAsync(a,loc,fullCreate);await Do(b,room,RoomAction.Join,password:"pw");await Do(b,room,RoomAction.Ready);await Do(a,room,RoomAction.Start);
        // 원본의 빈 칸/가득 찬 판 조건 역전과 종료 평점 중복을 잡는다. 합의 무승부와 다른 경로다.
        var almostFull=Enumerable.Range(0,225).Select(i=>((i%15)/2+(i/15)/3)%2+1).ToArray();almostFull[0]=2;almostFull[1]=0;
        var beforeFull=await State(room);var fullState=beforeFull with{Board=almostFull,Turn=0,Moves=[]};
        await Sql(sessions,"UPDATE MiniGameRooms SET StateJson=@state WHERE RoomId=@id AND Revision=@revision",new{state=JsonSerializer.Serialize(fullState),id=room.ToString("N"),revision=beforeFull.Revision});
        int drawsBefore=(await repo.LoadRoomsAsync(a,loc)).Record.Draws;
        var finalMove=new RoomCommand(Guid.NewGuid(),RoomAction.Move,room,fullState.Generation,fullState.Revision,X:1,Y:0);
        var filled=await repo.ExecuteRoomAsync(a,loc,finalMove);var fullEnd=await State(room);
        Check(filled.Receipt.Accepted&&!fullEnd.Active&&fullEnd.Draw&&fullEnd.Winner==-1&&fullEnd.Board.All(x=>x!=0),"full_board_draw_not_early_or_win");
        Check((await repo.LoadRoomsAsync(a,loc)).Record.Draws==drawsBefore+1,"full_board_draw_score_once");
        Check((await repo.ExecuteRoomAsync(a,loc,finalMove)).Replayed&&(await repo.LoadRoomsAsync(a,loc)).Record.Draws==drawsBefore+1,"full_board_original_move_no_extra_score");
        await Do(a,room,RoomAction.Leave);Console.WriteLine("P14 named full225board draw/final originalID/score once PASS");
        foreach(int board in new[]{0,1,2})
        {
            var cardsCreate=Create(MiniGameKind.MatchCards,board);room=cardsCreate.OperationId;await repo.ExecuteRoomAsync(a,loc,cardsCreate);await Do(b,room,RoomAction.Join,password:"pw");await Do(b,room,RoomAction.Ready);await Do(a,room,RoomAction.Start);
            var s=await State(room);Check(GameRoomRules.Public(s).Cards.All(x=>x==-1),"unselected_cards_not_leaked");
            foreach(var pair in s.Deck.Select((value,index)=>(value,index)).GroupBy(x=>x.value))
            {
                int[] choices=pair.Select(x=>x.index).ToArray();await Do(a,room,RoomAction.PickCard,card:choices[0]);Check(!(await Do(a,room,RoomAction.PickCard,card:choices[0])).Receipt.Accepted,"cannot_match_same_card");await Do(a,room,RoomAction.PickCard,card:choices[1]);
            }
            var end=await State(room);Check(!end.Active&&end.Winner==0&&end.Scores[0]==s.Deck.Length/2,"all_pairs_win_"+board);await Do(a,room,RoomAction.Leave);
        }
        Console.WriteLine("P14 named card6/10/15pair/hidden deck/samecard/terminal once PASS");
        var disconnect=Create();room=disconnect.OperationId;await repo.ExecuteRoomAsync(a,loc,disconnect);await Do(b,room,RoomAction.Join,password:"pw");await Do(b,room,RoomAction.Ready);await Do(a,room,RoomAction.Start);
        await Sql(sessions,"UPDATE CharacterLeases SET LeaseUntil=0 WHERE CharacterId=@id",new{id=B.ToString("N")});var beforeWins=(await repo.LoadRoomsAsync(a,loc)).Record.Wins;await repo.LoadRoomsAsync(a,loc);Check((await State(room)).Players.Length==1&&(await repo.LoadRoomsAsync(a,loc)).Record.Wins==beforeWins,"offline_forfeit_once");await Do(a,room,RoomAction.Leave);
        await Sql(sessions,"UPDATE CharacterLeases SET LeaseUntil=@until WHERE CharacterId=@id",new{id=B.ToString("N"),until=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()+120000});
        var windowCreate=new CommunityCommand(Guid.NewGuid(),CommunityAction.CreateWindow,Guid.Empty,0);var window=await repo.ExecuteCommunityAsync(a,loc,windowCreate);Guid wid=window.Receipt.WindowId;
        async Task<CommunityExecution> Community(CombatOwner owner,CombatLocation location,CommunityAction action,Guid target=default,string text="")
        {
            var current=(await repo.LoadCommunityAsync(a,loc)).Windows.Single(w=>w.WindowId==wid);return await repo.ExecuteCommunityAsync(owner,location,new(Guid.NewGuid(),action,wid,current.Revision,target,Text:text));
        }
        await Community(a,loc,CommunityAction.InviteWindow,C);var invitation=(await repo.LoadCommunityAsync(cross,loc with{ChannelId=2})).Invitations.Single();Check(invitation.Generation==(await repo.LoadCommunityAsync(a,loc)).Windows.Single().Revision,"communication_invitation_current_revision");await Community(cross,loc with{ChannelId=2},CommunityAction.JoinWindow);await Community(a,loc,CommunityAction.InviteWindow,B);await Community(b,loc,CommunityAction.JoinWindow);
        await Community(cross,loc with{ChannelId=2},CommunityAction.WindowChat,text:"cross-channel");Check((await repo.LoadCommunityAsync(a,loc)).Windows.Single().Chats.Single().Text=="cross-channel","world_communication_chat");
        await Community(a,loc,CommunityAction.InviteWindow,O);await Reject(()=>Community(observer,loc,CommunityAction.JoinWindow),"communication_invitation_invalid");await Community(observer,loc,CommunityAction.RejectWindow);Check((await repo.LoadCommunityAsync(observer,loc)).Invitations.Length==0,"communication_reject_blocks");
        await Community(b,loc,CommunityAction.LeaveWindow);await Community(a,loc,CommunityAction.RefreshAppearance);Check((await repo.LoadCommunityAsync(a,loc)).Windows.Single().Members.Length==2,"communication_leave_appearance");
        var fame=new CommunityCommand(Guid.NewGuid(),CommunityAction.FameUp,Guid.Empty,0,B);var f=await repo.ExecuteCommunityAsync(a,loc,fame);Check(f.Receipt.Accepted&&f.Receipt.Fame==1,"fame_up");var fr=await repo.ExecuteCommunityAsync(a,loc,fame);Check(fr.Replayed&&fr.Receipt==f.Receipt&&await Sql(sessions,"SELECT COUNT(*) FROM FameHistory",scalar:true)==1,"fame_duplicate_no_cost");
        Check(!(await repo.ExecuteCommunityAsync(a,loc,fame with{OperationId=Guid.NewGuid(),Action=CommunityAction.FameDown})).Receipt.Accepted,"fame_daily_limit");await Sql(sessions,"UPDATE FameHistory SET CreatedAt=CreatedAt-90000000",null);Check((await repo.ExecuteCommunityAsync(a,loc,fame with{OperationId=Guid.NewGuid()})).Receipt.Code=="fame_monthly_limit","target_monthly_limit");
        var other=await repo.ExecuteCommunityAsync(a,loc,fame with{OperationId=Guid.NewGuid(),TargetId=O,Action=CommunityAction.FameDown});Check(other.Receipt.Accepted&&other.Receipt.Fame==-1,"monthly_other_target_allowed");Check(!(await repo.ExecuteCommunityAsync(b,loc,fame with{OperationId=Guid.NewGuid(),TargetId=C})).Receipt.Accepted,"fame_cross_channel_denied");
        Console.WriteLine("P14 named communication3/full/crosschannel/avatar/reject/fame daily/target30day/originalID PASS");
        await Reject(()=>repo.ExecuteWorldAdminAsync(b,loc,new(Guid.NewGuid(),"rate","exp 2",ExpectedSettingsVersion:1),[]),"ability_gm_permission_required");
        Check(!(await repo.LoadWorldAdminAsync(b,loc)).Authorized&&(await repo.LoadWorldAdminAsync(b,loc)).Commands.Length==0,"ordinary_admin_projection_hidden");
        await Sql(sessions,"INSERT INTO AccountSkillAuthorities(AccountId,Revision,CanUseGmSkills,ExpiresAt) SELECT AccountId,1,1,@until FROM Characters WHERE CharacterId=@id",new{id=A.ToString("N"),until=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()+120000});
        var settings=await repo.LoadWorldSettingsAsync(1);var rateCommand=new WorldAdminCommand(Guid.NewGuid(),"rate","exp 2",ExpectedSettingsVersion:settings.Version);var rated=await repo.ExecuteWorldAdminAsync(a,loc,rateCommand,[]);
        var rateReplay=await repo.ExecuteWorldAdminAsync(a,loc,rateCommand,[]);Check(rateReplay.Replayed&&JsonSerializer.Serialize(rateReplay.Receipt)==JsonSerializer.Serialize(rated.Receipt)&&rateReplay.Current.Settings.Version==settings.Version+1,"rates_replay_one_version");
        await Reject(()=>repo.ExecuteWorldAdminAsync(a,loc,rateCommand with{OperationId=Guid.NewGuid(),Arguments="drop 0"},[]),"world_settings_version_conflict");await Reject(()=>repo.ExecuteWorldAdminAsync(a,loc,rateCommand with{Arguments="exp 3"},[]),"p14_payload_conflict");
        settings=await repo.LoadWorldSettingsAsync(1);await repo.ExecuteWorldAdminAsync(a,loc,new(Guid.NewGuid(),"rate","mesos 3",ExpectedSettingsVersion:settings.Version),[]);settings=await repo.LoadWorldSettingsAsync(1);
        Check((await repo.LoadWorldAdminAsync(cross,loc with{ChannelId=2})).Settings==settings,"settings_cross_channel_sql_authority");
        var asset=await repo.LoadAssetCharacterAsync(observer.CharacterId);var kill=new KillRewardCommand(Guid.NewGuid(),Guid.NewGuid(),loc,100100,[new(observer,10,asset.BaseState.Hp,asset.BaseState.Mp,asset.BaseState.StatsRevision)],[new(Guid.NewGuid(),observer.CharacterId,0,true,10,0,0)],Rates:settings.Rates);
        var reward=await repo.CommitKillRewardAsync(kill,content.Combat);Check(reward.Characters.Single().State.Exp==asset.BaseState.Exp+20&&reward.Drops.Single().Quantity==30,"actual_sql_reward_exp_mesos_rates");
        var current=await repo.LoadWorldSettingsAsync(1);await repo.ExecuteWorldAdminAsync(a,loc,new(Guid.NewGuid(),"rate","exp 4",ExpectedSettingsVersion:current.Version),[]);
        var rewardReplay=await repo.CommitKillRewardAsync(kill,content.Combat);Check(rewardReplay.Characters.Single().State.Exp==reward.Characters.Single().State.Exp&&await Sql(sessions,"SELECT COUNT(*) FROM CombatKills WHERE KillRewardId=@id",new{id=kill.KillRewardId.ToString("N")},true)==1,"reward_original_historical_rate_immutable");
        await repo.ExecuteWorldAdminAsync(a,loc,new(Guid.NewGuid(),"notice","두 채널 공지"),[]);Check((await repo.LoadWorldAdminAsync(cross,loc with{ChannelId=2})).Notices.Single().Text=="두 채널 공지","world_notice");
        await AdminAssets(repo,sessions,content,a,observer,loc);
        await AdminMaps(repo,sessions,content,a,observer,loc);
        await AdminRecovery(repo,sessions,content,a,observer,loc);
        await AdminEventIntent(repo,sessions,content);
        var banCommand=new WorldAdminCommand(Guid.NewGuid(),"ban","perm 검증 제재",B);await repo.ExecuteWorldAdminAsync(a,loc,banCommand,[]);await Reject(()=>repo.LoadCommunityAsync(b,loc),"lease_lost");await Reject(()=>repo.LoginAsync(credentials[B].Name,credentials[B].Password),"account_banned");
        var banReplay=await repo.ExecuteWorldAdminAsync(a,loc,banCommand,[]);Check(banReplay.Replayed&&await Sql(sessions,"SELECT COUNT(*) FROM AccountSanctions",scalar:true)==1,"ban_same_id_one_sanction");
        var history=await repo.ExecuteWorldAdminAsync(a,loc,new(Guid.NewGuid(),"banhistory",TargetId:B),[]);Check(history.Receipt.Lines.Length==1,"banhistory");await repo.ExecuteWorldAdminAsync(a,loc,new(Guid.NewGuid(),"unban",TargetId:B),[]);await repo.LoginAsync(credentials[B].Name,credentials[B].Password);
        await repo.CleanupExpiredAsync();var newTicket=await repo.IssueTicketAsync((await repo.GetCharacterAsync(b.CharacterId))!.AccountId,1,b.CharacterId,1);await repo.ConsumeTicketAsync(newTicket.Ticket,1);var newActive=await repo.ActivateAndLoadAsync(newTicket.AdmissionId,"p14-check");b=new(b.CharacterId,newTicket.AdmissionId,newActive.Lease.OwnerNodeId,newActive.Lease.OwnerEpoch);
        Console.WriteLine("P14 named ordinaryGM denied/world rate CAS/actual EXPmesos TX/original killID/version history/notice/ban socket+login/unban/history PASS");
        long memberCloseRevision=await Sql(sessions,"SELECT Revision FROM P14WorldState WHERE WorldId=1",scalar:true);
        Guid memberClose=Guid.NewGuid();await repo.CloseP14MembershipAsync(memberClose,a,loc);
        Check(await Sql(sessions,"SELECT Revision FROM P14WorldState WHERE WorldId=1",scalar:true)==memberCloseRevision+1&&
            (await repo.LoadCommunityAsync(cross,loc with{ChannelId=2})).Windows.All(window=>window.Members.All(member=>member.CharacterId!=A)),"member_leave_changes_projection_once");
        await repo.CloseP14MembershipAsync(memberClose,a,loc);
        Check(await Sql(sessions,"SELECT Revision FROM P14WorldState WHERE WorldId=1",scalar:true)==memberCloseRevision+1,"member_leave_original_receipt_no_extra_revision");
        foreach(var owner in new[]{a,b,observer,cross})await repo.SaveAndReleaseAsync(owner.CharacterId,owner.OwnerEpoch,(await repo.LoadAssetCharacterAsync(owner.CharacterId)).BaseState,Guid.NewGuid().ToString("N"));
        Check(await Sql(sessions,"SELECT SUM(Pending+Active) FROM Channels",scalar:true)==0,"no_admission_leak");
    }
}
