using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static class PartyChecks
{
    static void Check(bool ok,string name) { if(!ok)throw new InvalidOperationException("파티 보상: "+name); }
    public static async Task RunAsync()
    {
        var content = ContentCatalog.Load(Path.GetFullPath("content"));
        Directory.CreateDirectory("artifacts/runtime-checks");
        var db = PersistenceSetup.Create(new DbOptions { ConnectionString="Data Source="+Path.GetFullPath("artifacts/runtime-checks/party-"+Guid.NewGuid().ToString("N")+".sqlite") });
        var repo = new GameRepository(db,content.Items,content.Abilities); await repo.MigrateAsync();
        async Task<(CharacterView Character,ConsumedTicket Admission)> Player(string prefix)
        {
            string suffix=Guid.NewGuid().ToString("N")[..10], password=Guid.NewGuid().ToString("N");
            var account=await repo.RegisterAsync(prefix+suffix,password,true); await repo.LoginAsync(account.Username,password);
            var character=await repo.CreateCharacterAsync(account.AccountId,prefix+suffix,1,new());
            await using var session=await db.OpenAsync(CancellationToken.None); await using var command=session.Connection.CreateCommand();
            command.CommandText="UPDATE Characters SET Mesos=5000000,Level=70,Hp=500,MaxHp=500,Mp=500,MaxMp=500,Strength=100,Dexterity=50,StatsRevision=1,X=-70,Y=300,FixedX=-17920,FixedY=76800 WHERE CharacterId=@id";
            var id=command.CreateParameter();id.ParameterName="@id";id.Value=Guid.Parse(character.CharacterId).ToString("N");command.Parameters.Add(id);await command.ExecuteNonQueryAsync();
            var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);
            return(character,await repo.ConsumeTicketAsync(ticket.Ticket,1));
        }
        var aa=await Player("pa");var bb=await Player("pb");
        using var runtime=new FrameRuntime(content,new ConfigurationBuilder().Build(),NullLogger<FrameRuntime>.Instance,repo);
        await using var a=new SocialChecks.Player(runtime,aa.Character,aa.Admission); await using var b=new SocialChecks.Player(runtime,bb.Character,bb.Admission);
        try
        {
            await runtime.StartAsync(CancellationToken.None);await a.Init(content);await b.Init(content);
            var economy=await a.Wait<EconomyFull>();
            var guildId=Guid.NewGuid();
            a.Send(PacketId.EconomyUse,new EconomyUse{MapId=100000000,BaselineId=a.Baseline,OwnerEpoch=a.Epoch,SessionGeneration=31,
                Intent=new(){OperationId=guildId,Action=11,Text="g"+guildId.ToString("N")[..10],ExpectedRevision=economy.Revision}});
            Check((await a.Wait<EconomyResult>(r=>r.OperationId==guildId)).Accepted,"길드 생성");
            var create=a.Intent(4);Check((await a.Do(create)).Accepted,"생성");a.Request();await a.Wait<SocialFull>(f=>f.Revision>create.ExpectedRevision);
            var invite=a.Intent(5,Guid.Parse(bb.Character.CharacterId));Check((await a.Do(invite)).Accepted,"초대");b.Request();await b.Wait<SocialFull>(f=>f.Invitations.Any(i=>i.InvitationId==invite.OperationId));
            Check((await b.Do(b.Intent(6,invite:invite.OperationId))).Accepted,"수락");a.Request();b.Request();await a.Wait<SocialFull>(f=>f.PartyMembers.Length==2);await b.Wait<SocialFull>(f=>f.PartyMembers.Length==2);
            var beforeA=(await repo.GetCharacterAsync(aa.Character.CharacterId))!.State.Exp;var beforeB=(await repo.GetCharacterAsync(bb.Character.CharacterId))!.State.Exp;
            var mob=a.Seen.OfType<SnapshotChunk>().SelectMany(c=>c.Actors).First(m=>m.Kind==3);
            var moved=a.Seen.OfType<ActorDelta>().LastOrDefault(m=>m.Slot==mob.Slot && m.Generation==mob.Generation);
            int targetX=moved?.X??mob.X,targetY=moved?.Y??mob.Y;
            Check(runtime.TryEnqueueWorldPosition(new(a.SessionId,31,a.Epoch,100000000,targetX-20,targetY)),"공격 위치");
            await a.Wait<MoveAck>(m=>m.State.X==(targetX-20)*256);
            var attack=new AttackUse {AttackId=Guid.NewGuid(),AttackSequence=1,MapId=100000000,BaselineId=a.Baseline,OwnerEpoch=a.Epoch,SessionGeneration=31,TargetSlot=mob.Slot,TargetGeneration=mob.Generation,Direction=1};
            a.Send(PacketId.AttackUse,attack);var hit=await a.Wait<AttackResult>(v=>v.AttackId==attack.AttackId);
            Check(hit.Accepted && hit.Killed,"권위 처치: "+hit.Code+" 피해="+hit.Damage+" HP="+hit.TargetHp);
            var fullA=await a.Wait<CombatFull>(f=>f.Reason=="kill");var fullB=await b.Wait<CombatFull>(f=>f.Reason=="kill");
            long deltaA=fullA.Stats.Exp-beforeA,deltaB=fullB.Stats.Exp-beforeB;
            Check(deltaA>0 && deltaB>0 && deltaA+deltaB==content.Combat.Mob(100100).Exp,"비기여 파티원 지급과 총량 보존");
            await a.Wait<EconomyFull>(f=>f.Guild?.GuildId==guildId && f.Guild.Points==1);
            attack.AttackSequence=2;a.Send(PacketId.AttackUse,attack);await a.Wait<AttackResult>(v=>v.AttackId==attack.AttackId);
            a.Send(PacketId.LeaveWorld,new LeaveWorld());b.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await a.Wait<LeaveResult>()).Saved && (await b.Wait<LeaveResult>()).Saved,"최종 저장");
            Check((await repo.GetCharacterAsync(aa.Character.CharacterId))!.State.Exp==fullA.Stats.Exp && (await repo.GetCharacterAsync(bb.Character.CharacterId))!.State.Exp==fullB.Stats.Exp,"동일 공격 재전송 추가 지급 없음");
            await using(var session=await db.OpenAsync(CancellationToken.None))
            {
                await using var command=session.Connection.CreateCommand();command.CommandText="SELECT StateJson FROM EconomyWorldState WHERE WorldId=1";
                var saved=System.Text.Json.JsonSerializer.Deserialize<EconomyState>((string)(await command.ExecuteScalarAsync())!);
                Check(saved!.Guilds.Single(g=>g.GuildId==guildId).Points==1,"실제 처치와 재전송의 길드 점수 1회");
            }
            Check(runtime.Status.FatalError is null,"프레임 유지");
            Console.WriteLine("Party Graph PASS: 실제 두 세션 파티→권위 처치→비기여 멤버 원자 EXP 분배·총량 보존·재전송 1회 지급·최종 저장이다.");
        }
        finally { await runtime.StopAsync(CancellationToken.None); }
    }
}
