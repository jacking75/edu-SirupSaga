using System.Data.Common;
using System.Text.Json;
using Mmo.Data;
using SqlKata;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;
namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private static string CashPetHash(CashPetCommand command)
    {
        // 기존 캐시 영수증은 새 목록 revision 필드를 추가하기 전의 intent 형태를 유지한다.
        var i=command.Intent;var original=new{i.OperationId,i.Action,i.AccountRevision,i.PetRevision,i.InventoryRevision,i.ProductVersion,i.Sn,i.Currency,i.InstanceId,i.Text,i.Value,i.TargetValue};
        return i.Action is CashPetAction.AddTeleportMap or CashPetAction.DeleteTeleportMap
            ?CombatHash(new{command.Owner.CharacterId,Intent=original,i.TeleportRevision})
            :CombatHash(new{command.Owner.CharacterId,Intent=original});
    }
    private static CashOwnedItem CashItem(Row row)=>new(Guid.Parse(row.Text("InstanceId")),row.Int("Sn"),row.Int("ItemId"),row.Int("Quantity"),row.Long("ExpiresAt"),row.Null("CharacterId")?null:row.Text("CharacterId"));
    private static async Task<string> CashAccountId(DbSession s,DbTransaction? tx,string characterId,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT AccountId FROM Characters WHERE CharacterId=@characterId",new{characterId},tx,ct);
        Require(rows.Count==1,"character_not_found");return rows[0].Text("AccountId");
    }
    private static async Task LockCashAccount(DbSession s,DbTransaction tx,string accountId,string characterId,CancellationToken ct)
    {
        Require(await ExecuteAsync(s,"UPDATE Accounts SET AccountId=AccountId WHERE AccountId=@accountId",new{accountId},tx,ct)==1,"account_not_found");
        if(await ScalarAsync(s,"SELECT COUNT(*) FROM CashAccounts WHERE AccountId=@accountId",new{accountId},tx,ct)==0)
            await ExecuteAsync(s,"INSERT INTO CashAccounts(AccountId) VALUES(@accountId)",new{accountId},tx,ct);
        if(await ScalarAsync(s,"SELECT COUNT(*) FROM CharacterPets WHERE CharacterId=@characterId",new{characterId},tx,ct)==0)
            await ExecuteAsync(s,"INSERT INTO CharacterPets(CharacterId) VALUES(@characterId)",new{characterId},tx,ct);
    }
    private static async Task<CashPetSnapshot> ReadCashPet(DbSession s,DbTransaction? tx,string accountId,string characterId,long now,CancellationToken ct)
    {
        var accounts=await ReadAsync(s,"SELECT Revision,Nx,SyrupPoints FROM CashAccounts WHERE AccountId=@accountId",new{accountId},tx,ct);
        var pets=await ReadAsync(s,"SELECT Revision,PetJson FROM CharacterPets WHERE CharacterId=@characterId",new{characterId},tx,ct);
        var items=await ReadAsync(s,"SELECT * FROM CashOwnedItems WHERE AccountId=@accountId AND CharacterId IS NULL AND (ExpiresAt=0 OR ExpiresAt>@now OR ItemId BETWEEN 5000000 AND 5009999) ORDER BY InstanceId",new{accountId,now},tx,ct);
        var pet=pets.Count==1&&!pets[0].Null("PetJson")?JsonSerializer.Deserialize<PetState>(pets[0].Text("PetJson")):null;
        if(pet is{Equipped:true}&&pet.ExpiresAt<=now)pet=pet with{Equipped=false};
        return new(accounts.Count==0?0:accounts[0].Long("Revision"),accounts.Count==0?0:accounts[0].Long("Nx"),accounts.Count==0?0:accounts[0].Long("SyrupPoints"),pets.Count==0?0:pets[0].Long("Revision"),items.Select(CashItem).ToArray(),pet,await ReadTeleportRocks(s,tx,characterId,ct));
    }
    public Task<CashPetSnapshot> LoadCashPetAsync(CombatOwner owner,CombatLocation location,CancellationToken ct=default)
    {
        owner=Normalize(owner);ValidateLocation(location);
        return TransactionAsync(async(s,tx,now,token)=>
        {
            string accountId=await CashAccountId(s,tx,owner.CharacterId,token);
            await LockCashAccount(s,tx,accountId,owner.CharacterId,token);await LockCombatOwner(s,tx,now,owner,location,token);
            await UpdatePetHunger(s,tx,accountId,owner,await NowAsync(s,tx,token),token);
            var state=await ReadCashPet(s,tx,accountId,owner.CharacterId,await NowAsync(s,tx,token),token);
            await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,location,token);return state;
        },ct);
    }
    public async Task<CashPetSnapshot> ReadCashPetViewAsync(string characterId,CancellationToken ct=default)
    {
        characterId=Id(characterId);await using var s=await sessions.OpenAsync(ct);
        string accountId=await CashAccountId(s,null,characterId,ct);
        return await ReadCashPet(s,null,accountId,characterId,await NowAsync(s,null,ct),ct);
    }
    private static async Task<CashPetReceipt?> ReadCashPetReceipt(DbSession s,DbTransaction? tx,CashPetCommand command,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT CharacterId,RequestHash,ResultJson FROM CashPetOperations WHERE OperationId=@id",new{id=command.Intent.OperationId.ToString("N")},tx,ct);
        if(rows.Count==0)return null;
        Require(rows[0].Text("CharacterId")==command.Owner.CharacterId&&rows[0].Text("RequestHash")==CashPetHash(command),"cash_payload_conflict");
        return (JsonSerializer.Deserialize<CashPetReceipt>(rows[0].Text("ResultJson"))??throw new PersistenceException("cash_receipt_invalid")) with{Replayed=true};
    }
    public async Task<CashPetReceipt?> FindCashPetAsync(CashPetCommand command,CancellationToken ct=default)
    {
        command=command with{Owner=Normalize(command.Owner)};await using var s=await sessions.OpenAsync(ct);
        var receipt=await ReadCashPetReceipt(s,null,command,ct);if(receipt is null)return null;
        string accountId=await CashAccountId(s,null,command.Owner.CharacterId,ct);
        return receipt with{Character=await LoadAssetCharacterAsync(command.Owner.CharacterId,ct),CashPet=await ReadCashPet(s,null,accountId,command.Owner.CharacterId,await NowAsync(s,null,ct),ct)};
    }
    public async Task<CashPetReceipt> ExecuteCashPetAsync(CashPetCommand command,CancellationToken ct=default)
    {
        var intent=command.Intent;
        Require(intent.OperationId!=Guid.Empty&&intent.Action is>=CashPetAction.Purchase and<=CashPetAction.DeleteTeleportMap&&intent.Currency is>=0 and<=1&&intent.Text.Length<=200,"cash_invalid");
        command=command with{Owner=Normalize(command.Owner)};ValidateLocation(command.Location);
        try
        {
            var completed=await TransactionAsync(async(s,tx,now,token)=>
            {
                var known=await ReadCashPetReceipt(s,tx,command,token);if(known is not null)return known;
                if(intent.Action is CashPetAction.AddTeleportMap or CashPetAction.DeleteTeleportMap)
                    return await ChangeTeleportRocks(s,tx,command,now,token);
                string characterId=command.Owner.CharacterId,accountId=await CashAccountId(s,tx,characterId,token);
                await LockCashAccount(s,tx,accountId,characterId,token);await LockCashTeleportActors(s,tx,command,now,token);
                known=await ReadCashPetReceipt(s,tx,command,token);if(known is not null)return known;
                now=await NowAsync(s,tx,token);
                var before=await LoadAssets(s,tx,characterId,false,token);
                var cash=await ReadCashPet(s,tx,accountId,characterId,now,token);
                Require(intent.ProductVersion==CashPetRules.Version,"cash_product_version_conflict");
                Require(intent.AccountRevision==cash.AccountRevision&&intent.PetRevision==cash.PetRevision&&intent.InventoryRevision==before.Inventory.Revision&&command.StatsRevision==before.BaseState.StatsRevision,"cash_revision_conflict");
                var (current,vitals)=await ExpireAssets(s,tx,characterId,before,command.CurrentVitals,now,token);
                Require(vitals.Hp>0,"cash_dead");
                var inventory=current.Inventory;var pet=cash.Pet;long nx=cash.Nx,points=cash.SyrupPoints;
                bool inventoryChanged=false,petChanged=false;int effect=0;string effectText="";int targetMap=0;
                var random=new StableInventoryRandom(intent.OperationId,"cash:"+CashPetRules.Version);
                var ownedRows=await ReadAsync(s,"SELECT * FROM CashOwnedItems WHERE AccountId=@accountId AND InstanceId=@instance",new{accountId,instance=intent.InstanceId.ToString("N")},tx,token);
                var owned=ownedRows.Count==1?CashItem(ownedRows[0]):null;
                switch(intent.Action)
                {
                    case CashPetAction.Purchase:
                    {
                        var product=CashPetRules.Product(intent.Sn);var ids=CashPetRules.ProductItems(product);
                        Require(product.Price>0&&cash.Locker.Length+ids.Length<=CashPetRules.LockerCapacity,"cash_locker_full");
                        if(intent.Currency==0){Require(nx>=product.Price,"cash_insufficient_balance");nx-=product.Price;}
                        else{Require(points>=product.Price,"cash_insufficient_balance");points-=product.Price;}
                        // 전체 품목 검증 뒤 지급한다. 알 수 없는 패키지 품목은 부분 지급을 남기지 않는다.
                        foreach(int itemId in ids)Items.Definition(itemId);
                        foreach(int itemId in ids)
                        {
                            long expiry=CashPetRules.IsPet(itemId)?checked(now+90L*86400000):product.PeriodDays==0?0:checked(now+(long)product.PeriodDays*86400000);
                            await ExecuteAsync(s,"INSERT INTO CashOwnedItems(InstanceId,AccountId,Sn,ItemId,Quantity,ExpiresAt) VALUES(@id,@accountId,@sn,@item,@quantity,@expiry)",new{id=random.NewId().ToString("N"),accountId,sn=product.Sn,item=itemId,quantity=product.Count,expiry},tx,token);
                        }
                        break;
                    }
                    case CashPetAction.Withdraw:
                    {
                        Require(owned is{CharacterId:null}&&(owned.ExpiresAt==0||owned.ExpiresAt>now||CashPetRules.IsPet(owned.ItemId)),"cash_item_unavailable");var item=owned!;
                        var grant=Items.CreateItem(item.ItemId,item.Quantity,item.InstanceId,random.Next) with{ExpiresAt=CashPetRules.IsPet(item.ItemId)?0:item.ExpiresAt};
                        inventory=Items.PlanGrant(inventory,grant,random.NewId,now).Snapshot;inventoryChanged=true;
                        await ExecuteAsync(s,"UPDATE CashOwnedItems SET CharacterId=@characterId WHERE InstanceId=@id AND AccountId=@accountId AND CharacterId IS NULL",new{characterId,id=item.InstanceId.ToString("N"),accountId},tx,token);break;
                    }
                    case CashPetAction.Deposit:
                    {
                        Require(owned?.CharacterId==characterId&&cash.Locker.Length<CashPetRules.LockerCapacity,"cash_item_unavailable");
                        var item=inventory.Items.SingleOrDefault(i=>i.InstanceId==intent.InstanceId);
                        Require(item is{Slot:>0}&&item.Quantity==owned!.Quantity&&(item.ExpiresAt==0||item.ExpiresAt>now)&&!(pet is{Equipped:true}&&pet.InstanceId==item.InstanceId),"cash_item_unavailable");
                        if(pet?.InstanceId==item!.InstanceId){pet=null;petChanged=true;}
                        inventory=inventory with{Revision=checked(inventory.Revision+1),Items=inventory.Items.Where(i=>i.InstanceId!=intent.InstanceId).ToArray()};inventoryChanged=true;
                        await ExecuteAsync(s,"UPDATE CashOwnedItems SET CharacterId=NULL WHERE InstanceId=@id AND CharacterId=@characterId AND AccountId=@accountId",new{id=intent.InstanceId.ToString("N"),characterId,accountId},tx,token);break;
                    }
                    case CashPetAction.EquipPet:
                    {
                        Require(owned?.CharacterId==characterId&&CashPetRules.IsPet(owned.ItemId)&&inventory.Items.Any(i=>i.InstanceId==intent.InstanceId),"pet_item_unavailable");
                        if(pet is not null)await SaveOwnedPet(s,tx,accountId,pet with{Equipped=false},token);
                        var state=ownedRows[0].Null("PetJson")?CashPetRules.NewPet(owned!):JsonSerializer.Deserialize<PetState>(ownedRows[0].Text("PetJson"))??throw new PersistenceException("pet_state_invalid");
                        pet=CashPetRules.Equip(state,state.ExpiresAt>now,now);petChanged=true;break;
                    }
                    case CashPetAction.UnequipPet:
                        Require(pet is{Equipped:true}&&pet.InstanceId==intent.InstanceId,"pet_unavailable");pet=CashPetRules.Equip(pet!,false,now);petChanged=true;break;
                    case CashPetAction.RenamePet:
                        Require(pet is{Equipped:true}&&pet.ExpiresAt>now,"pet_unavailable");inventory=ConsumeCashItem(inventory,intent.InstanceId,5170000,now);inventoryChanged=true;pet=pet! with{Name=CashPetRules.PetName(intent.Text)};petChanged=true;break;
                    case CashPetAction.FeedPet:
                        Require(pet is{Equipped:true}&&pet.ExpiresAt>now&&pet.Fullness<100,"pet_feed_unavailable");inventory=ConsumeCashItem(inventory,intent.InstanceId,2120000,now);inventoryChanged=true;pet=pet! with{Fullness=Math.Min(100,pet.Fullness+20)};petChanged=true;break;
                    case CashPetAction.InteractPet:
                        Require(pet?.InstanceId==intent.InstanceId,"pet_unavailable");pet=CashPetRules.Interact(pet!,intent.Value,now,random.Next(100));petChanged=true;break;
                    case CashPetAction.IncreaseSlots:
                    {
                        Require(intent.Value is>=1 and<=5,"cash_inventory_category_invalid");var capacity=inventory.Capacity;int count=capacity.For(intent.Value);Require(count<=251,"cash_inventory_maximum");
                        if(intent.Currency==0){Require(nx>=4000,"cash_insufficient_balance");nx-=4000;}else{Require(points>=4000,"cash_insufficient_balance");points-=4000;}
                        capacity=intent.Value switch{1=>capacity with{Equipment=count+4},2=>capacity with{Use=count+4},3=>capacity with{Setup=count+4},4=>capacity with{Etc=count+4},_=>capacity with{Cash=count+4}};
                        inventory=inventory with{Revision=checked(inventory.Revision+1),Capacity=capacity};inventoryChanged=true;break;
                    }
                    case CashPetAction.UseCash:
                    {
                        var item=inventory.Items.SingleOrDefault(i=>i.InstanceId==intent.InstanceId);Require(item is{Slot:>0}&&CashPetRules.CashEffectIds.Contains(item.ItemId),"cash_effect_unavailable");effect=item!.ItemId;
                        Require(effect!=5170000,"cash_use_rename_action");
                        if(effect==5180000){Require(pet is not null,"pet_unavailable");pet=pet! with{ExpiresAt=checked(now+90L*86400000)};petChanged=true;}
                        else if(effect==5050000)await ApplyCashApReset(s,tx,characterId,current,intent.Value,intent.TargetValue,token);
                        else if(effect is>=5050001 and<=5050003)await ApplyCashSpReset(s,tx,characterId,current,intent.Value,intent.TargetValue,effect-5050000,token);
                        else if(effect==5130000)await ExecuteAsync(s,"UPDATE CharacterPets SET SafetyCharm=1 WHERE CharacterId=@characterId",new{characterId},tx,token);
                        else if(effect is 5040000 or 5041000)
                        {
                            Require(command.Location.InstanceId==Guid.Empty&&command.Warp is{}&&command.Warp.X is>=-32768 and<=32768&&command.Warp.Y is>=-32768 and<=32768,"cash_teleport_destination_invalid");
                            if(intent.TargetValue==1)
                            {
                                var target=await ReadCashTeleportTarget(s,tx,command.Location,intent.Text,await NowAsync(s,tx,token),token);
                                Require(command.Warp!.TargetCharacterId==target.CharacterId&&command.Warp.TargetOwnerEpoch==target.OwnerEpoch&&command.Warp.MapId==target.MapId,"cash_teleport_target_changed");
                            }
                            else Require(intent.TargetValue==0&&command.Warp!.MapId==intent.Value,"cash_teleport_destination_invalid");
                            Require(await ScalarAsync(s,"SELECT COUNT(*) FROM BoatPassengers WHERE CharacterId=@characterId AND Status IN('Boarded','Flying')",new{characterId},tx,token)==0,"cash_teleport_boat_forbidden");
                            var warp=command.Warp!;targetMap=warp.MapId;
                            await RememberMapChange(s,tx,characterId,warp.MapId,token);
                            await ExecuteAsync(s,"UPDATE Characters SET MapId=@map,X=@x,Y=@y,FixedX=@fx,FixedY=@fy,Revision=Revision+1 WHERE CharacterId=@characterId",new{characterId,map=warp.MapId,x=warp.X,y=warp.Y,fx=warp.X*256,fy=warp.Y*256},tx,token);
                        }
                        else if(effect is 5071000 or 5072000||effect is>=5120000 and<=5120009)
                        {
                            Require(intent.Text.Length is>=1 and<=120&&!intent.Text.Any(char.IsControl),"cash_text_invalid");effectText=intent.Text;
                            await CommitCashMessage(s,tx,command,effect,effectText,now,token);
                        }
                        inventory=ConsumeCashItem(inventory,intent.InstanceId,effect,now);inventoryChanged=true;break;
                    }
                }
                if(inventoryChanged)
                {
                    await WriteInventory(s,tx,characterId,inventory,token);
                    await ExecuteAsync(s,"UPDATE InventoryState SET Equipment=@equipment,UseCapacity=@use,Setup=@setup,Etc=@etc,Cash=@cash WHERE CharacterId=@characterId",new{characterId,equipment=inventory.Capacity.Equipment,use=inventory.Capacity.Use,setup=inventory.Capacity.Setup,etc=inventory.Capacity.Etc,cash=inventory.Capacity.Cash},tx,token);
                    if(intent.Action is CashPetAction.RenamePet or CashPetAction.FeedPet or CashPetAction.UseCash)
                        await ExecuteAsync(s,"DELETE FROM CashOwnedItems WHERE InstanceId=@instance AND AccountId=@accountId AND CharacterId=@characterId",new{instance=intent.InstanceId.ToString("N"),accountId,characterId},tx,token);
                }
                if(petChanged)
                {
                    await ExecuteAsync(s,"UPDATE CharacterPets SET Revision=Revision+1,PetJson=@pet,NextHungerAt=@next,HungerOwnerEpoch=@epoch WHERE CharacterId=@characterId AND Revision=@revision",new{characterId,pet=pet is null?(object)DBNull.Value:JsonSerializer.Serialize(pet),revision=cash.PetRevision,next=now+60000,epoch=command.Owner.OwnerEpoch},tx,token);
                    if(pet is not null)await SaveOwnedPet(s,tx,accountId,pet,token);
                }
                Require(cash.AccountRevision<long.MaxValue,"cash_revision_overflow");
                await ExecuteAsync(s,"UPDATE CashAccounts SET Revision=Revision+1,Nx=@nx,SyrupPoints=@points WHERE AccountId=@accountId AND Revision=@revision",new{accountId,nx,points,revision=cash.AccountRevision},tx,token);
                // 기존 runtime 자산 설치는 stats/ability revision이 증가한 확정 snapshot만 받는다.
                if(inventoryChanged||vitals!=Vitals(current.BaseState))await WriteVitals(s,tx,characterId,vitals,token);
                var result=new CashPetReceipt(intent.OperationId,true,"Applied",await ReadCashPet(s,tx,accountId,characterId,await NowAsync(s,tx,token),token),await LoadAssets(s,tx,characterId,false,token),effect,effectText,targetMap);
                await ExecuteAsync(s,"INSERT INTO CashPetOperations(OperationId,AccountId,CharacterId,RequestHash,ResultJson,CreatedAt) VALUES(@id,@accountId,@characterId,@hash,@result,@now)",new{id=intent.OperationId.ToString("N"),accountId,characterId,hash=CashPetHash(command),result=JsonSerializer.Serialize(result),now},tx,token);
                await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),command.Owner,command.Location,token);return result;
            },ct);
            return completed.Replayed?await FindCashPetAsync(command,ct)??throw new PersistenceException("cash_receipt_invalid"):completed;
        }
        catch(Exception error)when(sessions.Provider.IsUniqueViolation(error)){return await FindCashPetAsync(command,ct)??throw new PersistenceException("cash_operation_conflict");}
    }
    private static Task<int> SaveOwnedPet(DbSession s,DbTransaction tx,string accountId,PetState pet,CancellationToken ct)=>ExecuteAsync(s,"UPDATE CashOwnedItems SET PetJson=@pet,ExpiresAt=@expiry WHERE AccountId=@accountId AND InstanceId=@id",new{accountId,id=pet.InstanceId.ToString("N"),pet=JsonSerializer.Serialize(pet),expiry=pet.ExpiresAt},tx,ct);
    private InventorySnapshot ConsumeCashItem(InventorySnapshot inventory,Guid id,int itemId,long now)
    {
        var item=inventory.Items.SingleOrDefault(i=>i.InstanceId==id);Require(item is{Slot:>0}&&item.ItemId==itemId&&(item.ExpiresAt==0||item.ExpiresAt>now),"cash_item_unavailable");
        Require(item!.Quantity==1,"cash_item_quantity_invalid");return inventory with{Revision=checked(inventory.Revision+1),Items=inventory.Items.Where(i=>i.InstanceId!=id).ToArray()};
    }
    private static async Task ApplyCashApReset(DbSession s,DbTransaction tx,string id,AssetCharacterSnapshot asset,int up,int down,CancellationToken ct)
    {
        string[] stats=["Strength","Dexterity","Intelligence","Luck"];Require(up is>=0 and<=3&&down is>=0 and<=3&&up!=down,"cash_ap_invalid");
        int[] values=[asset.BaseState.Strength,asset.BaseState.Dexterity,asset.BaseState.Intelligence,asset.BaseState.Luck];Require(values[down]>4&&values[up]<32767,"cash_ap_invalid");
        Require(await ExecuteAsync(s,$"UPDATE Characters SET {stats[up]}={stats[up]}+1,{stats[down]}={stats[down]}-1,StatsRevision=StatsRevision+1,Revision=Revision+1 WHERE CharacterId=@id AND StatsRevision=@revision",new{id,revision=asset.BaseState.StatsRevision},tx,ct)==1,"cash_revision_conflict");
    }
    private async Task ApplyCashSpReset(DbSession s,DbTransaction tx,string id,AssetCharacterSnapshot asset,int up,int down,int stage,CancellationToken ct)
    {
        var state=asset.Abilities??AbilitySnapshot.Empty;var source=state.Skills.SingleOrDefault(v=>v.SkillId==down);var target=Abilities.Definition(up);
        Require(source is{Level:>0}&&up!=down&&target.JobId/100==asset.BaseState.Job/100&&JobStage(target.JobId)==stage&&JobStage(down/10000)==stage,"cash_sp_invalid");
        int level=state.Skills.SingleOrDefault(v=>v.SkillId==up)?.Level??0;Require(level<target.MaximumLevel,"cash_sp_maximum");
        var skills=state.Skills.Where(v=>v.SkillId!=up&&v.SkillId!=down).ToList();if(source!.Level>1)skills.Add(source with{Level=source.Level-1});skills.Add(new(up,level+1));
        // 감소 후 선행 스킬을 포함한 전체 학습 상태를 검증하므로 선행을 깨뜨리는 reset을 거절한다.
        foreach(var learned in skills)foreach(var prerequisite in Abilities.Definition(learned.SkillId).Prerequisites)
            Require(skills.Any(v=>v.SkillId==prerequisite.SkillId&&v.Level>=prerequisite.Level),"cash_sp_prerequisite");
        await WriteAbilityState(s,tx,id,state,state with{SkillRevision=checked(state.SkillRevision+1),Skills=skills.OrderBy(v=>v.SkillId).ToArray()},ct);
    }
    private static int JobStage(int job)=>job%100==0?1:job%10==0?2:3;
    private static async Task UpdatePetHunger(DbSession s,DbTransaction tx,string accountId,CombatOwner owner,long now,CancellationToken ct)
    {
        var row=(await ReadAsync(s,"SELECT * FROM CharacterPets WHERE CharacterId=@id",new{id=owner.CharacterId},tx,ct)).Single();
        if(row.Null("PetJson"))return;
        var pet=JsonSerializer.Deserialize<PetState>(row.Text("PetJson"))??throw new PersistenceException("pet_state_invalid");
        if(!pet.Equipped||pet.ExpiresAt<=now)return;
        bool newOwner=row.Long("HungerOwnerEpoch")!=owner.OwnerEpoch||row.Long("NextHungerAt")==0;
        if(!newOwner&&row.Long("NextHungerAt")>now)return;
        // Q03: 온라인60초마다 fullness1, 같은 owner에서 한 회만 확정하고 오프라인 누적을 적용하지 않는다.
        if(!newOwner){pet=pet with{Fullness=Math.Max(0,pet.Fullness-1)};await SaveOwnedPet(s,tx,accountId,pet,ct);}
        await ExecuteAsync(s,"UPDATE CharacterPets SET PetJson=@pet,Revision=Revision+@change,NextHungerAt=@next,HungerOwnerEpoch=@epoch WHERE CharacterId=@id",new{id=owner.CharacterId,pet=JsonSerializer.Serialize(pet),change=newOwner?0:1,next=now+60000,epoch=owner.OwnerEpoch},tx,ct);
    }
    private async Task CommitCashMessage(DbSession s,DbTransaction tx,CashPetCommand command,int effect,string text,long now,CancellationToken ct)
    {
        var location=command.Location;string instance=location.InstanceId.ToString("N");
        string name=(await ReadAsync(s,"SELECT Name FROM Characters WHERE CharacterId=@id",new{id=command.Owner.CharacterId},tx,ct)).Single().Text("Name");
        if(effect is 5071000 or 5072000)
        {
            var players=await ReadSocialPlayers(s,tx,location.WorldId,now,ct);
            foreach(var recipient in players.Where(p=>p.Online&&(effect==5072000||p.ChannelId==location.ChannelId)))
            {
                var message=new SocialMessage(command.Intent.OperationId,command.Intent.OperationId,Guid.Parse(command.Owner.CharacterId),name,SocialChannel.World,text,0);
                await ExecuteAsync(s,"INSERT INTO SocialOutbox(EventId,RecipientId,WorldId,Revision,MessageJson,CreatedAt) VALUES(@eventId,@recipient,@world,0,@json,@now)",new{eventId=command.Intent.OperationId.ToString("N"),recipient=recipient.CharacterId.ToString("N"),world=location.WorldId,json=JsonSerializer.Serialize(message),now},tx,ct);
            }
            return;
        }
        var key=new{world=location.WorldId,channel=location.ChannelId,map=location.MapId,instance};
        await ExecuteAsync(s,"UPDATE CashMapEffects SET ExpiresAt=ExpiresAt WHERE WorldId=@world AND ChannelId=@channel AND MapId=@map AND InstanceId=@instance",key,tx,ct);
        Require(await ScalarAsync(s,"SELECT COUNT(*) FROM CashMapEffects WHERE WorldId=@world AND ChannelId=@channel AND MapId=@map AND InstanceId=@instance AND ExpiresAt>@now",new{key.world,key.channel,key.map,instance,now},tx,ct)==0,"cash_weather_active");
        await ExecuteAsync(s,"DELETE FROM CashMapEffects WHERE WorldId=@world AND ChannelId=@channel AND MapId=@map AND InstanceId=@instance",key,tx,ct);
        await ExecuteAsync(s,"INSERT INTO CashMapEffects(WorldId,ChannelId,MapId,InstanceId,OperationId,ItemId,Text,SourceName,ExpiresAt) VALUES(@world,@channel,@map,@instance,@operation,@effect,@text,@name,@expires)",new{key.world,key.channel,key.map,instance,operation=command.Intent.OperationId.ToString("N"),effect,text,name,expires=checked(now+60000)},tx,ct);
    }
    public async Task<CashMapEffect[]> LoadCashMapEffectsAsync(CombatLocation location,CancellationToken ct=default)
    {
        ValidateLocation(location);await using var s=await sessions.OpenAsync(ct);long now=await NowAsync(s,null,ct);
        var rows=await ReadAsync(s,"SELECT * FROM CashMapEffects WHERE WorldId=@world AND ChannelId=@channel AND MapId=@map AND InstanceId=@instance AND ExpiresAt>@now",new{world=location.WorldId,channel=location.ChannelId,map=location.MapId,instance=location.InstanceId.ToString("N"),now},null,ct);
        return rows.Select(row=>new CashMapEffect(Guid.Parse(row.Text("OperationId")),row.Int("ItemId"),row.Text("Text"),row.Text("SourceName"),row.Long("ExpiresAt"))).ToArray();
    }
}
