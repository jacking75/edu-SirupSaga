using SirupSaga.Persistence;
using SirupSaga.Physics;
using SirupSaga.Protocol;

namespace SirupSaga.GameNode;

internal sealed class SyrupSession
{
    internal SyrupProgress? Progress;
    internal long NextLoad, NextUse, FinishTutorialAt, NextBugBump;
    internal bool Loading, Saving, ReturnedThisVisit;
    internal int MapId;
    internal SyrupCourse? Course;
    internal SyrupRun? Run;
    internal string Result = "";
    internal SyrupPublished? Published;
    internal long PublishedBaseline;
}

internal sealed class SyrupRun(Guid partyId, RuntimeSession[] members, string[] names)
{
    internal readonly Guid PartyId = partyId;
    internal readonly RuntimeSession[] Members = members;
    internal readonly string[] Names = names;
    internal readonly Dictionary<RuntimeSession, int> Votes = [];
    internal SyrupCourse? Course;
    internal int Route;
    internal bool Saving, Committed;
}

internal readonly record struct SyrupPublished(SyrupCourse.Snapshot Course, string Mode, SyrupProgress Progress, bool CanRevisit,
    int Route, int Ready, int Members, bool SelfReady, string[] Names, int BugX, int BugY, bool BugBlocking, int BugMotion, bool Saving, string Result);

public sealed partial class FrameRuntime
{
    private static bool IsSyrupMap(int map) => map is SyrupCourse.VillageId or SyrupCourse.MapId;

    private static bool NearSyrup(RuntimeSession session, int x, int y, int maxX = 48, int maxY = 30) =>
        session.Movement is { } movement && Math.Abs((long)movement.State.X - PhysicsEngine.ToFixed(x)) <= PhysicsEngine.ToFixed(maxX) &&
        Math.Abs((long)movement.State.Y - PhysicsEngine.ToFixed(y)) <= PhysicsEngine.ToFixed(maxY);

    private void AdminSyrup()
    {
        foreach (var session in _sessions.Values)
        {
            if (session.Closing || session.TransferFrozen || session.Fighter is not { } fighter || session.Lease is not { } lease ||
                !IsSyrupMap(fighter.MapKey.MapId)) continue;
            var syrup = session.Syrup;
            if (syrup.Run is { Committed: false, Saving: false } run &&
                run.Members.Any(member => member.Closing || member.Fighter?.MapKey != fighter.MapKey || member.Syrup.Run != run))
                EndSyrupRun(run, "syrup_partner_left");
            if (syrup.Progress is not null || syrup.Loading || _tick < syrup.NextLoad) continue;
            syrup.Loading = true;
            var location = Location(fighter.MapKey);
            var owner = Owner(session);
            var context = new IoContext(session.Binding.SessionId, session.Binding.SessionGeneration, lease.OwnerEpoch, Guid.NewGuid());
            if (!_io.Begin(context, () => _repository.LoadSyrupProgressAsync(owner, location), completion =>
            {
                syrup.Loading = false;
                syrup.NextLoad = _tick + 20;
                if (ReferenceEquals(session.Syrup, syrup) && SocialCurrent(session, completion.Context) && completion.Result is SyrupProgress progress)
                    syrup.Progress = progress;
            })) { syrup.Loading = false; syrup.NextLoad = _tick + 4; }
        }
    }

    private void AcceptSyrup(RuntimeSession session, SyrupUse request)
    {
        var syrup = session.Syrup;
        if (!SyrupFence(session, request.MapId, request.BaselineId, request.SessionGeneration, request.OwnerEpoch) ||
            session.Movement is not { } movement || _tick < syrup.NextUse) return;
        var course = syrup.Run?.Course ?? syrup.Course;
        if (course is null) return;
        if (!course.Use(movement.State, request.SlotId, request.ExpectedActiveSlotId, _tick)) return;
        if (syrup.Run is { Course: not null } run)
        {
            foreach (var member in run.Members)
                member.Movement?.SetSyrupBridge(request.MapId, course.ActiveBridge);
        }
        else movement.SetSyrupBridge(request.MapId, course.ActiveBridge);
        syrup.NextUse = _tick + 4;
        syrup.Result = "";
    }

    private bool SyrupFence(RuntimeSession session, int map, long baseline, long generation, long epoch) =>
        IsSyrupMap(map) && session.Projection?.NeedsBaseline == false && session.Fighter?.Dead == false &&
        session.Movement?.MapId == map && session.Syrup.Progress is not null && CombatFence(session, map, baseline, generation, epoch);

