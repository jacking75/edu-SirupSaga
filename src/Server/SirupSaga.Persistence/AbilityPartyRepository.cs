using System.Data.Common;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private async Task LockAbilityParty(DbSession s,DbTransaction tx,AbilityOperationCommand command,long now,CancellationToken ct)
    {
        var targets=command.PartyTargets??[];
        bool mapGm=AbilityRules.IsMapGmSkill(command.Intent.SkillId);
        Require(targets.Length<=(mapGm?127:5) && targets.Select(p=>p.Owner.CharacterId).Distinct().Count()==targets.Length &&
            targets.All(p=>p.Owner.CharacterId!=command.Owner.CharacterId),"ability_party_targets_invalid");
        Require(targets.Length==0 || command.Intent.Action==AbilityAction.Cast && (AbilityRules.SharesWithParty(command.Intent.SkillId)||mapGm),"ability_party_skill_invalid");
        if(command.Party is{} fence)
        {
            Require(fence.PartyId!=Guid.Empty && fence.CharacterIds.Length==targets.Length+1 &&
                fence.CharacterIds.Distinct().Count()==fence.CharacterIds.Length &&
                fence.CharacterIds.Contains(Guid.Parse(command.Owner.CharacterId)) &&
                targets.All(p=>fence.CharacterIds.Contains(Guid.Parse(p.Owner.CharacterId))),"ability_party_targets_invalid");
            // 소셜 → 정렬된 캐릭터 lock 순서는 party XP/economy와 동일하다.
            await LockSocialWorld(s,tx,command.Location.WorldId,ct);
            var social=await ReadSocialState(s,tx,command.Location.WorldId,ct);
            var party=social.Parties.SingleOrDefault(p=>p.PartyId==fence.PartyId);
            Require(social.Revision==fence.MembershipRevision && party is not null &&
                fence.CharacterIds.All(id=>party.Members.Contains(id)),"ability_party_membership_conflict");
        }
        else Require(targets.Length==0||mapGm,"ability_party_fence_required");
        foreach(var owner in targets.Select(p=>p.Owner).Append(command.Owner).OrderBy(p=>p.CharacterId,StringComparer.Ordinal))
            await LockCombatOwner(s,tx,now,owner,command.Location,ct);
    }

    private async Task<AbilityPartyCharacter[]> ApplyAbilityParty(DbSession s,DbTransaction tx,
        AbilityOperationCommand command,AbilityPlan source,long now,CancellationToken ct)
    {
        var results=new List<AbilityPartyCharacter>();
        foreach(var target in command.PartyTargets??[])
        {
            var before=await LoadAssets(s,tx,target.Owner.CharacterId,false,ct);
            var abilities=before.Abilities??AbilitySnapshot.Empty;
            Require(before.BaseState.StatsRevision==target.StatsRevision && before.Inventory.Revision==target.InventoryRevision &&
                abilities.SkillRevision==target.SkillRevision && abilities.EffectRevision==target.EffectRevision,"ability_party_revision_conflict");
            Require(AbilityRules.IsResurrection(command.Intent.SkillId)?target.CurrentVitals.Hp==0&&before.BaseState.Hp==0:
                command.Intent.SkillId==5101000?target.CurrentVitals.Hp>0||target.CurrentVitals.Hp==0&&before.BaseState.Hp==0:target.CurrentVitals.Hp>0,"ability_party_target_dead");
            await ValidateCombatOwner(s,tx,await NowAsync(s,tx,ct),target.Owner,command.Location,ct);
            var (expired,vitals)=await ExpireAssets(s,tx,target.Owner.CharacterId,before,target.CurrentVitals,now,ct);
            var after=Abilities.ApplyPartyCast(AbilityState(expired,vitals),source,now);
            await WriteAbilityState(s,tx,target.Owner.CharacterId,expired.Abilities??AbilitySnapshot.Empty,after.Abilities,ct);
            await WriteVitals(s,tx,target.Owner.CharacterId,after.Vitals,ct);
            results.Add(new(Guid.Parse(target.Owner.CharacterId),await ReadAbilityCharacter(s,tx,target.Owner.CharacterId,Abilities,ct)));
        }
        return results.ToArray();
    }
}
