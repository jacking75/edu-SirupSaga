namespace SirupSaga.Content;

public sealed record JobBranch(int JobId, string Name);
public sealed record JobAdvancementDefinition(int NpcId, int FirstJob, string Name, int FirstMinimumLevel,
    int FirstWeapon, JobBranch[] SecondJobs, string SourcePath, string SourceSha,
    int ThirdMinimumLevel = 70, string ThirdEvidenceStatus = "provisional");

// 원본 SetJob의 실제 효과만 적용한다.
// 대사에만 있는 SP·가방 확장·HP/MP 보너스를 임의 지급하지 않는다.
public sealed class JobAdvancementRules
{
    private readonly ItemRules items;
    private readonly Dictionary<int, JobAdvancementDefinition> definitions;
    public JobAdvancementRules(ItemRules items, JobAdvancementDefinition[] values)
    {
        if (values.Select(v => v.NpcId).Distinct().Count() != values.Length)
            throw new NpcException("duplicate_job_advancement");
        foreach (var value in values)
        {
            if (value.NpcId <= 0 || value.FirstJob is not (100 or 200 or 300 or 400) ||
                value.FirstMinimumLevel != (value.FirstJob == 200 ? 8 : 10) ||
                value.Name.Length is < 1 or > 128 || value.SourcePath.Length == 0 ||
                value.SourceSha.Length != 64 || !value.SourceSha.All(char.IsAsciiHexDigit) ||
                value.ThirdMinimumLevel is < 30 or > 200 || value.ThirdEvidenceStatus != "provisional" ||
                value.SecondJobs.Length is < 1 or > 3 ||
                value.SecondJobs.Select(v => v.JobId).Distinct().Count() != value.SecondJobs.Length ||
                value.SecondJobs.Any(v => v.JobId / 100 != value.FirstJob / 100 ||
                    v.JobId <= value.FirstJob || v.JobId % 10 != 0 || v.Name.Length is < 1 or > 128) ||
                items.Definition(value.FirstWeapon).Category != 1)
                throw new NpcException("invalid_job_advancement");
        }
        this.items = items; definitions = values.ToDictionary(v => v.NpcId);
    }
    public JobAdvancementDefinition Definition(int npcId) => definitions.TryGetValue(npcId, out var value)
        ? value : throw new NpcException("job_advancement_missing");

    public (string Text, NpcAction[] Actions, NpcChoice[] Choices) Render(NpcConversation conversation, NpcCharacterState state)
    {
        var job = Definition(conversation.NpcId);
        bool first = state.BaseStats.Job == 0;
        bool second = state.BaseStats.Job == job.FirstJob;
        var third = ThirdBranch(state.BaseStats.Job, job);
        if (conversation.NodeKey.StartsWith("job-done", StringComparison.Ordinal))
            return ($"직업 {state.BaseStats.Job}로 전직했다. 스킬 창에서 배울 수 있는 스킬을 확인한다.", [NpcAction.Next], []);
        if (!first && !second && third is null) return ("선택한 직업의 길을 이어 간다.", [NpcAction.Next], []);
        int minimum = first ? job.FirstMinimumLevel : second ? 30 : job.ThirdMinimumLevel;
        if (state.BaseStats.Level < minimum)
            return ($"레벨 {minimum}부터 다음 전직을 진행할 수 있다.", [NpcAction.Next], []);
        return conversation.NodeKey switch
        {
            "menu" => ($"{job.Name}의 길과 전직 조건을 확인한다.", [NpcAction.Next], []),
            "job-first-confirm" => ($"{job.Name}로 전직하겠는가? 선택을 확정하면 되돌릴 수 없다.", [NpcAction.Yes, NpcAction.No], []),
            "job-second-info" => ("다음 직업을 알아보거나 전직 경로를 선택한다.", [NpcAction.Choose],
                [..job.SecondJobs.Select((v, index) => new NpcChoice(index, $"{v.Name} 설명", v.JobId)),
                    new(job.SecondJobs.Length, "전직할 직업을 선택한다.")]),
            "job-second-explain" => ("선택한 직업의 역할을 확인하고 다음 직업을 선택한다.", [NpcAction.Next], []),
            "job-second-branches" => ("두 번째 직업을 선택한다.", [NpcAction.Choose],
                job.SecondJobs.Select((v, index) => new NpcChoice(index, v.Name, v.JobId)).ToArray()),
            "job-second-confirm" => ($"{Branch(conversation, job).Name}로 전직하겠는가? 선택을 확정하면 되돌릴 수 없다.",
                [NpcAction.Yes, NpcAction.No], []),
            "job-third-confirm" => ($"{third!.Name}로 세 번째 전직을 진행하겠는가? 레벨 {job.ThirdMinimumLevel} 조건과 이 NPC 경로는 자체 제작한 규칙이다.",
                [NpcAction.Yes, NpcAction.No], []),
            _ => throw new NpcException("job_advancement_node_invalid")
        };
    }

