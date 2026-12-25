using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;
using SirupSaga.Transport;

internal static class SocialChecks
{
    static void Check(bool condition,string code){if(!condition)throw new InvalidOperationException("Social frame: "+code);}
    internal sealed class Player : IAsyncDisposable
    {
        public readonly CharacterView Character;
        public readonly NodePeer Peer;
        readonly FrameRuntime runtime;
        readonly ConsumedTicket admission;
        readonly CancellationTokenSource stop=new();
        readonly CancellationTokenSource timeout=new(TimeSpan.FromSeconds(30));
        readonly IAsyncEnumerator<NodeEnvelope> output;
        readonly List<object> pending=[];
        public readonly List<object> Seen=[];
        readonly Guid session=Guid.NewGuid(),gateway=Guid.NewGuid();
        uint sequence=1;
        public long Epoch,Baseline;
        public Guid SessionId => session;
        public SocialFull Full=null!;
        public Player(FrameRuntime runtime,CharacterView character,ConsumedTicket admission)
        {
            this.runtime=runtime;this.admission=admission;Character=character;Peer=new(){Stop=stop};
            output=Peer.Outbound.ReadAllAsync(timeout.Token).GetAsyncEnumerator();
        }
        public void Send<T>(PacketId id,T body)=>Check(runtime.TryEnqueue(new(Peer,new NodeEnvelope
        {SessionId=session,GatewayId=gateway,SessionGeneration=31,WorldId=1,ChannelId=1,CharacterId=Guid.Parse(admission.CharacterId),AdmissionId=Guid.Parse(admission.AdmissionId),Packet=PacketCodec.Encode(id,sequence++,0,body)})),"enqueue");
        public async Task<T> Wait<T>(Func<T,bool>? match=null)where T:class
        {
            while(true)
            {
                var index=pending.FindIndex(v=>v is T typed && (match?.Invoke(typed)??true));
                if(index>=0){var result=(T)pending[index];pending.RemoveAt(index);if(result is SocialFull full)Full=full;return result;}
                Check(await output.MoveNextAsync(),"outbound_closed");Check(output.Current.Packet.Length>0,"peer_aborted");
                foreach(var body in OutboundBodies.Unbatch(PacketCodec.Decode(output.Current.Packet).Body)){Seen.Add(body);pending.Add(body);}
            }
        }
        public SocialUse Use(SocialIntent intent)=>new(){Intent=intent,MapId=100000000,BaselineId=Baseline,OwnerEpoch=Epoch,SessionGeneration=31};
        public SocialIntent Intent(int action,Guid target=default,Guid invite=default,int channel=0,string text="")=>new()
        {OperationId=Guid.NewGuid(),Action=action,TargetCharacterId=target,InvitationId=invite,ChatChannel=channel,Text=text,ExpectedRevision=Full.Revision};
        public void Request()=>Send(PacketId.SocialRequest,new SocialRequest{MapId=100000000,BaselineId=Baseline,OwnerEpoch=Epoch,SessionGeneration=31});
        public void Ack(Guid id,long? epoch=null)=>Send(PacketId.SocialAck,new SocialAck{EventId=id,MapId=100000000,BaselineId=Baseline,OwnerEpoch=epoch??Epoch,SessionGeneration=31});
        public async Task Init(ContentCatalog content)
        {
            Send(PacketId.Hello,new Hello{ProtocolHash=ProtocolContract.Hash,ContentHash=content.Hash});Check((await Wait<HelloResult>()).Accepted,"hello");
            Send(PacketId.Authenticate,new Authenticate());var auth=await Wait<AuthResult>();Check(auth.Accepted,"auth");Epoch=auth.OwnerEpoch;
            var full=await Wait<SocialFull>();Baseline=full.BaselineId;Check(full.CharacterId==Guid.Parse(Character.CharacterId) && full.Revision>=0,"initial_full");
        }
        public async Task<SocialResult> Do(SocialIntent intent)
        {Send(PacketId.SocialUse,Use(intent));return await Wait<SocialResult>(r=>r.OperationId==intent.OperationId && r.Code!="Pending");}
        public async ValueTask DisposeAsync(){stop.Cancel();Peer.Outbound.Complete();await output.DisposeAsync();stop.Dispose();timeout.Dispose();}
    }
    public static async Task RunAsync()
    {
        Directory.CreateDirectory("artifacts/runtime-checks");var content=ContentCatalog.Load(Path.GetFullPath("content"));
        var sessions=PersistenceSetup.Create(new DbOptions{ConnectionString="Data Source="+Path.GetFullPath("artifacts/runtime-checks/social-"+Guid.NewGuid().ToString("N")+".sqlite")});
        var repo=new GameRepository(sessions,content.Items,content.Abilities);await repo.MigrateAsync();
        async Task<(CharacterView Character,ConsumedTicket Admission)> NewPlayer(string prefix)
        {
            string name=prefix+Guid.NewGuid().ToString("N")[..10],password=Guid.NewGuid().ToString("N");
            var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);
            var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);
            return(character,await repo.ConsumeTicketAsync(ticket.Ticket,1));
        }
        var aa=await NewPlayer("ra");var bb=await NewPlayer("rb");
        using var runtime=new FrameRuntime(content,new ConfigurationBuilder().Build(),NullLogger<FrameRuntime>.Instance,repo);
        await using var a=new Player(runtime,aa.Character,aa.Admission);await using var b=new Player(runtime,bb.Character,bb.Admission);
        try
        {
            await runtime.StartAsync(CancellationToken.None);await a.Init(content);await b.Init(content);
            var create=a.Intent(4);Check((await a.Do(create)).Accepted,"party_create");
            a.Request();var created=await a.Wait<SocialFull>(f=>f.Revision>create.ExpectedRevision && f.PartyMembers.Length==1);
            var invite=a.Intent(5,Guid.Parse(bb.Character.CharacterId));Check((await a.Do(invite)).Accepted,"party_invite");
            b.Request();await b.Wait<SocialFull>(f=>f.Invitations.Any(i=>i.InvitationId==invite.OperationId));
            var accept=b.Intent(6,invite:invite.OperationId);Check((await b.Do(accept)).Accepted,"party_accept");
            a.Request();b.Request();await a.Wait<SocialFull>(f=>f.PartyMembers.Length==2);await b.Wait<SocialFull>(f=>f.PartyMembers.Length==2);
            var forged=b.Intent(8,Guid.Parse(aa.Character.CharacterId));Check((await b.Do(forged)).Code=="party_leader_required","kick_authority");
            var chat=a.Intent(10,channel:4,text:"실제 프레임 파티 대화다.");
            await using(var holdSession=await sessions.OpenAsync(CancellationToken.None))
            {
                await using var hold=holdSession.Connection.CreateCommand();hold.CommandText="BEGIN IMMEDIATE";await hold.ExecuteNonQueryAsync();
                try
                {
                    a.Send(PacketId.SocialUse,a.Use(chat));a.Send(PacketId.SocialUse,a.Use(chat));
                    Check((await a.Wait<SocialResult>(r=>r.OperationId==chat.OperationId)).Code=="Pending","duplicate_inflight_pending");
                    var changed=a.Intent(10,channel:4,text:"다른 의미다.");changed.OperationId=chat.OperationId;a.Send(PacketId.SocialUse,a.Use(changed));
                    Check((await a.Wait<SocialResult>(r=>r.OperationId==chat.OperationId && r.Code!="Pending")).Code=="social_payload_conflict","inflight_payload_conflict");
                }
                finally{await using var release=holdSession.Connection.CreateCommand();release.CommandText="COMMIT";await release.ExecuteNonQueryAsync();}
            }
            Check((await a.Wait<SocialResult>(r=>r.OperationId==chat.OperationId && r.Accepted)).Accepted,"original_chat_committed");
            var first=await b.Wait<SocialChat>(m=>m.MessageId==chat.OperationId);Check(first.Text==chat.Text && first.SenderName==aa.Character.Name,"chat_identity_from_sql");
            b.Ack(first.EventId,b.Epoch+1);b.Request();var repeated=await b.Wait<SocialChat>(m=>m.MessageId==chat.OperationId);
            Check(repeated.EventId==first.EventId,"old_owner_ack_does_not_consume");
            b.Ack(first.EventId);a.Ack(first.EventId);b.Request();a.Request();
            await b.Wait<SocialFull>();await a.Wait<SocialFull>();
            async Task<long> Unacknowledged()
            {
                await using var db=await sessions.OpenAsync(CancellationToken.None);await using var query=db.Connection.CreateCommand();
                query.CommandText="SELECT COUNT(*) FROM SocialOutbox WHERE EventId=@event AND RecipientId=@recipient AND AcknowledgedAt IS NULL";
                var eventId=query.CreateParameter();eventId.ParameterName="@event";eventId.Value=first.EventId.ToString("N");query.Parameters.Add(eventId);
                var recipient=query.CreateParameter();recipient.ParameterName="@recipient";recipient.Value=Guid.Parse(bb.Character.CharacterId).ToString("N");query.Parameters.Add(recipient);
                return Convert.ToInt64(await query.ExecuteScalarAsync());
            }
            for(var retry=0;retry<4 && await Unacknowledged()>0;retry++){b.Request();await b.Wait<SocialFull>();}
            Check(await Unacknowledged()==0,"current_owner_ack_reaches_sql");
            var stale=a.Intent(9);var staleUse=a.Use(stale);staleUse.BaselineId++;a.Send(PacketId.SocialUse,staleUse);
            a.Send(PacketId.Ping,new Ping{Label="stale-fence barrier"});await a.Wait<Pong>(p=>p.Label=="stale-fence barrier");
            Check(!a.Seen.OfType<SocialResult>().Any(r=>r.OperationId==stale.OperationId),"stale_baseline_cannot_mutate");
            a.Request();await a.Wait<SocialFull>(f=>f.PartyMembers.Length==2);
            // 실제 SQL 대기 중 퇴장을 요청하여 owner release가 durable 명령 완료를 앞서지 않음을 검사한다.
            var final=a.Intent(10,channel:4,text:"퇴장 전 확정 대화다.");
            await using(var holdSession=await sessions.OpenAsync(CancellationToken.None))
            {
                await using var hold=holdSession.Connection.CreateCommand();hold.CommandText="BEGIN IMMEDIATE";await hold.ExecuteNonQueryAsync();
                try
                {
                    a.Send(PacketId.SocialUse,a.Use(final));a.Send(PacketId.SocialUse,a.Use(final));
                    Check((await a.Wait<SocialResult>(r=>r.OperationId==final.OperationId)).Code=="Pending","leave_write_pending");
                    a.Send(PacketId.LeaveWorld,new LeaveWorld());
                    var before=runtime.Status.Tick;
                    while(runtime.Status.Tick<=before+2)await Task.Delay(10);
                    Check(runtime.Status.Sessions==2,"leave_released_owner_before_pending_social_commit");
                }
                finally{await using var release=holdSession.Connection.CreateCommand();release.CommandText="COMMIT";await release.ExecuteNonQueryAsync();}
            }
            Check((await a.Wait<LeaveResult>()).Saved,"leave_waits_social_write");
            Check((await b.Wait<SocialChat>(m=>m.MessageId==final.OperationId)).Text==final.Text,"leave_does_not_drop_committed_message");
            b.Request();await b.Wait<SocialFull>(f=>f.PartyMembers.Any(p=>p.CharacterId==Guid.Parse(aa.Character.CharacterId) && !p.Online));
            b.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await b.Wait<LeaveResult>()).Saved,"second_leave");
            Check(runtime.Status.FatalError is null,"frame_fatal");
            Console.WriteLine("Social frame Graph PASS: 두 실제 session wire·초대/수락/권한·SQL 대기 Pending/동일ID 충돌·outbox 반복/old owner ACK·과거 baseline·퇴장 pending 저장이다.");
        }
        finally{await runtime.StopAsync(CancellationToken.None);}
    }
}
