using SirupSaga.Persistence;
using SirupSaga.Protocol;

namespace SirupSaga.GameNode;

internal enum DropEventPhase { Spawn = 1, PickedUp = 2, Expired = 3 }
internal sealed record DropEventIntent(Guid DropId, DropEventPhase Phase, int FromX, int FromY, int X, int Y, ActorHandle Picker);

// D 단계 수신자별 표현 projection이다. 입력은 C에서 고정한 불변 intent와 수신자가 소유한 Known view뿐이다.
// 수신자 baseline에 같은 slot·generation으로 보이는 actor만 남기므로 AOI 밖 효과와
// 재사용 slot의 과거 generation 대상은 보내지 않는다. 상한을 넘은 피해는 대상별 합계로만 보낸다.
internal static class PresentationProjection
{
    public const int MaxEffects = 32, MaxTargets = 15, MaxDamages = 15, MaxSummaryTargets = 128, MaxDropEvents = 128;
    public const int DropRangeX = 600, DropRangeY = 400;

    public static ActorEffectView[] Effects(IReadOnlyList<ActorEffectIntent> intents, IReadOnlyDictionary<ActorHandle, ActorView> known, ActorHandle self, long tick)
    {
        var result = new List<ActorEffectView>();
        var overflow = new Dictionary<ActorHandle, long>();
        void Overflow(ActorHandle target, IEnumerable<int> damages)
        {
            long sum = damages.Sum(d => (long)Math.Max(0, d));
            if (sum > 0) overflow[target] = Math.Min(int.MaxValue, overflow.GetValueOrDefault(target) + sum);
        }
        // 자기 효과를 먼저 둔다. 상한에 걸려도 자기 연출이 다른 사람 효과에 밀리지 않는다.
        foreach (var intent in intents.Where(i => i.Source == self).Concat(intents.Where(i => i.Source != self)))
        {
            if (!known.ContainsKey(intent.Source)) continue;
            var targets = intent.Targets.Where(t => known.ContainsKey(t.Target)).ToArray();
            if (result.Count >= MaxEffects)
            {
                foreach (var target in targets) Overflow(target.Target, target.Damages);
                continue;
            }
            var views = new List<ActorEffectTarget>();
            foreach (var target in targets)
            {
                if (views.Count >= MaxTargets) { Overflow(target.Target, target.Damages); continue; }
                Overflow(target.Target, target.Damages.Skip(MaxDamages));
                views.Add(new ActorEffectTarget
                {
                    Slot = target.Target.Slot, Generation = target.Target.Generation, Miss = target.Miss,
                    Damages = target.Damages.Take(MaxDamages).Select(d => Math.Max(0, d)).ToArray(),
                    CriticalMask = target.CriticalMask & ((1 << MaxDamages) - 1)
                });
            }
            result.Add(new ActorEffectView
            {
                AttackId = intent.AttackId, SourceSlot = intent.Source.Slot, SourceGeneration = intent.Source.Generation,
                Kind = intent.Kind, Stance = intent.Stance, Direction = intent.Direction, SkillId = intent.SkillId, Value = intent.Value,
                Targets = views.ToArray(), ServerTick = intent.Tick
            });
        }
        if (overflow.Count > 0)
            result.Add(new ActorEffectView
            {
                SourceSlot = self.Slot, SourceGeneration = self.Generation, Kind = ActorEffectKinds.DamageSummary, ServerTick = tick,
                Targets = overflow.OrderBy(p => p.Key.Slot).Take(MaxSummaryTargets)
                    .Select(p => new ActorEffectTarget { Slot = p.Key.Slot, Generation = p.Key.Generation, Damages = [(int)p.Value] }).ToArray()
            });
        return result.ToArray();
    }

    public static DropEventView[] Drops(IReadOnlyList<DropEventIntent> events, IReadOnlyDictionary<ActorHandle, ActorView> known, int selfX, int selfY) =>
        events.Where(e => Math.Abs((long)e.X - selfX) <= DropRangeX && Math.Abs((long)e.Y - selfY) <= DropRangeY).Take(MaxDropEvents)
            .Select(e => new DropEventView
            {
                DropId = e.DropId, Phase = (int)e.Phase, FromX = e.FromX, FromY = e.FromY, X = e.X, Y = e.Y,
                PickerSlot = known.ContainsKey(e.Picker) ? e.Picker.Slot : 0, PickerGeneration = known.ContainsKey(e.Picker) ? e.Picker.Generation : 0
            }).ToArray();
}

