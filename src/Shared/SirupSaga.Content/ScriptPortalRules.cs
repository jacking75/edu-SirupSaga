namespace SirupSaga.Content;

public sealed record ScriptPortalDestination(int MapId,string PortalId,int MinimumLevel,int Capacity,bool CheckActive);

/// <summary>원본 이름·목적지·거리·레벨/정원 규칙이다. 좌표는 Q03 콘텐츠이며 이전 맵·전투/인원은 SQL 권위다.</summary>
public static class ScriptPortalRules
{
    public static bool IsFreeMarket(int mapId)=>mapId is >=910000000 and <=910000022;
    public static ScriptPortalDestination Resolve(int sourceMap,string portalId,int previousMap)=>portalId switch
    {
        "market00" when !IsFreeMarket(sourceMap)=>new(910000000,"out00",10,0,false),
        "out00" when IsFreeMarket(sourceMap)=>new(previousMap,"market00",0,0,false),
        "in00"=>new(220080001,"st00",120,0,true),
        "boss00"=>new(230040420,"out00",0,10,false),
        "ps00"=>new(280030000,"st00",50,20,true),
        _=>throw new InventoryException("script_portal_unknown")
    };
    public static bool InRange(int x,int y,int portalX,int portalY)=>
        Math.Abs((long)x-portalX)<=100&&Math.Abs((long)y-portalY)<=100;
}
