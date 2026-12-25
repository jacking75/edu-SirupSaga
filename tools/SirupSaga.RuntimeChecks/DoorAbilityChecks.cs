using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.GameNode;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static class DoorAbilityChecks
{
    static void Check(bool good,string code){if(!good)throw new InvalidOperationException("Door: "+code);}
    public static async Task RunAsync(bool candidate)
    {
        if(!candidate)Check(ContentCatalog.Load(Path.GetFullPath("content")).Abilities.Definition(2311002).Executable,"운영미지원");
        var content=ContentCatalog.Load(PassiveAbilityChecks.PrepareCandidate(additionalSkills:candidate?[2311002]:null,stationaryMob:true,doorReturnMap:100000001));
        foreach(string mode in new[]{"Single","Graph"})await Character(mode,content);
        Console.WriteLine("Door Single/Graph PASS: cast같은TX쌍/현재파티거리/양방향·원래Query이동0·재시전교체/탈퇴/만료/oldowner/로그아웃거절이다.");
    }
    static async Task Character(string mode,ContentCatalog content)
    {
        var sessions=PersistenceSetup.Create(new DbOptions{ConnectionString="Data Source="+Path.GetFullPath("artifacts/runtime-checks/door-"+Guid.NewGuid().ToString("N")+".sqlite")});
        var repo=new GameRepository(sessions,content.Items,content.Abilities);await repo.MigrateAsync();
        string? aCharacterId=null;
        async Task Sql(string query){await using var db=await sessions.OpenAsync(CancellationToken.None);await using var sql=db.Connection.CreateCommand();sql.CommandText=query;await sql.ExecuteNonQueryAsync();}
        async Task<long> OwnerRevision(){await using var db=await sessions.OpenAsync(CancellationToken.None);await using var sql=db.Connection.CreateCommand();sql.CommandText="SELECT Revision FROM Characters WHERE CharacterId='"+Guid.Parse(aCharacterId!).ToString("N")+"'";return Convert.ToInt64(await sql.ExecuteScalarAsync());}
        async Task<(CharacterView Character,ConsumedTicket Admission)> Create(bool caster)
        {
            string name="dr"+Guid.NewGuid().ToString("N")[..12],password=Guid.NewGuid().ToString("N");var account=await repo.RegisterAsync(name,password,true);await repo.LoginAsync(name,password);var character=await repo.CreateCharacterAsync(account.AccountId,name,1,new());string id=Guid.Parse(character.CharacterId).ToString("N");
            await Sql("UPDATE Characters SET Job="+(caster?231:0)+",Level=70,Hp=80,Mp=500,MaxHp=150,MaxMp=500,X=450,Y=100,FixedX=115200,FixedY=25600 WHERE CharacterId='"+id+"'");
            if(caster)await Sql("INSERT INTO CharacterSkills(CharacterId,SkillId,Level) VALUES('"+id+"',2311002,1)");
            var ticket=await repo.IssueTicketAsync(account.AccountId,1,character.CharacterId,1);return(character,await repo.ConsumeTicketAsync(ticket.Ticket,1));
        }
        var aa=await Create(true);var bb=await Create(false);var cc=await Create(false);
        aCharacterId=aa.Character.CharacterId;
        using var runtime=new FrameRuntime(content,new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string,string?>{["Frame:Mode"]=mode}).Build(),NullLogger<FrameRuntime>.Instance,repo);
        await using var a=new SocialChecks.Player(runtime,aa.Character,aa.Admission);await using var b=new SocialChecks.Player(runtime,bb.Character,bb.Admission);await using var c=new SocialChecks.Player(runtime,cc.Character,cc.Admission);
        try
        {
            await runtime.StartAsync(CancellationToken.None);await a.Init(content);await b.Init(content);await c.Init(content);var af=await a.Wait<AbilityFull>();await b.Wait<AbilityFull>();await c.Wait<AbilityFull>();
            int aMap=100000000;
            async Task<AbilityResult> Cast(long sequence)
            {
                var intent=new AbilityInputIntent{OperationId=Guid.NewGuid(),Action=(int)AbilityAction.Cast,SkillId=2311002,CastSequence=sequence,Direction=1,
                    ExpectedStatsRevision=af.StatsRevision,ExpectedInventoryRevision=af.InventoryRevision,ExpectedSkillRevision=af.SkillRevision,ExpectedEffectRevision=af.EffectRevision};
                a.Send(PacketId.AbilityUse,new AbilityUse{Intent=intent,MapId=aMap,BaselineId=a.Baseline,SessionGeneration=31,OwnerEpoch=a.Epoch});
                var result=await a.Wait<AbilityResult>(v=>v.OperationId==intent.OperationId&&v.Status!="Pending");af=await a.Wait<AbilityFull>(v=>v.OperationId==intent.OperationId&&v.ServerTick>=result.ServerTick);return result;
            }
            async Task<DoorResult> Door(SocialChecks.Player player,Guid instance,int map,Guid operation=default,bool query=false)
            {
                var request=new DoorUse{OperationId=operation==Guid.Empty?Guid.NewGuid():operation,DoorInstanceId=instance,Action=query?1:0,MapId=map,
                    BaselineId=player.Baseline,OwnerEpoch=player.Epoch,SessionGeneration=31};long tick=player.Seen.OfType<DoorResult>().Select(v=>v.ServerTick).DefaultIfEmpty().Max();
                player.Send(PacketId.DoorUse,request);return await player.Wait<DoorResult>(v=>v.OperationId==request.OperationId&&v.ServerTick>tick&&v.Status!="Pending");
            }
            async Task Enter(SocialChecks.Player player,int map)
            {
                var enter=await player.Wait<MapEnter>(v=>v.MapId==map&&v.BaselineId>player.Baseline);player.Baseline=enter.BaselineId;player.Epoch=enter.OwnerEpoch;
                await player.Wait<SnapshotChunk>(v=>v.MapId==map&&v.BaselineId==enter.BaselineId);
            }
            var firstCast=await Cast(1);Check(firstCast.Accepted,"문cast:"+firstCast.Code);var full=await a.Wait<DoorFull>(v=>v.Doors.Length==1);var door=full.Doors.Single();
            Check(door.MapId==100000000&&door.TargetMapId==100000001&&door.X==450&&door.Y==100,"source문");Check(af.EffectiveStats.Mp==494,"cast비용1회");
            var outsider=await Door(c,door.InstanceId,100000000);Check(!outsider.Accepted&&outsider.Code=="door_party_required","다른계정사용");
            Check((await c.Wait<DoorFull>(v=>v.Doors.Any(d=>d.InstanceId==door.InstanceId))).Doors.Single().CanUse==false,"원본문전체표시/사용권한분리");
            Check((await repo.LoadAssetCharacterAsync(cc.Character.CharacterId)).BaseState.MapId==100000000,"다른계정부분이동");
            var toTown=await Door(a,door.InstanceId,aMap);Check(toTown.Accepted,"owner출발");await Enter(a,100000001);aMap=100000001;
            var town=await a.Wait<DoorFull>(v=>v.MapId==aMap&&v.BaselineId==a.Baseline&&v.Doors.Length==1);Check(town.Doors.Single().TargetMapId==100000000&&town.Doors.Single().X==700,"town문");
            long beforeQuery=await OwnerRevision();
            Check((await Door(a,door.InstanceId,aMap,toTown.OperationId,true)).Accepted,"원래Query");Check(await OwnerRevision()==beforeQuery,"Query재이동/revision");
            var back=await Door(a,door.InstanceId,aMap);Check(back.Accepted,"owner복귀");await Enter(a,100000000);aMap=100000000;
            af=await a.Wait<AbilityFull>(v=>v.BaselineId==a.Baseline&&v.Cooldowns.Length==0);
            Check((await Door(a,door.InstanceId,aMap,toTown.OperationId)).Accepted,"원래IDreplay");Check((await repo.LoadAssetCharacterAsync(aa.Character.CharacterId)).BaseState.MapId==100000000,"원래ID재이동");
            var create=a.Intent(4);Check((await a.Do(create)).Accepted,"파티생성");a.Request();await a.Wait<SocialFull>(v=>v.Revision>create.ExpectedRevision);
            var invite=a.Intent(5,Guid.Parse(bb.Character.CharacterId));Check((await a.Do(invite)).Accepted,"초대");b.Request();await b.Wait<SocialFull>(v=>v.Invitations.Any(i=>i.InvitationId==invite.OperationId));
            Check((await b.Do(b.Intent(6,invite:invite.OperationId))).Accepted,"수락");a.Request();b.Request();await a.Wait<SocialFull>(v=>v.PartyMembers.Length==2);await b.Wait<SocialFull>(v=>v.PartyMembers.Length==2);
            Check((await b.Wait<DoorFull>(v=>v.Doors.Any(d=>d.InstanceId==door.InstanceId&&d.CanUse))).Doors.Length==1,"파티문사용가능표시");
            Check(runtime.TryEnqueueWorldPosition(new(b.SessionId,31,b.Epoch,100000000,100,100)),"거리fixture");await b.Wait<MoveAck>(v=>v.State.X==100*256);
            var far=await Door(b,door.InstanceId,100000000);Check(!far.Accepted&&far.Code=="door_too_far","거리무시");
            Check(runtime.TryEnqueueWorldPosition(new(b.SessionId,31,b.Epoch,100000000,450,100)),"가까운fixture");await b.Wait<MoveAck>(v=>v.State.X==450*256&&v.ServerTick>far.ServerTick);
            var member=await Door(b,door.InstanceId,100000000);Check(member.Accepted,"현재파티사용:"+member.Code);await Enter(b,100000001);
            Check((await Door(b,door.InstanceId,100000001)).Accepted,"파티복귀");await Enter(b,100000000);
            var recast=await Cast(2);Check(recast.Accepted,"재시전");var newer=await a.Wait<DoorFull>(v=>v.BaselineId==a.Baseline&&v.Doors.Length==1&&v.Doors[0].InstanceId!=door.InstanceId);var second=newer.Doors.Single();
            Check((await Door(b,door.InstanceId,100000000)).Code=="door_missing","이전쌍재사용");
            Check((await b.Do(b.Intent((int)SocialAction.PartyLeave))).Accepted,"탈퇴");Check((await Door(b,second.InstanceId,100000000)).Code=="door_party_required","탈퇴후문사용");
            AbilityOperationCommand original;await using(var db=await sessions.OpenAsync(CancellationToken.None)){await using var sql=db.Connection.CreateCommand();sql.CommandText="SELECT WorkJson FROM AbilityOperations WHERE OperationId='"+recast.OperationId.ToString("N")+"'";original=JsonSerializer.Deserialize<AbilityOperationCommand>((string)(await sql.ExecuteScalarAsync())!)!;}
            var saved=await repo.LoadAssetCharacterAsync(aa.Character.CharacterId);var command=new MysticDoorUseCommand(Guid.NewGuid(),second.InstanceId,original.Owner with{OwnerEpoch=original.Owner.OwnerEpoch+1},new(1,1,100000000,Guid.Empty),450,100,
                new(saved.BaseState.Hp,saved.BaseState.Mp),saved.BaseState.StatsRevision,saved.Inventory.Revision,saved.Abilities!.SkillRevision,saved.Abilities.EffectRevision);
            try{await repo.UseMysticDoorAsync(command);throw new InvalidOperationException("구owner가문을사용했다");}catch(PersistenceException error)when(error.Code=="lease_lost"){}
            await Sql("UPDATE MysticDoors SET ExpiresAt=1 WHERE InstanceId='"+second.InstanceId.ToString("N")+"'");
            Check((await Door(a,second.InstanceId,100000000)).Code=="door_expired_or_owner_offline","만료문");await a.Wait<DoorFull>(v=>v.ServerTick>newer.ServerTick&&v.Doors.Length==0);
            af=await a.Wait<AbilityFull>(v=>v.BaselineId==a.Baseline&&v.LastCastSequence==2&&v.Cooldowns.Length==0);var lastCast=await Cast(3);Check(lastCast.Accepted,"마지막문");var last=await a.Wait<DoorFull>(v=>v.ServerTick>=lastCast.ServerTick&&v.Doors.Length==1&&v.Doors[0].InstanceId!=second.InstanceId);
            a.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await a.Wait<LeaveResult>()).Saved,"owner로그아웃");
            var loggedOut=await Door(b,last.Doors[0].InstanceId,100000000);Check(loggedOut.Code=="door_expired_or_owner_offline","로그아웃후문사용:"+loggedOut.Code);
            Check((await repo.LoadMysticDoorsAsync(new(1,1,100000000,Guid.Empty))).Length==0,"로그아웃문영속복귀");
        }
        finally{await runtime.StopAsync(CancellationToken.None);}
    }
}
