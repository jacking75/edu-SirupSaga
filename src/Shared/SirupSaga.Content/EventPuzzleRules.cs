namespace SirupSaga.Content;

public sealed record EventStageRequirement(PartyEventKind Kind,int MapId,int ItemId,int Quantity,int ExpPerMember,int Areas,int Occupants);
public sealed record EventQuestion(int Index,int Answer);

public static class EventPuzzleRules
{
    private static readonly int[] Questions=[8,10,10,10,15,20,25,25,35];
    private static readonly string[] Ropes=["1110","1101","1011","0111"];
    private static readonly string[] Cats=["11100","11010","11001","10110","10101","01110","01101","01011","00111"];
    private static readonly string[] Boxes=["111000","110010","110001","101010","101001","100110","100101","100011","010110","010101","010011","001110","001101","001011","000111"];
    private static readonly EventStageRequirement[] Requirements=[
        new(PartyEventKind.Alley,103000800,4001008,3,100,0,0),
        new(PartyEventKind.Alley,103000801,0,0,200,4,3),
        new(PartyEventKind.Alley,103000802,0,0,400,5,3),
        new(PartyEventKind.Alley,103000803,0,0,800,6,3),
        new(PartyEventKind.Alley,103000804,4001008,10,1500,0,0),
        new(PartyEventKind.ToyCastle,922010100,4001022,25,9600,0,0),
        new(PartyEventKind.ToyCastle,922010200,4001022,15,11520,0,0),
        new(PartyEventKind.ToyCastle,922010300,4001022,32,13440,0,0),
        new(PartyEventKind.ToyCastle,922010400,4001022,6,15360,0,0),
        new(PartyEventKind.ToyCastle,922010500,4001022,24,17280,0,0),
        new(PartyEventKind.ToyCastle,922010600,0,0,0,0,0),
        new(PartyEventKind.ToyCastle,922010700,4001022,3,21120,0,0),
        new(PartyEventKind.ToyCastle,922010800,0,0,23040,9,5),
        new(PartyEventKind.ToyCastle,922010900,4001023,1,27200,0,0)
    ];
    public static EventStageRequirement Requirement(PartyEventKind kind,int mapId)=>Requirements.SingleOrDefault(value=>value.Kind==kind && value.MapId==mapId)
        ??throw new InvalidDataException("event_stage_missing");
    private static int Draw(Func<int,int> serverRng,int count)
    {
        int value=serverRng(count);
        if(value<0 || value>=count)throw new InvalidDataException("event_rng_invalid");
        return value;
    }
    public static EventQuestion Question(Func<int,int> serverRng)
    {int index=Draw(serverRng,Questions.Length);return new(index,Questions[index]);}
    public static string ChoosePattern(PartyEventKind kind,int mapId,Func<int,int> serverRng)
    {
        var requirement=Requirement(kind,mapId);
        if(requirement.Areas==0)throw new InvalidDataException("event_puzzle_missing");
        if(kind==PartyEventKind.Alley)
        {
            var candidates=mapId switch{103000801=>Ropes,103000802=>Cats,103000803=>Boxes,_=>throw new InvalidDataException("event_puzzle_missing")};
            return candidates[Draw(serverRng,candidates.Length)];
        }
        char[] answer="111110000".ToCharArray();
        for(int i=answer.Length-1;i>0;--i){int other=Draw(serverRng,i+1);(answer[i],answer[other])=(answer[other],answer[i]);}
        return new(answer);
    }
    // 배열은 현재 event membership의 권위 위치를 영역별 집계한 값이다.
    // 클라이언트가 제출한 점유 수나 정답을 사용하지 않는다.
    public static bool Matches(EventStageRequirement stage,string serverAnswer,IReadOnlyList<int> occupants)
    {
        if(stage.Areas==0 || serverAnswer.Length!=stage.Areas || serverAnswer.Any(value=>value is not ('0' or '1')) ||
            serverAnswer.Count(value=>value=='1')!=stage.Occupants)throw new InvalidDataException("event_answer_invalid");
        if(occupants.Count!=stage.Areas || occupants.Any(count=>count is <0 or >6))throw new InvalidDataException("event_occupants_invalid");
        // 같은 발판의 여러 사람을 한 명으로 축약해 조건을 우회하지 못한다.
        return occupants.Sum()==stage.Occupants && occupants.Select(count=>count==1?'1':count==0?'0':'x').SequenceEqual(serverAnswer);
    }
}
