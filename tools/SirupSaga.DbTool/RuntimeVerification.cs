using System.Diagnostics;
using System.Net;
using System.Security.Cryptography;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Persistence;

internal static class RuntimeVerification
{
    internal enum TransferBrowserMode { Channels, Maps, Recovery, Instances, DatabaseOutage, Drain }
    internal enum EventBrowserMode { Standard, Timeout, Crash, Reactor, KerningFull }
    internal static async Task RunAsync(DbOptions options, GameRepository repository, bool combat = false, bool inventory = false, bool npc = false, bool ability = false, bool social = false, bool economy = false, bool transfer = false, TransferBrowserMode transferMode = TransferBrowserMode.Channels, bool fieldEvent = false, EventBrowserMode eventMode = EventBrowserMode.Standard, bool cashPet = false, bool abilityExtended = false, bool community = false)
    {
        // 이벤트 인스턴스는 생산 World/coordinator와 분산 노드 계약을 사용한다.
        bool furniture=cashPet&&Environment.GetEnvironmentVariable("SIRUP_VERIFICATION_CASHPET_PHASE")=="furniture";
        bool sacks=inventory&&Environment.GetEnvironmentVariable("SIRUP_VERIFICATION_INVENTORY_PHASE")=="sacks";
        bool scriptedPortals=transfer&&transferMode==TransferBrowserMode.Maps&&Environment.GetEnvironmentVariable("SIRUP_VERIFICATION_TRANSFER_PHASE")=="script-portals";
        if (fieldEvent || abilityExtended || furniture || community || sacks) transfer = true;
        bool abilityWorldEffects=abilityExtended && Environment.GetEnvironmentVariable("SIRUP_VERIFICATION_ABILITY_PHASE")=="world-effects";
        bool eventTimeout = fieldEvent && eventMode == EventBrowserMode.Timeout;
        bool eventCrash = fieldEvent && eventMode == EventBrowserMode.Crash;
        bool eventReactor = fieldEvent && eventMode == EventBrowserMode.Reactor;
        bool eventKerningFull = fieldEvent && eventMode == EventBrowserMode.KerningFull;
        bool movementClock = fieldEvent && Environment.GetEnvironmentVariable("SIRUP_VERIFICATION_EVENT_PHASE") == "movement-clock";
        // CL28: 정식 클라이언트 E2E 여정(client/scripts/game/verify-game-journey.js). verify-<db>-game-runtime이 설정한다.
        bool gameJourney = Environment.GetEnvironmentVariable("SIRUP_VERIFICATION_GAME") == "journey";
        bool transferMap = transferMode == TransferBrowserMode.Maps, transferRecovery = transferMode == TransferBrowserMode.Recovery, transferInstance = transferMode == TransferBrowserMode.Instances, transferOutage = transferMode == TransferBrowserMode.DatabaseOutage;
        var root = FindRoot();
        var contentRoot = Path.GetFullPath(Environment.GetEnvironmentVariable("SIRUP_VERIFICATION_CONTENT_ROOT") ?? Path.Combine(root,"content"));
        var serviceArtifacts = Environment.GetEnvironmentVariable("SIRUP_VERIFICATION_SERVICE_ARTIFACTS");
        var eventScriptRoot = Environment.GetEnvironmentVariable("SIRUP_VERIFICATION_EVENT_SCRIPT_ROOT");
        var communityScriptRoot = Environment.GetEnvironmentVariable("SIRUP_VERIFICATION_COMMUNITY_SCRIPT_ROOT");
        var sackScriptRoot = Environment.GetEnvironmentVariable("SIRUP_VERIFICATION_SACK_SCRIPT_ROOT");
        if(sacks && (string.IsNullOrWhiteSpace(sackScriptRoot) || !File.Exists(Path.Combine(sackScriptRoot,"verify-sacks.js"))))
            throw new PersistenceException("sack_verification_codec_scripts_missing");
        var scriptedPortalScriptRoot=Environment.GetEnvironmentVariable("SIRUP_VERIFICATION_SCRIPT_PORTAL_SCRIPT_ROOT");
        var clientRoot = Path.GetFullPath(Environment.GetEnvironmentVariable("SIRUP_VERIFICATION_CLIENT_ROOT") ?? Path.Combine(root,"client"));
        var provider = options.Provider.ToString();
        var sessionName = "sirup-" + provider.ToLowerInvariant() + "-" + Guid.NewGuid().ToString("N")[..8];
        var serviceKey = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32));
        bool isolatedPorts=cashPet||abilityExtended||community||scriptedPortals||sacks;
        // 포트는 25041~25049만 쓴다(사용자 결정 2026-10-05). 예전 격리 세트(6500·6600대)는 범위 밖이라 없앴으므로 격리가 필요한 모드도 같은 표준 세트를 쓰며 로컬 서비스(start-local·start-distributed)를 끈 뒤 실행한다.
        int apiPort=25042,gatewayPort=25043,nodePort=25045,transportPort=25044,vitePort=25041,nodeBPort=25047,nodeBTransport=25046,worldPort=25048;
        if(transferOutage && options.Provider!=DbProviderKind.MySql)throw new PersistenceException("database_proxy_requires_mysql");
        var sqlTarget = transferOutage ? new MySqlConnector.MySqlConnectionStringBuilder(options.ConnectionString) : null;
        await using var sqlProxy = transferOutage ? new DatabaseProxy(sqlTarget!.Server,checked((int)sqlTarget.Port),25049) : null;
        sqlProxy?.Start();
        var processes = new List<Process>();
        var services = new List<Process>();
        var serviceDiagnostics = new System.Collections.Concurrent.ConcurrentQueue<string>();
        var serviceEndpoints = new Dictionary<int, (string Name, string Dll, Dictionary<string,string> Environment, Process Process)>();
        var runtimeEnvironment = new Dictionary<string, string>
        {
            ["ASPNETCORE_ENVIRONMENT"] = "Development", ["Database__Provider"] = provider, ["Database__ConnectionString"] = options.ConnectionString,
            ["SirupSaga__ServiceKey"] = serviceKey, ["ContentCatalogRoot"] = contentRoot
        };
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(2) };
        if(isolatedPorts){runtimeEnvironment["Api__BaseUrl"]=$"http://127.0.0.1:{apiPort}";runtimeEnvironment["Api__Origins"]=$"http://127.0.0.1:{vitePort}";runtimeEnvironment["Gateway__Origins"]=$"http://127.0.0.1:{vitePort}";runtimeEnvironment["Node__Port"]=transportPort.ToString();runtimeEnvironment["SIRUP_VITE_API"]=$"http://127.0.0.1:{apiPort}";runtimeEnvironment["SIRUP_VITE_GATEWAY"]=$"ws://127.0.0.1:{gatewayPort}";}
        var statusPath = Path.Combine(root, ".runtime", "db-runtime-verification-" + provider.ToLowerInvariant() + (sacks ? "-sacks" : community ? "-community" : abilityExtended ? "-ability-extended" : cashPet ? "-cashpet" : fieldEvent ? "-event" : transferOutage ? "-transfer-outage" : transferInstance ? "-transfer-instance" : transferRecovery ? "-transfer-recovery" : transferMap ? "-transfer-map" : transfer ? "-transfer" : economy ? "-economy" : social ? "-social" : ability ? "-ability" : npc ? "-npc" : inventory ? "-inventory" : combat ? "-combat" : "") + ".json");
        async Task Status(string stage) => await File.WriteAllTextAsync(statusPath, JsonSerializer.Serialize(new { provider, stage, browserMode = Environment.GetEnvironmentVariable("SIRUP_BROWSER_HEADLESS") == "1" ? "msedge-headless" : "msedge-headed", timestamp = DateTimeOffset.UtcNow.ToString("O") }));
        var ports = transfer ? new[] { apiPort, gatewayPort, transportPort, nodePort, nodeBTransport, nodeBPort, worldPort, vitePort } : new[] { apiPort, gatewayPort, transportPort, nodePort, vitePort };
        if (System.Net.NetworkInformation.IPGlobalProperties.GetIPGlobalProperties().GetActiveTcpListeners().Any(listener => ports.Contains(listener.Port)))
            throw new PersistenceException("runtime_ports_occupied");
        foreach (var port in transfer ? new[] { apiPort, gatewayPort, nodePort, nodeBPort, worldPort, vitePort } : new[] { apiPort, gatewayPort, nodePort, vitePort })
            try
            {
                using var response = await http.GetAsync($"http://127.0.0.1:{port}/health");
                throw new PersistenceException("runtime_ports_occupied");
            }
            catch (HttpRequestException) { }
            catch (TaskCanceledException) { }
        try
        {
            Directory.CreateDirectory(Path.Combine(root, ".runtime"));
            await Status("starting-services");
            await StartServices();
            var vite = Start("node", [Path.Combine(clientRoot, "node_modules", "vite", "bin", "vite.js"), clientRoot, "--host", "127.0.0.1", "--port", vitePort.ToString(), "--strictPort", "--mode", "verification"], root, runtimeEnvironment);
            processes.Add(vite);
            await Ready($"http://127.0.0.1:{vitePort}/", vite, false);
            await Status("opening-browser");
            Console.WriteLine($"{provider} 격리 API/Gateway/{(transfer ? "World/GameNode 2개" : "GameNode")}/Vite가 준비되었다. 실제 브라우저 검증을 시작한다.");
            var openArguments = new List<string> { "open", $"http://127.0.0.1:{vitePort}/dev/", "--browser=msedge" };
            if (Environment.GetEnvironmentVariable("SIRUP_BROWSER_HEADLESS") != "1") openArguments.Add("--headed");
            await Browser([.. openArguments]); // CL28: 기존 검사 도구는 /dev/, 정식 클라이언트는 /
            if(gameJourney)
            {
                await Status("browser-game-journey");
                Directory.CreateDirectory(Path.Combine(root,".runtime","visual","current"));
                var journey=await Browser("run-code","--filename="+Path.Combine(root,"client","scripts","game","verify-game-journey.js"));
                using var proof=FeatureResult(journey);
                var directory=Path.Combine(root,".runtime","game-journey-"+provider.ToLowerInvariant());Directory.CreateDirectory(directory);
                await File.WriteAllTextAsync(Path.Combine(directory,"browser.json"),JsonSerializer.Serialize(new{provider,result=proof.RootElement},new JsonSerializerOptions{WriteIndented=true}));
                await Status("game-journey-passed");return;
            }
            await Status("browser-entry-checks");
            if(!isolatedPorts)await Browser("run-code", "--filename=" + Path.Combine(root, "client", "scripts", "verify-browser.js"));
            if(scriptedPortals)
            {
                var preparation=await Browser("run-code","--filename="+Path.Combine(root,"client","scripts","verify-cashpet-prepare.js"));
                await ScriptPortalRuntimeFixture.InstallAsync(options,repository,preparation);
            }
            else if(cashPet){var preparation=await Browser("run-code","--filename="+Path.Combine(root,"client","scripts","verify-cashpet-prepare.js"));await CashPetRuntimeFixture.InstallAsync(options,repository,preparation,contentRoot);if(furniture)await FurnitureRuntimeFixture.InstallAsync(options,repository,preparation,contentRoot);}
            if(community)
            {
                await Status("browser-community-prepare");
                var preparation=await Browser("run-code","--filename="+Path.Combine(root,"client","scripts","verify-community-prepare.js"));
                await CommunityRuntimeFixture.InstallAsync(options,repository,preparation);
            }
            else if(sacks)
            {
                await Status("browser-sacks-prepare");
                var preparation=await Browser("run-code","--filename="+Path.Combine(root,"client","scripts","verify-sacks-prepare.js"));
                await SackRuntimeFixture.InstallAsync(options,repository,preparation,contentRoot);
            }
            else if(abilityExtended)
            {
                var preparation=await Browser("run-code","--filename="+Path.Combine(root,"client","scripts","verify-ability-extended-prepare.js"));
                await AbilityExtendedRuntimeFixture.InstallAsync(options,repository,preparation,contentRoot,abilityWorldEffects);
            }
            else if(fieldEvent)
            {
                await Status("browser-event-prepare");
                var preparation = await Browser("run-code", "--filename=" + Path.Combine(root, "client", "scripts", "verify-event-prepare.js"));
                await EventRuntimeFixture.InstallAsync(options, repository, root, preparation, contentRoot, eventReactor, eventKerningFull);
            }
            else if(economy || transferInstance || transferOutage)
            {
                await Status("browser-economy-prepare");
                var preparation = await Browser("run-code", "--filename=" + Path.Combine(root, "client", "scripts", "verify-economy-prepare.js"));
                await EconomyRuntimeFixture.InstallAsync(options, repository, root, preparation);
            }
            else if(!cashPet && !scriptedPortals && (ability || transfer))
            {
                await Status(transfer ? "browser-transfer-prepare" : "browser-ability-prepare");
                var preparation=await Browser("run-code","--filename="+Path.Combine(root,"client","scripts","verify-ability-prepare.js"));
                await AbilityRuntimeFixture.InstallAsync(options,repository,root,preparation,transfer,transferMap);
            }
            else if(npc)
            {
                await Status("browser-npc-prepare");
                var preparation=await Browser("run-code","--filename="+Path.Combine(root,"client","scripts","verify-npc-prepare.js"));
                await NpcRuntimeFixture.InstallAsync(options,repository,root,preparation);
            }
            else if (inventory)
            {
                await Status("browser-inventory-prepare");
                var preparation = await Browser("run-code", "--filename=" + Path.Combine(root, "client", "scripts", "verify-inventory-prepare.js"));
                await InventoryRuntimeFixture.InstallAsync(options, repository, root, preparation);
            }
            else if (combat)
            {
                await Status("browser-combat-prepare");
                var preparation = await Browser("run-code", "--filename=" + Path.Combine(root, "client", "scripts", "verify-combat-prepare.js"));
                await InventoryRuntimeFixture.InstallAsync(options, repository, root, preparation, combat: true);
            }
            await Status(community ? "browser-community-checks" : fieldEvent ? "browser-event-checks" : transfer ? "browser-transfer-checks" : economy ? "browser-economy-checks" : social ? "browser-social-checks" : ability ? "browser-ability-checks" : npc ? "browser-npc-checks" : inventory ? "browser-inventory-checks" : combat ? "browser-combat-checks" : "browser-movement-checks");
            if(eventTimeout) await Browser("run-code", "--filename=" + Path.Combine(root,"client","scripts","verify-event-timeout-mode.js"));
            if(eventCrash) await Browser("run-code", "--filename=" + Path.Combine(root,"client","scripts","verify-event-crash-mode.js"));
            if(eventKerningFull) await Browser("run-code", "--filename=" + Path.Combine(root,"client","scripts","verify-event-full-mode.js"));
            var featureResult = await Browser("run-code", "--filename=" + (scriptedPortals?ScriptPortalFile("verify-scripted-portals.js"):Path.Combine(root, "client", "scripts", movementClock ? "verify-movement-clock.js" : sacks ? "verify-sacks.js" : community ? "verify-community.js" : furniture ? "verify-furniture.js" : abilityWorldEffects ? "verify-ability-world-effects.js" : abilityExtended ? "verify-ability-extended.js" : cashPet ? "verify-cashpet.js" : eventReactor ? "verify-reactor.js" : fieldEvent ? "verify-event.js" : transferInstance || transferOutage ? "verify-transfer-instance-before.js" : transferRecovery ? "verify-transfer-crash-before.js" : transferMap ? "verify-transfer-map.js" : transfer ? "verify-transfer.js" : economy ? "verify-economy.js" : social ? "verify-social.js" : ability ? "verify-ability.js" : npc ? "verify-npc.js" : inventory ? "verify-inventory.js" : combat ? "verify-combat.js" : "verify-movement.js")));
            if(movementClock)
            {
                using var proof=FeatureResult(featureResult);
                var directory=Path.Combine(root,".runtime","movement-clock-browser-"+provider.ToLowerInvariant());Directory.CreateDirectory(directory);
                await File.WriteAllTextAsync(Path.Combine(directory,"browser.json"),JsonSerializer.Serialize(new{provider,result=proof.RootElement},new JsonSerializerOptions{WriteIndented=true}));
                File.Copy(Path.Combine(root,".runtime","movement-clock-browser.png"),Path.Combine(directory,"browser.png"),true);
                await Status("movement-clock-passed");return;
            }
            if(scriptedPortals)
            {
                await SaveFeatureEvidence("fm",featureResult);
                foreach(var phase in new[]{"pap","zakum","pianus"})
                {
                    await ScriptPortalRuntimeFixture.ShiftAsync(options,featureResult,phase);
                    featureResult=await Browser("run-code","--filename="+ScriptPortalFile("verify-scripted-portals-"+phase+".js"));
                    await SaveFeatureEvidence(phase,featureResult);
                }
            }
            if(community)
            {
                await SaveFeatureEvidence("entry",featureResult);
                foreach(var step in new[]{"gomoku","card-start"})
                {
                    await Status("browser-community-"+step);featureResult=await CommunityStep(step,new{});
                    await SaveFeatureEvidence(step,featureResult);
                }
                using(var started=FeatureResult(featureResult))
                {
                    var roomId=Guid.Parse(started.RootElement.GetProperty("roomId").GetString()!);
                    var pairs=await CommunityRuntimeFixture.ReadCardPairsAsync(options,roomId);
                    await SaveFeatureEvidence("card",await CommunityStep("card-pairs",new{pairs}));
                }
                foreach(var step in new[]{"conversation","admin-world","admin-loss","admin-reconnect","before-restart"})
                {
                    await Status("browser-community-"+step);featureResult=await CommunityStep(step,new{});
                    await SaveFeatureEvidence(step,featureResult);
                }
            }
            if(eventTimeout)
            {
                await SaveFeatureEvidence("before-timeout",featureResult);
                using var entered=FeatureResult(featureResult); string leader=entered.RootElement.GetProperty("characterIds")[0].GetString()!;
                var checkpoint=await repository.LoadCharacterEventAsync(Guid.Parse(leader))??throw new PersistenceException("event_timeout_fixture_checkpoint_missing");
                var shortened=checkpoint with{State=checkpoint.State with{Deadline=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()+4000}};
                await using(var session=await PersistenceSetup.Create(options).OpenAsync(CancellationToken.None))
                {
                    await using var command=session.Connection.CreateCommand();command.CommandText="UPDATE PartyEvents SET CheckpointJson=@json WHERE EventId=@id AND Generation=@generation AND Revision=@revision AND Status='Active'";
                    foreach(var value in new (string Name,object Value)[]{("@json",JsonSerializer.Serialize(shortened)),("@id",checkpoint.State.EventId.ToString("N")),("@generation",checkpoint.State.Generation),("@revision",checkpoint.State.Revision)})
                    {var parameter=command.CreateParameter();parameter.ParameterName=value.Name;parameter.Value=value.Value;command.Parameters.Add(parameter);}
                    if(await command.ExecuteNonQueryAsync()!=1)throw new PersistenceException("event_timeout_fixture_changed");
                }
                await Status("browser-actual-event-deadline-poll-timeout-exits");
                featureResult=await Browser("run-code","--filename="+Path.Combine(root,"client","scripts","verify-event-timeout-after.js"));
                await Until(async()=>await Scalar("SELECT COUNT(*) FROM PartyEventExits WHERE Acknowledged=0")==0,TimeSpan.FromSeconds(10),"event_timeout_exit_ack_pending");
                if(await Scalar("SELECT COUNT(*) FROM PartyEvents WHERE Status='TimedOut'")!=1 || await Scalar("SELECT COUNT(*) FROM PartyEventMembers WHERE Status='Active' OR Status='ExitPending'")!=0)throw new PersistenceException("event_timeout_durable_state_invalid");
            }
            if(eventReactor)
            {
                await SaveFeatureEvidence("reactor",featureResult);
                await Status("browser-reactor-actual-pap-three-phase-combat");
                for(int phase=0;phase<3;phase++)
                {
                    await Status("browser-reactor-actual-pap-phase-"+phase);
                    featureResult=await Browser("run-code","--filename="+Path.Combine(root,"client","scripts","verify-reactor-combat.js"));
                    await SaveFeatureEvidence("boss-phase-"+phase,featureResult);
                }
                if(await Scalar("SELECT COUNT(*) FROM ReactorOperations")!=1 || await Scalar("SELECT COUNT(*) FROM CombatKills")!=3)throw new PersistenceException("reactor_or_pap_effect_count_invalid");
            }
            if(eventKerningFull)
            {
                await SaveFeatureEvidence("entry",featureResult);
                using var entered=FeatureResult(featureResult);
                var ids=entered.RootElement.GetProperty("characterIds").EnumerateArray().Select(value=>Guid.Parse(value.GetString()!)).ToArray();
                var checkpoint=await repository.LoadCharacterEventAsync(ids[0])??throw new PersistenceException("event_full_checkpoint_missing");
                var roles=new[]{"leader","member-a","member-b","member-c"};
                var questions=checkpoint.Questions.Select(question=>new{role=roles[Array.IndexOf(ids,question.CharacterId)],quantity=question.Question.Answer}).ToArray();
                for(int member=1;member<4;member++)
                {
                    await Status("browser-pq-native-coupon-farm-"+member);
                    featureResult=await FullFarm("farm",new{questions},"coupon-farm-"+member);await SaveFeatureEvidence("coupon-farm-"+member,featureResult);
                }
                await Status("browser-pq-native-pass-trade-and-first-stage");
                featureResult=await FullStep("trade-stage",new{});await SaveFeatureEvidence("trade-stage",featureResult);
                using var geometry=JsonDocument.Parse(await File.ReadAllTextAsync(Path.Combine(contentRoot,"rules","event-maps.json")));
                foreach(int map in new[]{103000801,103000802,103000803})
                {
                    // 소유 검증 DB의 RNG만 읽는다. checkpoint나 actor 위치를 수정하지 않는다.
                    checkpoint=await repository.LoadCharacterEventAsync(ids[0])??throw new PersistenceException("event_full_checkpoint_missing");
                    var answer=checkpoint.Patterns.Single(value=>value.MapId==map).Answer;
                    var areas=geometry.RootElement.GetProperty("puzzles").EnumerateArray().Single(value=>value.GetProperty("mapId").GetInt32()==map).GetProperty("areas").EnumerateArray().ToArray();
                    var positions=areas.Where(area=>answer[area.GetProperty("index").GetInt32()]=='1').Select(area=>new{x=area.GetProperty("x").GetInt32()+area.GetProperty("width").GetInt32()/2,y=area.GetProperty("feetY").GetInt32()}).ToArray();
                    await Status("browser-pq-actual-authoritative-puzzle-"+map);
                    featureResult=await FullStep("puzzle",new{positions,exp=SirupSaga.Content.EventPuzzleRules.Requirement(SirupSaga.Content.PartyEventKind.Alley,map).ExpPerMember});
                    await SaveFeatureEvidence("puzzle-"+map,featureResult);
                }
                await Status("browser-pq-actual-final-combat-and-personal-prizes");
                featureResult=await FullFarm("final-farm",new{},"final-farm");await SaveFeatureEvidence("final-farm",featureResult);
                featureResult=await FullStep("final-clear",new{});await SaveFeatureEvidence("final-clear",featureResult);
                for(int member=0;member<4;member++)
                {
                    featureResult=await FullStep("final-prize",new{index=member});await SaveFeatureEvidence("final-prize-"+member,featureResult);
                }
                featureResult=await FullStep("final-leave",new{});await SaveFeatureEvidence("final",featureResult);
                await Until(async()=>await Scalar("SELECT COUNT(*) FROM PartyEventExits WHERE Acknowledged=0")==0,TimeSpan.FromSeconds(10),"event_full_exit_ack_pending");
                if(await Scalar("SELECT COUNT(*) FROM PartyEventMembers WHERE Status='Active' OR Status='ExitPending'")!=0 ||
                    await Scalar("SELECT COUNT(*) FROM PartyEventRewards")!=20 ||
                    await Scalar("SELECT COUNT(*) FROM PartyEventPersonalRewards WHERE Kind='CouponPass'")!=3 ||
                    await Scalar("SELECT COUNT(*) FROM PartyEventPersonalRewards WHERE Kind='AlleyPrize'")!=4)
                    throw new PersistenceException("event_full_member_or_reward_count_invalid");
            }
            if(eventCrash)
            {
                await SaveFeatureEvidence("before-crash",featureResult);
                await Status("killing-actual-event-owner-and-gateway");
                foreach(int port in new[]{25045,25043}){await Stop(serviceEndpoints[port].Process);services.Remove(serviceEndpoints[port].Process);}
                await Status("waiting-event-owner-expiry");await Task.Delay(TimeSpan.FromSeconds(15));
                await RestartService(25045);await RestartService(25043);
                await Status("browser-event-crash-explicit-channel-current-assets-query");
                featureResult=await Browser("run-code","--filename="+Path.Combine(root,"client","scripts","verify-event-crash-after.js"));
                await Until(async()=>await Scalar("SELECT COUNT(*) FROM PartyEventExits WHERE Acknowledged=0")==0,TimeSpan.FromSeconds(10),"event_crash_exit_ack_pending");
                if(await Scalar("SELECT COUNT(*) FROM PartyEvents WHERE Status='CrashedClosed'")!=1 || await Scalar("SELECT COUNT(*) FROM PartyEventMembers WHERE Status='Active' OR Status='ExitPending'")!=0)throw new PersistenceException("event_crash_durable_state_invalid");
            }
            if(transferOutage)
            {
                using var initial=FeatureResult(featureResult);var characterId=initial.RootElement.GetProperty("characterId").GetString()!;
                var epoch=long.Parse(initial.RootElement.GetProperty("ownerEpoch").GetString()!,System.Globalization.CultureInfo.InvariantCulture);
                var assets=await repository.LoadAssetCharacterAsync(characterId);
                var source=await repository.ResolveMapRouteAsync(new(1,1,100000000,Guid.Empty));var target=await repository.ResolveMapRouteAsync(new(1,2,100000000,Guid.Empty));
                sqlProxy!.SetAvailable(false);await Status("actual-node-a-mysql-tcp-outage");
                await Browser("run-code","--filename="+Path.Combine(root,"client","scripts","verify-transfer-outage-observe.js"));
                await Until(async()=>await Scalar("SELECT COUNT(*) FROM GameNodes WHERE NodeId='browser-node-a' AND HeartbeatUntil<="+DateTimeOffset.UtcNow.ToUnixTimeMilliseconds())==1,TimeSpan.FromSeconds(25),"browser_node_heartbeat_not_expired");
                var newMap=await repository.AcquireMapLeaseAsync(target.Node.Identity,source.Location);
                if(newMap.OwnerEpoch<=source.OwnerEpoch)throw new PersistenceException("outage_browser_map_epoch_not_fenced");
                try{await repository.SaveAndReleaseAsync(characterId,epoch,assets.BaseState with{Mesos=1},Guid.NewGuid().ToString("D"));throw new PersistenceException("outage_browser_old_save_allowed");}
                catch(PersistenceException error)when(error.Code is "node_lease_lost" or "map_lease_lost" or "lease_lost"){}
                await repository.CleanupExpiredAsync();await Status("browser-outage-explicit-channel-reentry");
                featureResult=await Browser("run-code","--filename="+Path.Combine(root,"client","scripts","verify-transfer-outage-reentry.js"));
                await SaveFeatureEvidence("outage",featureResult);
                sqlProxy.SetAvailable(true);await Status("restored-old-node-db-no-authority");
                await Until(async()=>{using var response=await http.GetAsync("http://127.0.0.1:25045/health");using var json=JsonDocument.Parse(await response.Content.ReadAsStringAsync());return json.RootElement.GetProperty("sessions").GetInt32()==0;},TimeSpan.FromSeconds(10),"browser_old_node_actor_survived");
                if((await repository.LoadAssetCharacterAsync(characterId)).BaseState.Mesos!=assets.BaseState.Mesos)throw new PersistenceException("browser_old_save_overwrote_assets");
                await Stop(serviceEndpoints[25045].Process);services.Remove(serviceEndpoints[25045].Process);await RestartService(25045);
                await Until(async()=>await Scalar("SELECT COUNT(*) FROM GameNodes WHERE NodeId='browser-node-a' AND HeartbeatUntil>"+DateTimeOffset.UtcNow.ToUnixTimeMilliseconds())==1,TimeSpan.FromSeconds(8),"browser_fresh_node_not_registered");
                var freshSource=await repository.ResolveBootstrapNodeAsync(1);
                if(freshSource.Identity.NodeId!=source.Node.Identity.NodeId || freshSource.Identity.Incarnation==source.Node.Identity.Incarnation)throw new PersistenceException("browser_outage_old_incarnation_reused");
                await Signed(25048,"/internal/nodes/drain",new{node=freshSource.Identity,draining=true});
                await Signed(25048,"/internal/nodes/drain",new{node=target.Node.Identity,draining=true});
                await Until(async()=>await Scalar("SELECT COUNT(*) FROM MapLeases WHERE WorldId=1 AND ChannelId=2 AND MapId=100000001 AND LeaseUntil=0")==1,TimeSpan.FromSeconds(8),"browser_drain_empty_map_not_released");
                if(await Scalar("SELECT COUNT(*) FROM MapLeases WHERE WorldId=1 AND MapId=100000000 AND ChannelId IN(1,2) AND OwnerNodeId='browser-node-b' AND LeaseUntil>"+DateTimeOffset.UtcNow.ToUnixTimeMilliseconds())!=2)throw new PersistenceException("browser_drain_released_active_map");
                await Status("browser-drain-active-ui-new-route-rejected");
                featureResult=await Browser("run-code","--filename="+Path.Combine(root,"client","scripts","verify-transfer-outage-drain.js"));
                await Until(async()=>await Scalar("SELECT COUNT(*) FROM MapLeases WHERE OwnerNodeId='browser-node-b' AND LeaseUntil>"+DateTimeOffset.UtcNow.ToUnixTimeMilliseconds())==0,TimeSpan.FromSeconds(8),"browser_drain_final_map_not_released");
            }
            if (transferInstance)
            {
                using var initial = FeatureResult(featureResult);
                var characterId = Guid.Parse(initial.RootElement.GetProperty("characterId").GetString()!);
                long oldEpoch = long.Parse(initial.RootElement.GetProperty("ownerEpoch").GetString()!, System.Globalization.CultureInfo.InvariantCulture);
                var counts = await repository.GetChannelsAsync(1);
                var remote = await repository.ResolveMapRouteAsync(new(1,2,100000000,Guid.Empty));
                var instanceId = Guid.NewGuid(); var instanceMap = await repository.AcquireMapLeaseAsync(remote.Node.Identity,new(1,1,100000000,instanceId));
                await Capacity("UPDATE Channels SET Capacity=Active+Pending,Revision=Revision+1 WHERE WorldId=1 AND ChannelId=2");
                await Signed(25045,"/internal/world/place",new {operationId=Guid.NewGuid(),characterId,ownerEpoch=oldEpoch,mapId=100000000,x=450,y=100,instanceId});
                await Status("browser-remote-instance-channel-guard");
                var entered = await Browser("run-code","--filename="+Path.Combine(root,"client","scripts","verify-transfer-instance-enter.js"));
                await SaveFeatureEvidence("instance",entered);
                using var current = FeatureResult(entered);
                var actualInstance = Guid.Parse(current.RootElement.GetProperty("instanceId").GetString()!);
                var rejectedId = Guid.Parse(current.RootElement.GetProperty("rejectedTransferId").GetString()!);
                var newEpoch = long.Parse(current.RootElement.GetProperty("ownerEpoch").GetString()!,System.Globalization.CultureInfo.InvariantCulture);
                var instanceCounts=await repository.GetChannelsAsync(1);
                if(actualInstance!=instanceId || newEpoch<=oldEpoch || await repository.QueryTransferAsync(rejectedId)!=null || instanceCounts.Any(value=>value.Pending!=0 || value.Active!=counts.Single(before=>before.ChannelId==value.ChannelId).Active))
                    throw new PersistenceException("instance_browser_scope_or_rejected_receipt");
                await Signed(25047,"/internal/world/place",new {operationId=Guid.NewGuid(),characterId,ownerEpoch=newEpoch,mapId=100000000,x=450,y=100,instanceId=Guid.Empty});
                await Status("browser-instance-exit-authoritative-full-channel");
                featureResult = await Browser("run-code","--filename="+Path.Combine(root,"client","scripts","verify-transfer-instance-exit.js"));
                using var exited = FeatureResult(featureResult);
                var fullId = Guid.Parse(exited.RootElement.GetProperty("rejectedTransferId").GetString()!);
                var finalCounts=await repository.GetChannelsAsync(1);
                if(await repository.QueryTransferAsync(fullId)!=null || finalCounts.Any(value=>value.Pending!=0 || value.Active!=0) || counts.Sum(value=>value.Active+value.Pending)!=3)
                    throw new PersistenceException("instance_full_browser_receipt_or_counter");
                await Capacity("UPDATE Channels SET Capacity=100,Revision=Revision+1 WHERE WorldId=1 AND ChannelId=2");
            }
            if (transferRecovery)
            {
                await SaveFeatureEvidence("before-crash", featureResult);
                await Status("killing-actual-target-and-gateway");
                foreach (int port in new[] {25045,25043}) { await Stop(serviceEndpoints[port].Process); services.Remove(serviceEndpoints[port].Process); }
                await Status("waiting-crashed-owner-lease-expiry");
                await Task.Delay(TimeSpan.FromSeconds(15));
                await RestartService(25045); await RestartService(25043);
                await Status("browser-original-transfer-id-native-resume");
                featureResult = await Browser("run-code", "--filename=" + Path.Combine(root,"client","scripts","verify-transfer-crash-after.js"));
            }
            if(abilityWorldEffects)
            {
                using var initial=FeatureResult(featureResult);var characterId=Guid.Parse(initial.RootElement.GetProperty("characterId").GetString()!);
                var oldEpoch=long.Parse(initial.RootElement.GetProperty("ownerEpoch").GetString()!,System.Globalization.CultureInfo.InvariantCulture);
                var remote=await repository.ResolveMapRouteAsync(new(1,2,100000000,Guid.Empty));var instanceId=Guid.NewGuid();
                await repository.AcquireMapLeaseAsync(remote.Node.Identity,new(1,1,100000000,instanceId));
                await Signed(nodePort,"/internal/world/place",new{operationId=Guid.NewGuid(),characterId,ownerEpoch=oldEpoch,mapId=100000000,x=450,y=100,instanceId});
                var instanceResult=await Browser("run-code","--filename="+Path.Combine(root,"client","scripts","verify-ability-world-effects-instance.js"));
                await SaveFeatureEvidence("instance",instanceResult);using var entered=FeatureResult(instanceResult);
                var instanceEpoch=long.Parse(entered.RootElement.GetProperty("ownerEpoch").GetString()!,System.Globalization.CultureInfo.InvariantCulture);
                if(Guid.Parse(entered.RootElement.GetProperty("instanceId").GetString()!)!=instanceId||instanceEpoch<=oldEpoch)throw new PersistenceException("ability_instance_scope_mismatch");
                await Signed(nodeBPort,"/internal/world/place",new{operationId=Guid.NewGuid(),characterId,ownerEpoch=instanceEpoch,mapId=100000000,x=450,y=100,instanceId=Guid.Empty});
                await SaveFeatureEvidence("returned",await Browser("run-code","--filename="+Path.Combine(root,"client","scripts","verify-ability-world-effects-return.js")));
            }
            if (community || cashPet || ability || social || economy || transfer) await SaveFeatureEvidence("browser", featureResult);
            if(sacks)await SackRuntimeFixture.VerifyAsync(options,repository,featureResult);
            await Status("browser-before-restart");
            Console.WriteLine($"{provider} 실제 브라우저 등록·필수 채널 선택·Gateway 입장·퇴장 검증 PASS다.");
            if (!cashPet && !transfer && !economy && !social && !ability && !npc && !combat && !inventory) await Browser("run-code", "--filename=" + Path.Combine(root, "client", "scripts", "verify-restart-before.js"));
            await StopServices();
            await Status("restarting-services");
            if (transfer) await Task.Delay(TimeSpan.FromSeconds(15)); // 이전 node/coordinator lease가 만료된 뒤 새 incarnation으로 시작한다.
            await StartServices();
            await Status("browser-after-restart");
            var restartResult = await Browser("run-code", "--filename=" + (scriptedPortals?ScriptPortalFile("verify-scripted-portals-restart.js"):Path.Combine(root, "client", "scripts", sacks ? "verify-sacks-restart.js" : community ? "verify-community-restart.js" : furniture ? "verify-furniture-restart.js" : abilityWorldEffects ? "verify-ability-world-effects-restart.js" : abilityExtended ? "verify-ability-extended-restart.js" : cashPet ? "verify-cashpet-restart.js" : fieldEvent ? "verify-event-restart.js" : transferInstance || transferOutage ? "verify-transfer-instance-restart.js" : transferRecovery ? "verify-transfer-crash-restart.js" : transferMap ? "verify-transfer-map-restart.js" : transfer ? "verify-transfer-restart.js" : economy ? "verify-economy-restart.js" : social ? "verify-social-restart.js" : ability ? "verify-ability-restart.js" : npc ? "verify-npc-restart.js" : inventory ? "verify-inventory-restart.js" : combat ? "verify-combat-restart.js" : "verify-restart-after.js")));
            if (community || cashPet || ability || social || economy || transfer) await SaveFeatureEvidence("restart", restartResult);
            if(sacks)await SackRuntimeFixture.VerifyAsync(options,repository,restartResult);
            if(eventReactor && (await Scalar("SELECT COUNT(*) FROM ReactorOperations")!=1 || await Scalar("SELECT COUNT(*) FROM CombatKills")!=3))
                throw new PersistenceException("reactor_or_pap_restart_duplicate_effect");
            var channels = await repository.GetChannelsAsync(1);
            if (channels.Any(channel => channel.Pending != 0 || channel.Active != 0)) throw new PersistenceException("runtime_admission_leak");
            if (services.Any(process => process.HasExited)) throw new PersistenceException("runtime_process_died");
            await Status("pass");
            Console.WriteLine($"{provider} 실제 프로세스 재시작→같은 계정 재로그인→필수 채널 재선택 검증 PASS다. 예약/활성 누수 0이다.");
        }
        catch
        {
            if(fieldEvent)try{await SaveEventFailure();}catch{}
            if(abilityExtended||community||scriptedPortals||sacks)foreach(var diagnostic in serviceDiagnostics.TakeLast(24))Console.Error.WriteLine(diagnostic);
            throw;
        }
        finally
        {
            try { await Browser("close"); } catch { }
            await StopServices();
            foreach (var process in processes) await Stop(process);
        }

        string ScriptPortalFile(string name)=>Path.Combine(Path.GetFullPath(scriptedPortalScriptRoot??Path.Combine(root,".runtime","p16-scripted-portal-browser-scripts")),name);
        async Task StartServices()
        {
            var entries = transfer ? new[] { ("World", worldPort, "", 0, 0), ("Api", apiPort, "", 0, 0), ("GameNode", nodePort, "browser-node-a", transportPort, 1), ("GameNode", nodeBPort, "browser-node-b", nodeBTransport, 2), ("Gateway", gatewayPort, "", 0, 0) } : new[] { ("Api", apiPort, "", 0, 0), ("GameNode", nodePort, "", 0, 0), ("Gateway", gatewayPort, "", 0, 0) };
            foreach (var (name, port, nodeId, tcpPort, channel) in entries)
            {
                var dll = Path.Combine(root, "src", "Server", "SirupSaga." + name, "bin", "Debug", "net10.0", "SirupSaga." + name + ".dll");
                if (!string.IsNullOrWhiteSpace(serviceArtifacts)) dll=Path.Combine(Path.GetFullPath(serviceArtifacts),"bin","SirupSaga."+name,"debug","SirupSaga."+name+".dll");
                if (!File.Exists(dll)) throw new PersistenceException("runtime_build_missing");
                var environment = new Dictionary<string, string>(runtimeEnvironment);
                if (transfer)
                {
                    environment["Coordinator__BaseUrl"] = $"http://127.0.0.1:{worldPort}";
                    environment["World__PublicHttp"] = $"http://127.0.0.1:{worldPort}";
                    if (name == "GameNode")
                    {
                        if(transferOutage && nodeId=="browser-node-a")
                        {
                            var proxied=new MySqlConnector.MySqlConnectionStringBuilder(options.ConnectionString){Server="127.0.0.1",Port=25049,ConnectionTimeout=2,DefaultCommandTimeout=3};
                            environment["Database__ConnectionString"]=proxied.ConnectionString;
                        }
                        environment["Distributed__Enabled"] = "true"; environment["Node__Id"] = nodeId;
                        environment["Node__Port"] = tcpPort.ToString(); environment["Node__HttpBase"] = $"http://127.0.0.1:{port}";
                        environment["Node__Channels__0"] = channel.ToString();
                        if(community)
                        {
                            environment["Node__Maps__0"]="100000000";
                            environment["Node__Maps__1"]="103000000";
                        }
                        if(sacks)environment["Node__Maps__0"]="180000000";
                        if(fieldEvent)
                        {
                            // GUI 계정/기본 입장과 Kerning의 정상 입장·퇴장 맵만 hosting한다.
                            // PQ instance 여섯 맵은 생산 EnterEvent의 Pin/Track으로 동적으로 확보한다.
                            int[] eventNormalMaps=eventReactor?[100000000,100000001,220080001]:[100000000,100000001,103000000,103000890];
                            for(int index=0;index<eventNormalMaps.Length;index++)environment[$"Node__Maps__{index}"]=eventNormalMaps[index].ToString();
                        }
                        if (transferMap || abilityExtended || furniture)
                        {
                            var maps = SirupSaga.Content.ContentCatalog.Load(contentRoot).Preview().Maps.Select(map => map.MapId)
                                .Where(map=>!scriptedPortals||map is 100000000 or 220080000 or 220080001 or 211042300 or 280030000 or 230000000 or 230040420||map is >=910000000 and <=910000022).ToArray();
                            var locations = nodeId == "browser-node-a" ? new[] { (Channel: 1, Map: 100000000) } :
                                maps.Where(map => map != 100000000).Select(map => (Channel: 1, Map: map)).Concat(maps.Select(map => (Channel: 2, Map: map))).ToArray();
                            for (int index = 0; index < locations.Length; index++)
                            {
                                var prefix = $"Node__Locations__{index}__";
                                environment[prefix + "WorldId"] = "1"; environment[prefix + "ChannelId"] = locations[index].Channel.ToString(); environment[prefix + "MapId"] = locations[index].Map.ToString();
                            }
                        }
                    }
                }
                var process = Start("dotnet", [dll, "--urls", $"http://127.0.0.1:{port}"], root, environment, diagnostic: line=>serviceDiagnostics.Enqueue(name+":"+line));
                services.Add(process);
                serviceEndpoints[port] = (name,dll,environment,process);
                await Status("starting-" + name.ToLowerInvariant() + "-" + port);
                await Ready($"http://127.0.0.1:{port}/health", process, name == "Gateway");
            }
        }
        async Task RestartService(int port)
        {
            var old = serviceEndpoints[port]; var process = Start("dotnet",[old.Dll,"--urls",$"http://127.0.0.1:{port}"],root,old.Environment,diagnostic:line=>serviceDiagnostics.Enqueue(old.Name+":"+line));
            services.Add(process); serviceEndpoints[port] = (old.Name,old.Dll,old.Environment,process);
            await Ready($"http://127.0.0.1:{port}/health",process,old.Name=="Gateway");
        }
        async Task SaveFeatureEvidence(string phase, string cliResult)
        {
            // 검증 반환값만 저장한다. CLI 조작 스트림과 계정 자격 증명은 저장하지 않는다.
            using var result = FeatureResult(cliResult);
            if(sacks)
            {
                var directory=Path.Combine(root,".runtime","p16-sacks-browser-"+provider.ToLowerInvariant());Directory.CreateDirectory(directory);
                await File.WriteAllTextAsync(Path.Combine(directory,phase+".json"),JsonSerializer.Serialize(new{provider,phase,browserMode="msedge-headed",timestamp=DateTimeOffset.UtcNow.ToString("O"),result=result.RootElement},new JsonSerializerOptions{WriteIndented=true}));
                foreach(var role in new[]{"primary","secondary"})foreach(var image in phase=="restart"?new[]{"restart"}:new[]{"spawn","killed"})
                    File.Copy(Path.Combine(root,".runtime","P16-sack-"+role+"-"+image+".png"),Path.Combine(directory,role+"-"+image+".png"),true);
                return;
            }
            if(scriptedPortals)
            {
                var directory=Path.Combine(root,".runtime","p16-scripted-portals-browser-"+provider.ToLowerInvariant());Directory.CreateDirectory(directory);
                await File.WriteAllTextAsync(Path.Combine(directory,phase+".json"),JsonSerializer.Serialize(new{provider,phase,browserMode="msedge-headed",timestamp=DateTimeOffset.UtcNow.ToString("O"),result=result.RootElement},new JsonSerializerOptions{WriteIndented=true}));
                if(phase!="browser")File.Copy(Path.Combine(root,".runtime","P16-scripted-portals-"+phase+".png"),Path.Combine(directory,phase+".png"),true);
                return;
            }
            if(community)
            {
                var directory=Path.Combine(root,".runtime","p14-browser-"+provider.ToLowerInvariant());Directory.CreateDirectory(directory);
                await File.WriteAllTextAsync(Path.Combine(directory,phase+".json"),JsonSerializer.Serialize(new{provider,phase,browserMode="msedge-headed",timestamp=DateTimeOffset.UtcNow.ToString("O"),result=result.RootElement},new JsonSerializerOptions{WriteIndented=true}));
                var image=phase=="admin-world"?"admin":phase;
                if(phase is "entry" or "gomoku" or "card-start" or "card" or "conversation" or "admin-world" or "admin-loss" or "admin-reconnect" or "before-restart" or "restart")
                    File.Copy(Path.Combine(root,".runtime","P14-"+(image=="conversation"?"community":image)+".png"),Path.Combine(directory,phase+".png"),true);
                return;
            }
            if(furniture)
            {
                var directory=Path.Combine(root,".runtime","p16-furniture-browser-"+provider.ToLowerInvariant());Directory.CreateDirectory(directory);
                await File.WriteAllTextAsync(Path.Combine(directory,phase+".json"),JsonSerializer.Serialize(new{provider,phase,browserMode="msedge-headed",timestamp=DateTimeOffset.UtcNow.ToString("O"),result=result.RootElement},new JsonSerializerOptions{WriteIndented=true}));
                foreach(var image in phase=="restart"?new[]{"furniture-restart"}:new[]{"furniture","chair","teleport"})
                    File.Copy(Path.Combine(root,".runtime","P16-"+image+".png"),Path.Combine(directory,image+".png"),true);
                return;
            }
            var evidenceRoot = Path.Combine(root, ".runtime", (abilityWorldEffects ? "p08-world-effects" : abilityExtended ? "p08-extended" : cashPet ? "p13" : eventKerningFull ? "p12-kerning-full" : eventReactor ? "p12-reactor" : eventCrash ? "p12-crash" : eventTimeout ? "p12-timeout" : fieldEvent ? "p12" : transferOutage ? "p11-outage" : transferInstance ? "p11-instance" : transferRecovery ? "p11-recovery" : transferMap ? "p11-map" : transfer ? "p11" : economy ? "p10" : social ? "p09" : "p08") + "-browser-" + provider.ToLowerInvariant());
            Directory.CreateDirectory(evidenceRoot);
            if(cashPet&&phase=="browser")foreach(var detail in new[]{"pet","panel"})File.Copy(Path.Combine(root,".runtime","P13-cashpet-"+detail+".png"),Path.Combine(evidenceRoot,"cashpet-"+detail+".png"),true);
            if(abilityExtended&&phase=="browser")foreach(var detail in abilityWorldEffects?new[]{"doom","resurrection"}:new[]{"ailments"})File.Copy(Path.Combine(root,".runtime","P08-"+detail+".png"),Path.Combine(evidenceRoot,detail+".png"),true);
            await File.WriteAllTextAsync(Path.Combine(evidenceRoot, phase + ".json"), JsonSerializer.Serialize(new
            {
                provider, phase, browserMode = Environment.GetEnvironmentVariable("SIRUP_BROWSER_HEADLESS") == "1" ? "msedge-headless" : "msedge-headed", timestamp = DateTimeOffset.UtcNow.ToString("O"),
                result = result.RootElement
            }, new JsonSerializerOptions { WriteIndented = true }));
            var fullImage=phase=="restart"?"event-restart":phase=="entry"?"event-entry":phase.StartsWith("coupon-farm-",StringComparison.Ordinal)?"full-coupon":phase=="trade-stage"?"full-trade-stage":phase.StartsWith("puzzle-",StringComparison.Ordinal)?phase:"full-final";
            foreach (var name in abilityWorldEffects ? new[]{phase=="restart"?"world-effects-restart":phase=="instance"?"world-effects-instance":phase=="returned"?"world-effects-return":"world-effects"} : abilityExtended ? new[]{phase=="restart"?"extended-restart":"extended"} : cashPet ? new[]{phase=="restart"?"cashpet-restart":"cashpet"} : eventKerningFull ? new[]{fullImage} : eventReactor ? new[]{phase=="restart"?"event-restart":"reactor-boss"} : eventCrash ? new[]{phase=="before-crash"?"event-entry":phase=="restart"?"event-restart":"event-crash"} : eventTimeout ? new[]{phase=="before-timeout"?"event-entry":phase=="restart"?"event-restart":"event-timeout"} : fieldEvent ? new[] { "event-entry", "event-coupon", "event-stage", "event-leave", "event-restart" } : transferOutage ? new[]{phase=="outage"?"outage-reentry":phase=="restart"?"instance-restart":"outage-drain"} : transferInstance ? new[] {phase == "instance" ? "instance-enter" : phase == "restart" ? "instance-restart":"instance-full"} : transferRecovery ? new[] { phase == "before-crash" ? "crash-before" : phase == "restart" ? "crash-restart":"crash-resume" } : transferMap ? new[] { "map-portal", "map-taxi", "map-revive", "map-restart" } : transfer ? new[] { "transfer-channel", "transfer-reconnect", "transfer-restart" } : economy ? new[] { "economy-trade", "economy-returns", "economy-guild", "economy-restart" } : social ? new[] { "social", "social-restart" } : new[] { "haste-buff", "summon", "mist", "job-stats", "skill-window", "restart" })
            {
                if ((phase == "restart") != name.EndsWith("restart", StringComparison.Ordinal)) continue;
                var source = Path.Combine(root, ".runtime", (abilityExtended ? "P08" : cashPet ? "P13" : fieldEvent ? "P12" : transfer ? "P11" : economy ? "P10" : social ? "P09" : "P08") + "-" + name + ".png");
                if (!File.Exists(source)) throw new PersistenceException("feature_evidence_image_missing");
                File.Copy(source, Path.Combine(evidenceRoot, (eventKerningFull?phase:name) + ".png"), true);
            }
        }
        JsonDocument FeatureResult(string cliResult)
        {
            var match=System.Text.RegularExpressions.Regex.Match(cliResult,@"(?s)### Result\s*(\{.*?\})\s*(?=###|$)");
            if(!match.Success) throw new PersistenceException("feature_evidence_result_missing");
            return JsonDocument.Parse(match.Groups[1].Value);
        }
        async Task SaveEventFailure()
        {
            var rows=new Dictionary<string,List<Dictionary<string,object?>>>();
            await using var session=await PersistenceSetup.Create(options).OpenAsync(CancellationToken.None);
            foreach(var query in new(string Name,string Sql)[]{
                ("events","SELECT EventId,Generation,Revision,Status FROM PartyEvents"),
                ("members","SELECT EventId,Generation,CharacterId,Status FROM PartyEventMembers"),
                ("exits","SELECT EventId,Generation,CharacterId,MapId,Acknowledged FROM PartyEventExits"),
                ("transfers","SELECT TransferId,CharacterId,State,Revision,ExpiresAt FROM CharacterTransfers ORDER BY CreatedAt DESC LIMIT 40"),
                ("instanceLeases","SELECT ChannelId,MapId,InstanceId,OwnerNodeId,OwnerEpoch,LeaseUntil FROM MapLeases WHERE InstanceId<>'00000000000000000000000000000000'"),
                ("routes","SELECT CharacterId,ChannelId,MapId,InstanceId,OwnerNodeId,MapOwnerEpoch,RouteEpoch,TransferId FROM CharacterRoutes"),
                ("owners","SELECT CharacterId,OwnerNodeId,OwnerEpoch,LeaseUntil FROM CharacterLeases")})
            {
                var values=new List<Dictionary<string,object?>>();await using var command=session.Connection.CreateCommand();command.CommandText=query.Sql;
                await using var reader=await command.ExecuteReaderAsync();while(await reader.ReadAsync()){var row=new Dictionary<string,object?>();for(int i=0;i<reader.FieldCount;i++)row[reader.GetName(i)]=reader.IsDBNull(i)?null:reader.GetValue(i);values.Add(row);}rows[query.Name]=values;
            }
            var path=Path.Combine(root,".runtime","p12-browser-failure-"+provider.ToLowerInvariant()+".json");
            var processStates=serviceEndpoints.Select(value=>new{port=value.Key,name=value.Value.Name,hasExited=value.Value.Process.HasExited,exitCode=value.Value.Process.HasExited?(int?)value.Value.Process.ExitCode:null}).ToArray();
            await File.WriteAllTextAsync(path,JsonSerializer.Serialize(new{provider,time=DateTimeOffset.UtcNow,processStates,serviceDiagnostics=serviceDiagnostics.ToArray(),rows},new JsonSerializerOptions{WriteIndented=true}));
            Console.Error.WriteLine("P12 비밀 없는 SQL/서비스 진단: "+Path.GetRelativePath(root,path));
        }
        async Task<string> CommunityStep(string step,object hints)
        {
            var privatePath=Path.Combine(root,".runtime","community-private-"+Guid.NewGuid().ToString("N")+".js");
            try
            {
                // 소유 검증 DB의 카드 위치는 실제 버튼 선택에만 사용하고 반환 증거에는 넣지 않는다.
                var payload=JsonSerializer.Serialize(new{step,hints});
                await File.WriteAllTextAsync(privatePath,"async page => { await page.evaluate(value => { window.__sirupCommunityStep=value.step; window.__sirupCommunityHints=value.hints; },"+payload+"); return { privateNativeTargetsInstalled: true }; }");
                await Browser("run-code","--filename="+privatePath);
                return await Browser("run-code","--filename="+Path.Combine(root,"client","scripts","verify-community.js"));
            }
            finally{if(File.Exists(privatePath))File.Delete(privatePath);}
        }
        async Task<string> FullFarm(string step,object hints,string evidence)
        {
            // 한 CLI 호출의 120초 상한을 유지한다. 같은 실제 event/actor/가방에서 최대4번씩 이어 수행한다.
            for(int batch=1;batch<=20;batch++)
            {
                var result=await FullStep(step,hints);await SaveFeatureEvidence(evidence+"-batch-"+batch,result);
                using var phase=FeatureResult(result);
                if(phase.RootElement.GetProperty("complete").GetBoolean())return result;
            }
            throw new PersistenceException("event_full_native_farm_batch_limit");
        }
        async Task<string> FullStep(string step,object hints)
        {
            var privatePath=Path.Combine(root,".runtime","pq-private-"+Guid.NewGuid().ToString("N")+".js");
            try
            {
                // 정답은 UI/일반 로그/반환 증거로 출력하지 않고 이 검증 세션의 실제 이동 목표로만 쓴다.
                using var combatPolicy=JsonDocument.Parse(await File.ReadAllTextAsync(Path.Combine(contentRoot,"rules","combat.json")));
                var attackCooldownTicks=combatPolicy.RootElement.GetProperty("testPolicy").GetProperty("attackCooldownMilliseconds").GetInt32()/50;
                var payload=JsonSerializer.Serialize(new{step,hints,attackCooldownTicks});
                await File.WriteAllTextAsync(privatePath,"async page => { await page.evaluate(value => { window.__sirupFullStep=value.step; window.__sirupFullHints=value.hints; window.__sirupFullAttackCooldownTicks=value.attackCooldownTicks; },"+payload+"); return { privateMovementTargetsInstalled: true }; }");
                await Browser("run-code","--filename="+privatePath);
                return await Browser("run-code","--filename="+Path.Combine(root,"client","scripts","verify-event-full.js"));
            }
            finally{if(File.Exists(privatePath))File.Delete(privatePath);}
        }
        async Task Capacity(string sql)
        {
            await using var session=await PersistenceSetup.Create(options).OpenAsync(CancellationToken.None);
            await using var command=session.Connection.CreateCommand();command.CommandText=sql;await command.ExecuteNonQueryAsync();
        }
        async Task<long> Scalar(string sql)
        {
            await using var session=await PersistenceSetup.Create(options).OpenAsync(CancellationToken.None);await using var command=session.Connection.CreateCommand();command.CommandText=sql;return Convert.ToInt64(await command.ExecuteScalarAsync(),System.Globalization.CultureInfo.InvariantCulture);
        }
        async Task Until(Func<Task<bool>> condition,TimeSpan timeout,string code)
        {
            var watch=Stopwatch.StartNew();while(watch.Elapsed<timeout){if(await condition())return;await Task.Delay(100);}throw new PersistenceException(code);
        }
        async Task Signed(int port,string path,object body)
        {
            var bytes=JsonSerializer.SerializeToUtf8Bytes(body,new JsonSerializerOptions(JsonSerializerDefaults.Web));
            var stamp=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds().ToString(System.Globalization.CultureInfo.InvariantCulture);var nonce=Guid.NewGuid().ToString("D");
            var data=System.Text.Encoding.UTF8.GetBytes(stamp+"\n"+nonce+"\n"+Convert.ToHexStringLower(SHA256.HashData(bytes)));
            using var request=new HttpRequestMessage(HttpMethod.Post,$"http://127.0.0.1:{port}{path}"){Content=new ByteArrayContent(bytes)};
            request.Content.Headers.ContentType=new("application/json");request.Headers.Add("X-Service-Timestamp",stamp);request.Headers.Add("X-Service-Nonce",nonce);
            request.Headers.Add("X-Service-Signature",Convert.ToHexStringLower(HMACSHA256.HashData(Convert.FromBase64String(serviceKey),data)));
            using var response=await http.SendAsync(request);if(!response.IsSuccessStatusCode)throw new PersistenceException("browser_world_placement_http_rejected");
            if(path=="/internal/world/place")
            {
                using var result=JsonDocument.Parse(await response.Content.ReadAsStringAsync());
                if(result.RootElement.GetProperty("code").GetString()!="placement_queued")throw new PersistenceException("browser_world_placement_not_queued");
            }
        }
        async Task StopServices()
        {
            foreach (var process in services.AsEnumerable().Reverse()) await Stop(process);
            services.Clear();
        }
        async Task Ready(string url, Process process, bool gateway)
        {
            var timeout = Stopwatch.StartNew();
            while (timeout.Elapsed < TimeSpan.FromSeconds(20))
            {
                if (process.HasExited) throw new PersistenceException("runtime_start_failed");
                try
                {
                    using var response = await http.GetAsync(url);
                    if (response.IsSuccessStatusCode)
                    {
                        if (!gateway) return;
                        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
                        if (json.RootElement.GetProperty("ready").GetBoolean()) return;
                    }
                }
                catch (HttpRequestException) { }
                catch (TaskCanceledException) { }
                await Task.Delay(200);
            }
            throw new PersistenceException("runtime_health_timeout");
        }
        async Task<string> Browser(params string[] arguments)
        {
            var featureScriptRoot=sacks?sackScriptRoot:community?communityScriptRoot:fieldEvent?eventScriptRoot:null;
            if (featureScriptRoot is not null && arguments[0] == "run-code")
                for (int argument = 1; argument < arguments.Length; argument++)
                    if (arguments[argument].StartsWith("--filename=", StringComparison.Ordinal))
                    {
                        var candidate = Path.Combine(featureScriptRoot, Path.GetFileName(arguments[argument][11..]));
                        if (File.Exists(candidate)) arguments[argument] = "--filename=" + candidate;
                    }
            // playwright-cli의 npm PowerShell shim을 거치지 않고 node로 직접 실행한다. 창 없는 powershell.exe에 http 주소 인자를 넘기면
            // 이 PC의 보안 소프트웨어가 프로세스를 시작 직후 멈춰 둔다(2026-10-06 CL30 재현: CPU 0·스레드 1로 node를 띄우지 못함).
            // 전역 설치 없이도 재현할 수 있게 SIRUP_PLAYWRIGHT_CLI로 playwright-cli.js 경로를 지정할 수 있다.
            var cli = Environment.GetEnvironmentVariable("SIRUP_PLAYWRIGHT_CLI") is { Length: > 0 } configured ? configured
                : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "npm", "node_modules", "@playwright", "cli", "playwright-cli.js");
            if (!File.Exists(cli)) throw new PersistenceException("playwright_cli_missing");
            if (arguments[0] == "open")
            {
                // playwright-cli open은 브라우저 데몬을 띄우고 끝나는데, 데몬이 부모의 stdout/stderr 파이프를 물려받아 파이프가 닫히지 않는다
                // (2026-10-06 확인: powershell은 약 3초에 끝나지만 파이프 EOF가 오지 않는다). open은 결과를 읽지 않으므로 출력을 잇지 않고 종료만 기다린다.
                var openInfo = new ProcessStartInfo("node") { WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true };
                foreach (var argument in new[] { cli, "-s=" + sessionName }.Concat(arguments)) openInfo.ArgumentList.Add(argument);
                foreach (var pair in runtimeEnvironment) openInfo.Environment[pair.Key] = pair.Value;
                using var opener = Process.Start(openInfo) ?? throw new PersistenceException("runtime_process_start_failed");
                using var openTimeout = new CancellationTokenSource(TimeSpan.FromSeconds(120));
                try { await opener.WaitForExitAsync(openTimeout.Token); }
                catch (OperationCanceledException) { if (!opener.HasExited) opener.Kill(true); throw new PersistenceException("browser_timeout"); }
                if (opener.ExitCode != 0) throw new PersistenceException("browser_open_failed");
                return "";
            }
            using var process = Start("node", [cli, "-s=" + sessionName, .. arguments], root, runtimeEnvironment, capture: true);
            using var drainStop = new CancellationTokenSource();
            var output = Drain(process.StandardOutput, drainStop.Token);
            var error = Drain(process.StandardError, drainStop.Token);
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(gameJourney ? 2400 : abilityExtended ? 240 : transfer ? 120 : 180));
            try { await process.WaitForExitAsync(timeout.Token); }
            catch (OperationCanceledException) { if (!process.HasExited) process.Kill(true); throw new PersistenceException("browser_timeout"); }
            await Task.Delay(200);
            drainStop.Cancel();
            var result = await output;
            _ = await error;
            if (process.ExitCode != 0 || result.Contains("### Error", StringComparison.Ordinal) || result.Contains("TimeoutError", StringComparison.Ordinal))
            {
                // The verifier's diagnostic has an explicit non-secret schema.
                // Never print the CLI stream: fill/cookie logs may hold secrets.
                var marker = System.Text.RegularExpressions.Regex.Match(result, @"(?:P(?:0[456789]|10|11|12|13|14)_BROWSER_DIAGNOSTIC|P16_SCRIPT_PORTAL_DIAGNOSTIC|P16_SACK_DIAGNOSTIC|GAME_JOURNEY_FAILED):(\{[^\r\n]*\})");
                if (marker.Success)
                {
                    using var diagnostic = JsonDocument.Parse(marker.Groups[1].Value);
                    if(fieldEvent||community||furniture||sacks) await File.WriteAllTextAsync(Path.Combine(root,".runtime",(sacks?"p16-sacks":furniture?"p16-furniture":community?"p14":"p12")+"-browser-diagnostic-"+provider.ToLowerInvariant()+"-"+DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()+".json"), diagnostic.RootElement.GetRawText());
                    Console.Error.WriteLine((gameJourney ? "GAME_JOURNEY" : sacks ? "P16_SACK" : community ? "P14" : abilityExtended ? "P08" : cashPet ? "P13" : fieldEvent ? "P12" : transfer ? "P11" : economy ? "P10" : social ? "P09" : ability ? "P08" : npc ? "P07" : inventory ? "P06" : combat ? "P05" : "P04") + "_BROWSER_DIAGNOSTIC:" + diagnostic.RootElement.GetRawText());
                }
                throw new PersistenceException("browser_runtime_failed");
            }
            if (arguments[0] == "run-code" && !result.Contains("### Result", StringComparison.Ordinal))
                throw new PersistenceException("browser_result_missing");
            return result;
        }
    }

    private static async Task<string> Drain(StreamReader reader, CancellationToken ct)
    {
        var result = new System.Text.StringBuilder();
        try
        {
            while (await reader.ReadLineAsync(ct) is { } line)
            {
                if (result.Length < 512_000) result.AppendLine(line);
            }
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { }
        return result.ToString();
    }

    private static string FindRoot()
    {
        for (var directory = new DirectoryInfo(AppContext.BaseDirectory); directory is not null; directory = directory.Parent)
            if (File.Exists(Path.Combine(directory.FullName, "SirupSaga.slnx"))) return directory.FullName;
        throw new PersistenceException("workspace_root_missing");
    }
    private static Process Start(string file, string[] arguments, string root, IReadOnlyDictionary<string, string> environment, bool capture = false, Action<string>? diagnostic = null)
    {
        var info = new ProcessStartInfo(file) { WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true };
        foreach (var argument in arguments) info.ArgumentList.Add(argument);
        foreach (var pair in environment) info.Environment[pair.Key] = pair.Value;
        var process = Process.Start(info) ?? throw new PersistenceException("runtime_process_start_failed");
        if (!capture)
        {
            // 서비스 원문 로그는 비밀을 노출할 수 있으므로 출력/파일 저장 없이 drain한다.
            void Inspect(string? line)
            {
                if(diagnostic is null || line is null)return;
                var match=System.Text.RegularExpressions.Regex.Match(line,@"Node (?:packet|output) rejected: id=[0-9]+, type=[A-Za-z]+, reason=[A-Za-z0-9_. 가-힣/]+|(?:Gateway node response rejected|Gateway session ended|Transfer attach load rejected|Transfer attach binding rejected|Node membership refresh failed):? *[A-Za-z0-9_]*|Unhandled exception\. [A-Za-z0-9_.]+Exception");
                if(match.Success)diagnostic(match.Value);
                // 호스트가 BackgroundService 실패로 정상 exit0 종료해도 타입/메서드만 보존한다.
                // 연결 문자열이나 exception 원문 Message는 수집하지 않는다.
                foreach(System.Text.RegularExpressions.Match failure in System.Text.RegularExpressions.Regex.Matches(line,@"\b[A-Za-z0-9_.]+Exception\b|\bat (?:SirupSaga|Mmo)\.[A-Za-z0-9_.<>+]+\([A-Za-z0-9_., <>]*\)|\b(?:event|reactor|world_npc|map|node|lease|transfer|character|frame|runtime)_[a-z][a-z0-9_]*\b")) diagnostic(failure.Value);
            }
            process.OutputDataReceived += (_, value) => Inspect(value.Data);
            process.ErrorDataReceived += (_, value) => Inspect(value.Data);
            process.BeginOutputReadLine(); process.BeginErrorReadLine();
        }
        return process;
    }
    private static async Task Stop(Process process)
    {
        if (!process.HasExited) { process.Kill(true); await process.WaitForExitAsync(); }
        process.Dispose();
    }
}
