// 실습 서버에 붙는 관찰·실험 도구. 먼저 reset-practice-db.ps1과 start-local.ps1로 서버를 띄운다.
string command = args.Length > 0 ? args[0] : "help";
string Option(string name, string fallback)
{
    int index = Array.IndexOf(args, name);
    return index >= 0 && index + 1 < args.Length ? args[index + 1] : fallback;
}
try
{
    switch (command)
    {
        case "graph": return GraphScenario.Run(Option("--layout", "spread")) ? 0 : 1;
        case "trace": await TraceScenario.RunAsync(new Lab(), Option("--scenario", "normal")); return 0;
        case "load":
            bool quest = args.Contains("--quest");
            await LoadScenario.RunAsync(new Lab(quest ? Option("--content", ".runtime/exercise/collect") : null), int.Parse(Option("--bots", "24")), Option("--layout", "spread"),
                int.Parse(Option("--warmup", "10")), int.Parse(Option("--seconds", "30")), int.Parse(Option("--seed", "1")), Option("--label", "run"), quest);
            return 0;
        case "admission": return await FaultScenarios.AdmissionAsync(new Lab()) ? 0 : 1;
        case "slow-receiver": return await FaultScenarios.SlowReceiverAsync(new Lab()) ? 0 : 1;
        case "flood": return await FaultScenarios.FloodAsync(new Lab()) ? 0 : 1;
        case "rules-update": return await FaultScenarios.RulesUpdateAsync(new Lab()) ? 0 : 1;
        case "boundary": return await BoundaryScenario.RunAsync(new Lab(), int.Parse(Option("--seconds", "60")), Option("--label", "run")) ? 0 : 1;
        case "pickup": return await PickupScenario.RunAsync(new Lab()) ? 0 : 1;
        case "foothold": return await FootholdScenario.RunAsync(new Lab(Option("--content", "content"))) ? 0 : 1;
        case "party": return await PartyScenario.RunAsync(new Lab()) ? 0 : 1;
        case "correction": return await CorrectionScenario.RunAsync(new Lab()) ? 0 : 1;
        case "shop": return await ShopScenario.RunAsync(new Lab()) ? 0 : 1;
        case "handin": return await HandinScenario.RunAsync(new Lab(Option("--content", ".runtime/exercise/collect")), int.Parse(Option("--cut-ms", "30"))) ? 0 : 1;
        case "skill": return await SkillScenario.RunAsync(new Lab(Option("--content", ".runtime/exercise/skill"))) ? 0 : 1;
        default:
            Console.WriteLine("""
                사용법: dotnet run --project tools/SirupSaga.PracticeClient -- <명령>
                  graph --layout spread|hotspot          서버 없이 section 의존 그래프의 실행 순서를 본다
                  trace --scenario normal|reject|delay|replay  공격 한 건을 프로세스별 단계로 출력한다
                  load --layout spread|hotspot --bots 24 --warmup 10 --seconds 30 --seed 1 --label 이름 [--quest]
                                                         봇 부하를 걸고 /performance 표본을 요약한다
                  admission                              채널 미선택·재사용 입장권·중복 입장을 확인한다
                  slow-receiver                          읽지 않는 접속 하나가 다른 접속에 주는 영향을 본다
                  flood                                  큰 메시지를 쏟는 접속 하나만 끊기는지 확인한다
                  rules-update                           능력 규칙 갱신 뒤 기존 캐릭터의 재입장을 확인한다
                  boundary --seconds 60 --label 이름    section 경계를 오가며 두 사람이 같은 몬스터를 때린다
                  pickup                                 6장 실습: 드롭 줍기의 경합과 가득 찬 가방
                  foothold [--content 후보 경로]          5장 과제: 더한 발판의 착지와 관전
                  party                                  6·8장 실습: 탈퇴·맵 이동 뒤의 경험치 분배
                  correction                             5장 실습: 예측 위치와 서버 결과의 보정
                  shop                                   7장 실습: 상점 구매의 실패, 성공, 재전송
                  handin [--content 후보 경로] [--cut-ms 30]  종합 실습: 파티 사냥, 반납, 응답 유실, 채널 이동
                  skill [--content 후보 경로]            6장 실습: 추가한 공격 스킬, 동시 공격, 재전송, 재사용 대기
                """);
            return command == "help" ? 0 : 2;
    }
}
catch (Exception error)
{
    Console.Error.WriteLine($"실패: {error.GetType().Name} {error.Message}");
    return 1;
}