    public (NpcConversation Conversation, NpcCharacterState State, bool Changed) Advance(
        NpcConversation next, NpcIntent intent, NpcCharacterState state, Func<Guid> newId, Func<int, int> random, long now)
    {
        var job = Definition(next.NpcId);
        bool first = state.BaseStats.Job == 0, second = state.BaseStats.Job == job.FirstJob;
        var third = ThirdBranch(state.BaseStats.Job, job);
        if (next.NodeKey.StartsWith("job-done", StringComparison.Ordinal))
        {
            if (next.NodeKey == "job-done-1") return (next with { NodeKey = "job-done-2" }, state, false);
            if (next.NodeKey == "job-done-2") return (next with { NodeKey = "job-done-3" }, state, false);
            return (next with { State = NpcConversationStatus.Closed }, state, false);
        }
        if ((!first && !second && third is null) || state.BaseStats.Level < (first ? job.FirstMinimumLevel : second ? 30 : job.ThirdMinimumLevel))
            return (next with { State = NpcConversationStatus.Closed }, state, false);
        switch (next.NodeKey)
        {
            case "menu":
                return (next with { NodeKey = first ? "job-first-confirm" : second ? "job-second-info" : "job-third-confirm" }, state, false);
            case "job-first-confirm":
                if (intent.Action == NpcAction.No) return (next with { State = NpcConversationStatus.Closed }, state, false);
                if (!first || intent.Action != NpcAction.Yes) throw new NpcException("job_advancement_forbidden");
                var granted = items.PlanGrant(state.Inventory, job.FirstWeapon, 1, newId, random, now);
                return (next with { NodeKey = "job-done-1" }, state with
                    { BaseStats = state.BaseStats with { Job = job.FirstJob }, Inventory = granted.Snapshot }, true);
            case "job-second-info":
                if (intent.Choice < 0 || intent.Choice > job.SecondJobs.Length) throw new NpcException("npc_choice_invalid");
                return (next with { NodeKey = intent.Choice == job.SecondJobs.Length ? "job-second-branches" : "job-second-explain" }, state, false);
            case "job-second-explain":
                return (next with { NodeKey = "job-second-branches" }, state, false);
            case "job-second-branches":
                if (intent.Choice < 0 || intent.Choice >= job.SecondJobs.Length) throw new NpcException("npc_choice_invalid");
                return (next with { NodeKey = "job-second-confirm" }, state, false);
            case "job-second-confirm":
                if (intent.Action == NpcAction.No) return (next with { NodeKey = "job-second-branches" }, state, false);
                if (!second || intent.Action != NpcAction.Yes) throw new NpcException("job_advancement_forbidden");
                return (next with { NodeKey = "job-done-1" }, state with
                    { BaseStats = state.BaseStats with { Job = Branch(next, job).JobId } }, true);
            case "job-third-confirm":
                if (intent.Action == NpcAction.No) return (next with { State = NpcConversationStatus.Closed }, state, false);
                if (third is null || intent.Action != NpcAction.Yes) throw new NpcException("job_advancement_forbidden");
                // 1·2차와 같은 NPC 자산 operation/TX가 영수증·StatsRevision을 확정한다.
                return (next with { NodeKey = "job-done-1" }, state with
                    { BaseStats = state.BaseStats with { Job = third.JobId } }, true);
            default: throw new NpcException("job_advancement_node_invalid");
        }
    }

    private static JobBranch? ThirdBranch(int currentJob, JobAdvancementDefinition definition)
    {
        if (!definition.SecondJobs.Any(v => v.JobId == currentJob)) return null;
        return currentJob switch
        {
            110 => new(111, "크루세이더"), 120 => new(121, "화이트 나이트"), 130 => new(131, "드래곤 나이트"),
            210 => new(211, "불·독 메이지"), 220 => new(221, "얼음·번개 메이지"), 230 => new(231, "프리스트"),
            310 => new(311, "레인저"), 320 => new(321, "스나이퍼"),
            410 => new(411, "허밋"), 420 => new(421, "시프 마스터"), _ => null
        };
    }

    private static JobBranch Branch(NpcConversation conversation, JobAdvancementDefinition job)
    {
        var choice = conversation.History.LastOrDefault(v => v.NodeKey == "job-second-branches")?.Choice;
        if (choice is null || choice < 0 || choice >= job.SecondJobs.Length) throw new NpcException("npc_choice_invalid");
        return job.SecondJobs[choice.Value];
    }
}
