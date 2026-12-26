using System.Text.Json.Nodes;
using SirupSaga.Content;

static void Check(bool value, string code) { if (!value) throw new InvalidDataException(code); }
static void Fails(Action action,string code)
{
    try { action(); throw new InvalidDataException("잘못된 요청을 허용했다: " + code); }
    catch (NpcException ex) when (ex.Code == code) { }
    catch (InventoryException ex) when (ex.Code == code) { }
}
Directory.CreateDirectory(".runtime");
// 운영 item pack을 변경하지 않는 명시적 임시 검증 콘텐츠다.
var fixture = JsonNode.Parse(File.ReadAllText(args.Length == 0 ? "content/rules/items.json" : args[0]))!;
var definitions = fixture["items"]!.AsArray();
foreach (int id in new[] {2010000,5150000,5150001,5151000,5151001,4000018,4003001})
{
    if (definitions.Any(v => v!["itemId"]!.GetValue<int>() == id)) continue;
    var item = definitions.Single(v => v!["itemId"]!.GetValue<int>() == 2000000)!.DeepClone();
    item["itemId"] = id; item["category"] = id / 1000000; item["hp"] = id == 2010000 ? 30 : 0;
    definitions.Add(item);
}
var fixturePath = ".runtime/npc-item-rules.json";
File.WriteAllText(fixturePath, fixture.ToJsonString());
var items = ItemRules.Load(fixturePath);
var combat = CombatRules.Load("content/rules/combat.json");
var rules = NpcRules.Load("content/rules/npcs.json",items,combat,"fixture-npc-content");
var basis = new CharacterBaseStats(1,0,0,50,50,0,0,12,5,4,4);
var blank = new InventorySnapshot(1,new(),[]);
var state = new NpcCharacterState(basis,new(50,50),blank,10000,new(0,20000,30000,0,1),new(0,[]));
NpcIntent Intent(NpcConversation c,NpcCharacterState s,NpcAction action,int choice=0,Guid item=default,int quantity=0,long storageRevision=0,long mesos=0,Guid operation=default,long number=0)
    => new(operation == Guid.Empty ? Guid.NewGuid() : operation,c.ConversationId,c.StepId,action,choice,number,"",item,quantity,mesos,s.Inventory.Revision,storageRevision);
NpcEffectPlan Step(NpcConversation c,NpcCharacterState s,NpcAction a,int choice=0)
    => rules.Advance(c,Intent(c,s,a,choice),s,null,_=>0,1000);
