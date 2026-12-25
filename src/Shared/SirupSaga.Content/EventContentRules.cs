using System.Text.Json;

namespace SirupSaga.Content;

public sealed record EventArea(int Index,int X,int Y,int Width,int Height,int FeetY);
public sealed record EventPuzzleGeometry(int MapId,EventArea[] Areas,string CoordinateStatus,string Occupancy);
public sealed record EventMemberPosition(Guid CharacterId,int WorldId,int ChannelId,int MapId,Guid InstanceId,int X,int Y,int Hp);

/// <summary>자체 제작 PQ 지형의 권위 위치 집계 계약이다. 클라이언트의 점유 수를 받지 않는다.</summary>
public sealed class EventContentRules
{
    private readonly Dictionary<int,EventPuzzleGeometry> _puzzles;
    public string Version{get;}
    public WorldEventContent World{get;}
    public IReadOnlyCollection<EventPuzzleGeometry> Puzzles=>_puzzles.Values;
    private EventContentRules(JsonElement rules,JsonElement geometry)
    {
        Version=rules.GetProperty("ruleVersion").GetString()??throw new InvalidDataException("event_version_missing");
        if(Version.Length!=64 || !Version.All(char.IsAsciiHexDigit) || geometry.GetProperty("ruleVersion").GetString()!=Version)
            throw new InvalidDataException("event_geometry_version_changed");
        if(rules.GetProperty("schemaVersion").GetInt32()!=1 || geometry.GetProperty("schemaVersion").GetInt32()!=1)
            throw new InvalidDataException("event_schema_invalid");
        World=new(geometry.TryGetProperty("reactorDefinitions",out var definitions)?definitions.Deserialize<WorldReactorDefinition[]>(ContentCatalog.JsonOptions)!:[],
            geometry.TryGetProperty("reactorPlacements",out var placements)?placements.Deserialize<WorldReactorPlacement[]>(ContentCatalog.JsonOptions)!:[],
            rules.GetProperty("boat").GetProperty("routes").Deserialize<BoatRouteDefinition[]>(ContentCatalog.JsonOptions)!,
            geometry.GetProperty("maps").EnumerateArray().Select(map=>map.GetProperty("mapId").GetInt32()).ToHashSet());
        _puzzles=geometry.GetProperty("puzzles").Deserialize<EventPuzzleGeometry[]>(ContentCatalog.JsonOptions)!.ToDictionary(value=>value.MapId);
        foreach(var puzzle in _puzzles.Values)
        {
            var kind=puzzle.MapId==922010800?PartyEventKind.ToyCastle:PartyEventKind.Alley;
            var stage=EventPuzzleRules.Requirement(kind,puzzle.MapId);
            if(puzzle.CoordinateStatus!="Q03-self-authored-provisional" || puzzle.Occupancy!="authoritative-member-feet" ||
                puzzle.Areas.Length!=stage.Areas || !puzzle.Areas.Select(area=>area.Index).Order().SequenceEqual(Enumerable.Range(0,stage.Areas)) ||
                puzzle.Areas.Any(area=>area.Width<=0 || area.Height<=0 || area.FeetY<area.Y || (long)area.FeetY>(long)area.Y+area.Height))
                throw new InvalidDataException("event_geometry_invalid");
            foreach(var left in puzzle.Areas)foreach(var right in puzzle.Areas)
                if(left.Index<right.Index && left.X<(long)right.X+right.Width && right.X<(long)left.X+left.Width &&
                    left.Y<(long)right.Y+right.Height && right.Y<(long)left.Y+left.Height)
                    throw new InvalidDataException("event_geometry_overlaps");
        }
    }
    public static EventContentRules Load(string rulesPath,string geometryPath)
    {
        using var rules=JsonDocument.Parse(File.ReadAllBytes(rulesPath));
        using var geometry=JsonDocument.Parse(File.ReadAllBytes(geometryPath));
        return new(rules.RootElement,geometry.RootElement);
    }
    public int[] CountOccupants(PartyEventState state,int mapId,IReadOnlyList<EventMemberPosition> positions)
    {
        if(!_puzzles.TryGetValue(mapId,out var puzzle))throw new InvalidDataException("event_geometry_missing");
        if(positions.Any(value=>value.CharacterId==Guid.Empty) || positions.Select(value=>value.CharacterId).Distinct().Count()!=positions.Count)
            throw new InvalidDataException("event_positions_invalid");
        var counts=new int[puzzle.Areas.Length];
        foreach(var value in positions)
        {
            if(value.Hp<=0 || !state.Members.Contains(value.CharacterId) || value.WorldId!=state.WorldId || value.ChannelId!=state.ChannelId ||
                value.MapId!=mapId || value.InstanceId!=state.EventId)continue;
            foreach(var area in puzzle.Areas)
                if(value.X>=area.X && value.X<(long)area.X+area.Width && value.Y>=area.Y && value.Y<(long)area.Y+area.Height)++counts[area.Index];
        }
        return counts;
    }
}
