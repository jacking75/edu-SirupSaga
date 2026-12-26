using System.Collections.Concurrent;
using System.Diagnostics;
using Mmo.Core;
using SirupSaga.Content;
using SirupSaga.Protocol;
using SirupSaga.Transport;
using SirupSaga.Persistence;

namespace SirupSaga.GameNode;

public enum LogicPhase { Idle, Admin, NonSpatial, Spatial, Migrate, Deliver }
public sealed record NodeCommand(NodePeer Peer, NodeEnvelope Envelope);
public sealed record RuntimeStatus(long Tick, int Sessions, string Mode, long Frames, long Overruns, double LastFrameMs, string? FatalError, long SourceHeartbeatDeferrals = 0,int MapInstances=0,int SpatialSections=32);
internal sealed class RuntimeSession : SharedResource
{
    public required NodePeer Peer { get; init; }
    public required NodeEnvelope Binding { get; init; }
    public uint LastSequence;
    public uint OutSequence;
    public int Section;
    public long SpatialTicks;
    public CharacterLeaseView? Lease;
    public CharacterState? Character;
    public AssetCharacterSnapshot? InitialAssets;
    public Guid? PendingIo;
    public bool Closing;
    public bool TransferFrozen;
    public bool LeaveRequested;
    public ulong LeaveRequestId;
    public long NextHeartbeat;
    public long LeaseDeadline;
    public bool LeaseFailed;
    public long NextSaveRetry;
    public Guid? CloseSaveId;
    public CharacterState? CloseSnapshot;
    public SessionProjection? Projection;
    public long WorldBaseline;
    public long NextBaselineRequest;
    public MovementSystem? Movement;
    public SyrupSession Syrup = new();
    public CombatFighter? Fighter;
    public Guid? AssetOperation;
    public Guid CombatOperationId;
    public string CombatReason = "full";
    public CombatStats? CombatKnownStats;
    public long CombatKnownBaseline,CombatKnownStatsRevision,CombatKnownMesos,CombatKnownInventory,CombatKnownSkills,CombatKnownEffects,NextCombatFullTick;
    public CombatDrop[] CombatKnownDrops = [];
    public List<object> CombatReplies { get; } = [];
    public List<InventoryResult> InventoryReplies { get; } = [];
    public InventorySnapshot? InventoryKnown;
    public long InventoryKnownBaseline;
    public bool InventoryNeedsFull = true;
    public Guid InventoryOperationId;
    public long NextInventoryRequest;
    public long NextInventoryExpiry;
    public List<PortalMovementResult> PortalRejections { get; } = [];
    public List<(PacketId Id, ulong RequestId, object Body)> Results { get; } = [];
}