var roger = rules.Open(2000,Guid.NewGuid(),state,null,1000).Conversation;
var intro = Step(roger,state,NpcAction.Choose);
var kindness = Step(intro.NextConversation,state,NpcAction.Next);
var back = Step(kindness.NextConversation,state,NpcAction.Back);
Check(back.NextConversation.StepId == kindness.NextConversation.StepId+1 && back.NextConversation.NodeKey == "intro","이전 화면의 step 재사용 방지");
Fails(()=>rules.Advance(back.NextConversation,Intent(kindness.NextConversation,state,NpcAction.Next),state,null,_=>0,1000),"npc_step_conflict");
var confirm = Step(Step(intro.NextConversation,state,NpcAction.Next).NextConversation,state,NpcAction.Next).NextConversation;
var occupied = items.PlanGrant(blank,2000000,200,Guid.NewGuid,_=>0,1000).Snapshot with {Capacity=new(24,1,24,24,24)};
var full = state with { Inventory=occupied };
Fails(()=>rules.Advance(confirm,Intent(confirm,full,NpcAction.Yes),full,null,_=>0,1000),"inventory_full");
Check(full.Vitals.Hp==50 && full.Quests.Quests.Length==0 && full.Inventory.Items.Single().Quantity==200,"퀘스트 시작 지급 실패의 상태와 HP 전체 rollback");
var started = Step(confirm,state,NpcAction.Yes);
var replayIntent = Intent(confirm,state,NpcAction.Yes);
var replayA = rules.Advance(confirm,replayIntent,state,null,_=>0,1000);
var replayB = rules.Advance(confirm,replayIntent,state,null,_=>0,1000);
Check(replayA.Character.Inventory.Items.Single().InstanceId==replayB.Character.Inventory.Items.Single().InstanceId,"같은 작업 semantic의 지급 identity 안정성");
Check(started.Character.Vitals.Hp==25 && started.Character.Quests.Quests.Single().Record=="1" && started.Character.Inventory.Items.Single().ItemId==2010000,"로저 시작 원본 효과");
var wounded = state with {Vitals=new(20,50)};
var woundedStart = rules.Advance(confirm,Intent(confirm,wounded,NpcAction.Yes),wounded,null,_=>0,1000);
Check(woundedStart.Character.Vitals.Hp==0 && woundedStart.Character.Inventory.Items.Single().ItemId==2010000,"원본 giveHP의 하한0과 퀘스트 지급 원자성");
var apple = started.Character.Inventory.Items.Single();
var use = items.PlanUse(started.Character.Inventory,apple.InstanceId,basis,started.Character.Vitals,1000);
var ate = started.Character with {Inventory=use.Snapshot,Vitals=use.Vitals!};
var rewardConversation = rules.Open(2000,Guid.NewGuid(),ate,null,1000).Conversation;
var reward = Step(Step(rewardConversation,ate,NpcAction.Choose).NextConversation,ate,NpcAction.Next).NextConversation;
var rewardFull = ate with {Inventory=occupied};
Fails(()=>rules.Advance(reward,Intent(reward,rewardFull,NpcAction.QuestComplete),rewardFull,null,_=>0,1000),"inventory_full");
Check(rewardFull.BaseStats.Exp==0 && rewardFull.Quests.Quests.Single().Record=="1" && rewardFull.Inventory.Items.Single().Quantity==200,"완료 보상 지급 실패의 EXP·상태·수량 전체 rollback");
var complete = Step(reward,ate,NpcAction.QuestComplete);
Check(complete.Character.Quests.Quests.Single().Record=="end" && complete.Character.BaseStats.Exp==10 && complete.Character.Inventory.Items.Single().Quantity==3,"퀘스트 보상 전체 확정");
Fails(()=>rules.Advance(complete.NextConversation,Intent(reward,complete.Character,NpcAction.QuestComplete),complete.Character,null,_=>0,1000),"npc_step_conflict");
var bow = items.CreateItem(1452000,1,Guid.NewGuid(),_=>0) with {Slot=1,ExpiresAt=100000,ScrollLevel=2,Stats=new(MaxHp:100,WeaponAttack:37,Luck:80)};
var withBow = state with {Inventory=blank with {Items=[bow]}};
var storage = new NpcStorageSnapshot(Guid.NewGuid(),1,20,0,[]);
var sc = rules.Open(1002005,Guid.NewGuid(),withBow,storage,1000).Conversation;
var deposited = rules.Advance(sc,Intent(sc,withBow,NpcAction.StoreItem,item:bow.InstanceId,quantity:1,storageRevision:1),withBow,storage,_=>0,1000);
var stored = deposited.Storage!.Items.Single();
Check(stored==bow && deposited.Character.Inventory.Items.Length==0,"창고의 전체 instance·rolled stats·만료 보존");
var withdrawn = rules.Advance(deposited.NextConversation,Intent(deposited.NextConversation,deposited.Character,NpcAction.WithdrawItem,item:bow.InstanceId,quantity:1,storageRevision:2),deposited.Character,deposited.Storage,_=>0,1000);
Check(withdrawn.Character.Inventory.Items.Single()==bow && withdrawn.Storage!.Items.Length==0,"창고 왕복 총량과 전체 identity 보존");
Fails(()=>rules.Advance(deposited.NextConversation,Intent(deposited.NextConversation,deposited.Character,NpcAction.WithdrawItem,item:bow.InstanceId,quantity:1,storageRevision:1),deposited.Character,deposited.Storage,_=>0,1000),"storage_revision_conflict");
var couponState = state with {Inventory=items.PlanGrant(blank,5150000,1,Guid.NewGuid,_=>0,1000).Snapshot};
var salon = rules.Open(1012104,Guid.NewGuid(),couponState,null,1000).Conversation;
var semantic = Intent(salon,couponState,NpcAction.Choose,operation:Guid.NewGuid());
var styledA = rules.Advance(salon,semantic,couponState,null,_=>2,1000);
var styledB = rules.Advance(salon,semantic,couponState,null,_=>2,1000);
Check(styledA.Character.Appearance==styledB.Character.Appearance && styledA.Character.Appearance.Hair==30030 && styledA.Character.Inventory.Items.Length==0,"같은 서버 RNG의 외형·쿠폰 결과 재현");
var cab = rules.Open(1032000,Guid.NewGuid(),state,null,1000).Conversation;
var shop = rules.Open(1001000,Guid.NewGuid(),state,null,1000).Conversation;
Fails(()=>rules.Advance(shop,Intent(shop,state,NpcAction.Buy,quantity:2),state,null,_=>0,1000),"npc_purchase_quantity_invalid");
Fails(()=>rules.Advance(shop,Intent(shop,state,NpcAction.Buy,choice:6,quantity:1),state,null,_=>0,1000),"npc_rechargeable_not_for_sale");
var purchase = rules.Advance(shop,Intent(shop,state,NpcAction.Buy,quantity:1),state,null,_=>0,1000);
Check(purchase.Character.Mesos==9950 && purchase.Character.Inventory.Items.Single().ItemId==1302000,"검 구매의 명시 가격50과 지급");
// CL33: 판매가는 상점 목록과 무관한 아이템 판매가다. 판매 불가 물건·표창 일부 판매는 거절한다(Advance는 순수 계획이라 거절 시 자산 불변).
var otherShop = rules.Open(1001001,Guid.NewGuid(),purchase.Character,null,1000).Conversation;
Check(!rules.Render(otherShop,purchase.Character,null,1000).ShopEntries.Any(v=>v.ItemId==1302000),"판매 검사는 검을 팔지 않는 상점에서 한다");
var sword = purchase.Character.Inventory.Items.Single();
var sold = rules.Advance(otherShop,Intent(otherShop,purchase.Character,NpcAction.Sell,item:sword.InstanceId,quantity:1),purchase.Character,null,_=>0,1000);
Check(sold.Character.Mesos==9950+items.Definition(1302000).SellPrice && sold.Character.Inventory.Items.Length==0,"다른 상점 판매의 판매가 지급·가방 감소");
var questBag = state with {Inventory=items.PlanGrant(blank,4031013,1,Guid.NewGuid,_=>0,1000).Snapshot};
Fails(()=>rules.Advance(otherShop,Intent(otherShop,questBag,NpcAction.Sell,item:questBag.Inventory.Items[0].InstanceId,quantity:1),questBag,null,_=>0,1000),"npc_sell_price_missing");
var starBag = state with {Inventory=items.PlanGrant(blank,2070000,100,Guid.NewGuid,_=>0,1000).Snapshot};
var stars = starBag.Inventory.Items.Single();
Fails(()=>rules.Advance(otherShop,Intent(otherShop,starBag,NpcAction.Sell,item:stars.InstanceId,quantity:1),starBag,null,_=>0,1000),"npc_sell_quantity_invalid");
var starsSold = rules.Advance(otherShop,Intent(otherShop,starBag,NpcAction.Sell,item:stars.InstanceId,quantity:stars.Quantity),starBag,null,_=>0,1000);
Check(starsSold.Character.Mesos==10000+items.Definition(2070000).SellPrice && starsSold.Character.Inventory.Items.Length==0,"표창은 묶음 전체를 묶음당 판매가로 판다");
var destinations = Step(cab,state,NpcAction.Next).NextConversation;
Fails(()=>Step(destinations,state,NpcAction.Choose,99),"npc_choice_invalid");
var cabConfirm = Step(destinations,state,NpcAction.Choose,0).NextConversation;
Check(rules.PendingWarpTarget(cabConfirm,Intent(cabConfirm,state,NpcAction.Yes))==104000000 &&
    rules.PendingWarpTarget(cabConfirm,Intent(destinations,state,NpcAction.Yes)) is null &&
    rules.PendingWarpTarget(cabConfirm,Intent(cabConfirm,state,NpcAction.No)) is null,
    "비용 확정 전 현재 확인 step만 원본 목적지 검증을 요청한다");