    private void AcceptSyrupEpisode(RuntimeSession session, SyrupEpisodeUse request)
    {
        if (!SyrupFence(session, request.MapId, request.BaselineId, request.SessionGeneration, request.OwnerEpoch) ||
            _tick < session.Syrup.NextUse) return;
        var syrup = session.Syrup;
        syrup.NextUse = _tick + 4;
        if (request.MapId == SyrupCourse.MapId)
        {
            if (request.Action == "choose" && request.RouteId is 1 or 2) ChooseSyrupRoute(session, request.RouteId);
            else if (request.Action == "practice" && syrup.Run is not { Saving: true })
            {
                if (syrup.Run is { } run) DetachSyrupRun(session, run);
                else ResetSyrupCourse(session, SyrupCourse.MapId);
            }
            return;
        }

        var progress = syrup.Progress!;
        if (session.AssetOperation is not null || request.RouteId != progress.FirstRoute || request.RouteId == 0) return;
        int source = request.RouteId == 1 ? 410 : 540;
        int target = request.RouteId == 1 ? 110 : 690;
        if (request.Action == "return" && progress.VisitStage == 0 && NearSyrup(session, source, 300))
            ReserveSyrup([session], Guid.Empty, SyrupProgressAction.Return, request.RouteId);
        if (request.Action == "errand" && progress.VisitStage == 1 && !syrup.ReturnedThisVisit && NearSyrup(session, source, 300))
            ReserveSyrup([session], Guid.Empty, SyrupProgressAction.ErrandStart, request.RouteId);
        if (request.Action == "errand" && progress.VisitStage == 2 && NearSyrup(session, target, 300))
            ReserveSyrup([session], Guid.Empty, SyrupProgressAction.ErrandFinish, request.RouteId);
    }

    private void ChooseSyrupRoute(RuntimeSession session, int route)
    {
        var syrup = session.Syrup;
        if (syrup.Progress?.TutorialDone != true) { syrup.Result = "syrup_tutorial_required"; return; }
        if (!NearSyrup(session, -398, 195, 237, 115)) { syrup.Result = "syrup_course_too_far"; return; }
        if (syrup.Run is { } current &&
            (current.Saving || current.Committed || current.Course?.DepartureScheduled == true || current.Course is not null && current.Route == route))
            return;

        var social = _social.GetValueOrDefault(session)?.Projection;
        if (social is null) { syrup.Result = "syrup_party_loading"; return; }
        var key = session.Fighter!.MapKey;
        RuntimeSession[] members = [session];
        if (social.PartyId != Guid.Empty)
        {
            var ids = social.PartyMembers.Select(member => member.CharacterId).ToHashSet();
            if (ids.Count > 2) { syrup.Result = "syrup_party_size"; return; }
            members = _sessions.Values.Where(member => ids.Contains(member.Binding.CharacterId) && !member.Closing &&
                !member.TransferFrozen && member.Fighter is { Dead: false } fighter && fighter.MapKey == key &&
                member.Syrup.Progress?.TutorialDone == true && NearSyrup(member, -398, 195, 237, 115))
                .OrderBy(member => member.Binding.CharacterId).ToArray();
            if (members.Length != ids.Count || !members.Contains(session)) { syrup.Result = "syrup_partner_required"; return; }
        }

        var run = syrup.Run ?? members.Select(member => member.Syrup.Run).FirstOrDefault(value => value is not null);
        if (run is not null && (run.PartyId != social.PartyId || !run.Members.SequenceEqual(members)))
        {
            syrup.Result = "syrup_partner_busy";
            return;
        }
        run ??= new SyrupRun(social.PartyId, members, members.Select(member =>
        {
            var projection = member.Projection!;
            return _world.FindActor(projection.Key, projection.Handle)!.Name;
        }).ToArray());
        if (run.Course is not null)
        {
            run.Course = null;
            foreach (var member in run.Members)
                member.Movement!.SetSyrupBridge(SyrupCourse.MapId, null);
        }
        run.Votes[session] = route;
        run.Route = route;
        foreach (var member in members)
        {
            member.Syrup.Run = run;
            member.Syrup.Result = "";
        }
        if (run.Votes.Count != members.Length || run.Votes.Values.Any(value => value != route)) return;

        run.Course = new SyrupCourse(_tick, route: route);
        foreach (var member in members)
        {
            member.Syrup.Course = null;
            member.Movement!.SetSyrupBridge(SyrupCourse.MapId, null);
        }
    }

