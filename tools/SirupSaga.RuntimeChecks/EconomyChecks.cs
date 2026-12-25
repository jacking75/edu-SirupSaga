using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static class EconomyChecks
{
    static void Check(bool condition,string code){if(!condition)throw new InvalidOperationException("Economy frame: "+code);}
    public static async Task RunAsync()
    {
        Directory.CreateDirectory("artifacts/runtime-checks");var content=ContentCatalog.Load(Path.GetFullPath("content"));
        var sessions=PersistenceSetup.Create(new DbOptions{ConnectionString="Data Source="+Path.GetFullPath("artifacts/runtime-checks/economy-"+Guid.NewGuid().ToString("N")+".sqlite")});
        var repo=new GameRepository(sessions,content.Items,content.Abilities);await repo.MigrateAsync();
        async Task Sql(string sql,object values)
        {
            await using var db=await sessions.OpenAsync(CancellationToken.None);await using var cmd=db.Connection.CreateCommand();cmd.CommandText=sql;
            foreach(var p in values.GetType().GetProperties()){var parameter=cmd.CreateParameter();parameter.ParameterName="@"+p.Name;parameter.Value=p.GetValue(values)??DBNull.Value;cmd.Parameters.Add(parameter);}
            await cmd.ExecuteNonQueryAsync();
        }
        async Task<(CharacterView Character,ConsumedTicket Admission,InventoryItem Gear)> New(string prefix)
        {
            string name=prefix+Guid.NewGuid().ToString("N")[..10],password=Guid.NewGuid().ToString("N");
            var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());
            await Sql("UPDATE Characters SET Mesos=1000000,X=450,Y=100,FixedX=115200,FixedY=25600 WHERE CharacterId=@id",new{id=Guid.Parse(character.CharacterId).ToString("N")});
            var definition=content.Items.Definitions.First(d=>d.Category==1 && d.CanDrop && !new[]{1040002,1060002,1072001,1302000}.Contains(d.ItemId));
            var gear=content.Items.CreateItem(definition.ItemId,1,Guid.NewGuid(),_=>0) with{Slot=1,Stats=new ItemStats(Strength:9,MaxMp:7),ScrollLevel=2,UpgradeSlots=3};
            await Sql("INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@instance,@character,@item,1,1,1,0,0,3,2,@stats)",
                new{instance=gear.InstanceId.ToString("N"),character=Guid.Parse(character.CharacterId).ToString("N"),item=gear.ItemId,stats=JsonSerializer.Serialize(gear.Stats)});
            var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);return(character,await repo.ConsumeTicketAsync(ticket.Ticket,1),gear);
        }
        var aa=await New("ta");var bb=await New("tb");
        using var runtime=new FrameRuntime(content,new ConfigurationBuilder().Build(),NullLogger<FrameRuntime>.Instance,repo);
        await using var a=new SocialChecks.Player(runtime,aa.Character,aa.Admission);await using var b=new SocialChecks.Player(runtime,bb.Character,bb.Admission);
        var latest=new Dictionary<SocialChecks.Player,EconomyFull>();
        EconomyUse Use(SocialChecks.Player player,EconomyInputIntent intent)=>new(){Intent=intent,MapId=100000000,BaselineId=player.Baseline,OwnerEpoch=player.Epoch,SessionGeneration=31};
        void Request(SocialChecks.Player player)=>player.Send(PacketId.EconomyRequest,new EconomyRequest{MapId=100000000,BaselineId=player.Baseline,OwnerEpoch=player.Epoch,SessionGeneration=31});
        async Task<EconomyFull> Full(SocialChecks.Player player,long revision,Func<EconomyFull,bool>? predicate=null)
        {
            Request(player);var full=await player.Wait<EconomyFull>(f=>f.Revision>=revision && (predicate?.Invoke(f)??true));latest[player]=full;return full;
        }
        EconomyInputIntent Intent(SocialChecks.Player player,EconomyAction action,Guid group=default,Guid target=default,Guid item=default,int quantity=0,long mesos=0)=>new()
        {OperationId=Guid.NewGuid(),Action=(int)action,GroupId=group,TargetCharacterId=target,ItemInstanceId=item,Quantity=quantity,Mesos=mesos,ExpectedRevision=latest[player].Revision};
        async Task<EconomyResult> Do(SocialChecks.Player player,EconomyInputIntent intent,bool accepted=true,string? code=null)
        {
            player.Send(PacketId.EconomyUse,Use(player,intent));var result=await player.Wait<EconomyResult>(r=>r.OperationId==intent.OperationId && r.Status!="Pending");
            Check(result.Accepted==accepted && (code is null || result.Code==code),"action_"+intent.Action+"_"+result.Code);await Full(player,result.Revision);return result;
        }
        try
        {
            await runtime.StartAsync(CancellationToken.None);await a.Init(content);await b.Init(content);await Full(a,0);await Full(b,0);
            var invitation=Intent(a,EconomyAction.TradeInvite,target:Guid.Parse(bb.Character.CharacterId));var invited=await Do(a,invitation);
            await Full(b,invited.Revision,f=>f.Trades.Any(t=>t.TradeId==invitation.OperationId));
            var accepted=await Do(b,Intent(b,EconomyAction.TradeAccept,invitation.OperationId));await Full(a,accepted.Revision);
            var offeredA=await Do(a,Intent(a,EconomyAction.TradeOfferItem,invitation.OperationId,item:aa.Gear.InstanceId,quantity:1));
            await Full(b,offeredA.Revision);var offeredB=await Do(b,Intent(b,EconomyAction.TradeOfferItem,invitation.OperationId,item:bb.Gear.InstanceId,quantity:1));
            await Full(a,offeredB.Revision);var escrow=Intent(a,EconomyAction.TradeOfferMesos,invitation.OperationId,mesos:50000);
            await using(var holdSession=await sessions.OpenAsync(CancellationToken.None))
            {
                await using var hold=holdSession.Connection.CreateCommand();hold.CommandText="BEGIN IMMEDIATE";await hold.ExecuteNonQueryAsync();
                try
                {
                    a.Send(PacketId.EconomyUse,Use(a,escrow));a.Send(PacketId.EconomyUse,Use(a,escrow));
                    Check((await a.Wait<EconomyResult>(r=>r.OperationId==escrow.OperationId)).Status=="Pending","same_inflight_id_pending");
                    var conflict=Intent(a,EconomyAction.TradeOfferMesos,invitation.OperationId,mesos:50001);conflict.OperationId=escrow.OperationId;
                    a.Send(PacketId.EconomyUse,Use(a,conflict));Check((await a.Wait<EconomyResult>(r=>r.OperationId==escrow.OperationId && r.Status=="Rejected")).Code=="economy_payload_conflict","inflight_payload_conflict");
                }
                finally{await using var release=holdSession.Connection.CreateCommand();release.CommandText="COMMIT";await release.ExecuteNonQueryAsync();}
            }
            var mesosCommitted=await a.Wait<EconomyResult>(r=>r.OperationId==escrow.OperationId && r.Accepted);await Full(a,mesosCommitted.Revision);await Full(b,mesosCommitted.Revision);
            var lockA=await Do(a,Intent(a,EconomyAction.TradeLock,invitation.OperationId));await Full(b,lockA.Revision);
            await Do(b,Intent(b,EconomyAction.TradeOfferMesos,invitation.OperationId,mesos:1),false,"trade_offer_locked");
            var lockB=await Do(b,Intent(b,EconomyAction.TradeLock,invitation.OperationId));await Full(a,lockB.Revision);
            var firstConfirm=await Do(a,Intent(a,EconomyAction.TradeConfirm,invitation.OperationId));await Full(b,firstConfirm.Revision);
            var final=Intent(b,EconomyAction.TradeConfirm,invitation.OperationId);var committed=await Do(b,final);
            var inventoryB=await b.Wait<InventoryFull>(f=>f.OperationId==final.OperationId && f.Items.Any(i=>i.InstanceId==aa.Gear.InstanceId));
            var inventoryA=await a.Wait<InventoryFull>(f=>f.OperationId==final.OperationId && f.Items.Any(i=>i.InstanceId==bb.Gear.InstanceId));
            Check(inventoryA.Stats.Mesos==950000 && inventoryB.Stats.Mesos==1049750 && inventoryB.Items.Single(i=>i.InstanceId==aa.Gear.InstanceId).Stats.Strength==9 && inventoryB.Items.Single(i=>i.InstanceId==aa.Gear.InstanceId).ScrollLevel==2,"bilateral_inventory_wire_coherent");
            var stateA=await repo.LoadAssetCharacterAsync(aa.Character.CharacterId);var stateB=await repo.LoadAssetCharacterAsync(bb.Character.CharacterId);
            Check(stateA.BaseState.Mesos==inventoryA.Stats.Mesos && stateB.BaseState.Mesos==inventoryB.Stats.Mesos && stateA.Inventory.Revision==inventoryA.Revision && stateB.Inventory.Revision==inventoryB.Revision,"sql_matches_both_live_assets");
            await Full(a,committed.Revision);await Do(b,final);Check((await repo.LoadAssetCharacterAsync(aa.Character.CharacterId)).BaseState==stateA.BaseState && (await repo.LoadAssetCharacterAsync(bb.Character.CharacterId)).BaseState==stateB.BaseState,"replayed_confirm_additional_cost_zero");
            var cancelInvite=Intent(a,EconomyAction.TradeInvite,target:Guid.Parse(bb.Character.CharacterId));var cancelCreated=await Do(a,cancelInvite);
            await Full(b,cancelCreated.Revision,f=>f.Trades.Any(t=>t.TradeId==cancelInvite.OperationId));var cancelAccepted=await Do(b,Intent(b,EconomyAction.TradeAccept,cancelInvite.OperationId));
            await Full(a,cancelAccepted.Revision);var beforeLeave=await Do(a,Intent(a,EconomyAction.TradeOfferMesos,cancelInvite.OperationId,mesos:123));
            var peerBefore=(await repo.LoadAssetCharacterAsync(bb.Character.CharacterId)).BaseState;
            a.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await a.Wait<LeaveResult>()).Saved,"leave_cancel_then_final_save");
            await Full(b,beforeLeave.Revision+1,f=>f.Trades.Any(t=>t.TradeId==cancelInvite.OperationId && t.State=="Cancelled"));
            Check((await repo.LoadAssetCharacterAsync(bb.Character.CharacterId)).BaseState==peerBefore,"leave_cancel_does_not_heal_peer");
            await using(var db=await sessions.OpenAsync(CancellationToken.None))
            {
                await using var query=db.Connection.CreateCommand();query.CommandText="SELECT SUM(Mesos) FROM EconomyBalanceReturns WHERE CharacterId=@id";var parameter=query.CreateParameter();parameter.ParameterName="@id";parameter.Value=Guid.Parse(aa.Character.CharacterId).ToString("N");query.Parameters.Add(parameter);
                Check(Convert.ToInt64(await query.ExecuteScalarAsync())==123,"disconnect_escrow_durable_return");
            }
            b.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await b.Wait<LeaveResult>()).Saved,"peer_leave");Check(runtime.Status.FatalError is null,"frame_fatal");
            Console.WriteLine("Economy frame Graph PASS: actual 두session교환·escrow item/mesos·SQL대기 Pending/payload충돌·offer freeze·양자confirm/full/SQL일치·원래ID replay0효과·퇴장escrow반환함이다.");
        }
        finally{await runtime.StopAsync(CancellationToken.None);}
    }
}