Check(rules.Render(destinations,state,null,1000).Choices[0].Label.Contains("80메소") &&
    rules.Render(cabConfirm,state,null,1000).Markup.Any(v=>v.Kind=="text" && v.Text.Contains("80메소")),
    "선택과 비용 확인에 실제 초보자 요금을 표시한다");
var warp = Step(cabConfirm,state,NpcAction.Yes);
Check(warp.Warp!.MapId==104000000 && warp.Character.Mesos==9920 && warp.Character.Inventory.Revision==2 && warp.NextConversation.State==NpcConversationStatus.Closed,"초보자 택시 비용·목적지·자산 revision");
var markup = NpcRules.ParseMarkup("#b사과#k #i2010000# <img src=x onerror=alert(1)> #L0#선택#l");
var longText = string.Concat(Enumerable.Repeat("한글😀",1000));
var longMarkup = NpcRules.ParseMarkup(longText);
Check(string.Concat(longMarkup.Select(v=>v.Text))==longText && longMarkup.All(v=>
    v.Text.Length<=2048 && System.Text.Encoding.UTF8.GetByteCount(v.Text)<=4096),
    "긴 한글과 surrogate pair의 대화는 wire 문자열 상한 안에서 손실 없이 분할한다");
Fails(()=>NpcRules.ParseMarkup(string.Concat(Enumerable.Repeat("#b",129))),"npc_markup_nodes_limit");
var materials = items.PlanGrant(blank,4000018,10,Guid.NewGuid,_=>0,1000).Snapshot with {Capacity=new(24,24,24,1,24)};
// 조합식과 달리 재료가 남아도 같은 캐릭터는 다시 보상받지 못한다.
NpcConversation CollectionDialog(NpcCharacterState player) =>
    Step(rules.Open(1022004, Guid.NewGuid(), player, null, 1000).Conversation, player, NpcAction.Choose, 3).NextConversation;