public sealed partial class FrameRuntime
{
    private sealed class PresentationSession
    {
        public int PresentedLevel, PresentedJob = -1;
        public long EmotionWindowTick = long.MinValue / 2;
        public int EmotionCount;
        public Guid? InfoToken;
        public long NextInfoTick;
        public readonly List<CharacterInfoView> InfoReplies = [];
    }
    // 표정은 서버 20tick(1초) 창에서 2회까지만 방송한다. 초과 입력은 결과 없이 버린다.
    private const int EmotionsPerWindow = 2, EmotionWindowTicks = 20, InfoQueryIntervalTicks = 10, MaxPendingDropEvents = 4096;
    private readonly Dictionary<RuntimeSession, PresentationSession> _presentation = [];
    private readonly List<(MapInstanceKey Map, DropEventIntent Event)> _pendingDropEvents = [];
    // C에서 게시하고 D가 읽기만 하는 프레임 snapshot이다.
    private Dictionary<MapInstanceKey, ActorEffectIntent[]> _effectFrame = [];
    private Dictionary<MapInstanceKey, DropEventIntent[]> _dropEventFrame = [];
    private Dictionary<Guid, (MapInstanceKey Map, ActorHandle Handle)> _characterHandles = [];

    private PresentationSession PresentationState(RuntimeSession session)
    {
        if (!_presentation.TryGetValue(session, out var state)) _presentation.Add(session, state = new());
        return state;
    }
    private void ForgetPresentation(RuntimeSession session) => _presentation.Remove(session);

    // 0 단계 자산 완료 경로에서만 호출한다. 연출 전용이므로 상한을 넘으면 버린다.
    private void RecordDropEvent(MapInstanceKey map, CombatDrop drop, DropEventPhase phase, int? fromX = null, int? fromY = null, ActorHandle? picker = null)
    {
        if (_pendingDropEvents.Count >= MaxPendingDropEvents) return;
        _pendingDropEvents.Add((map, new(drop.DropId, phase, fromX ?? drop.X, fromY ?? drop.Y, drop.X, drop.Y, picker ?? default)));
    }

    private void AcceptEmotion(RuntimeSession session, EmotionUse request)
    {
        if (!CombatFence(session, request.MapId, request.BaselineId, request.SessionGeneration, request.OwnerEpoch) || request.Emotion is < 1 or > 7) return;
        var fighter = session.Fighter!; if (fighter.Dead) return;
        var state = PresentationState(session);
        if (_tick - state.EmotionWindowTick >= EmotionWindowTicks) { state.EmotionWindowTick = _tick; state.EmotionCount = 0; }
        if (++state.EmotionCount > EmotionsPerWindow) return;
        fighter.Effects.Add(new(Guid.Empty, fighter.Handle, ActorEffectKinds.Emotion, 0, 0, 0, request.Emotion, [], _tick));
    }

    private void AcceptCharacterInfo(RuntimeSession session, CharacterInfoQuery request)
    {
        if (!CombatFence(session, request.MapId, request.BaselineId, request.SessionGeneration, request.OwnerEpoch)) return;
        var state = PresentationState(session); var projection = session.Projection!;
        void Reject(string code) { if (state.InfoReplies.Count < 4) state.InfoReplies.Add(new() { QueryId = request.QueryId, Code = code }); }
        if (request.QueryId == Guid.Empty) { Reject("InvalidQuery"); return; }
        if (state.InfoToken is not null) { Reject("InfoBusy"); return; }
        if (_tick < state.NextInfoTick) { Reject("InfoRateLimited"); return; }
        state.NextInfoTick = _tick + InfoQueryIntervalTicks;
        var handle = new ActorHandle(request.TargetSlot, request.TargetGeneration);
        // 조회자가 현재 baseline에서 보고 있는 같은 맵 캐릭터만 허용한다. 다른 노드·맵의 캐릭터는 조회하지 않는다.
        var target = _sessions.Values.FirstOrDefault(s => !s.Closing && s.Lease is not null && s.Fighter is not null &&
            s.Projection is { } p && p.Key == projection.Key && p.Handle == handle);
        if (target is null || !projection.Known.ContainsKey(handle) || _world.FindActor(projection.Key, handle) is not { Kind: 1 } view)
        { Reject("TargetNotFound"); return; }
        var info = new CharacterInfoView
        {
            QueryId = request.QueryId, Accepted = true, Code = "Accepted", TargetSlot = handle.Slot, TargetGeneration = handle.Generation,
            Name = view.Name, Level = target.Fighter!.Stats.Level, Job = target.Fighter.Stats.Job, Equipment = WorldProjection.CopyEquipment(view.Equipment)
        };
        int worldId = projection.Key.WorldId; Guid characterId = target.Binding.CharacterId;
        var context = new IoContext(session.Binding.SessionId, session.Binding.SessionGeneration, session.Lease!.OwnerEpoch, Guid.NewGuid());
        state.InfoToken = context.RequestToken;
        if (!_io.Begin(context, () => _repository.LoadCharacterInfoAsync(worldId, characterId), completion =>
        {
            if (state.InfoToken != completion.Context.RequestToken) return;
            state.InfoToken = null;
            if (!SocialCurrent(session, completion.Context)) return;
            if (completion.Result is CharacterInfoRecord record) { info.Fame = record.Fame; info.GuildName = record.GuildName; }
            else { Reject("InfoUnavailable"); return; }
            if (state.InfoReplies.Count < 4) state.InfoReplies.Add(info);
        })) { state.InfoToken = null; Reject("InfoIoBusy"); }
    }

