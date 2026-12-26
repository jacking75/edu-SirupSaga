using System.Net.WebSockets;
using System.Buffers.Binary;
using SirupSaga.Protocol;
using SirupSaga.Transport;

namespace SirupSaga.Gateway;

public sealed class GatewaySession(WebSocket socket, NodeRelay relay, CancellationToken aborted, ILogger<GatewaySession>? log = null)
{
    private readonly ByteQueue<byte[]> _outbound = new(256, 512 * 1024, p => p.Length);
    private readonly CancellationTokenSource _stop = CancellationTokenSource.CreateLinkedTokenSource(aborted);
    private readonly CancellationTokenSource _helloDeadline = new(TimeSpan.FromSeconds(5));
    private int _active;
    private uint _sequence;
    private uint _outSequence;
    private string _admissionPhase="Hello";
    private readonly object _receiveLock=new();
    private byte[]? _hello;
    private TransferUse? _transfer;
    private Task? _handoff;
    private bool _resumeAuthentication;
    private static long _generations;
    public Guid Id { get; } = Guid.NewGuid();
    public long Generation { get; } = Interlocked.Increment(ref _generations);
    public AdmissionIdentity? Identity { get; private set; }
    public void Abort() { try { _stop.Cancel(); } catch (ObjectDisposedException) { } socket.Abort(); }
    public void Receive(NodeEnvelope envelope)
    {
        lock(_receiveLock)ReceiveBound(envelope);
    }
    private void ReceiveBound(NodeEnvelope envelope)
    {
        byte[] packet = envelope.Packet;
        if (packet.Length == 0) { Abort(); return; }
        try
        {
            var header = PacketCodec.ReadHeader(packet);
            TraceAttack("G4.node-recv",Generation,packet);
            if(Volatile.Read(ref _active)==5 && header.PacketId is not(PacketId.TransferResult or PacketId.ProtocolError) && !(header.PacketId==PacketId.AuthResult && _resumeAuthentication))return;
            if (header.PacketId == PacketId.HelloResult)
            {
                Volatile.Write(ref _active, 1);
                _helloDeadline.CancelAfter(Timeout.InfiniteTimeSpan);
            }
            else if (header.PacketId == PacketId.AuthResult)
            {
                var result = (AuthResult)PacketCodec.Decode(packet).Body;
                _resumeAuthentication=false;
                if (result.Accepted)
                {
                    var identity = Identity;
                    if (identity is null || identity.AdmissionId != result.AdmissionId || identity.CharacterId != result.CharacterId ||
                        identity.WorldId != result.WorldId || identity.ChannelId != result.ChannelId || result.SessionGeneration != Generation)
                        throw new InvalidDataException("Authentication binding mismatch");
                    Identity = identity with { OwnerEpoch = result.OwnerEpoch,RouteEpoch=envelope.RouteEpoch };
                }
                else Identity = null;
                Volatile.Write(ref _active, result.Accepted ? 3 : 1);
            }
            else if (header.PacketId == PacketId.LeaveResult) { Identity = null; Volatile.Write(ref _active, 1); }
            else if(header.PacketId==PacketId.TransferResult)
            {
                var result=(TransferResult)PacketCodec.Decode(packet).Body;var identity=Identity;
                if(identity is null || envelope.CharacterId!=identity.CharacterId || envelope.AdmissionId!=identity.AdmissionId || envelope.CharacterOwnerEpoch!=identity.OwnerEpoch || result.SessionGeneration!=Generation)
                    throw new InvalidDataException("Transfer response binding mismatch");
                if (result.State == "Pending" && result.Code == "ServerWarp")
                {
                    if (_transfer is not null || result.ChannelId != identity.ChannelId || result.WorldId != identity.WorldId || result.OwnerEpoch != identity.OwnerEpoch) throw new InvalidDataException("Server warp binding mismatch");
                    _transfer = new TransferUse { TransferId = result.TransferId, TargetChannelId = result.ChannelId, TargetMapId = result.MapId };
                }
                else if(result.Accepted && result.State=="OwnerTransferred")
                {
                    if(_transfer?.TransferId!=result.TransferId || _transfer.TargetChannelId!=result.ChannelId)throw new InvalidDataException("Transfer intent mismatch");
                    if(_handoff is null || _handoff.IsCompleted){Volatile.Write(ref _active,5);_handoff=ApplyTransferAsync(result);}
                }
                else if(result.Accepted && result.State=="Activated")
                {if(_transfer?.TransferId!=result.TransferId)throw new InvalidDataException("Transfer activation mismatch");_transfer=null;Volatile.Write(ref _active,3);}
                else if(result.State is "Rejected" or "Cancelled" or "Resolved")_transfer=null;
            }
            else if ((int)header.PacketId is 83 or 84 || header.PacketId is PacketId.MapEnter or PacketId.SnapshotChunk or PacketId.ActorSpawn or PacketId.ActorDelta or PacketId.ActorDeltaBatch or PacketId.ActorDespawn or PacketId.MoveAck or PacketId.SyrupView or PacketId.PortalResult or PacketId.AttackResult or PacketId.CombatFull or PacketId.PickupResult or PacketId.ReviveResult or PacketId.InventoryResult or PacketId.InventoryFull or PacketId.InventoryDelta or PacketId.NpcFull or PacketId.NpcResult or PacketId.StorageFull or PacketId.QuestFull or PacketId.AbilityFull or PacketId.AbilityResult or PacketId.AbilityEvent or PacketId.SocialFull or PacketId.SocialResult or PacketId.SocialChat or PacketId.EconomyFull or PacketId.EconomyResult or PacketId.EventFull or PacketId.EventResult or PacketId.DoorFull or PacketId.DoorResult or PacketId.CashPetFull or PacketId.CashPetResult or PacketId.RoomFull or PacketId.RoomResult or PacketId.CommunityFull or PacketId.CommunityResult or PacketId.WorldAdminFull or PacketId.WorldAdminResult or PacketId.ActorEffectBatch or PacketId.DropEventBatch or PacketId.CharacterInfoView)
            {
                var identity = Identity;
                if (Volatile.Read(ref _active) is not (3 or 4) || identity is null ||
                    envelope.CharacterId != identity.CharacterId || envelope.AdmissionId != identity.AdmissionId ||
                    envelope.WorldId != identity.WorldId || envelope.ChannelId != identity.ChannelId ||
                    envelope.CharacterOwnerEpoch != identity.OwnerEpoch)
                    throw new InvalidDataException("Game projection binding mismatch");
            }
            if(_outSequence==uint.MaxValue){Abort();return;}
            packet=(byte[])packet.Clone();BinaryPrimitives.WriteUInt32LittleEndian(packet.AsSpan(8),++_outSequence);
            if (!_outbound.TryWrite(packet))
            { log?.LogWarning("Gateway outbound queue saturated: queued bytes {Bytes}",_outbound.Bytes); Abort(); }
        }
        catch (Exception ex) when (ex is InvalidDataException or ArgumentException or ProtocolViolationException) { log?.LogWarning("Gateway node response rejected: {Reason}",ex is InvalidDataException ? ex.Message : ex.GetType().Name); Abort(); }
    }
    public async Task RunAsync()
    {
        relay.Add(this);
        Task sender = SendAsync();
        using var first = CancellationTokenSource.CreateLinkedTokenSource(_stop.Token, _helloDeadline.Token);
        byte[] buffer = new byte[65536];
        long windowStart = Environment.TickCount64;
        int packets = 0, bytes = 0;
        try
        {
            bool helloSent = false;
            while (!_stop.IsCancellationRequested)
            {
                int length = 0;
                ValueWebSocketReceiveResult result;
                do
                {
                    if (length == buffer.Length) throw new InvalidDataException("Message too large");
                    result = await socket.ReceiveAsync(buffer.AsMemory(length), Volatile.Read(ref _active) == 0 ? first.Token : _stop.Token);
                    if (result.MessageType == WebSocketMessageType.Close) return;
                    if (result.MessageType != WebSocketMessageType.Binary) throw new InvalidDataException("Binary message required");
                    length += result.Count;
                } while (!result.EndOfMessage);
                var header = PacketCodec.ReadHeader(buffer.AsSpan(0, length));
                if (header.Sequence == 0 || header.Sequence <= _sequence) throw new InvalidDataException("Sequence must increase");
                _sequence = header.Sequence;
                if(header.PacketId==PacketId.Hello)_hello=buffer.AsSpan(0,length).ToArray();
                TraceAttack("G1.ws-recv",Generation,buffer.AsSpan(0,length));
                if (!helloSent && header.PacketId != PacketId.Hello) throw new InvalidDataException("Hello required");
                int state = Volatile.Read(ref _active);
                if (helloSent && state!=5 && !((state is 1 or 3 && header.PacketId == PacketId.Ping) ||
                    state == 1 && header.PacketId == PacketId.Authenticate ||
                    state == 3 && ((int)header.PacketId==82 || header.PacketId is PacketId.LeaveWorld or PacketId.BaselineRequest or PacketId.MoveInput or PacketId.SyrupUse or PacketId.SyrupEpisodeUse or PacketId.PortalUse or PacketId.AttackUse or PacketId.DropPickup or PacketId.ReviveUse or PacketId.InventoryUse or PacketId.InventoryQuery or PacketId.InventoryRequest or PacketId.PickupQuery or PacketId.NpcOpen or PacketId.NpcUse or PacketId.NpcQuery or PacketId.NpcRequest or PacketId.AbilityUse or PacketId.AbilityQuery or PacketId.AbilityRequest or PacketId.SocialUse or PacketId.SocialRequest or PacketId.SocialAck or PacketId.EconomyUse or PacketId.EconomyRequest or PacketId.TransferUse or PacketId.EventUse or PacketId.EventRequest or PacketId.DoorUse or PacketId.CashPetUse or PacketId.RoomUse or PacketId.CommunityUse or PacketId.WorldAdminUse or PacketId.EmotionUse or PacketId.CharacterInfoQuery)))
                    throw new InvalidDataException("Packet not allowed in this state");
                if (Environment.TickCount64 - windowStart >= 1000) { packets = 0; bytes = 0; windowStart = Environment.TickCount64; }
                // 바이트 한도가 없으면 큰 메시지 몇 개로 GameNode의 세션 한도(256 KiB)를 넘고 공유 송신 큐를 채운다.
                if (++packets > 100 || (bytes += length) > 64 * 1024) throw new InvalidDataException("Rate exceeded");
                if(state==5)continue;
                if (header.PacketId == PacketId.Authenticate)
                {
                    var authentication = (Authenticate)PacketCodec.Decode(buffer.AsSpan(0, length)).Body;
                    Volatile.Write(ref _active, 2);
                    _admissionPhase="Consume";
                    Identity = await relay.Admissions.ConsumeAsync(authentication.Ticket, relay.GatewayId, Id, Generation, _stop.Token);
                    if (Identity is { TransferId: {} transferId } resumed)
                    {
                        _resumeAuthentication=true; Volatile.Write(ref _active,5);
                        var resolved = await relay.Admissions.ResolveTransferAsync(transferId, _stop.Token); var resumedTransfer = resolved.Transfer; var target = resolved.Route.Node;
                        if (Guid.Parse(resumedTransfer.CharacterId) != resumed.CharacterId || Guid.Parse(resumedTransfer.TargetAdmissionId) != resumed.AdmissionId || resumedTransfer.TargetOwnerEpoch != resumed.OwnerEpoch || resumedTransfer.RouteEpoch != resumed.RouteEpoch || resumedTransfer.TargetMap.Location.ChannelId != resumed.ChannelId) throw new InvalidDataException("Resume route binding mismatch");
                        _transfer = new TransferUse { TransferId = transferId, TargetChannelId = resumed.ChannelId };
                        await relay.BindNodeAsync(this, target.Identity.NodeId + ":" + target.Identity.Incarnation.ToString("N"), target.Host, target.Port, _hello!, _stop.Token);
                        if (!relay.Send(this, PacketCodec.Encode(PacketId.TransferAttach, _sequence, header.RequestId, new TransferAttach { TransferId = transferId }))) throw new InvalidDataException("Resume attach queue saturated");
                        continue;
                    }
                    _admissionPhase="ResolveRoute";
                    if(Identity is {} identity && await relay.Admissions.ResolveRouteAsync(identity.AdmissionId,_stop.Token) is {} route)
                    {
                        _admissionPhase="BindNode";
                        await relay.BindNodeAsync(this,route.Node.Identity.NodeId+":"+route.Node.Identity.Incarnation.ToString("N"),route.Node.Host,route.Node.Port,_hello!,_stop.Token);
                    }
                    _admissionPhase="Activate";
                }
                else if (header.PacketId == PacketId.LeaveWorld) Volatile.Write(ref _active, 4);
                else if(header.PacketId==PacketId.TransferUse)_transfer=(TransferUse)PacketCodec.Decode(buffer.AsSpan(0,length)).Body;
                if (!relay.Send(this, buffer.AsSpan(0, length).ToArray())) throw new InvalidDataException("Node queue saturated");
                TraceAttack("G2.lane-enqueued",Generation,buffer.AsSpan(0,length));
                helloSent = true;
            }
        }
        catch (Exception ex) when (ex is WebSocketException or InvalidDataException or OperationCanceledException or IOException or ArgumentException or ProtocolViolationException or HttpRequestException)
        { log?.LogWarning("Gateway session ended: {Reason}, state={State}, phase={Phase}, helloDeadline={HelloDeadline}, queuedBytes={Bytes}",ex is InvalidDataException ? ex.Message : ex.GetType().Name,Volatile.Read(ref _active),_admissionPhase,_helloDeadline.IsCancellationRequested,_outbound.Bytes); if (socket.State == WebSocketState.Open) socket.Abort(); }
        finally
        {
            _stop.Cancel();
            relay.Remove(this);
            if (Identity is not null)
            {
                try { await relay.Admissions.CancelAsync(Identity.AdmissionId); }
                catch (Exception ex) when (ex is HttpRequestException or OperationCanceledException or IOException) { }
            }
            _outbound.Complete();
            try { await sender; } catch (Exception ex) when (ex is WebSocketException or OperationCanceledException or IOException) { }
            _stop.Dispose();
            _helloDeadline.Dispose();
        }
    }
    private async Task ApplyTransferAsync(TransferResult result)
    {
        string phase="ResolveTransfer";
        try
        {
            var before=Identity??throw new InvalidDataException("Transfer source identity missing");
            var resolved=await relay.Admissions.ResolveTransferAsync(result.TransferId,_stop.Token);var transfer=resolved.Transfer;var node=resolved.Route.Node;
            if(Identity!=before || Guid.Parse(transfer.CharacterId)!=before.CharacterId || transfer.SessionGeneration!=Generation ||
                transfer.State is not("OwnerTransferred" or "Activated") || transfer.TargetOwnerEpoch!=result.OwnerEpoch || transfer.RouteEpoch!=result.RouteEpoch ||
                transfer.TargetMap.Location.WorldId!=result.WorldId || transfer.TargetMap.Location.ChannelId!=result.ChannelId || Guid.Parse(transfer.TargetAdmissionId)!=result.AdmissionId)
                throw new InvalidDataException("Transfer committed route mismatch");
            Identity=new(before.CharacterId,result.AdmissionId,result.WorldId,result.ChannelId,transfer.ExpiresAt,result.OwnerEpoch,result.RouteEpoch);
            phase="BindTarget";
            await relay.BindNodeAsync(this,node.Identity.NodeId+":"+node.Identity.Incarnation.ToString("N"),node.Host,node.Port,_hello!,_stop.Token,force:true);
            phase="SendAttach";
            if(!relay.Send(this,PacketCodec.Encode(PacketId.TransferAttach,Math.Max(2,_sequence),0,new TransferAttach{TransferId=result.TransferId})))
                throw new InvalidDataException("Target attach queue saturated");
        }
        catch(Exception error)when(error is HttpRequestException or IOException or OperationCanceledException or InvalidDataException or ArgumentException)
        {
            log?.LogWarning("Gateway transfer handoff failed: phase={Phase}, reason={Reason}",phase,error is ServiceResponseException response?response.Code:error is InvalidDataException?error.Message:error.GetType().Name);
            Abort();
        }
    }
    // 추적이 켜진 실습 실행에서만 AttackId를 얻으려고 본문을 다시 읽는다.
    internal static void TraceAttack(string stage,long session,ReadOnlySpan<byte> packet)
    {
        if(!AttackTrace.Enabled||packet.Length<ProtocolContract.HeaderSize)return;
        var id=PacketCodec.ReadHeader(packet).PacketId;
        if(id is not(PacketId.AttackUse or PacketId.AttackResult))return;
        var body=PacketCodec.Decode(packet).Body;
        if(body is AttackUse use)AttackTrace.Write(stage,session,use.AttackId);
        else if(body is AttackResult result)AttackTrace.Write(stage,session,result.AttackId,result.ServerTick,"code="+result.Code);
    }
    private async Task SendAsync()
    {
        try
        {
            await foreach (byte[] packet in _outbound.ReadAllAsync(_stop.Token))
            {
                using var deadline = CancellationTokenSource.CreateLinkedTokenSource(_stop.Token);
                deadline.CancelAfter(TimeSpan.FromSeconds(5));
                long started = Environment.TickCount64;
                try { await socket.SendAsync(packet, WebSocketMessageType.Binary, true, deadline.Token); }
                finally
                {
                    // 상대가 읽지 않는 접속이다. 취소가 어떤 예외로 올라오는지와 무관하게 걸린 시간으로 판정한다.
                    // 이 로그가 없으면 수신 루프에는 연결 중단만 남아 원인을 알 수 없다. 100ms는 timer 해상도 여유다.
                    if (Environment.TickCount64 - started >= 4900) log?.LogWarning("Gateway send timed out: queued bytes {Bytes}", _outbound.Bytes);
                }
                TraceAttack("G5.ws-sent",Generation,packet);
            }
        }
        finally { Abort(); }
    }
}