var carrying = state with { Inventory = items.PlanGrant(blank, 4000019, 4, Guid.NewGuid, _=>0, 1000).Snapshot };
var collecting = Step(CollectionDialog(carrying), carrying, NpcAction.QuestStart).Character;
var abandoned = Step(CollectionDialog(collecting), collecting, NpcAction.QuestForfeit).Character;
Check(abandoned.Inventory.Items.Single().Quantity == 4 && abandoned.Quests.Quests.Single().Status == 0, "포기하면 재료를 보존한다");
var restarted = Step(CollectionDialog(abandoned), abandoned, NpcAction.QuestStart).Character;
var packed = restarted with { Inventory = items.PlanGrant(occupied, 4000019, 4, Guid.NewGuid, _=>0, 1000).Snapshot };
Fails(()=>Step(CollectionDialog(packed), packed, NpcAction.QuestComplete), "inventory_full");
Check(packed.Inventory.Items.Single(i=>i.ItemId==4000019).Quantity == 4 && packed.Quests.Quests.Single().Status == 1,
    "보상 칸 부족으로 실패한 반납은 재료와 진행을 보존한다");
var handedIn = Step(CollectionDialog(restarted), restarted, NpcAction.QuestComplete).Character;
Check(handedIn.Inventory.Items.Single(i=>i.ItemId==4000019).Quantity == 2 &&
    handedIn.Inventory.Items.Single(i=>i.ItemId==2000000).Quantity == 1 && handedIn.Quests.Quests.Single().Status == 2,
    "수락 전 껍질을 반납해 포션과 완료 상태를 함께 얻는다");
Fails(()=>CollectionDialog(handedIn), "quest_start_invalid");
// 대화에서 수량을 확인한 뒤 재료를 소비해도 이전 완료 버튼으로 반납할 수 없다.
var readyDialog = CollectionDialog(restarted);
var shortOfShells = restarted with { Inventory = items.PlanGrant(blank, 4000019, 1, Guid.NewGuid, _=>0, 1000).Snapshot };
Fails(()=>Step(readyDialog, shortOfShells, NpcAction.QuestComplete), "npc_action_forbidden");

var crafter = state with {Inventory=materials};
var smith = rules.Open(1022004,Guid.NewGuid(),crafter,null,1000).Conversation;
var recipes = Step(smith,crafter,NpcAction.Choose,2).NextConversation;
var numbers = Step(recipes,crafter,NpcAction.Choose,1).NextConversation;
Fails(()=>rules.Advance(numbers,Intent(numbers,crafter,NpcAction.Number,number:101),crafter,null,_=>0,1000),"npc_number_invalid");
var craftConfirm = rules.Advance(numbers,Intent(numbers,crafter,NpcAction.Number,number:1),crafter,null,_=>0,1000).NextConversation;
Fails(()=>Step(craftConfirm,crafter,NpcAction.Yes),"inventory_full");
Check(crafter.Inventory.Items.Single().Quantity==10 && crafter.Mesos==10000,"제작 재료 제거 후 지급 실패의 전체 rollback");
var craftBack = Step(craftConfirm,crafter,NpcAction.Back).NextConversation;
var craftTwo = rules.Advance(craftBack,Intent(craftBack,crafter,NpcAction.Number,number:2),crafter,null,_=>0,1000).NextConversation;
var crafted = Step(craftTwo,crafter,NpcAction.Yes);
Check(crafted.Character.Inventory.Items.Single().ItemId==4003001 && crafted.Character.Inventory.Items.Single().Quantity==2 && crafted.Character.Mesos==10000,"숫자 입력과 재료10→가공나무2의 교환 총량");
Check(markup.Any(v=>v.Kind=="item-icon" && v.Value==2010000) && markup.Any(v=>v.Kind=="text" && v.Text.Contains("<img")),"markup은 HTML 대신 typed text·icon·choice로 보존");
Console.WriteLine("PASS: 대화 step·보상 rollback·창고 identity·쿠폰 RNG·택시 비용/warp·숫자 제작 교환·markup 계약");