// One driver owns membership; dynamic A resources and the original spatial DAG
// own calculations. Socket writers only receive immutable envelopes from D.
public sealed partial class FrameRuntime : BackgroundService
{
    public static volatile LogicPhase CurrentPhase;
    private readonly MpscInbox<NodeCommand> _input = new(8192);
    private readonly ConcurrentQueue<Guid> _closed = new();
    private readonly ConcurrentDictionary<Guid, (int Count, int Bytes)> _reservations = new();
    private readonly Dictionary<Guid, RuntimeSession> _sessions = [];
    private readonly List<List<RuntimeSession>> _sections = Enumerable.Range(0, 32).Select(_ => new List<RuntimeSession>()).ToList();
    private readonly List<(RuntimeSession Session, Ping Ping, ulong Request)> _pings = [];
    private readonly PhaseLatch _latch = new();
    private StaticGraph _spatial;
    private readonly ContentCatalog _content;
    private readonly GameRepository _repository;
    private readonly IoCompletionBridge _io = new();
    private readonly string _nodeId = Guid.NewGuid().ToString("D");
    private readonly NodeMembership? _nodeMembership;
    private readonly ILogger<FrameRuntime> _log;
    private readonly bool _single;
    private RuntimeStatus _status;
    private long _tick;
    private long _sourceHeartbeatDeferrals;
    public RuntimeStatus Status => Volatile.Read(ref _status);
    public FrameRuntime(ContentCatalog content, IConfiguration configuration, ILogger<FrameRuntime> log, GameRepository repository,NodeMembership? membership=null)
    {
        _content = content; _log = log;
        _repository = repository;
        _nodeMembership=membership;
        _coordinatorBase=configuration["Coordinator:BaseUrl"]??"http://127.0.0.1:25048";
        _coordinatorClient=new(_coordinatorBase,configuration.GetSection("Coordinator:Replicas").Get<string[]>());
        if(membership?.Enabled==true)_nodeId=membership.Identity.OwnerId;
        _world = new WorldProjection(content);
        _chunkActors = configuration.GetValue("Projection:ChunkActors", 16);
        _bossTimeoutMilliseconds=configuration.GetValue("Events:BossTimeoutMilliseconds",3_600_000L);
        _boatCycleMilliseconds=configuration.GetValue("Events:BoatCycleMilliseconds",BoatScheduleRules.CycleMilliseconds);
        _=BoatScheduleRules.At(0,_boatCycleMilliseconds);
        if(_boatCycleMilliseconds!=BoatScheduleRules.CycleMilliseconds &&
            configuration["DOTNET_ENVIRONMENT"]!="Development" && configuration["ASPNETCORE_ENVIRONMENT"]!="Development")
            throw new InvalidOperationException("배 시간표 변경은 Development 검증에서만 허용한다.");
        if(_bossTimeoutMilliseconds is <500 or >3_600_000 || _bossTimeoutMilliseconds!=3_600_000 &&
            configuration["DOTNET_ENVIRONMENT"]!="Development" && configuration["ASPNETCORE_ENVIRONMENT"]!="Development")
            throw new InvalidOperationException("보스 시간 제한 변경은 Development 검증에서만 허용한다.");
        if (_chunkActors is < 1 or > 16) throw new InvalidOperationException("Projection:ChunkActors must be 1..16");
        _single = configuration["Frame:Mode"] == "Single";
        _profile = configuration.GetValue("Frame:Profile",false);
        _verificationSeed=configuration.GetValue<ulong?>("Frame:VerificationSeed");
        if(_verificationSeed is not null && configuration["DOTNET_ENVIRONMENT"]!="Development" && configuration["ASPNETCORE_ENVIRONMENT"]!="Development")
            throw new InvalidOperationException("고정 RNG seed는 Development 검증에서만 허용한다.");
        _status = new(0, 0, _single ? "Single" : "Graph", 0, 0, 0, null);
        var grid = new WavefrontGrid(8, 4);
        _spatial = new StaticGraph(grid.Count, grid.PredecessorsOf, ProfileSpatial);
    }
    // 네트워크 수신 task에서 부른다. 게임 객체는 만지지 않고 입력 대기열에 넣기만 한다.
    // false(세션당 256개·256 KiB 또는 전체 8192개 초과)면 호출자 NodeListener가 그 접속만 끊는다.
    // 빈 packet(접속 종료 알림)은 세션 한도를 적용하지 않는다. 버리면 끝난 세션이 노드에 남는다.
    public bool TryEnqueue(NodeCommand value)
    {
        // Reserve per-session packet and byte capacity before adding to the
        // multi-producer inbox.
        var key = value.Envelope.SessionId;
        int length = value.Envelope.Packet.Length;
        while (true)
        {
            var old = _reservations.GetOrAdd(key, (0, 0));
            var next = (old.Count + 1, old.Bytes + length);
            if (length > 0 && (next.Item1 > 256 || next.Item2 > 256 * 1024)) return false;
            if (_reservations.TryUpdate(key, next, old)) break;
        }
        if (_input.TryEnqueue(value)) return true;
        Release(value);
        return false;
    }
    // 주기 조회를 세션마다 다른 위상에 둔다. now + period로 정하면 한 번 밀려 같은 틱에 시작한 조회들이 계속 함께 돌아
    // SQLite의 단일 writer 앞에 몰린다. 반환값은 now + period/2 이상 now + period*3/2 미만이다.
    private static long NextPollAt(Guid sessionId, long now, long period)
    {
        long phase = (uint)sessionId.GetHashCode() % period;
        return (now + period / 2 - phase + period - 1) / period * period + phase;
    }
    private void Release(NodeCommand value) => _reservations.AddOrUpdate(value.Envelope.SessionId,
        (0, 0), (_, old) => (old.Count - 1, old.Bytes - value.Envelope.Packet.Length));
    public void PeerClosed(Guid peerId) => _closed.Enqueue(peerId);
    // 틱 루프는 전용 thread 하나에서 돈다. 0·C는 이 thread만 상태를 쓰고, A·B·D는 여기서 worker에 나눠 준 뒤
    // 모두 끝나기를 기다리고 다음 페이즈로 넘어간다.
    protected override Task ExecuteAsync(CancellationToken stoppingToken)
    {
        return Task.Factory.StartNew(() => Loop(stoppingToken), stoppingToken, TaskCreationOptions.LongRunning, TaskScheduler.Default);
    }
    private void Loop(CancellationToken token)
    {
        try
        {
            // 다음 틱 시각을 누적해서 정한다. 대기가 늦게 깨어나도(Windows 기본 해상도 약 15.6ms) 평균 주기는 50ms다.
            long period = Stopwatch.Frequency / 20, due = Stopwatch.GetTimestamp();
            while (!token.IsCancellationRequested)
            {
                long start = Stopwatch.GetTimestamp();
                long allocated = _profile ? GC.GetTotalAllocatedBytes(false) : 0;
                int[] gc = _profile ? [GC.CollectionCount(0), GC.CollectionCount(1), GC.CollectionCount(2)] : [];
                ++_tick;
                // 0: 외부에서 온 것(DB 완료, 입력, 연결 종료)을 상태에 반영하는 유일한 지점이다.
                CurrentPhase = LogicPhase.Admin;
                Admin();
                long admin = Stopwatch.GetTimestamp();
                // A: 공간에 속하지 않는 작업. 같은 세션을 쓰는 작업끼리만 순서가 생긴다.
                CurrentPhase = LogicPhase.NonSpatial;
                _latch.Reset();
                RunMapAbilities();
                foreach (var work in _pings)
                    ExclusiveTask.Run(_ => ProcessPing(work.Session, work.Ping, work.Request), null, _latch, work.Session);
                _latch.CloseAndWait();
                _latch.ThrowIfFaulted();
                long nonSpatial = Stopwatch.GetTimestamp();
                StartSpatialProfile();
                // B: section 의존 그래프. Frame:Mode=Single은 이 단계만 순차로 바꾼다.
                CurrentPhase = LogicPhase.Spatial;
                if (_single) _spatial.RunFrameSingleThreaded(); else _spatial.RunFrame();
                long spatial = Stopwatch.GetTimestamp();
                // C: B가 끝난 뒤 section을 넘는 변화(이동, 섹션 소속, 조회용 view)를 한 thread가 게시한다.
                CurrentPhase = LogicPhase.Migrate;
                PublishNpcWarps();
                PublishMovement();
                PublishCombat();
                PublishBossPhases();
                PublishAbilities();
                PublishNpcAppearance();
                PublishPresentation();
                _world.PublishViewSnapshot();
                long migrate = Stopwatch.GetTimestamp();
                // D: 게시된 view는 읽기만 하고, 세션별 출력은 각자 만든다.
                CurrentPhase = LogicPhase.Deliver;
                Parallel.ForEach(_sessions.Values, Deliver);
                long deliver = Stopwatch.GetTimestamp();
                MeasureFrame(start, admin, nonSpatial, spatial, migrate, deliver, allocated, gc);
                CurrentPhase = LogicPhase.Idle;
                double elapsed = Stopwatch.GetElapsedTime(start).TotalMilliseconds;
                var old = Status;
                Volatile.Write(ref _status, new(_tick, _sessions.Count, old.Mode, old.Frames + 1,
                    old.Overruns + (elapsed > 50 ? 1 : 0), elapsed, null, _sourceHeartbeatDeferrals, _world.MapCount, _world.SectionCount));
                // 한 주기 넘게 밀리면 놓친 틱을 버린다. 몰아서 실행하지 않는다.
                due += period;
                long now = Stopwatch.GetTimestamp();
                if (now - due > period) due = now;
                else if (due > now) token.WaitHandle.WaitOne(Stopwatch.GetElapsedTime(now, due));
            }
        }
        catch (Exception ex)
        {
            _log.LogCritical(ex, "Frame runtime stopped");
            Volatile.Write(ref _status, Status with { FatalError = ex.GetType().Name });
            foreach (var session in _sessions.Values) session.Peer.Abort();
            throw;
        }
        finally
        {
            // 종료: 새 입력은 받지 않고, 진행 중인 저장의 완료를 최대 8초 동안 적용한 뒤 세션을 정리한다.
            CurrentPhase = LogicPhase.Admin;
            foreach (var session in _sessions.Values) { session.Closing = true; session.LeaveRequested = false; }
            long deadline = Environment.TickCount64 + 8000;
            while (_sessions.Count > 0 && Environment.TickCount64 < deadline)
            {
                _io.ApplyReady();
                AdminInventory();
                AdminAbility();
                AdminCombat();
                AdminNpc();
                CurrentPhase = LogicPhase.Migrate;
                PublishNpcWarps();
                CurrentPhase = LogicPhase.Admin;
                MaintainSessions();
                Thread.Sleep(10);
            }
            if (_sessions.Count > 0) _log.LogWarning("Final save remains unresolved for {Count} sessions", _sessions.Count);
            CurrentPhase = LogicPhase.Idle;
        }
    }
    private void Admin()
    {
        // 지난 틱까지 끝난 DB 작업의 결과를 먼저 적용한다. 이 뒤의 입력은 갱신된 상태를 본다.
        _io.ApplyReady();
        ApplyDrain();
        ApplyInstanceRetirements();
        // 분산 구성에서는 맵 점유(lease)를 잃은 세션이 더 쓰지 못하게 먼저 닫는다.
        if (_nodeMembership?.Enabled == true)
            foreach (var active in _sessions.Values.Where(s => s.Lease is not null && s.Fighter is not null))
                if (_nodeMembership.Lease(Location(active.Fighter!.MapKey)) is null)
                {
                    active.LeaseFailed = true;
                    active.Closing = true;
                    CloseSocketSession(active);
                }
        _pings.Clear();
        while (_closed.TryDequeue(out Guid closed))
            foreach (var pair in _sessions.Where(p => p.Value.Peer.Id == closed).ToArray()) Remove(pair.Key);
        // Frame cutoff: arrivals after this snapshot belong to the next frame.
        int count = Math.Min(_input.ApproxCount, 8192);
        for (int i = 0; i < count && _input.TryDequeue(out var command); ++i)
        {
            Release(command);
            var envelope = command.Envelope;
            if (envelope.Packet.Length == 0)
            {
                if (_sessions.TryGetValue(envelope.SessionId, out var existing) &&
                    existing.Peer.Id == command.Peer.Id && existing.Binding.GatewayId == envelope.GatewayId &&
                    existing.Binding.SessionGeneration == envelope.SessionGeneration) Remove(envelope.SessionId);
                continue;
            }
            if (command.Peer.Stop.IsCancellationRequested)
            {
                if (_reservations.TryGetValue(envelope.SessionId, out var reservation) && reservation.Count == 0)
                    _reservations.TryRemove(new KeyValuePair<Guid, (int Count, int Bytes)>(envelope.SessionId, reservation));
                continue;
            }
            try
            {
                var packet = PacketCodec.Decode(envelope.Packet);
                if (AttackTrace.Enabled && packet.Body is AttackUse traced)
                    AttackTrace.Write("N2.inbox-dequeued", envelope.SessionGeneration, traced.AttackId, _tick);
                if (!_sessions.TryGetValue(envelope.SessionId, out var session))
                {
                    if (packet.Body is not Hello hello) throw new ProtocolViolationException("Hello required");
                    if (hello.ProtocolHash != ProtocolContract.Hash || hello.ContentHash != _content.Preview().ContentHash)
                    {
                        SendError(command, packet.Header.RequestId, "VersionMismatch"); continue;
                    }
                    session = new RuntimeSession { Peer = command.Peer, Binding = envelope,
                        Section = (int)((uint)envelope.SessionId.GetHashCode() % 32), LastSequence = packet.Header.Sequence };
                    _sessions.Add(envelope.SessionId, session); _sections[session.Section].Add(session);
                    // 전역 registry의 첫 쓰기는 0에서 끝낸다. 병렬 D는 세션 소유 값만 갱신한다.
                    _=AbilityState(session);
                    session.Results.Add((PacketId.HelloResult, packet.Header.RequestId, new HelloResult
                    {
                        Accepted = true, ProtocolHash = ProtocolContract.Hash, ContentHash = _content.Preview().ContentHash,
                        Message = hello.Label, OperationId = hello.OperationId, Samples = hello.Samples,
                        SessionGeneration = envelope.SessionGeneration, ServerTick = _tick
                    }));
                }
                else
                {
                    if (session.Peer.Id != command.Peer.Id || session.Binding.GatewayId != envelope.GatewayId ||
                        session.Binding.SessionGeneration != envelope.SessionGeneration) continue;
                    if (packet.Header.Sequence <= session.LastSequence) throw new ProtocolViolationException("Stale sequence");
                    session.LastSequence = packet.Header.Sequence;
                    // 인계 중에는 인계·종료·Ping 외의 조작을 버린다.
                    if (HasTransferPending(session) && packet.Body is not (TransferUse or TransferAttach or LeaveWorld or Ping)) continue;
                    if (session.Closing) continue;
                    // Active leave must survive an in-flight heartbeat. Its
                    // completion is fenced and final save starts on the next 0.
                    if (packet.Body is LeaveWorld && session.Lease is not null)
                    {
                        session.LeaveRequested = true; session.LeaveRequestId = packet.Header.RequestId;
                        session.Closing = true; continue;
                    }
                    if (session.PendingIo is not null && session.Lease is null && packet.Body is not Ping) continue;
                    if (packet.Body is Ping ping) _pings.Add((session, ping, packet.Header.RequestId));
                    else if (packet.Body is Authenticate) AuthenticateSession(session, envelope, packet.Header.RequestId);
                    else if (packet.Body is MoveInput move && session.Movement is not null && session.Lease is not null)
                        AcceptMovement(session, move);
                    else if (packet.Body is SyrupUse syrup && session.Movement is not null && session.Lease is not null)
                        AcceptSyrup(session, syrup);
                    else if (packet.Body is SyrupEpisodeUse syrupEpisode && session.Movement is not null && session.Lease is not null)
                        AcceptSyrupEpisode(session, syrupEpisode);
                    else if (packet.Body is PortalUse portal && session.Movement is not null && session.Lease is not null)
                        AcceptPortal(session, portal);
                    else if (packet.Body is AttackUse attack && session.Fighter is not null) AcceptAttack(session, attack);
                    else if (packet.Body is EmotionUse emotion && session.Fighter is not null) AcceptEmotion(session, emotion);
                    else if (packet.Body is CharacterInfoQuery infoQuery && session.Fighter is not null) AcceptCharacterInfo(session, infoQuery);
                    else if (packet.Body is DropPickup pickup && session.Fighter is not null) AcceptPickup(session, pickup);
                    else if (packet.Body is PickupQuery pickupQuery && session.Fighter is not null) AcceptPickupQuery(session, pickupQuery);
                    else if (packet.Body is ReviveUse revive && session.Fighter is not null) AcceptRevive(session, revive);
                    else if (packet.Body is InventoryUse inventory && session.Fighter is not null) AcceptInventory(session, inventory);
                    else if (packet.Body is InventoryQuery query && session.Fighter is not null) AcceptInventoryQuery(session, query);
                    else if (packet.Body is InventoryRequest inventoryRequest && session.Fighter is not null) AcceptInventoryRequest(session, inventoryRequest);
                    else if (packet.Body is NpcOpen npcOpen && session.Fighter is not null) AcceptNpcOpen(session, npcOpen);
                    else if (packet.Body is NpcUse npcUse && session.Fighter is not null) AcceptNpcUse(session, npcUse);
                    else if (packet.Body is NpcQuery npcQuery && session.Fighter is not null) AcceptNpcQuery(session, npcQuery);
                    else if (packet.Body is NpcRequest npcRequest && session.Fighter is not null) AcceptNpcRequest(session, npcRequest);
                    else if (packet.Body is AbilityUse abilityUse && session.Fighter is not null)
                        AcceptAbility(session, abilityUse.Intent, abilityUse.MapId, abilityUse.BaselineId, abilityUse.SessionGeneration, abilityUse.OwnerEpoch, false);
                    else if (packet.Body is AbilityQuery abilityQuery && session.Fighter is not null)
                        AcceptAbility(session, abilityQuery.Intent, abilityQuery.MapId, abilityQuery.BaselineId, abilityQuery.SessionGeneration, abilityQuery.OwnerEpoch, true);
                    else if (packet.Body is AbilityRequest abilityRequest && session.Fighter is not null) AcceptAbilityRequest(session, abilityRequest);
                    else if (packet.Body is ChairUse chairUse && session.Fighter is not null) AcceptChair(session,chairUse);
                    else if (packet.Body is DoorUse doorUse && session.Fighter is not null) AcceptDoor(session,doorUse);
                    else if (packet.Body is CashPetUse cashPetUse && session.Fighter is not null) AcceptCashPet(session,cashPetUse);
                    else if (packet.Body is RoomUse roomUse && session.Fighter is not null) AcceptRoom(session,roomUse);
                    else if (packet.Body is CommunityUse communityUse && session.Fighter is not null) AcceptCommunity(session,communityUse);
                    else if (packet.Body is WorldAdminUse worldAdminUse && session.Fighter is not null) AcceptWorldAdmin(session,worldAdminUse);
                    else if (packet.Body is SocialUse socialUse && session.Fighter is not null) AcceptSocial(session, socialUse);
                    else if (packet.Body is SocialRequest socialRequest && session.Fighter is not null) AcceptSocialRequest(session, socialRequest);
                    else if (packet.Body is SocialAck socialAck && session.Fighter is not null) AcceptSocialAck(session, socialAck);
                    else if (packet.Body is EconomyUse economyUse && session.Fighter is not null) AcceptEconomy(session,economyUse);
                    else if (packet.Body is EconomyRequest economyRequest && session.Fighter is not null) AcceptEconomyRequest(session,economyRequest);
                    else if (packet.Body is TransferUse transfer && session.Fighter is not null) AcceptTransfer(session,transfer);
                    else if (packet.Body is EventUse eventUse && session.Fighter is not null) AcceptEvent(session,eventUse);
                    else if (packet.Body is EventRequest eventRequest && session.Fighter is not null) AcceptEventRequest(session,eventRequest);
                    else if (packet.Body is TransferAttach attach) AcceptTransferAttach(session,attach,envelope);
                    else if (packet.Body is BaselineRequest baseline && session.Projection is not null && session.Lease is not null)
                    {
                        if (baseline.BaselineId <= session.WorldBaseline && Environment.TickCount64 >= session.NextBaselineRequest)
                        { session.Projection.NeedsBaseline = true; session.NextBaselineRequest = Environment.TickCount64 + 1000; }
                    }
                    else throw new ProtocolViolationException("Packet not allowed");
                }
            }
            catch (Exception ex) when (ex is ProtocolViolationException or InvalidDataException)
            {
                // 구조/허용 상태 오류만 기록한다. 패킷 본문·ticket·계정 자격 증명은 기록하지 않는다.
                int packetId=envelope.Packet.Length>=6?System.Buffers.Binary.BinaryPrimitives.ReadUInt16LittleEndian(envelope.Packet.AsSpan(4,2)):0;
                _log.LogWarning("Node packet rejected: id={PacketId}, type={Type}, reason={Reason}",packetId,ex.GetType().Name,ProtocolRejectionReason(ex.Message));
                SendError(command, 0, "InvalidPacket"); Remove(envelope.SessionId);
            }
        }
        ApplyWorldCommands();
        AdminInventory();
        AdminChairs();
        AdminAbility();
        AdminDoors();
        AdminCashPets();
        AdminWorldAdmin();
        AdminRooms();
        AdminCommunity();
        AdminSyrup();
        AdminCombat();
        AdminNpc();
        AdminSocial();
        AdminEconomy();
        AdminTransfers();
        AdminEvents();
        AdminReactors();
        AdminBosses();
        AdminBoats();
        AdminJumpFalls();
        MaintainSessions();
        RequestInstanceRetirements();
    }
    private void ProcessPing(RuntimeSession session, Ping ping, ulong request)
    {
        if (CurrentPhase != LogicPhase.NonSpatial) throw new InvalidOperationException("Wrong owner phase");
        session.Results.Add((PacketId.Pong, request, new Pong
        { ClientTime = ping.ClientTime, OperationId = ping.OperationId, Label = ping.Label, Samples = ping.Samples, ServerTick = _tick }));
    }
    private void Spatial(int section)
    {
        if (CurrentPhase != LogicPhase.Spatial) throw new InvalidOperationException("Wrong spatial phase");
        foreach (var session in _sections[section])
        {
            ++session.SpatialTicks;
            if (!session.Closing && !session.TransferFrozen && session.Lease is not null && session.Fighter?.Dead != true)
            {
                if (session.Fighter is { } moving) session.Movement?.SetBonuses(moving.EquipmentBonuses.Speed, moving.EquipmentBonuses.Jump);
                session.Movement?.Step(_tick);
            }
        }
        StepNearbyAbilities(section);
        StepCombat(section);
    }
    private void Deliver(RuntimeSession session)
    {
        long stage=_profile?Stopwatch.GetTimestamp():0;
        ProjectWorld(session);
        stage=DeliverStage(stage,ref _profileProjectionTicks);
        CollectTransferOutputs(session);
        // 서버 강제 이동은 첫 baseline 게시 전에 시작될 수 있다. 확정 map snapshot을 가진 owner만 기능 출력을 게시한다.
        bool warpStarted=TakeSourceOutputs(session);
        if((!session.TransferFrozen || warpStarted) && session.WorldBaseline>0 && session.Projection?.NeedsBaseline==false)
        {
        CollectSyrupOutputs(session);
        CollectMovementOutputs(session);
        CollectCombatOutputs(session);
        CollectPresentationOutputs(session);
        CollectInventoryOutputs(session);
        CollectNpcOutputs(session);
        CollectAbilityOutputs(session);
        CollectDoorOutputs(session);
        CollectCashPetOutputs(session);
        CollectChairOutputs(session);
        CollectRoomOutputs(session);
        CollectCommunityOutputs(session);
        CollectWorldAdminOutputs(session);
        CollectSocialOutputs(session);
        CollectEconomyOutputs(session);
        CollectEventOutputs(session);
        }
        stage=DeliverStage(stage,ref _profileFeatureTicks);
        foreach (var result in session.Results)
        {
            if (session.OutSequence == uint.MaxValue) { CloseSocketSession(session); break; }
            uint sequence = ++session.OutSequence;
            byte[] bytes;
            try{bytes=PacketCodec.Encode(result.Id,sequence,result.RequestId,result.Body);}
            catch(ProtocolViolationException error){_log.LogError("Node output rejected: id={PacketId}, type=ProtocolViolationException, reason={Reason}",(int)result.Id,ProtocolRejectionReason(error.Message));throw;}
            stage=DeliverStage(stage,ref _profileEncodeTicks);
            if(_profile)
            {
                Interlocked.Increment(ref _profilePackets);Interlocked.Add(ref _profileBytes,bytes.Length);
                if(result.Id==PacketId.ActorDelta)Interlocked.Increment(ref _profileDeltas);
                if(result.Body is ActorDeltaBatch batch)Interlocked.Add(ref _profileDeltas,batch.Deltas.Length);
                if(result.Id==PacketId.CombatFull)Interlocked.Increment(ref _profileCombatFulls);
            }
            bool queued=session.Peer.Outbound.TryWrite(new NodeEnvelope
            {
                SessionId = session.Binding.SessionId, GatewayId = session.Binding.GatewayId,
                SessionGeneration = session.Binding.SessionGeneration, CharacterOwnerEpoch = session.Binding.CharacterOwnerEpoch,
                RouteEpoch = session.Binding.RouteEpoch, Packet = bytes
                , CharacterId = session.Binding.CharacterId, AdmissionId = session.Binding.AdmissionId,
                WorldId = session.Binding.WorldId, ChannelId = session.Binding.ChannelId,
                AdmissionExpiresAt = session.Binding.AdmissionExpiresAt
            });
            stage=DeliverStage(stage,ref _profileQueueTicks);
            if (!queued)
            {
                if(!session.Peer.Stop.IsCancellationRequested)
                    _log.LogWarning("Node outbound queue saturated: queued bytes {Bytes}",session.Peer.Outbound.Bytes);
                session.Peer.Abort();break;
            }
        }
        session.Results.Clear();
    }
    private static string ProtocolRejectionReason(string message)=>message switch
    {
        "DTO 필드 수가 일치하지 않는다."=>"dto_field_count",
        "wire 숫자 범위가 유효하지 않다."=>"wire_range",
        "필수 문자열이 null이다."=>"required_string_null",
        "배열 할당 상한을 초과한다."=>"array_bound",
        "DTO 길이가 부족하다."=>"dto_length",
        "DTO 뒤에 불필요한 데이터가 있다."=>"dto_trailing_data",
        "패킷 헤더가 유효하지 않다."=>"packet_header",
        "Stale sequence"=>"stale_sequence",
        "Hello required"=>"hello_required",
        "Packet not allowed"=>"packet_not_allowed",
        _=>"protocol_structure"
    };
    private static void SendError(NodeCommand command, ulong requestId, string code)
    {
        var binding = command.Envelope;
        binding.Packet = PacketCodec.Encode(PacketId.ProtocolError, 1, requestId, new ProtocolError { Code = code, Message = code });
        if (!command.Peer.Outbound.TryWrite(binding)) command.Peer.Abort();
    }
    private void Remove(Guid id)
    {
        if(_sessions.TryGetValue(id,out var transferred) && TransferCommitted(transferred)){DeleteSession(id);return;}
        if (_sessions.TryGetValue(id, out var active) && (active.Lease is not null || active.PendingIo is not null))
        { active.Closing = true; return; }
        DeleteSession(id);
    }
    private void DeleteSession(Guid id)
    {
        if (_sessions.Remove(id, out var session)) { UnregisterWorld(session); ForgetTransfer(session); ForgetEvent(session); ForgetEconomy(session); ForgetSocial(session); ForgetRoom(session); ForgetCommunity(session); ForgetChair(session); ForgetWorldAdmin(session); ForgetAbility(session); ForgetNpc(session); ForgetPresentation(session); ForgetCombat(session); _sections[session.Section].Remove(session); }
        if (_reservations.TryGetValue(id, out var value) && value.Count == 0)
            _reservations.TryRemove(new KeyValuePair<Guid, (int Count, int Bytes)>(id, value));
    }
}
