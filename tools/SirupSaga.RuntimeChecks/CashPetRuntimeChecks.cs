using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;
using System.Text.Json;

internal static class CashPetRuntimeChecks
{
    static void Check(bool value,string code){if(!value)throw new InvalidOperationException("펫·캐시 프레임: "+code);}
    public static async Task RunAsync()
    {
        var content=ContentCatalog.Load(Environment.GetEnvironmentVariable("SIRUP_VERIFICATION_CONTENT_ROOT")??"content");
        foreach(string mode in new[]{"Single","Graph"})await Character(mode,content);
        Console.WriteLine("펫·캐시 Single/Graph PASS: 실제신규wire구매/原IDQuery/locker→pet/AOI follow/서버자동메소줍기/이름표1소비/해제/로그아웃자산보존/패키지이다.");
    }
    private static async Task Character(string mode,ContentCatalog content)
    {
        Directory.CreateDirectory("artifacts/runtime-checks");var sessions=PersistenceSetup.Create(new DbOptions{ConnectionString="Data Source="+Path.GetFullPath("artifacts/runtime-checks/cashpet-frame-"+Guid.NewGuid().ToString("N")+".sqlite")});
        var repo=new GameRepository(sessions,content.Items,content.Abilities);await repo.MigrateAsync();
        async Task Sql(string text,params (string Name,object Value)[] values){await using var s=await sessions.OpenAsync(CancellationToken.None);await using var sql=s.Connection.CreateCommand();sql.CommandText=text;foreach(var value in values){var p=sql.CreateParameter();p.ParameterName=value.Name;p.Value=value.Value;sql.Parameters.Add(p);}await sql.ExecuteNonQueryAsync();}
        async Task<(CharacterView Character,ConsumedTicket Admission)> Create(bool purchaser)
        {
            string name="cpf"+Guid.NewGuid().ToString("N")[..12],password=Guid.NewGuid().ToString("N");var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);var c=await repo.CreateCharacterAsync(account.AccountId,name,1,new());string id=Guid.Parse(c.CharacterId).ToString("N");
            await Sql("UPDATE Characters SET X=450,Y=300,FixedX=115200,FixedY=76800,Mesos=100 WHERE CharacterId=@id",("@id",id));
            if(purchaser)
            {
                await Sql("INSERT INTO CashAccounts(AccountId,Nx) VALUES(@id,10000)",("@id",Guid.Parse(account.AccountId).ToString("N")));
                var item=content.Items.CreateItem(1812000,1,Guid.NewGuid(),_=>0) with{Slot=-18};
                await Sql("INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@instance,@character,1812000,1,-18,1,0,0,0,0,@stats)",("@instance",item.InstanceId.ToString("N")),("@character",id),("@stats",JsonSerializer.Serialize(item.Stats)));
            }
            var ticket=await repo.IssueTicketAsync(account.AccountId,1,c.CharacterId,1);return(c,await repo.ConsumeTicketAsync(ticket.Ticket,1));
        }
        var aa=await Create(true);var bb=await Create(false);
        using var runtime=new FrameRuntime(content,new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?>{["Frame:Mode"]=mode}).Build(),NullLogger<FrameRuntime>.Instance,repo);
        await using var a=new SocialChecks.Player(runtime,aa.Character,aa.Admission);await using var b=new SocialChecks.Player(runtime,bb.Character,bb.Admission);
        try
        {
            await runtime.StartAsync(CancellationToken.None);await a.Init(content);await b.Init(content);var full=await a.Wait<CashPetFull>();Check(full.Nx==10000&&full.Locker.Length==0,"초기계정잔액");
            CashPetUse Input(CashPetAction action,int sn=0,Guid instance=default,string text="")=>new(){OperationId=Guid.NewGuid(),Action=(int)action,AccountRevision=full.AccountRevision,PetRevision=full.PetRevision,InventoryRevision=full.InventoryRevision,TeleportRevision=full.TeleportRevision,ProductVersion=full.ProductVersion,Sn=sn,InstanceId=instance,Text=text,MapId=100000000,BaselineId=a.Baseline,SessionGeneration=31,OwnerEpoch=a.Epoch};
            async Task<CashPetResult> Use(CashPetUse input,bool query=false)
            {
                // 실제 클라이언트처럼 이동 후 받은 새 baseline으로 Query를 전송한다.
                if(a.Seen.OfType<MapEnter>().LastOrDefault() is{} latest){a.Baseline=latest.BaselineId;a.Epoch=latest.OwnerEpoch;}
                long tick=a.Seen.OfType<CashPetResult>().Select(r=>r.ServerTick).DefaultIfEmpty().Max();input.Query=query;input.BaselineId=a.Baseline;input.OwnerEpoch=a.Epoch;a.Send(PacketId.CashPetUse,input);var result=await a.Wait<CashPetResult>(r=>r.OperationId==input.OperationId&&r.ServerTick>tick&&r.Status!="Pending");full=await a.Wait<CashPetFull>(f=>f.ServerTick>=result.ServerTick);return result;
            }
            var savedMap=Input(CashPetAction.AddTeleportMap);Check((await Use(savedMap)).Accepted,"저장목록실제wire");Check((await Use(Input(CashPetAction.AddTeleportMap))).Accepted,"중복맵저장wire");
            var delete=Input(CashPetAction.DeleteTeleportMap);delete.TargetValue=100000000;Check((await Use(delete)).Accepted&&full.RegularTeleportMaps[0]==TeleportRockRules.EmptyMap&&full.RegularTeleportMaps[1]==100000000&&full.TeleportRevision==3&&full.Nx==10000&&full.AccountRevision==0&&full.PetRevision==0&&full.InventoryRevision==0,"첫슬롯삭제/미압축/별도revision/자산불변");
            Check((await Use(savedMap,true)).Accepted&&full.TeleportRevision==3&&full.RegularTeleportMaps[0]==TeleportRockRules.EmptyMap,"원래저장ID조회재설치0");
            var purchase=Input(CashPetAction.Purchase,90000200);Check((await Use(purchase)).Accepted&&full.Nx==8900&&full.Locker.Length==3,"실제패키지구매");
            Guid pet=full.Locker.Single(i=>i.ItemId==5000000).InstanceId,rename=full.Locker.Single(i=>i.ItemId==5170000).InstanceId;
            Check((await Use(purchase,true)).Accepted&&full.Nx==8900&&full.Locker.Length==3,"wireQuery중복지급0");
            Check((await Use(Input(CashPetAction.Withdraw,instance:pet))).Accepted,"펫꺼내기");
            Check((await Use(Input(CashPetAction.Withdraw,instance:rename))).Accepted,"이름표꺼내기");
            var asset=await repo.LoadAssetCharacterAsync(aa.Character.CharacterId);
            var dropIntent=new InventoryIntent{OperationId=Guid.NewGuid(),ExpectedRevision=asset.Inventory.Revision,Action=(int)InventoryAction.DropMesos,MesosAmount=20};
            a.Send(PacketId.InventoryUse,new InventoryUse{Intent=dropIntent,MapId=100000000,BaselineId=a.Baseline,SessionGeneration=31,OwnerEpoch=a.Epoch});
            var dropped=await a.Wait<InventoryResult>(r=>r.OperationId==dropIntent.OperationId&&r.Status=="Committed");Check(dropped.Accepted,"원자메소버리기");var drops=await a.Wait<CombatFull>(d=>d.ServerTick>=dropped.ServerTick&&d.Drops.Any(i=>i.DropId==dropIntent.OperationId));var drop=drops.Drops.Single(i=>i.DropId==dropIntent.OperationId);full=await a.Wait<CashPetFull>(f=>f.ServerTick>=dropped.ServerTick&&f.InventoryRevision>=dropped.InventoryRevision);
            Check((await Use(Input(CashPetAction.EquipPet,instance:pet))).Accepted,"실제펫장착");var visible=await b.Wait<CashPetFull>(f=>f.Pets.Any(p=>p.InstanceId==pet));Check(visible.Pets.Single(p=>p.InstanceId==pet).X==430,"follow소유자450offset20");
            var picked=await a.Wait<PickupResult>(r=>r.DropId==drop.DropId&&r.Accepted);Check(picked.IsMesos&&picked.Quantity==20,"자동메소pickup실제지급");
            var snapshot=await repo.LoadAssetCharacterAsync(aa.Character.CharacterId);var original=await repo.FindDropPickupAsync(picked.OperationId);Check(original is not null&&snapshot.BaseState.Mesos==100,"자동줍기receipt");
            full=await a.Wait<CashPetFull>(f=>f.InventoryRevision==snapshot.Inventory.Revision&&f.ServerTick>=picked.ServerTick);
            Check((await Use(Input(CashPetAction.RenamePet,instance:rename,text:"프레임펫"))).Accepted,"이름표효과");await b.Wait<CashPetFull>(f=>f.Pets.Any(p=>p.InstanceId==pet&&p.Name=="프레임펫"));Check(!(await repo.LoadAssetCharacterAsync(aa.Character.CharacterId)).Inventory.Items.Any(i=>i.InstanceId==rename),"이름표소비1");
            async Task<Guid> BuyWithdraw(int itemId)
            {
                int sn=CashPetRules.Products.Single(p=>p.ItemId==itemId).Sn;Check((await Use(Input(CashPetAction.Purchase,sn))).Accepted,"효과상품구매");var item=full.Locker.Single(i=>i.ItemId==itemId);Check((await Use(Input(CashPetAction.Withdraw,instance:item.InstanceId))).Accepted,"효과상품출금");return item.InstanceId;
            }
            var weather=await BuyWithdraw(5120000);var weatherInput=Input(CashPetAction.UseCash,instance:weather,text:"실제 프레임 눈이다.");Check((await Use(weatherInput)).Accepted,"날씨실제cast");await b.Wait<CashPetFull>(f=>f.Effects.Any(e=>e.OperationId==weatherInput.OperationId&&e.ItemId==5120000));Check((await Use(weatherInput,true)).Accepted,"날씨조회");Check((await repo.LoadCashMapEffectsAsync(new(1,1,100000000,Guid.Empty))).Length==1,"날씨조회중복0");
            var megaphone=await BuyWithdraw(5072000);var shout=Input(CashPetAction.UseCash,instance:megaphone,text:"월드 캐시 외침이다.");Check((await Use(shout)).Accepted,"확성기소비cast");var message=await b.Wait<SocialChat>(m=>m.MessageId==shout.OperationId);Check(message.Text==shout.Text,"확성기actualSocialOutbox");Check((await Use(shout,true)).Accepted,"확성기조회");
            Check(runtime.TryEnqueueWorldPosition(new(a.SessionId,31,a.Epoch,100000000,600,300)),"실제ownerposition");await a.Wait<MoveAck>(m=>m.State.X==600*256);await b.Wait<CashPetFull>(f=>f.Pets.Any(p=>p.InstanceId==pet&&p.X==580));
            full=await a.Wait<CashPetFull>(f=>f.Pets.Any(p=>p.InstanceId==pet&&p.X==580));Check((await Use(Input(CashPetAction.UnequipPet,instance:pet))).Accepted,"펫해제");await b.Wait<CashPetFull>(f=>f.ServerTick>visible.ServerTick&&f.Pets.All(p=>p.InstanceId!=pet));
            var rock=await BuyWithdraw(5040000);var teleport=Input(CashPetAction.UseCash,instance:rock);teleport.Value=100000000;
            var portal=content.Preview().Maps.Single(map=>map.MapId==100000000).Portals[0];Check((await Use(teleport)).Accepted,"동일맵돌실제소비");
            await a.Wait<MoveAck>(ack=>ack.State.X==portal.X*256&&ack.State.Y==portal.Y*256);var paid=await repo.LoadAssetCharacterAsync(aa.Character.CharacterId);Check(!paid.Inventory.Items.Any(i=>i.InstanceId==rock),"동일맵이동실제actor/아이템소비1");
            Check(runtime.TryEnqueueWorldPosition(new(a.SessionId,31,a.Epoch,100000000,portal.X+40,portal.Y)),"조회뒤위치분리");await a.Wait<MoveAck>(ack=>ack.State.X==(portal.X+40)*256);
            var teleportQuery=await Use(teleport,true);Check(teleportQuery.Accepted&&full.InventoryRevision==paid.Inventory.Revision,"동일맵원래ID조회비용0");var queryAck=await a.Wait<MoveAck>(ack=>ack.ServerTick>=teleportQuery.ServerTick);Check(queryAck.State.X==(portal.X+40)*256,"동일맵조회과거landing재설치0");
            var current=await repo.LoadAssetCharacterAsync(aa.Character.CharacterId);a.Send(PacketId.LeaveWorld,new LeaveWorld());await a.Wait<LeaveResult>(r=>r.Saved);
            var saved=await repo.LoadAssetCharacterAsync(aa.Character.CharacterId);Check(saved.Inventory.Revision==current.Inventory.Revision&&saved.BaseState.Mesos==100,"로그아웃자산보존");
        }
        finally{await runtime.StopAsync(CancellationToken.None);}
    }
}
