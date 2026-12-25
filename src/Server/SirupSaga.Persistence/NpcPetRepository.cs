using System.Data.Common;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private async Task<NpcPetContext> ReadNpcPet(DbSession s,DbTransaction tx,string characterId,CancellationToken ct)
    {
        string accountId=await CashAccountId(s,tx,characterId,ct);
        var cash=await ReadCashPet(s,tx,accountId,characterId,await NowAsync(s,tx,ct),ct);
        return new(cash.PetRevision,cash.Pet is{Equipped:true} pet?[pet]:[]);
    }
    // 호출자는 account cash→character owner 순서로 잠근다. NPC receipt/편지/펫은 같은 TX에서 확정한다.
    private async Task<NpcCharacterState> ApplyNpcPet(DbSession s,DbTransaction tx,string characterId,Guid operationId,
        NpcPetMutation mutation,NpcCharacterState state,CancellationToken ct)
    {
        Require(operationId!=Guid.Empty&&mutation.ClosenessDelta is >=1 and <=9,"npc_pet_mutation_invalid");
        var current=await ReadNpcPet(s,tx,characterId,ct);long now=await NowAsync(s,tx,ct);
        Require(current.Revision==mutation.ExpectedPetRevision&&current.Pets.Length==1&&state.Pet?.Pets.Length==1,"npc_pet_revision_changed");
        var before=current.Pets[0];var after=state.Pet!.Pets[0];
        Require(before.InstanceId==mutation.PrimaryPetId&&before.Generation==mutation.PrimaryGeneration&&before.Equipped&&before.ExpiresAt>now,"npc_pet_unavailable");
        int close=Math.Min(30000,before.Closeness+mutation.ClosenessDelta);
        var expected=before with{Closeness=close,Level=CashPetRules.PetLevel(close)};
        Require(after==expected&&state.Pet.Revision==checked(current.Revision+1),"npc_pet_plan_changed");
        string accountId=await CashAccountId(s,tx,characterId,ct);
        Require(state.Inventory.Items.Any(item=>item.InstanceId==before.InstanceId&&item.ItemId==before.ItemId&&item.Slot>0&&item.ExpiresAt>now),"npc_pet_item_missing");
        Require(await ScalarAsync(s,"SELECT COUNT(*) FROM CashOwnedItems WHERE AccountId=@accountId AND CharacterId=@characterId AND InstanceId=@id",new{accountId,characterId,id=before.InstanceId.ToString("N")},tx,ct)==1,"npc_pet_ownership_changed");
        Require(await ExecuteAsync(s,"UPDATE CharacterPets SET Revision=Revision+1,PetJson=@json WHERE CharacterId=@characterId AND Revision=@revision",
            new{characterId,revision=current.Revision,json=JsonSerializer.Serialize(after)},tx,ct)==1,"npc_pet_revision_changed");
        Require(await SaveOwnedPet(s,tx,accountId,after,ct)==1,"npc_pet_ownership_changed");
        // hunger 시각/owner를 덮어쓰지 않는다. 훈련으로 자연 감소 시계를 연장하지 않는다.
        return state;
    }
}