    private void DetachSyrupRun(RuntimeSession session, SyrupRun run)
    {
        if (!run.Committed) EndSyrupRun(run, "");
        else ResetSyrupCourse(session, SyrupCourse.MapId);
    }

    private void EndSyrupRun(SyrupRun run, string result)
    {
        foreach (var member in run.Members)
            if (member.Syrup.Run == run)
            {
                ResetSyrupCourse(member, SyrupCourse.MapId);
                member.Syrup.Result = result;
            }
    }

    private void ResetSyrupCourse(RuntimeSession session, int map)
    {
        session.Movement?.SetSyrupBridge(map, null);
        session.Syrup.Course = map == SyrupCourse.MapId && session.Movement?.MapId == map ? new SyrupCourse(_tick) : null;
        session.Syrup.Run = null;
        session.Syrup.Result = "";
    }

    private void RegisterSyrupAttack(RuntimeSession session, AttackUse input)
    {
        // 큐가 방향·종류·재전송을 검사한 기본 공격만 들어온다. 활과 석궁으로도 가까운 벌레를 밀 수 있다.
        if (session.Fighter is not { Dead: false, AssetPending: false } fighter || _tick < fighter.NextAttackTick ||
            !CombatSystem.SupportsBasicAttackKind(input.Kind, fighter.Inventory) ||
            session.Syrup.Run?.Course is not { } course || session.Movement is not { MapId: SyrupCourse.MapId } movement) return;
        course.PushBug(movement.State, input.Direction, _tick);
    }

    private void PublishSyrup(RuntimeSession session)
    {
        var syrup = session.Syrup;
        var movement = session.Movement!;
        int map = movement.MapId;
        if (map != syrup.MapId)
        {
            if (IsSyrupMap(syrup.MapId)) ResetSyrupCourse(session, syrup.MapId);
            syrup.ReturnedThisVisit = false;
            syrup.FinishTutorialAt = 0;
            syrup.MapId = map;
            syrup.Course = null;
        }
        if (syrup.Progress is not { } progress || !IsSyrupMap(map)) return;
        if (map == SyrupCourse.VillageId && progress.TutorialDone && syrup.FinishTutorialAt > 0 && _tick >= syrup.FinishTutorialAt)
        {
            ResetSyrupCourse(session, map);
            syrup.FinishTutorialAt = 0;
        }
        if (map == SyrupCourse.MapId && syrup.Run?.Course is null)
            syrup.Course ??= new SyrupCourse(_tick);
        if (map == SyrupCourse.VillageId && !progress.TutorialDone)
            syrup.Course ??= new SyrupCourse(_tick, tutorial: true);

        var run = syrup.Run;
        var course = run?.Course ?? syrup.Course;
        if (course is null || session.Fighter?.Dead != false) return;
        if (run is { Course: not null, Saving: false, Committed: false } &&
            run.Members.Any(member => member.AssetOperation is not null || member.Closing || member.Fighter is not { Dead: false } ||
                member.Movement?.MapId != map)) return;
        if (_tick >= syrup.NextBugBump && course.BugBump(movement.State, _tick) is { } edge)
        {
            movement.BumpSyrupBank(edge);
            syrup.NextBugBump = _tick + 36;
        }
        course.Observe(movement.State, _tick, session.Binding.CharacterId);
        int cart = course.At(_tick).CartPhase;
        if (map == SyrupCourse.VillageId && !progress.TutorialDone && cart == 2 && session.AssetOperation is null)
            ReserveSyrup([session], Guid.Empty, SyrupProgressAction.Tutorial, 0);
        if (run is { Course: not null, Saving: false, Committed: false } && course.DepartureScheduled)
        {
            ReserveSyrup(run.Members, run.PartyId, SyrupProgressAction.Complete, run.Route);
            run.Saving = true;
        }
    }

    private void ReserveSyrup(RuntimeSession[] members, Guid partyId, SyrupProgressAction action, int route)
    {
        var id = Guid.NewGuid();
        foreach (var member in members) member.Syrup.Saving = true;
        var command = new SyrupProgressCommand(id, Location(members[0].Fighter!.MapKey), members.Select(Owner).ToArray(), partyId, action, route);
        Reserve(new(id, "syrup-episode", members.Select(Participant).ToArray(),
            async () => await _repository.AdvanceSyrupProgressAsync(command),
            async () => await _repository.FindSyrupProgressAsync(id)) { Map = members[0].Fighter!.MapKey });
    }

