namespace SirupSaga.Content;

/// <summary>원본 ID와 NX에 없는 자체 제작 사망 phase 순서를 구분한다.</summary>
public static class BossPhaseRules
{
    public const string Status="Q03-self-authored-missing-NX-Revive";
    public static int Next(int mobId)=>mobId switch
    {8500000=>8500001,8500001=>8500002,8800000=>8800001,8800001=>8800002,_=>0};
}
