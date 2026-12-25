using System.Data.Common;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private static string AbilitySemanticHash(string characterId,AbilityIntent intent)=>CombatHash(new{characterId,intent});

    private async Task<AbilityPrepared> PrepareAbilityExpiry(DbSession s,DbTransaction tx,
        AbilityOperationCommand command,AbilityRules rules,CancellationToken ct)
    {
        var owner=Normalize(command.Owner);
        var original=await ReadAbilityCharacter(s,tx,owner.CharacterId,rules,ct);
        Require(command.Intent.ExpectedStatsRevision==original.Assets.BaseState.StatsRevision &&
            command.Intent.ExpectedInventoryRevision==original.Assets.Inventory.Revision &&
            command.Intent.ExpectedSkillRevision==original.Abilities.SkillRevision &&
            command.Intent.ExpectedEffectRevision==original.Abilities.EffectRevision,"ability_revision_conflict");
        var state=new AbilityCharacterState(BaseStats(original.Assets.BaseState),command.CurrentVitals,
            original.Assets.Inventory,original.Assets.BaseState.Mesos,original.Abilities);
        _=rules.EffectiveStats(state);
        var now=await NowAsync(s,tx,ct);await ValidateCombatOwner(s,tx,now,owner,command.Location,ct);
        // durable expiry와 operation을 같은 plan/TX에 합친다. 중간 expiry commit과
        // ExpectedRevision 재작성은 하지 않고 original intent/hash를 끝까지 유지한다.
        state=rules.Expire(state,now).Character;
        // 현재 ItemRules의 gear-only clamp에 buff HP를 먼저 넣지 않는다. 이 호출의
        // 반환 vitals0은 버리고 배치 변경만 사용한 뒤 동일 Ability cap으로 clamp한다.
        var expired=Items.PlanExpire(state.Inventory,state.BaseStats,new(0,0),now);
        if(expired.Snapshot.Revision!=state.Inventory.Revision)
        {
            state=state with{Inventory=expired.Snapshot};
            state=state with{Vitals=rules.ClampVitals(state)};
        }
        return new(original,state);
    }

    private static async Task<AbilityOperationReceipt?> ReadAbilityReceipt(DbSession s,DbTransaction? tx,string characterId,AbilityIntent intent,CancellationToken ct)
    {
        var id=intent.OperationId.ToString("N");
        var rows=await ReadAsync(s,"SELECT Kind,CharacterId,RequestHash,ResultJson FROM AbilityOperations WHERE OperationId=@id",new{id},tx,ct);
        if(rows.Count==0)return null;
        Require(rows[0].Text("Kind")=="command" && rows[0].Text("CharacterId")==characterId && rows[0].Text("RequestHash")==AbilitySemanticHash(characterId,intent),"ability_payload_conflict");
        return JsonSerializer.Deserialize<AbilityOperationReceipt>(rows[0].Text("ResultJson"))??throw new PersistenceException("ability_receipt_invalid");
    }

    public Task<AbilityQueryResult> QueryAbilityAsync(AbilityOperationQuery query,CancellationToken ct=default)
    {
        var rules=Abilities;
        AbilityRules.ValidateIntent(query.Intent);
        Require(query.Intent.OperationId!=Guid.Empty && query.BaselineId>0 && query.SessionGeneration>0,"invalid_ability_query");
        ValidateLocation(query.Location); var owner=Normalize(query.Owner);
        return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockCombatOwner(s,tx,now,owner,query.Location,token);
            var current=await ReadAbilityCharacter(s,tx,owner.CharacterId,rules,token);
            var receipt=await ReadAbilityReceipt(s,tx,owner.CharacterId,query.Intent,token);
            await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,query.Location,token);
            // 조회는 확정된 현재 snapshot만 읽으며 효과를 재설치하지 않는다.
            return new AbilityQueryResult(receipt is null?"NotFound":receipt.Accepted?"Committed":"Rejected",receipt,current);
        },ct);
    }

    private async Task<AbilityOperationReceipt> CommitAbilityMutation(DbSession s,DbTransaction tx,AbilityOperationCommand command,
        AbilityMutation mutation,AbilityRules rules,CancellationToken ct)
    {
        // caller의 original-ID receipt 재조회와 sorted owner row lock 뒤, Pure Plan이
        // 같은 TX의 expiry+operation을 계산한 결과만 받는다. SQL/network effect를 Plan 안에서 수행하지 않는다.
        var owner=Normalize(command.Owner); var characterId=owner.CharacterId; var before=mutation.Before; var after=mutation.After;
        Require(command.Intent.OperationId!=Guid.Empty && command.RandomSeed!=Guid.Empty && command.BaselineId>0 && command.SessionGeneration>0,"invalid_ability_work");
        Require(command.RulesVersion==rules.Version,"ability_rules_mismatch");
        if(mutation.RuntimeEffect is { } effect)
        {
            Require(mutation.Accepted && command.Intent.Action==AbilityAction.Cast &&
                effect.OperationId==command.Intent.OperationId && effect.CastSequence==command.Intent.CastSequence &&
                effect.SkillId==command.Intent.SkillId && effect.Location==command.Location &&
                effect.BaselineId==command.BaselineId && effect.SessionGeneration==command.SessionGeneration &&
                effect.OwnerEpoch==owner.OwnerEpoch && effect.RandomSeed==command.RandomSeed && effect.InstanceId!=Guid.Empty &&
                effect.StartedAt>0 && (effect.ExpiresAt==0 || effect.ExpiresAt>effect.StartedAt) &&
                before.Abilities.Skills.Any(v=>v.SkillId==effect.SkillId && v.Level==effect.SkillLevel) &&
                rules.Definition(effect.SkillId).Effect==effect.Effect,"ability_effect_work_mismatch");
        }
        Require(command.Intent.ExpectedStatsRevision==before.Assets.BaseState.StatsRevision &&
            command.Intent.ExpectedInventoryRevision==before.Assets.Inventory.Revision &&
            command.Intent.ExpectedSkillRevision==before.Abilities.SkillRevision &&
            command.Intent.ExpectedEffectRevision==before.Abilities.EffectRevision,"ability_revision_conflict");
        var effective=rules.EffectiveStats(after); Items.Validate(after.Inventory);
        await ValidateCombatOwner(s,tx,await NowAsync(s,tx,ct),owner,command.Location,ct);
        var basis=after.BaseStats; var vitals=after.Vitals;
        bool assetsChanged=BaseStats(before.Assets.BaseState)!=basis || Vitals(before.Assets.BaseState)!=vitals ||
            before.Assets.BaseState.Mesos!=after.Mesos || before.Assets.EffectiveStats!=effective;
        if(assetsChanged)
        {
            Require(before.Assets.BaseState.StatsRevision<long.MaxValue,"stats_revision_overflow");
            Require(await ExecuteAsync(s,"UPDATE Characters SET Hp=@hp,Mp=@mp,MaxHp=@maxHp,MaxMp=@maxMp,Level=@level,Job=@job,Exp=@exp,Mesos=@mesos,Ap=@ap,Sp=@sp,Strength=@strength,Dexterity=@dexterity,Intelligence=@intelligence,Luck=@luck,StatsRevision=StatsRevision+1,Revision=Revision+1 WHERE CharacterId=@characterId AND StatsRevision=@oldRevision",
            new{characterId,hp=vitals.Hp,mp=vitals.Mp,maxHp=basis.MaxHp,maxMp=basis.MaxMp,level=basis.Level,job=basis.Job,exp=basis.Exp,mesos=after.Mesos,
                ap=basis.Ap,sp=basis.Sp,strength=basis.Strength,dexterity=basis.Dexterity,intelligence=basis.Intelligence,luck=basis.Luck,oldRevision=before.Assets.BaseState.StatsRevision},tx,ct)==1,"stats_revision_conflict");
        }
        if(after.Inventory.Revision!=before.Assets.Inventory.Revision)
        {
            Require(await ExecuteAsync(s,"UPDATE InventoryState SET Revision=Revision WHERE CharacterId=@characterId AND Revision=@oldRevision",
                new{characterId,oldRevision=before.Assets.Inventory.Revision},tx,ct)==1,"inventory_revision_conflict");
            await WriteInventory(s,tx,characterId,after.Inventory,ct);
        }
        await WriteAbilityState(s,tx,characterId,before.Abilities,after.Abilities,ct);
        var current=await ReadAbilityCharacter(s,tx,characterId,rules,ct);
        var result=new AbilityOperationReceipt(command.Intent.OperationId,command.Intent.Action,mutation.Accepted,mutation.Code,AbilitySemanticHash(characterId,command.Intent),current,mutation.RuntimeEffect,mutation.PartyCharacters);
        var now=await NowAsync(s,tx,ct);
        await ExecuteAsync(s,"INSERT INTO AbilityOperations(OperationId,CharacterId,Kind,Action,RequestHash,WorkHash,Accepted,ResultJson,WorkJson,CreatedAt) VALUES(@id,@characterId,'command',@action,@hash,@workHash,@accepted,@result,@work,@now)",
            new{id=command.Intent.OperationId.ToString("N"),characterId,action=(int)command.Intent.Action,hash=result.RequestHash,workHash=CombatHash(command),accepted=result.Accepted?1:0,
                result=JsonSerializer.Serialize(result),work=JsonSerializer.Serialize(command),now},tx,ct);
        now=await NowAsync(s,tx,ct);
        foreach(var item in mutation.CapturedAffectedItems)Require(item.ExpiresAt==0 || item.ExpiresAt>now,"item_expired");
        await ValidateCombatOwner(s,tx,now,owner,command.Location,ct);
        return result;
    }
}