    private void RejectSyrupOperation(AssetOperation operation, string result)
    {
        foreach (var participant in operation.Participants)
            if (Matching(participant, operation.Id))
            {
                if (participant.Session.Syrup.Run is { Saving: true } run) EndSyrupRun(run, result);
                participant.Session.Syrup.Saving = false;
                participant.Session.Syrup.Result = result;
                if (result == "syrup_party_changed" && _social.TryGetValue(participant.Session, out var social))
                {
                    social.Projection = null;
                    social.NextPoll = 0;
                }
            }
    }

    private bool ApplySyrupOperation(AssetOperation operation, object receipt, long tick)
    {
        if (receipt is not SyrupProgressReceipt syrupReceipt) return false;
        foreach (var participant in operation.Participants)
        {
            var session = participant.Session;
            if (!Matching(participant, operation.Id)) continue;
            var result = syrupReceipt.Participants.Single(value => value.CharacterId == session.Binding.CharacterId);
            var syrup = session.Syrup;
            var before = syrup.Progress!;
            syrup.Saving = false;
            syrup.Progress = result.Progress;
            if (result.Progress.TutorialDone && !before.TutorialDone) syrup.FinishTutorialAt = tick + 18;
            if (result.Progress.VisitStage == 1 && before.VisitStage == 0) syrup.ReturnedThisVisit = true;
            if (syrup.Run is { Saving: true } run)
            {
                run.Saving = false;
                run.Committed = true;
                run.Course!.ConfirmDeparture(tick);
            }
            syrup.Result = result.Rewarded ? "syrup_rewarded" : "";
            if (!result.Rewarded || result.StatsRevision <= participant.Fighter.StatsRevision) continue;
            participant.Fighter.Mesos = result.Mesos;
            participant.Fighter.StatsRevision = result.StatsRevision;
            session.Character = session.Character! with { Mesos = result.Mesos, StatsRevision = result.StatsRevision };
            session.CombatOperationId = operation.Id;
            session.CombatReason = "syrup-episode";
        }
        return true;
    }

    private void CollectSyrupOutputs(RuntimeSession session)
    {
        var syrup = session.Syrup;
        if (syrup.Progress is not { } progress || !IsSyrupMap(syrup.MapId) || session.Lease is not { } lease) return;
        var run = syrup.Run;
        var course = run?.Course ?? syrup.Course;
        var mode = syrup.MapId == SyrupCourse.VillageId ? course is null ? "village" : "tutorial" : run?.Course is null ? "practice" : "episode";
        var view = course?.At(_tick) ?? new SyrupCourse.Snapshot(1, 0, 0, 0, 0);
        var bug = run?.Course?.Bug(_tick) ?? default;
        bool canRevisit = progress.VisitStage == 1 && !syrup.ReturnedThisVisit;
        string[] names = run?.Names ?? [];
        var output = new SyrupPublished(view, mode, progress, canRevisit, run?.Route ?? 0,
            run?.Votes.Values.Count(v => v == run.Route) ?? 0, run?.Members.Length ?? 0,
            run is not null && run.Votes.GetValueOrDefault(session) == run.Route,
            names, bug.X, bug.Y, bug.Blocking, bug.Motion, syrup.Saving, syrup.Result);
        if (syrup.Published == output && syrup.PublishedBaseline == session.WorldBaseline) return;
        syrup.Published = output;
        syrup.PublishedBaseline = session.WorldBaseline;
        var packet = SyrupCourse.View(view, syrup.MapId, session.WorldBaseline, lease.OwnerEpoch, session.Binding.SessionGeneration, _tick);
        packet.Mode = mode;
        if (mode == "village") packet.Slots = [];
        packet.TutorialCompleted = progress.TutorialDone;
        packet.FirstRouteId = progress.FirstRoute;
        packet.VisitStage = progress.VisitStage;
        packet.CanRevisit = canRevisit;
        packet.SelectedRouteId = output.Route;
        packet.ReadyCount = output.Ready;
        packet.MemberCount = output.Members;
        packet.SelfReady = output.SelfReady;
        packet.MemberNames = names;
        packet.BugX = output.BugX;
        packet.BugY = output.BugY;
        packet.BugBlocking = output.BugBlocking;
        packet.BugMotion = output.BugMotion;
        packet.Saving = output.Saving;
        packet.ResultCode = output.Result;
        session.Results.Add((PacketId.SyrupView, 0, packet));
    }
}