    // C 단계다. B/A/0에서 actor가 기록한 intent와 드롭 사건을 맵별 불변 배열로 고정한다.
    private void PublishPresentation()
    {
        if (CurrentPhase != LogicPhase.Migrate) throw new InvalidOperationException("Presentation publish requires C");
        var effects = new Dictionary<MapInstanceKey, List<ActorEffectIntent>>();
        var handles = new Dictionary<Guid, (MapInstanceKey, ActorHandle)>();
        foreach (var (fighter, session) in _combatSessions)
        {
            if (session.Projection is { } projection && !session.Closing && session.Lease is not null &&
                fighter.MapKey == projection.Key && fighter.Handle == projection.Handle)
            {
                handles[session.Binding.CharacterId] = (projection.Key, projection.Handle);
                var state = PresentationState(session);
                if (state.PresentedLevel > 0 && fighter.Stats.Level > state.PresentedLevel)
                    fighter.Effects.Add(new(Guid.Empty, fighter.Handle, ActorEffectKinds.LevelUp, 0, 0, 0, fighter.Stats.Level, [], _tick));
                if (state.PresentedJob >= 0 && fighter.Stats.Job != state.PresentedJob)
                    fighter.Effects.Add(new(Guid.Empty, fighter.Handle, ActorEffectKinds.JobChange, 0, 0, 0, fighter.Stats.Job, [], _tick));
                state.PresentedLevel = fighter.Stats.Level; state.PresentedJob = fighter.Stats.Job;
                if (fighter.Effects.Count > 0)
                {
                    if (!effects.TryGetValue(projection.Key, out var list)) effects.Add(projection.Key, list = []);
                    // 기록 이후 handle이 바뀐 효과는 다른 actor의 것이므로 게시하지 않는다.
                    list.AddRange(fighter.Effects.Where(effect => effect.Source == fighter.Handle));
                }
            }
            fighter.Effects.Clear();
        }
        _effectFrame = effects.ToDictionary(p => p.Key, p => p.Value.ToArray());
        _dropEventFrame = _pendingDropEvents.GroupBy(e => e.Map).ToDictionary(g => g.Key, g => g.Select(e => e.Event).ToArray());
        _pendingDropEvents.Clear();
        _characterHandles = handles;
    }

    // D 단계다. 수신자의 Known view는 ProjectWorld가 같은 D에서 갱신했다. 송신 buffer에 enqueue만 한다.
    private void CollectPresentationOutputs(RuntimeSession session)
    {
        if (session.Closing || session.Lease is null || session.Projection is not { } projection || session.Fighter is null) return;
        var key = projection.Key;
        if (_effectFrame.TryGetValue(key, out var intents))
        {
            var views = PresentationProjection.Effects(intents, projection.Known, projection.Handle, _tick);
            if (views.Length > 0)
                session.Results.Add((PacketId.ActorEffectBatch, 0, new ActorEffectBatch
                {
                    WorldId = key.WorldId, ChannelId = key.ChannelId, MapId = key.MapId, InstanceId = key.InstanceId,
                    BaselineId = session.WorldBaseline, OwnerEpoch = session.Lease.OwnerEpoch, ServerTick = _tick, Effects = views
                }));
        }
        if (_dropEventFrame.TryGetValue(key, out var drops) && projection.Known.TryGetValue(projection.Handle, out var self))
        {
            var events = PresentationProjection.Drops(drops, projection.Known, self.X, self.Y);
            if (events.Length > 0)
                session.Results.Add((PacketId.DropEventBatch, 0, new DropEventBatch
                {
                    WorldId = key.WorldId, ChannelId = key.ChannelId, MapId = key.MapId, InstanceId = key.InstanceId,
                    BaselineId = session.WorldBaseline, OwnerEpoch = session.Lease.OwnerEpoch, ServerTick = _tick, Events = events
                }));
        }
        if (_presentation.TryGetValue(session, out var state) && state.InfoReplies.Count > 0)
        {
            foreach (var reply in state.InfoReplies)
            {
                reply.WorldId = key.WorldId; reply.ChannelId = key.ChannelId; reply.MapId = key.MapId; reply.InstanceId = key.InstanceId;
                reply.BaselineId = session.WorldBaseline; reply.OwnerEpoch = session.Lease.OwnerEpoch;
                session.Results.Add((PacketId.CharacterInfoView, 0, reply));
            }
            state.InfoReplies.Clear();
        }
    }

    // Local 채팅 말풍선용 보낸 사람 handle이다. 수신자 baseline에 보이는 같은 맵 actor일 때만 채운다.
    private ActorHandle LocalChatSender(SessionProjection recipient, Guid senderCharacterId) =>
        _characterHandles.TryGetValue(senderCharacterId, out var sender) && sender.Map == recipient.Key && recipient.Known.ContainsKey(sender.Handle)
            ? sender.Handle : default;
}
