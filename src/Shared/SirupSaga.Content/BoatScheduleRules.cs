namespace SirupSaga.Content;

public sealed record BoatSchedule(long CycleId,bool Boarding,long LastDeparture,long NextDeparture,bool InvasionWindow);
public static class BoatScheduleRules
{
    public const long CycleMilliseconds=15*60_000;
    public static BoatSchedule At(long unixMilliseconds,long cycleMilliseconds=CycleMilliseconds)
    {
        if(unixMilliseconds<0)throw new ArgumentOutOfRangeException(nameof(unixMilliseconds));
        if(cycleMilliseconds is <3000 or >CycleMilliseconds || cycleMilliseconds%3!=0)throw new ArgumentOutOfRangeException(nameof(cycleMilliseconds));
        long cycle=unixMilliseconds/cycleMilliseconds;
        long departure=cycle*cycleMilliseconds;
        long offset=unixMilliseconds-departure;
        return new(cycle,offset>=cycleMilliseconds*2/3,departure,checked(departure+cycleMilliseconds),offset>=cycleMilliseconds/3);
    }
    // 원본0.3은 작성자의 기억에 따른 수치이며 실제 GMS 확률과 구분한다.
    public static bool PlanInvasion(int serverRoll)
    {
        if(serverRoll is <0 or >=1_000_000)throw new ArgumentOutOfRangeException(nameof(serverRoll));
        return serverRoll<300_000;
    }
}
