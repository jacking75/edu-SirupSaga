using System.Data.Common;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SqlKata;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private static async Task<AbilitySnapshot> ReadAbilityState(DbSession s,DbTransaction tx,string characterId,CancellationToken ct)
    {
        var header=await ReadAsync(s,"SELECT SkillRevision,EffectRevision,LastCastSequence FROM CharacterAbilities WHERE CharacterId=@characterId",new{characterId},tx,ct);
        Require(header.Count==1,"ability_state_missing");
        var skills=await ReadAsync(s,"SELECT SkillId,Level FROM CharacterSkills WHERE CharacterId=@characterId ORDER BY SkillId",new{characterId},tx,ct);
        var cooldowns=await ReadAsync(s,"SELECT SkillId,ReadyAt,OperationId FROM CharacterSkillCooldowns WHERE CharacterId=@characterId ORDER BY SkillId",new{characterId},tx,ct);
        var buffs=await ReadAsync(s,"SELECT * FROM CharacterBuffs WHERE CharacterId=@characterId ORDER BY StackGroup,InstanceId",new{characterId},tx,ct);
        var timers=await ReadAsync(s,"SELECT SkillId,AppliedJson FROM CharacterRecoveryTimers WHERE CharacterId=@characterId ORDER BY SkillId",new{characterId},tx,ct);
        var ailments=await ReadAsync(s,"SELECT MobSkillId,AppliedJson FROM CharacterAilments WHERE CharacterId=@characterId ORDER BY MobSkillId",new{characterId},tx,ct);
        Require(skills.Count<=1024 && cooldowns.Count<=1024 && buffs.Count<=128,"ability_state_capacity");
        var applied=buffs.Select(row=>
        {
            var buff=JsonSerializer.Deserialize<AbilityBuff>(row.Text("AppliedJson"))??throw new PersistenceException("ability_buff_invalid");
            Require(buff.InstanceId.ToString("N")==row.Text("InstanceId") && Id(buff.SourceCharacterId)==row.Text("SourceCharacterId") &&
                buff.SkillId==row.Int("SkillId") && buff.Level==row.Int("Level") && buff.StackGroup==row.Text("StackGroup") &&
                buff.StartedAt==row.Long("StartedAt") && buff.ExpiresAt==row.Long("ExpiresAt") &&
                buff.OperationId.ToString("N")==row.Text("OperationId") && buff.RulesVersion==row.Text("RulesVersion"),"ability_buff_identity");
            return buff;
        }).ToArray();
        return new(header[0].Long("SkillRevision"),header[0].Long("EffectRevision"),header[0].Long("LastCastSequence"),
            skills.Select(r=>new LearnedAbility(r.Int("SkillId"),r.Int("Level"))).ToArray(),
            cooldowns.Select(r=>new AbilityCooldown(r.Int("SkillId"),r.Long("ReadyAt"),Guid.Parse(r.Text("OperationId")))).ToArray(),applied,
            timers.Select(row=>
            {
                var timer=JsonSerializer.Deserialize<AbilityRecoveryTimer>(row.Text("AppliedJson"))??throw new PersistenceException("ability_recovery_timer_invalid");
                Require(timer.SkillId==row.Int("SkillId"),"ability_recovery_timer_identity");return timer;
            }).ToArray(),ailments.Select(row=>
            {
                var ailment=JsonSerializer.Deserialize<PlayerAilment>(row.Text("AppliedJson"))??throw new PersistenceException("player_ailment_invalid");
                Require(ailment.MobSkillId==row.Int("MobSkillId"),"player_ailment_identity");return ailment;
            }).ToArray());
    }

    // buff·회복 타이머·상태이상은 만든 규칙 버전에서만 유효한 일시 효과다. 콘텐츠 갱신으로 버전이 바뀐 행이
    // 남아 있으면 검증이 거절해 캐릭터가 입장할 수 없다. 여기서는 그런 행만 골라낸다.
    private async Task<List<(string Table,string Column,object Key)>> StaleEffects(DbSession s,DbTransaction tx,string characterId,CancellationToken ct)
    {
        var stale=new List<(string,string,object)>();
        if(abilityRules is not {Version:var current})return stale;
        foreach(var row in await ReadAsync(s,"SELECT InstanceId FROM CharacterBuffs WHERE CharacterId=@characterId AND RulesVersion<>@current",new{characterId,current},tx,ct))
            stale.Add(("CharacterBuffs","InstanceId",row.Text("InstanceId")));
        foreach(var row in await ReadAsync(s,"SELECT SkillId,AppliedJson FROM CharacterRecoveryTimers WHERE CharacterId=@characterId",new{characterId},tx,ct))
            if(JsonSerializer.Deserialize<AbilityRecoveryTimer>(row.Text("AppliedJson"))?.RulesVersion!=current)
                stale.Add(("CharacterRecoveryTimers","SkillId",row.Int("SkillId")));
        foreach(var row in await ReadAsync(s,"SELECT MobSkillId,AppliedJson FROM CharacterAilments WHERE CharacterId=@characterId",new{characterId},tx,ct))
            if(JsonSerializer.Deserialize<PlayerAilment>(row.Text("AppliedJson"))?.RulesVersion!=current)
                stale.Add(("CharacterAilments","MobSkillId",row.Int("MobSkillId")));
        return stale;
    }

    // 버전이 바뀐 효과를 만료로 확정한다. 행 삭제, effect revision 증가, 새 최대치에 맞춘 HP/MP가 호출자의 TX에 함께 남는다.
    private async Task RetireStaleEffects(DbSession s,DbTransaction tx,string characterId,InventorySnapshot inventory,CancellationToken ct)
    {
        var stale=await StaleEffects(s,tx,characterId,ct);
        if(stale.Count==0)return;
        foreach(var (table,column,key) in stale)
            await ExecuteAsync(s,$"DELETE FROM {table} WHERE CharacterId=@characterId AND {column}=@key",new{characterId,key},tx,ct);
        Require(await ExecuteAsync(s,"UPDATE CharacterAbilities SET EffectRevision=EffectRevision+1 WHERE CharacterId=@characterId",new{characterId},tx,ct)==1,"ability_state_missing");
        var state=Character((await SelectAsync(s,new Query("Characters").Where("CharacterId",characterId),tx,ct)).Single()).State;
        var vitals=ClampAbilityVitals(new(BaseStats(state),Vitals(state),inventory,state.Mesos,await ReadAbilityState(s,tx,characterId,ct)));
        if(vitals!=Vitals(state))await WriteVitals(s,tx,characterId,vitals,ct);
    }

    private async Task<AbilityCharacterSnapshot> ReadAbilityCharacter(DbSession s,DbTransaction tx,string characterId,AbilityRules rules,CancellationToken ct)
    {
        var rows=await SelectAsync(s,new Query("Characters").Where("CharacterId",characterId),tx,ct);
        Require(rows.Count==1,"character_not_found"); var state=Character(rows[0]).State;
        var headers=await SelectAsync(s,new Query("InventoryState").Where("CharacterId",characterId),tx,ct);
        Require(headers.Count==1 && headers[0].Int("Imported")==1,"inventory_import_required");
        var h=headers[0]; var items=await SelectAsync(s,new Query("InventoryItems").Where("CharacterId",characterId).OrderBy("Category").OrderBy("Slot"),tx,ct);
        var inventory=new InventorySnapshot(h.Long("Revision"),new(h.Int("Equipment"),h.Int("UseCapacity"),h.Int("Setup"),h.Int("Etc"),h.Int("Cash")),items.Select(Item).ToArray());
        Items.Validate(inventory); var ability=await ReadAbilityState(s,tx,characterId,ct);
        var combined=new AbilityCharacterState(BaseStats(state),Vitals(state),inventory,state.Mesos,ability);
        rules.ValidateCharacterState(combined);
        return new(new(state,rules.EffectiveStats(combined),inventory,ability),ability);
    }

    private static async Task WriteAbilityState(DbSession s,DbTransaction tx,string characterId,AbilitySnapshot before,AbilitySnapshot after,CancellationToken ct)
    {
        Require(after.SkillRevision>=before.SkillRevision && after.EffectRevision>=before.EffectRevision &&
            after.LastCastSequence>=before.LastCastSequence && after.LastCastSequence<=9_000_000_000_000,"ability_revision_conflict");
        Require(after.Skills.Length<=1024 && after.Cooldowns.Length<=1024 && after.Buffs.Length<=128,"ability_state_capacity");
        // 순수 계산의 결과와 old captured header 둘 다 확인한다. FinalSave는 이 helper를 호출하지 않는다.
        Require(await ExecuteAsync(s,"UPDATE CharacterAbilities SET SkillRevision=@skillRevision,EffectRevision=@effectRevision,LastCastSequence=@sequence WHERE CharacterId=@characterId AND SkillRevision=@oldSkill AND EffectRevision=@oldEffect AND LastCastSequence=@oldSequence",
            new{characterId,skillRevision=after.SkillRevision,effectRevision=after.EffectRevision,sequence=after.LastCastSequence,oldSkill=before.SkillRevision,oldEffect=before.EffectRevision,oldSequence=before.LastCastSequence},tx,ct)==1,"ability_revision_conflict");
        await ExecuteAsync(s,"DELETE FROM CharacterSkills WHERE CharacterId=@characterId",new{characterId},tx,ct);
        foreach(var skill in after.Skills.OrderBy(v=>v.SkillId))
            await ExecuteAsync(s,"INSERT INTO CharacterSkills(CharacterId,SkillId,Level) VALUES(@characterId,@skillId,@level)",new{characterId,skillId=skill.SkillId,level=skill.Level},tx,ct);
        await ExecuteAsync(s,"DELETE FROM CharacterSkillCooldowns WHERE CharacterId=@characterId",new{characterId},tx,ct);
        foreach(var cooldown in after.Cooldowns.OrderBy(v=>v.SkillId))
            await ExecuteAsync(s,"INSERT INTO CharacterSkillCooldowns(CharacterId,SkillId,ReadyAt,OperationId) VALUES(@characterId,@skillId,@readyAt,@operationId)",
                new{characterId,skillId=cooldown.SkillId,readyAt=cooldown.ReadyAt,operationId=cooldown.OperationId.ToString("N")},tx,ct);
        await ExecuteAsync(s,"DELETE FROM CharacterBuffs WHERE CharacterId=@characterId",new{characterId},tx,ct);
        foreach(var buff in after.Buffs.OrderBy(v=>v.StackGroup).ThenBy(v=>v.InstanceId))
            await ExecuteAsync(s,"INSERT INTO CharacterBuffs(CharacterId,InstanceId,SourceCharacterId,SkillId,Level,StackGroup,StartedAt,ExpiresAt,OperationId,RulesVersion,AppliedJson) VALUES(@characterId,@instanceId,@source,@skillId,@level,@group,@startedAt,@expiresAt,@operationId,@version,@applied)",
                new{characterId,instanceId=buff.InstanceId.ToString("N"),source=Id(buff.SourceCharacterId),skillId=buff.SkillId,level=buff.Level,group=buff.StackGroup,
                    startedAt=buff.StartedAt,expiresAt=buff.ExpiresAt,operationId=buff.OperationId.ToString("N"),version=buff.RulesVersion,applied=JsonSerializer.Serialize(buff)},tx,ct);
        await ExecuteAsync(s,"DELETE FROM CharacterRecoveryTimers WHERE CharacterId=@characterId",new{characterId},tx,ct);
        foreach(var timer in (after.RecoveryTimers??[]).OrderBy(timer=>timer.SkillId))
            await ExecuteAsync(s,"INSERT INTO CharacterRecoveryTimers(CharacterId,SkillId,AppliedJson) VALUES(@characterId,@skillId,@applied)",
                new{characterId,skillId=timer.SkillId,applied=JsonSerializer.Serialize(timer)},tx,ct);
        await ExecuteAsync(s,"DELETE FROM CharacterAilments WHERE CharacterId=@characterId",new{characterId},tx,ct);
        foreach(var ailment in after.Ailments??[])
            await ExecuteAsync(s,"INSERT INTO CharacterAilments(CharacterId,MobSkillId,AppliedJson) VALUES(@characterId,@skillId,@applied)",
                new{characterId,skillId=ailment.MobSkillId,applied=JsonSerializer.Serialize(ailment)},tx,ct);
    }
}
