using System.Text.Json;
using Mmo.Data;
using MySqlConnector;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static class CashPetDbChecks
{
    static void Check(bool value,string code){if(!value)throw new InvalidOperationException("펫·캐시SQL: "+code);}
    public static async Task RunAsync(bool mysql)
    {
        string directory=Path.GetFullPath("artifacts/runtime-checks");Directory.CreateDirectory(directory);
        var options=new DbOptions{ConnectionString="Data Source="+Path.Combine(directory,"cashpet-"+Guid.NewGuid().ToString("N")+".sqlite")};
        MySqlConnection? admin=null;string database="";
        if(mysql)
        {
            var secret=Environment.GetEnvironmentVariable("SIRUP_MYSQL_CONNECTION")??Environment.GetEnvironmentVariable("Database__ConnectionString")??throw new InvalidOperationException("mysql환경변수누락");
            var builder=new MySqlConnectionStringBuilder(secret){Database="",UseAffectedRows=false};admin=new(builder.ConnectionString);await admin.OpenAsync();
            database="sirupsaga_verify_"+Guid.NewGuid().ToString("N")[..16];await using var create=admin.CreateCommand();create.CommandText=$"CREATE DATABASE `{database}` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin";await create.ExecuteNonQueryAsync();builder.Database=database;options.Provider=DbProviderKind.MySql;options.ConnectionString=builder.ConnectionString;
        }
        try
        {
            var content=ContentCatalog.Load(Environment.GetEnvironmentVariable("SIRUP_VERIFICATION_CONTENT_ROOT")??"content");
            var sessions=PersistenceSetup.Create(options);var repo=new GameRepository(sessions,content.Items,content.Abilities);await repo.MigrateAsync();await Verify(repo,sessions,content);
            Console.WriteLine("펫·캐시 "+(mysql?"MySQL":"SQLite")+" SQL PASS: 구매receipt/동시잔액CAS/패키지전체rollback/계정보관함/원래itemID/펫generation/이름·상호작용·만료/현owner/캐시효과/안전부적이다.");
        }
        finally
        {
            if(admin is not null){MySqlConnection.ClearAllPools();await using var drop=admin.CreateCommand();drop.CommandText=$"DROP DATABASE `{database}`";await drop.ExecuteNonQueryAsync();await admin.DisposeAsync();}
        }
    }
    private static async Task Verify(GameRepository repo,IDbSessionFactory sessions,ContentCatalog content)
    {
        async Task Sql(string text,params (string Name,object Value)[] values){await using var s=await sessions.OpenAsync(CancellationToken.None);await using var sql=s.Connection.CreateCommand();sql.CommandText=text;foreach(var value in values){var p=sql.CreateParameter();p.ParameterName=value.Name;p.Value=value.Value;sql.Parameters.Add(p);}await sql.ExecuteNonQueryAsync();}
        async Task<long> Count(string text){await using var s=await sessions.OpenAsync(CancellationToken.None);await using var sql=s.Connection.CreateCommand();sql.CommandText=text;return Convert.ToInt64(await sql.ExecuteScalarAsync());}
        string name="cp"+Guid.NewGuid().ToString("N")[..12],password=Guid.NewGuid().ToString("N");var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);var a=await repo.CreateCharacterAsync(account.AccountId,name,1,new());var b=await repo.CreateCharacterAsync(account.AccountId,name+"b",1,new());
        string aid=Guid.Parse(a.CharacterId).ToString("N"),accountId=Guid.Parse(account.AccountId).ToString("N");
        var ticket=await repo.IssueTicketAsync(account.AccountId,1,a.CharacterId,1);var admission=await repo.ConsumeTicketAsync(ticket.Ticket,1);var activation=await repo.ActivateAndLoadAsync(admission.AdmissionId,"cashpet-test");
        var owner=new CombatOwner(a.CharacterId,admission.AdmissionId,"cashpet-test",activation.Lease.OwnerEpoch);var location=new CombatLocation(1,1,100000000,Guid.Empty);
        await repo.LoadCashPetAsync(owner,location);await Sql("UPDATE CashAccounts SET Nx=10000,SyrupPoints=500 WHERE AccountId=@id",("@id",accountId));
        async Task<CashPetCommand> Command(CashPetAction action,int sn=0,Guid instance=default,string text="",int value=0,int target=0)
        {
            await repo.RenewLeaseAsync(owner.CharacterId,owner.NodeId,owner.OwnerEpoch);var snapshot=await repo.LoadCashPetAsync(owner,location);var asset=await repo.LoadAssetCharacterAsync(owner.CharacterId);
            return new(new(Guid.NewGuid(),action,snapshot.AccountRevision,snapshot.PetRevision,asset.Inventory.Revision,CashPetRules.Version,sn,0,instance,text,value,target),owner,location,new(asset.EffectiveStats.Hp,asset.EffectiveStats.Mp),asset.BaseState.StatsRevision);
        }
        async Task Reject(CashPetCommand command,string code){try{await repo.ExecuteCashPetAsync(command);throw new InvalidOperationException("거절안됨 "+code);}catch(PersistenceException e){Check(e.Code==code,e.Code+" != "+code);}catch(InventoryException e){Check(e.Code==code,e.Code+" != "+code);}}
        var purchase=await Command(CashPetAction.Purchase,90000001);var bought=await repo.ExecuteCashPetAsync(purchase);Check(bought.CashPet.Nx==9000&&bought.CashPet.Locker.Length==1,"첫구매");Guid petId=bought.CashPet.Locker.Single().InstanceId;
        var replay=await repo.ExecuteCashPetAsync(purchase);var query=await repo.FindCashPetAsync(purchase);Check(replay.Replayed&&query!.Replayed&&query.CashPet.Nx==9000&&query.CashPet.Locker.Single().InstanceId==petId,"재전송중복비용/ID");
        await Reject(purchase with{Intent=purchase.Intent with{Sn=90000100}},"cash_payload_conflict");await Reject((await Command(CashPetAction.Purchase,90000100)) with{Intent=(await Command(CashPetAction.Purchase,90000100)).Intent with{ProductVersion="old"}},"cash_product_version_conflict");
        await Reject(await Command(CashPetAction.Purchase,int.MaxValue),"cash_product_missing");
        var race=await Command(CashPetAction.Purchase,90000100);var race2=race with{Intent=race.Intent with{OperationId=Guid.NewGuid()}};
        var outcomes=await Task.WhenAll(new[]{race,race2}.Select(async c=>{try{await repo.ExecuteCashPetAsync(c);return true;}catch(PersistenceException e){Check(e.Code=="cash_revision_conflict","동시구매다른오류");return false;}}));Check(outcomes.Count(x=>x)==1&&(await repo.LoadCashPetAsync(owner,location)).Nx==8900,"동시구매한번");
        await Sql("UPDATE CashAccounts SET Nx=0 WHERE AccountId=@id",("@id",accountId));long itemsBefore=await Count("SELECT COUNT(*) FROM CashOwnedItems");await Reject(await Command(CashPetAction.Purchase,90000100),"cash_insufficient_balance");Check(await Count("SELECT COUNT(*) FROM CashOwnedItems")==itemsBefore,"돈부족부분지급");await Sql("UPDATE CashAccounts SET Nx=10000 WHERE AccountId=@id",("@id",accountId));
        for(int i=0;i<97;i++)await Sql("INSERT INTO CashOwnedItems(InstanceId,AccountId,Sn,ItemId,Quantity,ExpiresAt) VALUES(@id,@account,90000100,5040000,1,0)",("@id",Guid.NewGuid().ToString("N")),("@account",accountId));
        var fullPackage=await Command(CashPetAction.Purchase,90000200);await Reject(fullPackage,"cash_locker_full");Check((await repo.LoadCashPetAsync(owner,location)).Nx==10000&&await Count("SELECT COUNT(*) FROM CashOwnedItems")==99,"패키지부분지급");
        await Sql("DELETE FROM CashOwnedItems WHERE AccountId=@account AND InstanceId<>@pet",("@account",accountId),("@pet",petId.ToString("N")));
        var withdrawn=await repo.ExecuteCashPetAsync(await Command(CashPetAction.Withdraw,instance:petId));Check(withdrawn.Character.Inventory.Items.Any(i=>i.InstanceId==petId&&i.ExpiresAt==0),"locker원래ID보존/펫수명과아이템분리");
        var equipped=await repo.ExecuteCashPetAsync(await Command(CashPetAction.EquipPet,instance:petId));Check(equipped.CashPet.Pet is{Equipped:true,Level:1,Fullness:100,Generation:2},"펫생성/세대");
        var interacted=await repo.ExecuteCashPetAsync(await Command(CashPetAction.InteractPet,instance:petId));Check(interacted.CashPet.Pet!.LastInteraction>0,"상호작용시각");await Reject(await Command(CashPetAction.InteractPet,instance:petId),"pet_interaction_unavailable");
        await Reject(await Command(CashPetAction.Deposit,instance:petId),"cash_item_unavailable");
        await repo.ExecuteCashPetAsync(await Command(CashPetAction.UnequipPet,instance:petId));await repo.ExecuteCashPetAsync(await Command(CashPetAction.Deposit,instance:petId));Check((await repo.LoadCashPetAsync(owner,location)).Pet is null,"보관함펫중복장착");
        // 다른 캐릭터로 정상 로그아웃/입장한 뒤 동일 계정의 보관함과 펫 progress를 회수한다.
        var last=await repo.LoadAssetCharacterAsync(a.CharacterId);await repo.SaveAndReleaseAsync(a.CharacterId,owner.OwnerEpoch,last.BaseState,Guid.NewGuid().ToString("N"));
        var ticketB=await repo.IssueTicketAsync(account.AccountId,1,b.CharacterId,1);var admissionB=await repo.ConsumeTicketAsync(ticketB.Ticket,1);var activeB=await repo.ActivateAndLoadAsync(admissionB.AdmissionId,"cashpet-test");owner=new(b.CharacterId,admissionB.AdmissionId,"cashpet-test",activeB.Lease.OwnerEpoch);
        var lockerB=await repo.LoadCashPetAsync(owner,location);Check(lockerB.Locker.Single().InstanceId==petId,"같은계정다른캐릭터locker");await repo.ExecuteCashPetAsync(await Command(CashPetAction.Withdraw,instance:petId));var bPet=await repo.ExecuteCashPetAsync(await Command(CashPetAction.EquipPet,instance:petId));Check(bPet.CashPet.Pet!.LastInteraction==interacted.CashPet.Pet.LastInteraction&&bPet.CashPet.Pet.Generation>interacted.CashPet.Pet.Generation,"다른캐릭터펫상태보존");
        await Reject((await Command(CashPetAction.Purchase,90000100)) with{Owner=owner with{OwnerEpoch=owner.OwnerEpoch+1}},"lease_lost");
        async Task<Guid> BuyWithdraw(int sn){var receipt=await repo.ExecuteCashPetAsync(await Command(CashPetAction.Purchase,sn));var item=receipt.CashPet.Locker.Single(i=>i.Sn==sn);await repo.ExecuteCashPetAsync(await Command(CashPetAction.Withdraw,instance:item.InstanceId));return item.InstanceId;}
        string bid=Guid.Parse(b.CharacterId).ToString("N");
        await Sql("UPDATE CharacterPets SET NextHungerAt=1 WHERE CharacterId=@id",("@id",bid));var hungry=await repo.LoadCashPetAsync(owner,location);Check(hungry.Pet!.Fullness==99,"온라인배고픔1회");Check((await repo.LoadCashPetAsync(owner,location)).Pet!.Fullness==99,"배고픔중복0");
        await Sql("UPDATE CharacterPets SET NextHungerAt=1,HungerOwnerEpoch=0 WHERE CharacterId=@id",("@id",bid));Check((await repo.LoadCashPetAsync(owner,location)).Pet!.Fullness==99,"새owner오프라인누적0");
        Guid food=await BuyWithdraw(90000192);var fed=await repo.ExecuteCashPetAsync(await Command(CashPetAction.FeedPet,instance:food));Check(fed.CashPet.Pet!.Fullness==100&&!fed.Character.Inventory.Items.Any(i=>i.InstanceId==food),"먹이소비1/상한100");
        var expired=fed.CashPet.Pet with{ExpiresAt=1};await Sql("UPDATE CharacterPets SET PetJson=@pet WHERE CharacterId=@id",("@id",bid),("@pet",JsonSerializer.Serialize(expired)));await Sql("UPDATE CashOwnedItems SET PetJson=@pet,ExpiresAt=1 WHERE InstanceId=@id",("@id",petId.ToString("N")),("@pet",JsonSerializer.Serialize(expired)));
        Check((await repo.LoadCashPetAsync(owner,location)).Pet is{Equipped:false},"기한지난펫표시취소");var inactive=await repo.ExecuteCashPetAsync(await Command(CashPetAction.EquipPet,instance:petId));Check(inactive.CashPet.Pet is{Equipped:false},"만료펫부활용선택/장착거절");
        Guid water=await BuyWithdraw(CashPetRules.Products.Single(p=>p.ItemId==5180000).Sn);var revived=await repo.ExecuteCashPetAsync(await Command(CashPetAction.UseCash,instance:water));Check(revived.CashPet.Pet!.ExpiresAt>DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()+89L*86400000,"Q03생명의물90일");await repo.ExecuteCashPetAsync(await Command(CashPetAction.EquipPet,instance:petId));
        Guid rename=await BuyWithdraw(CashPetRules.Products.Single(p=>p.ItemId==5170000).Sn);var renamed=await repo.ExecuteCashPetAsync(await Command(CashPetAction.RenamePet,instance:rename,text:"새이름"));Check(renamed.CashPet.Pet!.Name=="새이름"&&!renamed.Character.Inventory.Items.Any(i=>i.InstanceId==rename),"이름표실제소비");
        Guid ap=await BuyWithdraw(CashPetRules.Products.Single(p=>p.ItemId==5050000).Sn);await Sql("UPDATE Characters SET Strength=8,Dexterity=4 WHERE CharacterId=@id",("@id",bid));var reset=await repo.ExecuteCashPetAsync(await Command(CashPetAction.UseCash,instance:ap,value:1,target:0));Check(reset.Character.BaseState.Strength==7&&reset.Character.BaseState.Dexterity==5,"AP실제재분배");
        foreach(var spec in new[]{(Stage:1,Job:100,Down:1000001,Up:1000002,Level:2),(Stage:2,Job:110,Down:1100000,Up:1101004,Level:6),(Stage:3,Job:111,Down:1111002,Up:1111003,Level:2)})
        {
            await Sql("UPDATE Characters SET Job=@job,Level=70 WHERE CharacterId=@id",("@job",spec.Job),("@id",bid));await Sql("DELETE FROM CharacterSkills WHERE CharacterId=@id",("@id",bid));await Sql("INSERT INTO CharacterSkills(CharacterId,SkillId,Level) VALUES(@id,@skill,@level)",("@id",bid),("@skill",spec.Down),("@level",spec.Level));
            Guid sp=await BuyWithdraw(CashPetRules.Products.Single(p=>p.ItemId==5050000+spec.Stage).Sn);var shifted=await repo.ExecuteCashPetAsync(await Command(CashPetAction.UseCash,instance:sp,value:spec.Up,target:spec.Down));var state=shifted.Character.Abilities!;
            Check(state.Skills.Single(s=>s.SkillId==spec.Down).Level==spec.Level-1&&state.Skills.Single(s=>s.SkillId==spec.Up).Level==1,"SP단계"+spec.Stage+"실제이동");
            if(spec.Stage==2){Guid invalid=await BuyWithdraw(CashPetRules.Products.Single(p=>p.ItemId==5050002).Sn);await Reject(await Command(CashPetAction.UseCash,instance:invalid,value:1100001,target:1100000),"cash_sp_prerequisite");Check((await repo.LoadAssetCharacterAsync(b.CharacterId)).Inventory.Items.Any(i=>i.InstanceId==invalid),"선행파괴reset소비0");}
        }
        Guid weather=await BuyWithdraw(CashPetRules.Products.Single(p=>p.ItemId==5120000).Sn);var weatherCommand=await Command(CashPetAction.UseCash,instance:weather,text:"눈 내리는 날이다.");await repo.ExecuteCashPetAsync(weatherCommand);var mapEffects=await repo.LoadCashMapEffectsAsync(location);Check(mapEffects.Single().OperationId==weatherCommand.Intent.OperationId,"날씨durable효과");await repo.FindCashPetAsync(weatherCommand);Check((await repo.LoadCashMapEffectsAsync(location)).Single().OperationId==weatherCommand.Intent.OperationId,"날씨조회효과1");
        Guid secondWeather=await BuyWithdraw(CashPetRules.Products.Single(p=>p.ItemId==5120001).Sn);await Reject(await Command(CashPetAction.UseCash,instance:secondWeather,text:"꽃이다."),"cash_weather_active");Check((await repo.LoadAssetCharacterAsync(b.CharacterId)).Inventory.Items.Any(i=>i.InstanceId==secondWeather),"날씨중복소비0");await Sql("UPDATE CashMapEffects SET ExpiresAt=1");Check((await repo.LoadCashMapEffectsAsync(location)).Length==0,"날씨만료0");
        Guid rock=await BuyWithdraw(CashPetRules.Products.Single(p=>p.ItemId==5040000).Sn);var rockCommand=await Command(CashPetAction.UseCash,instance:rock,value:100000001);await Reject(rockCommand,"cash_teleport_destination_invalid");var warped=await repo.ExecuteCashPetAsync(rockCommand with{Warp=new(100000001,700,300)});Check(warped.Character.BaseState.MapId==100000001&&warped.Character.BaseState.X==700,"trusted텔레포트SQL");var warpedQuery=await repo.FindCashPetAsync(rockCommand);Check(warpedQuery!.Replayed&&warpedQuery.Character.BaseState.MapId==100000001,"텔레포트原ID조회");
        await Sql("UPDATE Characters SET MapId=100000000,X=0,Y=300,FixedX=0,FixedY=76800 WHERE CharacterId=@id",("@id",bid));
        await Sql("UPDATE Characters SET Mesos=1000 WHERE CharacterId=@id",("@id",bid));var assetDrop=await repo.LoadAssetCharacterAsync(b.CharacterId);
        var dropIntent=new InventorySemantic(Guid.NewGuid(),assetDrop.Inventory.Revision,InventoryAction.DropMesos,Guid.Empty,0,0,Guid.Empty,10);
        var dropped=await repo.ExecuteInventoryAsync(new(dropIntent,owner,location,new(assetDrop.EffectiveStats.Hp,assetDrop.EffectiveStats.Mp),assetDrop.BaseState.StatsRevision,Guid.NewGuid(),0,300));Check(dropped.Accepted&&dropped.Drop is not null,"검증용실제메소DropTX");var ground=dropped.Drop!;
        var pickedAsset=await repo.LoadAssetCharacterAsync(b.CharacterId);var livePet=(await repo.LoadCashPetAsync(owner,location)).Pet!;
        DropPickupCommand Pickup(long generation)=>new(Guid.NewGuid(),ground.DropId,owner,location,ground.X,ground.Y,pickedAsset.EffectiveStats.Hp,pickedAsset.EffectiveStats.Mp,pickedAsset.BaseState.StatsRevision,new(petId,generation));
        async Task RejectPickup(DropPickupCommand command,string expected){try{await repo.PickupCombatDropAsync(command);throw new InvalidOperationException("펫pickup거절안됨");}catch(PersistenceException e){Check(e.Code==expected,e.Code+" != "+expected);}Check((await repo.LoadCombatDropsAsync(location)).Any(d=>d.DropId==ground.DropId),"거절petpickupDrop보존");}
        await RejectPickup(Pickup(livePet.Generation+1),"pet_pickup_stale");await RejectPickup(Pickup(livePet.Generation),"pet_pickup_equipment_required");
        await Sql("UPDATE CharacterPets SET PetJson=@pet WHERE CharacterId=@id",("@id",bid),("@pet",JsonSerializer.Serialize(livePet with{ExpiresAt=1})));await RejectPickup(Pickup(livePet.Generation),"pet_pickup_stale");await Sql("UPDATE CharacterPets SET PetJson=@pet WHERE CharacterId=@id",("@id",bid),("@pet",JsonSerializer.Serialize(livePet)));
        Guid magnet=await BuyWithdraw(90000190);var magnetAsset=await repo.LoadAssetCharacterAsync(b.CharacterId);var equipMagnet=new InventorySemantic(Guid.NewGuid(),magnetAsset.Inventory.Revision,InventoryAction.Equip,magnet,-18,0,Guid.Empty,0);Check((await repo.ExecuteInventoryAsync(new(equipMagnet,owner,location,new(magnetAsset.EffectiveStats.Hp,magnetAsset.EffectiveStats.Mp),magnetAsset.BaseState.StatsRevision,Guid.NewGuid(),0,300))).Accepted,"자석실제장착");pickedAsset=await repo.LoadAssetCharacterAsync(b.CharacterId);
        await Sql("UPDATE InventoryWorldDrops SET OwnerCharacterId=@owner WHERE DropId=@id",("@owner",aid),("@id",ground.DropId.ToString("N")));await RejectPickup(Pickup(livePet.Generation),"drop_owner_or_map");await Sql("UPDATE InventoryWorldDrops SET OwnerCharacterId=@owner WHERE DropId=@id",("@owner",bid),("@id",ground.DropId.ToString("N")));
        var pickup=Pickup(livePet.Generation);var collected=await repo.PickupCombatDropAsync(pickup);Check(collected.Character.State.Mesos==1000,"실제펫pickup자산환원");await repo.PickupCombatDropAsync(pickup);Check((await repo.LoadAssetCharacterAsync(b.CharacterId)).BaseState.Mesos==1000,"동일펫pickupreceipt중복0");
        Guid charm=await BuyWithdraw(CashPetRules.Products.Single(p=>p.ItemId==5130000).Sn);await repo.ExecuteCashPetAsync(await Command(CashPetAction.UseCash,instance:charm));await Sql("UPDATE Characters SET Level=10,Exp=1000,Hp=0 WHERE CharacterId=@id",("@id",bid));var dead=await repo.LoadAssetCharacterAsync(b.CharacterId);var death=new DeathCombatCommand(Guid.NewGuid(),owner,location,0,dead.EffectiveStats.Mp,dead.BaseState.StatsRevision);var settled=await repo.DeathCombatAsync(death,content.Combat);Check(settled.LostExperience==0&&settled.Character.State.Exp==1000,"안전부적death효과");await repo.DeathCombatAsync(death,content.Combat);Check(await Count("SELECT SafetyCharm FROM CharacterPets WHERE CharacterId='"+bid+"'")==0,"부적1회소비");
    }
}
