using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace SirupSaga.Content;

public enum CashPetAction { Refresh, Query, Purchase, Withdraw, Deposit, EquipPet, UnequipPet, RenamePet, FeedPet, InteractPet, UseCash, IncreaseSlots, AddTeleportMap, DeleteTeleportMap }
public sealed record CashProduct(int Sn,int ItemId,string Name,int Price,int Count,int PeriodDays,int[] PackageItems,string Evidence,string Policy);
public sealed record CashOwnedItem(Guid InstanceId,int Sn,int ItemId,int Quantity,long ExpiresAt,string? CharacterId);
public sealed record PetState(Guid InstanceId,long Generation,string Name,int ItemId,int Level,int Closeness,int Fullness,long ExpiresAt,long LastInteraction,bool Equipped,bool AutoPickup);
public sealed record CashPetSnapshot(long AccountRevision,long Nx,long SyrupPoints,long PetRevision,CashOwnedItem[] Locker,PetState? Pet,TeleportRockState? TeleportRocks=null);
public sealed record CashPetIntent(Guid OperationId,CashPetAction Action,long AccountRevision,long PetRevision,long InventoryRevision,string ProductVersion,int Sn,int Currency,Guid InstanceId,string Text,int Value,int TargetValue,long TeleportRevision=0);

