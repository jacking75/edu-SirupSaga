using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;
using SirupSaga.Transport;

// CL03 표현용 계약의 실제 결함 시나리오다.
// 1) 재사용 slot의 과거 generation 대상·출처 효과가 새 actor에 붙지 않는다.
// 2) 헛스윙 연타는 무기별 간격 검사로 TooFast 거절되고 효과를 방송하지 않는다.
// 3) AOI 밖 수신자는 효과를 받지 않고, Local 채팅 출처 handle도 보이는 수신자에게만 채운다.
// 4) 수신자별 batch는 64KiB·배열128·객체1024 상한 안에서 인코딩되고 넘친 피해는 합계로 보존된다.
internal static class PresentationChecks
{
    private sealed class Player(CharacterView character, ConsumedTicket admission)
    {
        public readonly CharacterView Character = character;
        public readonly ConsumedTicket Admission = admission;
        public readonly Guid Session = Guid.NewGuid();
        public uint Sequence = 1;
        public long Epoch, Baseline, AttackSequence;
        public ActorHandle Self;
    }
    private static void Ensure(bool value, string code) { if (!value) throw new InvalidOperationException("presentation " + code); }

    public static async Task RunAsync()
    {
        ProjectionBounds();
        await RuntimeAsync();
    }

    private static void ProjectionBounds()
    {
        static ActorView View(int slot, int generation, int x = 0) => new() { Slot = slot, Generation = generation, Kind = 3, X = x, Y = 300, Revision = 1 };
        var self = new ActorHandle(1, 1);
        // 수신자는 slot5의 새 generation2를 이미 설치했다. 기록 시점의 generation1 대상·출처는 버려야 한다.
        var known = new Dictionary<ActorHandle, ActorView> { [self] = View(1, 1), [new(2, 1)] = View(2, 1), [new(5, 2)] = View(5, 2) };
        var stale = new ActorEffectIntent(Guid.NewGuid(), new(2, 1), ActorEffectKinds.BasicAttack, 0, 1, 0, 0, [new(new(5, 1), [9], 0, false)], 1);
        var views = PresentationProjection.Effects([stale], known, self, 1);
        Ensure(views.Length == 1 && views[0].Targets.Length == 0, "past_generation_target_applied_to_reused_slot");
        Ensure(PresentationProjection.Effects([stale with { Source = new(5, 1), Targets = [] }], known, self, 1).Length == 0, "past_generation_source_applied");
        Ensure(PresentationProjection.Effects([stale with { Source = new(9, 1) }], known, self, 1).Length == 0, "effect_outside_aoi_delivered");
        var gone = new DropEventIntent(Guid.NewGuid(), DropEventPhase.PickedUp, 0, 300, 10, 300, new(5, 1));
        Ensure(PresentationProjection.Drops([gone], known, 0, 300) is [{ PickerSlot: 0, PickerGeneration: 0 }], "past_generation_picker_bound");

        // 많은 출처·대상·타격 줄이 한 프레임에 몰려도 한 packet 상한 안에 들어가야 한다. 대상 풀을 100으로 두어 합계 보존을 검사한다.
        var crowd = new Dictionary<ActorHandle, ActorView> { [self] = View(1, 1) };
        for (int slot = 2; slot <= 300; ++slot) crowd[new(slot, 1)] = View(slot, 1, slot);
        var intents = new List<ActorEffectIntent>(); long expected = 0;
        for (int i = 0; i < 200; ++i)
        {
            var hits = Enumerable.Range(0, 20).Select(t => new ActorEffectHit(new(200 + (i * 7 + t) % 100, 1), Enumerable.Range(0, 40).Select(d => 1 + (i + t + d) % 9).ToArray(), -1, false)).ToArray();
            expected += hits.Sum(h => h.Damages.Sum(d => (long)d));
            intents.Add(new(Guid.NewGuid(), new(2 + i % 150, 1), ActorEffectKinds.Skill, 1, -1, 4111005, 30, hits, 7));
        }
        var batch = PresentationProjection.Effects(intents, crowd, self, 7);
        Ensure(batch.Length <= PresentationProjection.MaxEffects + 1 && batch.Count(e => e.Kind == ActorEffectKinds.DamageSummary) == 1, "effect_count_cap");
        Ensure(batch.All(e => e.Kind == ActorEffectKinds.DamageSummary || e.Targets.Length <= PresentationProjection.MaxTargets && e.Targets.All(t => t.Damages.Length <= PresentationProjection.MaxDamages)), "target_or_line_cap");
        Ensure(batch.Sum(e => e.Targets.Sum(t => t.Damages.Sum(d => (long)d))) == expected, "overflow_damage_not_preserved");
        byte[] encoded = PacketCodec.Encode(PacketId.ActorEffectBatch, 1, 0, new ActorEffectBatch { WorldId = 1, ChannelId = 1, MapId = 100000000, BaselineId = 1, OwnerEpoch = 1, ServerTick = 7, Effects = batch });
        Ensure(encoded.Length <= ProtocolContract.MaxPacketSize, "effect_packet_size");
        var drops = Enumerable.Range(0, 500).Select(i => new DropEventIntent(Guid.NewGuid(), DropEventPhase.Spawn, int.MinValue, int.MaxValue, i % 2 == 0 ? i : 5000, 300, default)).ToArray();
        var dropViews = PresentationProjection.Drops(drops, crowd, 0, 300);
        Ensure(dropViews.Length == PresentationProjection.MaxDropEvents && dropViews.All(d => d.X <= PresentationProjection.DropRangeX), "drop_event_cap_or_range");
        Ensure(PacketCodec.Encode(PacketId.DropEventBatch, 1, 0, new DropEventBatch { WorldId = 1, ChannelId = 1, MapId = 100000000, BaselineId = 1, OwnerEpoch = 1, Events = dropViews }).Length <= ProtocolContract.MaxPacketSize, "drop_packet_size");
        Console.WriteLine($"Runtime presentation projection PASS: 과거 generation 대상·출처·picker 제거, AOI 밖 출처 제거, 200효과×20대상×40줄을 {batch.Length}효과·{encoded.Length}byte로 제한하고 넘친 피해 합계 보존, 드롭 사건 128개 상한이다.");
    }

