using SirupSaga.Content;

internal static class PuzzleChecks
{
    public static void Run()
    {
        static void Check(bool condition,string code){if(!condition)throw new InvalidDataException("PQ puzzle FAIL: "+code);}
        var rope=EventPuzzleRules.Requirement(PartyEventKind.Alley,103000801);
        var answer=EventPuzzleRules.ChoosePattern(PartyEventKind.Alley,rope.MapId,_=>0);
        Check(EventPuzzleRules.Matches(rope,answer,[1,1,1,0]),"three individual ropes satisfy authoritative answer");
        Check(!EventPuzzleRules.Matches(rope,answer,[2,1,1,0]),"four occupants cannot masquerade as three occupied ropes");
        Check(!EventPuzzleRules.Matches(rope,answer,[1,0,1,1]),"wrong combination cannot clear");
        var ludi=EventPuzzleRules.Requirement(PartyEventKind.ToyCastle,922010800);
        var ludiAnswer=EventPuzzleRules.ChoosePattern(ludi.Kind,ludi.MapId,bound=>bound-1);
        Check(EventPuzzleRules.Matches(ludi,ludiAnswer,[1,1,1,1,1,0,0,0,0]) && !EventPuzzleRules.Matches(ludi,ludiAnswer,[1,1,1,0,0,0,0,0,0]),"three-entry-member party still needs five actors to solve original stage eight");
        Check(EventPuzzleRules.Question(_=>8).Answer==35 && EventPuzzleRules.Question(_=>0).Answer==8,"server-selected question retains script answer");
        var final=EventPuzzleRules.Requirement(PartyEventKind.Alley,103000804);
        Check(final is {ItemId:4001008,Quantity:10,ExpPerMember:1500},"final pass consumption and per-member EXP preserve source contract");
        Console.WriteLine("PQ puzzle contracts PASS: server answer, exact occupancy, original item/EXP requirements. NPC/SQL/runtime checks remain separate.");
    }
}
