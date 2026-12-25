namespace SirupSaga.Content;

public sealed record TeleportRockState(long Revision,int[] Regular,int[] Vip)
{
    public static TeleportRockState Empty=>new(0,Enumerable.Repeat(TeleportRockRules.EmptyMap,5).ToArray(),Enumerable.Repeat(TeleportRockRules.EmptyMap,10).ToArray());
}

/// <summary>원본 5/10 정원·중복 저장·첫 일치 삭제·빈 슬롯을 유지한다. 목록은 이동 권한 목록이 아니다.</summary>
public static class TeleportRockRules
{
    public const int EmptyMap=999999999;
    public static void Validate(TeleportRockState state)
    {
        Require(state.Revision>=0&&state.Regular is{Length:5}&&state.Vip is{Length:10}&&
            state.Regular.Concat(state.Vip).All(map=>map>0),"teleport_list_invalid");
    }
    public static TeleportRockState Change(TeleportRockState before,bool vip,bool add,int authoritativeMapId,int deleteMapId,long expectedRevision)
    {
        Validate(before);Require(expectedRevision==before.Revision,"teleport_revision_conflict");
        Require(add?authoritativeMapId>0&&authoritativeMapId!=EmptyMap:deleteMapId>0,"teleport_map_invalid");
        if(!add&&deleteMapId==EmptyMap)return before;
        int[] maps=vip?before.Vip:before.Regular;
        int index=Array.IndexOf(maps,add?EmptyMap:deleteMapId);
        if(index<0)return before;
        Require(before.Revision<long.MaxValue,"teleport_revision_overflow");
        maps=maps.ToArray();maps[index]=add?authoritativeMapId:EmptyMap;
        return vip?before with{Revision=before.Revision+1,Vip=maps}:before with{Revision=before.Revision+1,Regular=maps};
    }
    private static void Require(bool accepted,string code){if(!accepted)throw new InventoryException(code);}
}