    private static async Task RuntimeAsync()
    {
        Directory.CreateDirectory("artifacts/runtime-checks");
        var sessions = PersistenceSetup.Create(new DbOptions { ConnectionString = "Data Source=" + Path.GetFullPath("artifacts/runtime-checks/presentation-" + Guid.NewGuid().ToString("N") + ".sqlite") });
        var content = ContentCatalog.Load(Path.GetFullPath("content"));
        var repository = new GameRepository(sessions, ItemRules.Load(Path.GetFullPath("content/rules/items.json")), content.Abilities); await repository.MigrateAsync();
        async Task<Player> Create(string prefix)
        {
            string suffix = Guid.NewGuid().ToString("N")[..12], password = Guid.NewGuid().ToString("N");
            var account = await repository.RegisterAsync(prefix + suffix, password, true); _ = await repository.LoginAsync(account.Username, password);
            var character = await repository.CreateCharacterAsync(account.AccountId, prefix + suffix, 1, new Appearance());
            var ticket = await repository.IssueTicketAsync(account.AccountId, 1, character.CharacterId, 1);
            return new(character, await repository.ConsumeTicketAsync(ticket.Ticket, 1));
        }
        var a = await Create("pa"); var b = await Create("pb"); var c = await Create("pc");
        using var runtime = new FrameRuntime(content, new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["Frame:Mode"] = "Graph" }).Build(), NullLogger<FrameRuntime>.Instance, repository);
        using var stop = new CancellationTokenSource(); var peer = new NodePeer { Stop = stop }; Guid gateway = Guid.NewGuid();
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(45));
        await using var outbound = peer.Outbound.ReadAllAsync(timeout.Token).GetAsyncEnumerator();
        var pending = new List<(Guid Session, object Body)>(); var observed = new List<(Guid Session, object Body)>();
        void Input<T>(Player player, PacketId id, T body) =>
            Ensure(runtime.TryEnqueue(new(peer, new NodeEnvelope { SessionId = player.Session, GatewayId = gateway, SessionGeneration = 9,
                CharacterId = Guid.Parse(player.Admission.CharacterId), AdmissionId = Guid.Parse(player.Admission.AdmissionId), WorldId = 1, ChannelId = 1,
                Packet = PacketCodec.Encode(id, player.Sequence++, 0, body) })), "input_full");
        async Task<T> Wait<T>(Player player, Func<T, bool>? predicate = null) where T : class
        {
            while (true)
            {
                int i = pending.FindIndex(p => p.Session == player.Session && p.Body is T typed && (predicate?.Invoke(typed) ?? true));
                if (i >= 0) { var result = (T)pending[i].Body; pending.RemoveAt(i); return result; }
                Ensure(await outbound.MoveNextAsync(), "outbound_ended"); var envelope = outbound.Current;
                Ensure(envelope.Packet.Length > 0, "socket_closed"); var body = PacketCodec.Decode(envelope.Packet).Body;
                observed.Add((envelope.SessionId, body)); pending.Add((envelope.SessionId, body));
            }
        }
        // 같은 세션의 다음 tick MoveAck 이후에는 앞 tick의 송신이 모두 도착했다. 그때까지 관찰한 packet만으로 부재를 판정한다.
        async Task<IEnumerable<T>> SeenUntil<T>(Player player, long afterTick)
        {
            _ = await Wait<MoveAck>(player, ack => ack.ServerTick > afterTick);
            return observed.Where(p => p.Session == player.Session).Select(p => p.Body).OfType<T>();
        }
        IEnumerable<ActorEffectView> Effects(IEnumerable<ActorEffectBatch> batches) => batches.SelectMany(batch => batch.Effects);
        async Task Join(Player player)
        {
            Input(player, PacketId.Hello, new Hello { ProtocolHash = ProtocolContract.Hash, ContentHash = content.Preview().ContentHash }); _ = await Wait<HelloResult>(player);
            Input(player, PacketId.Authenticate, new Authenticate()); var auth = await Wait<AuthResult>(player); Ensure(auth.Accepted, "auth_rejected"); player.Epoch = auth.OwnerEpoch;
            var enter = await Wait<MapEnter>(player); player.Self = new(enter.SelfSlot, enter.SelfGeneration);
            player.Baseline = (await Wait<CombatFull>(player)).BaselineId;
        }
        async Task Position(Player player, int x)
        {
            Ensure(runtime.TryEnqueueWorldPosition(new(player.Session, 9, player.Epoch, 100000000, x, 300)), "position_full");
            _ = await Wait<MoveAck>(player, ack => ack.State.X == x * 256 && ack.State.Y == 300 * 256);
        }
        AttackUse Swing(Player player) => new() { AttackId = Guid.NewGuid(), AttackSequence = ++player.AttackSequence, TargetSlot = 0, TargetGeneration = 0,
            Direction = 1, Kind = 0, MapId = 100000000, BaselineId = player.Baseline, SessionGeneration = 9, OwnerEpoch = player.Epoch };
        try
        {
            await runtime.StartAsync(CancellationToken.None);
            await Join(a); await Join(b); await Join(c);
            // a와 b는 100px, c는 a에서 700px 떨어져 a가 c의 AOI(600px) 밖이다.
            await Position(a, 250); await Position(b, 350); await Position(c, -450);

            var first = Swing(a); Input(a, PacketId.AttackUse, first);
            var accepted = await Wait<AttackResult>(a, r => r.AttackId == first.AttackId);
            Ensure(accepted.Accepted && accepted.Code == "Swing" && accepted.TargetSlot == 0 && !accepted.Killed && accepted.Damage == 0, "empty_swing_not_accepted");
            var seen = await Wait<ActorEffectBatch>(b, batch => batch.Effects.Any(e => e.AttackId == first.AttackId));
            var effect = seen.Effects.Single(e => e.AttackId == first.AttackId);
            Ensure(effect.SourceSlot == a.Self.Slot && effect.SourceGeneration == a.Self.Generation && effect.Kind == 1 && effect.Targets.Length == 0 && seen.BaselineId == b.Baseline, "swing_effect_identity");
            Ensure((await SeenUntil<ActorDelta>(b, accepted.ServerTick)).Concat((await SeenUntil<ActorDeltaBatch>(b, accepted.ServerTick)).SelectMany(x => x.Deltas))
                .Any(d => d.Slot == a.Self.Slot && d.Facing == 1), "attack_direction_not_projected_as_facing");
            Ensure(!Effects(await SeenUntil<ActorEffectBatch>(c, accepted.ServerTick)).Any(e => e.SourceSlot == a.Self.Slot), "effect_leaked_outside_aoi");

            var rapid = Swing(a); Input(a, PacketId.AttackUse, rapid);
            var tooFast = await Wait<AttackResult>(a, r => r.AttackId == rapid.AttackId);
            Ensure(!tooFast.Accepted && tooFast.Code == "TooFast", "rapid_empty_swing_accepted");
            Ensure(!Effects(await SeenUntil<ActorEffectBatch>(b, tooFast.ServerTick)).Any(e => e.AttackId == rapid.AttackId), "rejected_swing_broadcast");
            // 가장 긴 무기 간격(750ms=15tick)이 지나면 다시 수락해야 한다. 간격이 아니라 영구 차단이면 실패한다.
            _ = await Wait<MoveAck>(a, ack => ack.ServerTick >= accepted.ServerTick + 16);
            var later = Swing(a); Input(a, PacketId.AttackUse, later);
            var again = await Wait<AttackResult>(a, r => r.AttackId == later.AttackId);
            Ensure(again.Accepted && again.Code == "Swing", "swing_blocked_after_interval");

            foreach (int emotion in new[] { 1, 2, 3 })
                Input(a, PacketId.EmotionUse, new EmotionUse { Emotion = emotion, MapId = 100000000, BaselineId = a.Baseline, SessionGeneration = 9, OwnerEpoch = a.Epoch });
            var emotions = Effects(await SeenUntil<ActorEffectBatch>(b, again.ServerTick + 10)).Where(e => e.Kind == 5 && e.SourceSlot == a.Self.Slot).Select(e => e.Value).ToArray();
            Ensure(emotions.SequenceEqual([1, 2]), "emotion_rate_limit");

            Guid queryId = Guid.NewGuid();
            Input(b, PacketId.CharacterInfoQuery, new CharacterInfoQuery { QueryId = queryId, TargetSlot = a.Self.Slot, TargetGeneration = a.Self.Generation,
                MapId = 100000000, BaselineId = b.Baseline, SessionGeneration = 9, OwnerEpoch = b.Epoch });
            var info = await Wait<CharacterInfoView>(b, v => v.QueryId == queryId);
            Ensure(info.Accepted && info.Name == a.Character.Name && info.Level == 1 && info.Fame == 0 && info.GuildName == "" && info.TargetSlot == a.Self.Slot, "character_info");

            var social = await Wait<SocialFull>(a); _ = await Wait<SocialFull>(b); _ = await Wait<SocialFull>(c);
            Guid chatId = Guid.NewGuid();
            Input(a, PacketId.SocialUse, new SocialUse { MapId = 100000000, BaselineId = a.Baseline, SessionGeneration = 9, OwnerEpoch = a.Epoch,
                Intent = new() { OperationId = chatId, Action = 10, ChatChannel = 0, Text = "말풍선 확인", ExpectedRevision = social.Revision } });
            Ensure((await Wait<SocialResult>(a, r => r.OperationId == chatId)).Accepted, "local_chat_rejected");
            var nearChat = await Wait<SocialChat>(b, m => m.MessageId == chatId);
            var farChat = await Wait<SocialChat>(c, m => m.MessageId == chatId);
            Ensure(nearChat.SenderSlot == a.Self.Slot && nearChat.SenderGeneration == a.Self.Generation, "local_chat_sender_missing");
            Ensure(farChat.SenderSlot == 0 && farChat.SenderGeneration == 0, "local_chat_sender_bound_outside_aoi");
            Ensure(runtime.Status.FatalError is null, "frame_fatal");
            Console.WriteLine("Runtime presentation PASS: 헛스윙 Swing 수락·AOI 수신자만 효과·공격 방향 Facing, 연타 TooFast 거절·무방송·간격 후 재수락, 표정 초당 2회 제한, 캐릭터 정보 SQL 조회, Local 채팅 출처 handle의 AOI 바인딩이다.");
        }
        finally { await runtime.StopAsync(CancellationToken.None); }
    }
}
