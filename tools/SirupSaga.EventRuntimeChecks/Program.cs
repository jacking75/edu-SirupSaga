using System.Data;
using Mmo.Data;
using MySqlConnector;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

var options = new DbOptions(); MySqlConnection? admin = null; string owned = "";
bool networkBoundaries=args.Contains("--network-boundaries");
using var networkDeadline=new CancellationTokenSource();
if(networkBoundaries)
{
    networkDeadline.CancelAfter(TimeSpan.FromSeconds(120));
    Environment.SetEnvironmentVariable("EventPerformanceScenario","Hotspot100");
    Environment.SetEnvironmentVariable("EventNodeLocations6503","[{\"WorldId\":1,\"ChannelId\":1,\"MapId\":100000000}]");
}
var networkToken=networkDeadline.Token;
try
{
    if(networkBoundaries&&string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("EventArtifactsRoot")))throw new PersistenceException("network_service_root_required");
    if (args.Contains("mysql"))
    {
        var connection = Environment.GetEnvironmentVariable("Database__ConnectionString") ?? Environment.GetEnvironmentVariable("ConnectionStrings__GameDatabase");
        if (string.IsNullOrWhiteSpace(connection)) throw new PersistenceException("connection_environment_missing");
        var builder = new MySqlConnectionStringBuilder(connection) { Database = "", UseAffectedRows = false }; admin = new(builder.ConnectionString); await admin.OpenAsync(networkToken);
        owned = "sirupsaga_event_runtime_verify_" + Guid.NewGuid().ToString("N")[..16];
        await using var create = admin.CreateCommand(); create.CommandText = $"CREATE DATABASE `{owned}` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin"; await create.ExecuteNonQueryAsync(networkToken);
        builder.Database = owned;
        // 여러 검증 서비스의 기본 pool100씩이 공유 MySQL80 연결 한도를 소진하지 않게 한다.
        // 실제 서비스에도 같은 DI 연결 문자열을 전달하며 서버 전역 설정을 변경하지 않는다.
        if(args.Contains("--performance")||networkBoundaries)builder.MaximumPoolSize=12;
        options.Provider = DbProviderKind.MySql; options.ConnectionString = builder.ConnectionString;
    }
    else
    {
        Directory.CreateDirectory("artifacts/event-runtime-checks");
        options.ConnectionString = "Data Source=" + Path.GetFullPath("artifacts/event-runtime-checks/" + Guid.NewGuid().ToString("N") + ".sqlite");
    }
    var sessions = PersistenceSetup.Create(options); var content = ContentCatalog.Load(Path.GetFullPath(Environment.GetEnvironmentVariable("EventContentRoot") ?? throw new PersistenceException("event_content_root_missing"))); var repo = new GameRepository(sessions, content.Items, content.Abilities);
    await repo.MigrateAsync(networkToken);
    var performanceSeeds=args.Contains("--performance")||networkBoundaries?await PerformanceChecks.Prepare(repo,sessions,networkBoundaries?100:int.Parse(Environment.GetEnvironmentVariable("EventBotCount")??"500"),networkToken):null;
    Console.WriteLine("Runtime phase protocol=" + ProtocolContract.Hash + " content=" + content.Hash + " abilities=" + content.Abilities.Version);
    await using var services = new Services(options,args.Contains("--trace"),args.Contains("--database-outage")); await services.StartAsync(networkToken);
    if(networkBoundaries)await PerformanceChecks.RunNetworkBoundaries(repo,sessions,content,services,performanceSeeds!,networkToken);
    else if(args.Contains("--lifecycle"))await LifecycleChecks.Run(repo,sessions,content,services);
    else if(performanceSeeds is not null)await PerformanceChecks.Run(repo,sessions,content,services,performanceSeeds);
    else if(args.Contains("--terminal-reentry"))await TerminalReentryChecks.Run(repo,sessions,content,services);
    else if(args.Contains("--world-npc"))await WorldNpcChecks.Run(repo,sessions,content,services);
    else if(args.Contains("--boats"))await BoatChecks.Run(repo,sessions,content,services);
    else if(args.Contains("--boss-timeout"))await BossTimeoutChecks.Run(repo,sessions,content,services);
    else if(args.Contains("--boss-phases"))await BossChecks.Run(repo,sessions,content,services);
    else if(args.Contains("--reactors"))await ReactorChecks.Run(repo,sessions,content,services);
    else await Checks.Run(repo, sessions, content, services,args.Contains("--abandoned"),args.Contains("--portal-exit"));
    Console.WriteLine("Event runtime " + sessions.Provider.Name + (networkBoundaries?" PASS: 실제100 WS 느린 수신자·입력 burst 격리·재입장·퇴장 저장":args.Contains("--lifecycle")?" PASS: 실제 Coordinator 복제본 lease 인계·같은 WS 복구·signed drain·최종 저장·정상 종료":args.Contains("--performance")?" PASS: 실제 WS 부하·입력 확인·소유권·퇴장 저장 검증(성능 목표 수용은 측정값으로 별도 판단)":args.Contains("--terminal-reentry")?" PASS: 종료된 보스맵 첫 baseline 이후 안전한 퇴장·두 사용자 재입장":args.Contains("--world-npc")?" PASS: 실제 외부 NPC 원자 보상·이동·낙하·현재 영수증·재접속":args.Contains("--boats")?" PASS: 실제 배 구매·탑승·출항·도착·현재 영수증 조회·선택 채널 유지":args.Contains("--boss-timeout")?" PASS: 실제 보스 timeout·원래 채널 퇴장·빈 맵 reset·재소환·원래 ID 효과0":args.Contains("--boss-phases")?" PASS: 실제 Pap/Zakum phase·팔 보호·중복 kill/소환 0":args.Contains("--reactors")?" PASS: 실제 리액액터 소환·원자 드롭 소비·현재 영수증 조회·중복 소환 0·SavedLeave":" PASS: 실제 PQ 입장·개인/단계 보상·현재 영수증 조회·전원 퇴장·자원 반환"));
    return 0;
}
catch (Exception error)
{
    Console.Error.WriteLine("Event runtime FAIL: " + error.GetType().Name + " " + (error is PersistenceException p ? p.Code : error is InventoryException i ? i.Code : error is AbilityException a ? a.Code : "") + (error is MySqlException sql ? " SQL " + sql.Number + " " + sql.SqlState : ""));
    Console.Error.WriteLine(error.StackTrace); return 1;
}
finally
{
    if (admin is not null)
    {
        if (owned.StartsWith("sirupsaga_event_runtime_verify_", StringComparison.Ordinal) && owned.Length == "sirupsaga_event_runtime_verify_".Length + 16 && admin.State == ConnectionState.Open)
        { await using var drop = admin.CreateCommand(); drop.CommandText = $"DROP DATABASE IF EXISTS `{owned}`"; await drop.ExecuteNonQueryAsync(); }
        await admin.DisposeAsync();
    }
}
