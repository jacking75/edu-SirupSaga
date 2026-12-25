using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static class AilmentAbilityChecks
{
    private static void Check(bool good,string code){if(!good)throw new InvalidOperationException("질병/Dispel 프레임: "+code);}
    public static async Task RunAsync(bool candidate=false)
    {
        if(!candidate)Check(ContentCatalog.Load(Path.GetFullPath("content")).Abilities.Definition(2311001).Executable,"Dispel 미지원pack이다");
        // 운영 몬스터 배치 원본이 없다. 검증은 복사한 pack에만 질병 producer를 배치한다.
        var content=ContentCatalog.Load(PassiveAbilityChecks.PrepareCandidate(true));
        foreach(string mode in new[]{"Single","Graph"})await Character(mode,content);
        Console.WriteLine("질병/Dispel "+(candidate?"격리 후보 ":"")+"Single/Graph PASS: 생산mob접촉5종 내구설치·Seal 비용불변 거절·Weakness 점프차단/해제·Poison 실제DOT·자기/파티5종cure·유익한buff보존·무상태비용정책·Query/DOT재실행0이다.");
    }
    private static async Task Character(string mode,ContentCatalog content)
    {
        var sessions=PersistenceSetup.Create(new DbOptions{ConnectionString="Data Source="+Path.GetFullPath("artifacts/runtime-checks/ailment-"+Guid.NewGuid().ToString("N")+".sqlite")});
        var repo=new GameRepository(sessions,content.Items,content.Abilities);await repo.MigrateAsync();
        async Task<(CharacterView Character,ConsumedTicket Admission)> Create(bool caster)
        {
            string name="da"+Guid.NewGuid().ToString("N")[..10],password=Guid.NewGuid().ToString("N");
            var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);
            var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());string id=Guid.Parse(character.CharacterId).ToString("N");
            await using(var db=await sessions.OpenAsync(CancellationToken.None))
            {
                await using var sql=db.Connection.CreateCommand();sql.CommandText="UPDATE Characters SET Job="+(caster?"231":"0")+",Level=70,Hp=150,Mp=500,MaxHp=150,MaxMp=500,X=450,Y=100,FixedX=115200,FixedY=25600 WHERE CharacterId=@id";
                var p=sql.CreateParameter();p.ParameterName="@id";p.Value=id;sql.Parameters.Add(p);await sql.ExecuteNonQueryAsync();
                sql.CommandText=caster?"INSERT INTO CharacterSkills(CharacterId,SkillId,Level) VALUES(@id,2001002,1),(@id,2311001,1)":"INSERT INTO CharacterSkills(CharacterId,SkillId,Level) VALUES(@id,1002,1)";await sql.ExecuteNonQueryAsync();
            }
            var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);return(character,await repo.ConsumeTicketAsync(ticket.Ticket,1));
        }
        var aa=await Create(true);var bb=await Create(false);
        using var runtime=new FrameRuntime(content,new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?>{["Frame:Mode"]=mode}).Build(),NullLogger<FrameRuntime>.Instance,repo);
        await using var a=new SocialChecks.Player(runtime,aa.Character,aa.Admission);await using var b=new SocialChecks.Player(runtime,bb.Character,bb.Admission);
        long castSequence=0;
        AbilityInputIntent Intent(AbilityFull full,int skill)=>new(){OperationId=Guid.NewGuid(),Action=(int)AbilityAction.Cast,SkillId=skill,CastSequence=++castSequence,Direction=1,
            ExpectedStatsRevision=full.StatsRevision,ExpectedInventoryRevision=full.InventoryRevision,ExpectedSkillRevision=full.SkillRevision,ExpectedEffectRevision=full.EffectRevision};
        void Cast(SocialChecks.Player player,AbilityInputIntent intent)=>player.Send(PacketId.AbilityUse,new AbilityUse{Intent=intent,MapId=100000000,BaselineId=player.Baseline,SessionGeneration=31,OwnerEpoch=player.Epoch});
        async Task<AbilityFull> Execute(SocialChecks.Player player,AbilityInputIntent intent)
        {Cast(player,intent);var result=await player.Wait<AbilityResult>(result=>result.OperationId==intent.OperationId&&result.Status!="Pending");Check(result.Accepted,result.Code);return await player.Wait<AbilityFull>(full=>full.OperationId==intent.OperationId&&full.ServerTick>=result.ServerTick);}
        async Task Position(SocialChecks.Player player,int x,int y)
        {Check(runtime.TryEnqueueWorldPosition(new(player.SessionId,31,player.Epoch,100000000,x,y)),"권위 위치 설정");await player.Wait<MoveAck>(ack=>ack.State.X==x*256&&ack.State.Y==y*256);}
        try
        {
            await runtime.StartAsync(CancellationToken.None);await a.Init(content);await b.Init(content);
            var af=await a.Wait<AbilityFull>();var bf=await b.Wait<AbilityFull>();
            af=await Execute(a,Intent(af,2001002));var beginner=Intent(bf,1002);beginner.CastSequence=1;bf=await Execute(b,beginner);
            var create=a.Intent(4);Check((await a.Do(create)).Accepted,"파티 생성");a.Request();await a.Wait<SocialFull>(full=>full.Revision>create.ExpectedRevision);
            var invite=a.Intent(5,Guid.Parse(bb.Character.CharacterId));Check((await a.Do(invite)).Accepted,"파티 초대");b.Request();await b.Wait<SocialFull>(full=>full.Invitations.Any(i=>i.InvitationId==invite.OperationId));
            Check((await b.Do(b.Intent(6,invite:invite.OperationId))).Accepted,"파티 수락");a.Request();b.Request();await a.Wait<SocialFull>(full=>full.PartyMembers.Length==2);await b.Wait<SocialFull>(full=>full.PartyMembers.Length==2);
            var mob=a.Seen.OfType<SnapshotChunk>().SelectMany(chunk=>chunk.Actors).Last(actor=>actor.Kind==3);
            int mobX=a.Seen.OfType<ActorDelta>().LastOrDefault(delta=>delta.Slot==mob.Slot&&delta.Generation==mob.Generation)?.X??mob.X;
            await Position(a,mobX,300);await Position(b,mobX,300);
            af=await a.Wait<AbilityFull>(full=>full.Ailments.Length==5);bf=await b.Wait<AbilityFull>(full=>full.Ailments.Length==5);
            Check(af.Ailments.Select(ailment=>ailment.Kind).Distinct().Count()==5&&bf.Ailments.Select(ailment=>ailment.Kind).Distinct().Count()==5,"실제5종질병 설치 누락");
            await Position(a,450,100);await Position(b,450,100);
            // 실제 UI input을 통과해도 Weakness가 authoritative jump를 차단해야 한다.
            b.Send(PacketId.MoveInput,new MoveInput{InputSequence=1,ClientTick=runtime.Status.Tick,SessionGeneration=31,OwnerEpoch=b.Epoch,MapId=100000000,BaselineId=b.Baseline,Jump=true});
            var weak=await b.Wait<MoveAck>(ack=>ack.LastAcceptedInput==1);Check(weak.State.Y==100*256&&weak.State.Vy==0,"Weakness가 실제 점프를 허용했다");
            af=await a.Wait<AbilityFull>(full=>full.Ailments.Length==5&&full.EffectiveStats.Hp<af.EffectiveStats.Hp);
            bf=await b.Wait<AbilityFull>(full=>full.Ailments.Length==5&&full.EffectiveStats.Hp<bf.EffectiveStats.Hp);
            var sealedCast=Intent(af,2001002);Cast(a,sealedCast);
            var denied=await a.Wait<AbilityResult>(result=>result.OperationId==sealedCast.OperationId&&result.Status!="Pending");Check(!denied.Accepted&&denied.Code=="ability_sealed","Seal 시전거절");
            var deniedFull=await a.Wait<AbilityFull>(full=>full.OperationId==sealedCast.OperationId&&full.ServerTick>=denied.ServerTick);
            Check(deniedFull.EffectiveStats.Mp==af.EffectiveStats.Mp&&deniedFull.LastCastSequence==af.LastCastSequence,"Seal 거절이 비용/sequence를 변경했다");
            af=deniedFull;var dispel=Intent(af,2311001);var cured=await Execute(a,dispel);
            var shared=await b.Wait<AbilityFull>(full=>full.Ailments.Length==0&&full.EffectRevision>bf.EffectRevision);
            Check(cured.Ailments.Length==0&&cured.Buffs.Any(buff=>buff.SkillId==2001002)&&shared.Buffs.Any(buff=>buff.SkillId==1002),"Dispel이 자기/파티 질병을 남기거나 유익한buff를 제거했다");
            b.Send(PacketId.MoveInput,new MoveInput{InputSequence=2,ClientTick=runtime.Status.Tick,SessionGeneration=31,OwnerEpoch=b.Epoch,MapId=100000000,BaselineId=b.Baseline,Jump=true});
            var jump=await b.Wait<MoveAck>(ack=>ack.LastAcceptedInput==2);Check(jump.State.Y<100*256||jump.State.Vy<0,"cure 뒤 Weakness 점프차단이 남았다");
            a.Send(PacketId.AbilityQuery,new AbilityQuery{Intent=dispel,MapId=100000000,BaselineId=a.Baseline,SessionGeneration=31,OwnerEpoch=a.Epoch});
            var query=await a.Wait<AbilityResult>(result=>result.OperationId==dispel.OperationId&&result.Status=="Committed"&&result.ServerTick>cured.ServerTick);
            var queried=await a.Wait<AbilityFull>(full=>full.OperationId==dispel.OperationId&&full.ServerTick>=query.ServerTick);
            Check(queried.EffectiveStats.Mp==cured.EffectiveStats.Mp&&queried.Ailments.Length==0,"Dispel Query가 비용/질병을 재실행했다");
            var ready=await a.Wait<AbilityFull>(full=>full.LastCastSequence==cured.LastCastSequence&&full.Cooldowns.Length==0&&full.ServerTick>queried.ServerTick);
            var empty=await Execute(a,Intent(ready,2311001));Check(empty.Ailments.Length==0&&empty.EffectiveStats.Mp==ready.EffectiveStats.Mp-content.Abilities.Definition(2311001).Levels[0].MpCost,
                "무상태 Dispel 비용정책이 틀렸다");
            AbilityPoisonTickCommand captured;
            await using(var db=await sessions.OpenAsync(CancellationToken.None))
            {
                await using var sql=db.Connection.CreateCommand();sql.CommandText="SELECT WorkJson FROM AbilityPoisonOperations WHERE CharacterId=@id ORDER BY CreatedAt LIMIT 1";
                var p=sql.CreateParameter();p.ParameterName="@id";p.Value=Guid.Parse(aa.Character.CharacterId).ToString("N");sql.Parameters.Add(p);
                captured=JsonSerializer.Deserialize<AbilityPoisonTickCommand>((string)(await sql.ExecuteScalarAsync())!)!;
            }
            await repo.CommitPoisonTickAsync(captured);var durable=await repo.LoadAssetCharacterAsync(aa.Character.CharacterId);
            Check((durable.Abilities!.Ailments??[]).Length==0&&durable.BaseState.Hp==empty.EffectiveStats.Hp,"확정된 old DOT 재조회가 cure를 되돌리거나 HP를 재차감했다");
            a.Send(PacketId.LeaveWorld,new LeaveWorld());b.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await a.Wait<LeaveResult>()).Saved&&(await b.Wait<LeaveResult>()).Saved,"질병/cure 최종 저장");
        }
        finally{await runtime.StopAsync(CancellationToken.None);}
    }
}