/// <summary>상품 SN·가격·품목·상호작용 확률은 NX가 없는 Q03 자체 정책이다. 원본 handler의 효과 ID와 구매/펫 계약을 구분한다.</summary>
public static class CashPetRules
{
    public const int LockerCapacity=100;
    public static readonly int[] CashEffectIds=[5040000,5041000,5050000,5050001,5050002,5050003,5071000,5072000,5120000,5120001,5120002,5120003,5120004,5120005,5120006,5120007,5120008,5120009,5130000,5170000,5180000];
    public static IReadOnlyList<CashProduct> Products{get;}=BuildProducts();
    public static string Version{get;}=Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(Products))));
    private static CashProduct[] BuildProducts()
    {
        var products=new List<CashProduct>{new(90000001,5000000,"갈색 강아지 임시 펫",1000,1,90,[],"channel/pets.go:newPet", "Q03 자체 SN90000001·가격1000·ID5000000·90일은 원본 생성 계약이며 이름/외형은 임시이다.")};
        int index=0;
        foreach(int id in CashEffectIds)products.Add(new(90000100+index++,id,"캐시 효과 "+id,100,1,0,[],"constant/constants.go;channel/handlers_client.go:playerUseCash","SN·가격100·기간무제한은 Q03이며 효과 ID는 원본이다."));
        products.Add(new(90000190,1812000,"메소 자석 임시 장비",100,1,0,[],"constant/constants.go:ItemMesoMagnet;channel/player.go:petCanTakeDrop","SN·가격·착용slot-18은 Q03이고 메소 pickup에 착용이 필요한 계약은 원본이다."));
        products.Add(new(90000191,1812001,"아이템 주머니 임시 장비",100,1,0,[],"constant/constants.go:ItemItemPouch;channel/player.go:petCanTakeDrop","SN·가격·착용slot-19은 Q03이고 아이템 pickup에 착용이 필요한 계약은 원본이다."));
        products.Add(new(90000192,2120000,"펫 먹이",10,1,0,[],"channel/pets.go:fullness","ID2120000·fullness+20 먹이소비1·가격10은 Q03 자체 정책이다."));
        products.Add(new(90000193,5153000,"피부 변경 쿠폰5153000",100,1,0,[],"scripts/npc/1012105.js","ID·NPC 소비1은 원본이며 SN90000193·가격100·기간무제한·표시는 Q03이다. 피부 변경은 NPC가 처리한다."));
        products.Add(new(90000194,5153015,"피부 변경 쿠폰5153015",100,1,0,[],"scripts/npc/2012008.js;scripts/npc/2041013.js","ID·NPC 소비1은 원본이며 SN90000194·가격100·기간무제한·표시는 Q03이다. 피부 변경은 NPC가 처리한다."));
        int[] appearanceCoupons=[5150002,5150003,5150004,5150005,5150006,5150007,5150052,5150053,
            5151002,5151003,5151004,5151005,5151006,5151007,5151035,5151036,
            5152000,5152001,5152004,5152005,5152006,5152007,5152010,5152011,5152012,5152013,5152014,5152015,5152045,5152046,5152056,5152057];
        for(int appearanceIndex=0;appearanceIndex<appearanceCoupons.Length;appearanceIndex++)
        {
            int itemId=appearanceCoupons[appearanceIndex];
            products.Add(new(90000201+appearanceIndex,itemId,"외형 변경 쿠폰"+itemId,100,1,0,[],"scripts/npc 외형22개;tools/content/inspect-npc-appearance.mjs",
                "쿠폰 ID·소비1·스타일 분기는 원본이다. SN90000201부터 원본 ID 오름차순·가격100·기간무제한·표시는 Q03이며 실행은 NPC typed TX가 소유한다."));
        }
        products.Add(new(90000233,5220000,"원본 Gachapon 티켓5220000",100,1,0,[],"scripts/npc/9100100.js..9100107.js",
            "티켓 ID·NPC에서 소비1은 원본이다. SN90000233·가격100·수량1·기간무제한·임시 표시는 Q03이며 추첨/소모는 NPC TX가 소유한다."));
        products.Add(new(90000234,5451000,"원본 Gachapon 대체 티켓5451000",100,1,0,[],"scripts/npc/9100101.js;scripts/npc/9100102.js;scripts/npc/9100103.js;scripts/npc/9100104.js",
            "대체 티켓 ID·NPC 분기는 원본이다. SN90000234·가격100·수량1·기간무제한·임시 표시는 Q03이며 일반 CashUse로 사용하지 않는다."));
        products.Add(new(90000200,0,"펫 돌봄 묶음",1100,1,0,[5000000,5170000,5180000],"cashshop/handle_client.go:RecvCashShopBuyPackage","Q03 자체 SN·구성·가격, 모든 지급을 계정 보관함에 하나의 TX로 확정한다."));
        return products.ToArray();
    }
    public static CashProduct Product(int sn)=>Products.SingleOrDefault(p=>p.Sn==sn)??throw new InventoryException("cash_product_missing");
    public static int[] ProductItems(CashProduct product)=>product.PackageItems.Length>0?product.PackageItems:[product.ItemId];
    public static IEnumerable<CashProduct> AvailableProducts(ItemRules items)=>Products.Where(product=>
        product.PackageItems.Length==0?items.ContainsDefinition(product.ItemId):product.PackageItems.All(items.ContainsDefinition));
    public static bool IsPet(int itemId)=>itemId/10000==500;
    public static int PetLevel(int closeness)
    {
        int[] thresholds=[0,1,100,300,600,1000,1800,3100,5000,8000,12000,17000,22000,28000];
        for(int level=thresholds.Length-1;level>0;level--)if(closeness>=thresholds[level])return level;
        return 1;
    }
    public static string PetName(string value)
    {
        value=value.Trim().Normalize(NormalizationForm.FormKC);
        if(value.Length is <1 or >12||value.Any(c=>!char.IsLetterOrDigit(c)))throw new InventoryException("pet_name_invalid");
        return value;
    }
    public static PetState NewPet(CashOwnedItem item)=>new(item.InstanceId,1,"임시 펫",item.ItemId,1,0,100,item.ExpiresAt,0,false,true);
    public static PetState Equip(PetState pet,bool equip,long now)
    {
        if(equip&&pet.ExpiresAt>0&&pet.ExpiresAt<=now)throw new InventoryException("pet_expired");
        return pet with{Equipped=equip,Generation=checked(pet.Generation+1)};
    }
    public static PetState Interact(PetState pet,int interaction,long now,int roll)
    {
        if(!pet.Equipped||pet.ExpiresAt<=now||pet.Fullness<50||now<pet.LastInteraction+15000||interaction is <0 or >5)throw new InventoryException("pet_interaction_unavailable");
        // 원본 NX Interact 데이터가 없어 6종/50%/closeness+10은 Q03이다. 마지막 시도 시각은 실패에도 저장한다.
        int closeness=Math.Min(30000,pet.Closeness+(roll<50?10:0));
        return pet with{Closeness=closeness,Level=PetLevel(closeness),LastInteraction=now};
    }
}
