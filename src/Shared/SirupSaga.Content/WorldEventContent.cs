namespace SirupSaga.Content;

public sealed record WorldReactorPlacement(string SeedId,int MapId,int TemplateId,int X,int Y,string SourceName,string Status);
public sealed record BoatRouteDefinition(string Id,int StationMapId,int DepartureMapId,int FlightMapId,int CabinMapId,int ArrivalMapId,
    int TicketId=0,int BoardingNpcId=0,int TicketNpcId=0,int TicketMapId=0,long TicketPrice=0);
public sealed record WorldReactorDefinition(ReactorDefinition Rule,string SourceName,string StateStatus);

/// <summary>원본 action/drop과 자체 제작 state/배치를 분리한 실행 정의다.</summary>
public sealed class WorldEventContent
{
    public ReactorRules Reactors{get;}
    public WorldReactorDefinition[] Definitions{get;}
    public WorldReactorPlacement[] Placements{get;}
    public BoatRouteDefinition[] Boats{get;}
    public WorldEventContent(WorldReactorDefinition[] definitions,WorldReactorPlacement[] placements,BoatRouteDefinition[] boats,IReadOnlySet<int> maps)
    {
        Definitions=definitions;Placements=placements;Boats=boats;
        Reactors=new(definitions.Select(value=>value.Rule));
        if(definitions.Any(value=>value.StateStatus!="Q03-self-authored-provisional") ||
            placements.Select(value=>(value.MapId,value.SeedId)).Distinct().Count()!=placements.Length ||
            placements.Any(value=>!maps.Contains(value.MapId) || value.SeedId.Length is <1 or >64 || value.Status!="Q03-self-authored-provisional" ||
                !definitions.Any(definition=>definition.Rule.TemplateId==value.TemplateId)))
            throw new InvalidDataException("world_reactor_content_invalid");
        if(boats.Select(value=>value.Id).Distinct().Count()!=boats.Length || boats.Any(value=>value.Id.Length is <1 or >64 ||
            new[]{value.StationMapId,value.DepartureMapId,value.FlightMapId,value.ArrivalMapId}.Any(map=>!maps.Contains(map)) ||
            value.CabinMapId!=0 && !maps.Contains(value.CabinMapId) || value.TicketId!=0 &&
            (value.TicketPrice!=5000 || value.BoardingNpcId<=0 || value.TicketNpcId<=0 || !maps.Contains(value.TicketMapId))))throw new InvalidDataException("boat_route_content_invalid");
    }
    public WorldReactorPlacement[] InMap(int mapId)=>Placements.Where(value=>value.MapId==mapId).ToArray();
    public ReactorDefinition Definition(int template)=>Definitions.Single(value=>value.Rule.TemplateId==template).Rule;
}
