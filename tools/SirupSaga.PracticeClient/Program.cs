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
        case "trace": await TraceScenario.RunAsync(new Lab(), Option("--scenario", "normal")); return 0;
        default:
            Console.WriteLine("""
                사용법: dotnet run --project tools/SirupSaga.PracticeClient -- <명령>
                  trace --scenario normal|reject|delay   공격 한 건을 프로세스별 단계로 출력한다
                """);
            return command == "help" ? 0 : 2;
    }
}
catch (Exception error)
{
    Console.Error.WriteLine($"실패: {error.GetType().Name} {error.Message}");
    return 1;
}
