using Mmo.Core;
using SirupSaga.Content;
using SirupSaga.Protocol;

namespace SirupSaga.GameNode;

public readonly record struct MapInstanceKey(int WorldId, int ChannelId, int MapId, Guid InstanceId);
public readonly record struct ActorHandle(int Slot, int Generation);
internal sealed record ActorSeed(MapInstanceKey Key, Spawn Spawn, ActorHandle Handle, int Kind, string Name);
// Facing이 null이면 기존 방향을 유지한다. 값은 -1(왼쪽) 또는 1(오른쪽)이다.
internal sealed record ActorStatePatch(int X, int Y, int Hp, int MaxHp, string Action, ActorEquipment[]? Equipment = null, NpcAppearanceView? Appearance = null, int? Facing = null);
public sealed record WorldPositionCommand(Guid SessionId, long SessionGeneration, long OwnerEpoch, int MapId, int X, int Y,Guid? InstanceId=null,Guid? OperationId=null);
public sealed record WorldPlacementCommand(Guid OperationId,Guid CharacterId,long OwnerEpoch,int MapId,int X,int Y,Guid InstanceId);

internal sealed class SessionProjection(MapInstanceKey key, ActorHandle handle)
{
    public MapInstanceKey Key = key;
    public ActorHandle Handle = handle;
    public bool NeedsBaseline = true;
    public readonly Dictionary<ActorHandle, ActorView> Known = [];
}

// Membership/index changes occur at Admin/C. D only reads this map snapshot;
// each session owns its Known view. Separate map keys have independent DAGs.
internal sealed class WorldProjection(ContentCatalog content)
{
    public const int CellSize = 256;
    private const int AoiX = 600, AoiY = 400;
    private readonly Dictionary<MapInstanceKey, MapState> _maps = [];
    private readonly WavefrontGrid _diagnosticGrid = new(8, 4);
    public int SectionCount { get; private set; } = 32;
    public int MapCount=>_maps.Count;
    public int TopologyRevision { get; private set; }
    private sealed class MapState(MapContent definition, int offset)
    {
        public readonly MapContent Definition = definition;
        public int Offset = offset;
        public readonly WavefrontGrid Grid = new((definition.Bounds.Width + 255) / 256, (definition.Bounds.Height + 255) / 256);
        public readonly Dictionary<int, ActorView> Actors = [];
        public Dictionary<int,ActorView>? PublishedActors;
        public readonly Dictionary<int, int> Generations = [];
        public readonly SortedSet<int> Free = [];
        public readonly Dictionary<(int X, int Y), HashSet<int>> Cells = [];
        public readonly List<ActorSeed> Seeds = [];
        public int NextSlot = 1;
    }
    private MapState Map(MapInstanceKey key)
    {
        if (_maps.TryGetValue(key, out var existing)) return existing;
        var definition = content.Preview().Maps.SingleOrDefault(x => x.MapId == key.MapId)
            ?? throw new ProtocolViolationException("맵 콘텐츠가 없다.");
        var map = new MapState(definition, SectionCount);
        _maps.Add(key, map); SectionCount += map.Grid.Count; ++TopologyRevision;
        foreach (var spawn in definition.Spawns)
        {
            var actor = content.Preview().Actors.Single(x => x.ContentId == spawn.ContentId);
            int kind = actor.Category switch { "npc" => 2, "monster" => 3, _ => 0 };
            if (kind != 0)
            {
                int hp = kind == 3 ? content.Combat.Mob(int.Parse(actor.ContentId.AsSpan(4))).MaxHp : 0;
                var handle = Add(map, kind, actor.ContentId, actor.Name, spawn.X, spawn.Y, hp, hp);
                map.Seeds.Add(new(key, spawn, handle, kind, actor.Name));
            }
        }
        return map;
    }
    private static (int, int) Cell(int x, int y) => ((int)Math.Floor(x / (double)CellSize), (int)Math.Floor(y / (double)CellSize));
    private static void Index(MapState map, ActorView actor)
    {
        var cell = Cell(actor.X, actor.Y);
        if (!map.Cells.TryGetValue(cell, out var slots)) map.Cells.Add(cell, slots = []);
        slots.Add(actor.Slot);
    }
    private static void Unindex(MapState map, ActorView actor)
    {
        var cell = Cell(actor.X, actor.Y);
        if (map.Cells.TryGetValue(cell, out var slots) && slots.Remove(actor.Slot) && slots.Count == 0) map.Cells.Remove(cell);
    }
    private static ActorHandle Add(MapState map, int kind, string contentId, string name, int x, int y, int hp = 0, int maxHp = 0, string action = "idle")
    {
        if (map.Actors.Count >= 1024) throw new ProtocolViolationException("맵 actor 상한을 초과한다.");
        int slot = map.Free.Count == 0 ? map.NextSlot++ : map.Free.Min;
        map.Free.Remove(slot);
        int generation = map.Generations.TryGetValue(slot, out var previous) ? checked(previous + 1) : 1;
        map.Generations[slot] = generation;
        var actor = new ActorView { Slot = slot, Generation = generation, Kind = kind, ContentId = contentId, Name = name, X = x, Y = y, Revision = 1, Hp = hp, MaxHp = maxHp, Action = action, Facing = -1 };
        map.Actors.Add(slot, actor); Index(map, actor);
        return new(slot, generation);
    }
    public SessionProjection Join(MapInstanceKey key, string name, int x, int y, int hp = 0, int maxHp = 0)
    {
        var map = Map(key); CheckPosition(map, x, y);
        return new(key, Add(map, 1, "character:test", name, x, y, hp, maxHp));
    }
    public void Leave(SessionProjection projection)
    {
        var map = _maps[projection.Key];
        if (map.Actors.TryGetValue(projection.Handle.Slot, out var actor) && actor.Generation == projection.Handle.Generation)
        {
            Unindex(map, actor); map.Actors.Remove(actor.Slot);
            if (actor.Generation < int.MaxValue) map.Free.Add(actor.Slot);
        }
    }
    public void Relocate(SessionProjection projection, int mapId, int x, int y,Guid? instanceId=null)
    {
        var key = projection.Key with { MapId = mapId,InstanceId=instanceId??projection.Key.InstanceId };
        var target = Map(key); CheckPosition(target, x, y);
        var source = _maps[projection.Key];
        var actor = source.Actors[projection.Handle.Slot];
        if (key != projection.Key)
        {
            if (target.Actors.Count >= 1024) throw new ProtocolViolationException("Target map actor capacity exceeded");
            Leave(projection);
            projection.Key = key; projection.Handle = Add(target, actor.Kind, actor.ContentId, actor.Name, x, y, actor.Hp, actor.MaxHp, actor.Action);
            target.Actors[projection.Handle.Slot].Equipment = CopyEquipment(actor.Equipment); target.Actors[projection.Handle.Slot].Appearance = CopyAppearance(actor.Appearance);
            target.Actors[projection.Handle.Slot].Facing = actor.Facing;
            projection.NeedsBaseline = true; projection.Known.Clear();
        }
        else if (actor.X != x || actor.Y != y)
        {
            Unindex(source, actor);
            var changed = Copy(actor); changed.X = x; changed.Y = y; ++changed.Revision;
            source.Actors[actor.Slot] = changed; Index(source, changed);
        }
    }
    public bool IsAlive(MapInstanceKey key, ActorHandle handle) => _maps.TryGetValue(key, out var map) && map.Actors.TryGetValue(handle.Slot, out var actor) && actor.Generation == handle.Generation;
    public MapInstanceKey[] MapKeys() => [.. _maps.Keys];
    public bool RetireEmptyInstance(MapInstanceKey key)
    {
        if(key.InstanceId==Guid.Empty || !_maps.TryGetValue(key,out var map) || map.Actors.Values.Any(actor=>actor.Kind==1))return false;
        _maps.Remove(key);int offset=32;
        foreach(var remaining in _maps.Values){remaining.Offset=offset;offset+=remaining.Grid.Count;}
        SectionCount=offset;++TopologyRevision;return true;
    }
    public ActorSeed[] ActorSeeds(MapInstanceKey key) => [.. _maps[key].Seeds];
    public ActorView? FindActor(MapInstanceKey key, ActorHandle handle) =>
        _maps.TryGetValue(key, out var map) && map.Actors.TryGetValue(handle.Slot, out var actor) && actor.Generation == handle.Generation ? Copy(actor) : null;
    public bool UpdateActor(MapInstanceKey key, ActorHandle handle, ActorStatePatch patch)
    {
        var actor = FindActor(key, handle);
        if (actor is null) return false;
        var map = _maps[key]; CheckPosition(map, patch.X, patch.Y);
        if (patch.Hp < 0 || patch.MaxHp < patch.Hp || patch.Action.Length is < 1 or > 32) throw new ProtocolViolationException("actor 상태가 잘못되었다.");
        var equipment = patch.Equipment ?? actor.Equipment; var appearance = patch.Appearance ?? actor.Appearance;
        int facing = patch.Facing ?? actor.Facing;
        if (facing is not (-1 or 1)) throw new ProtocolViolationException("actor 방향이 잘못되었다.");
        if (equipment.Length > 20 || equipment.Select(e => e.Slot).Distinct().Count() != equipment.Length || equipment.Any(e => e.Slot is < -20 or > -1 || e.ItemId <= 0))
            throw new ProtocolViolationException("장비 표시 계약이 잘못되었다.");
        bool sameEquipment = actor.Equipment.Select(e => (e.Slot,e.ItemId)).SequenceEqual(equipment.Select(e => (e.Slot,e.ItemId)));
        if (actor.X == patch.X && actor.Y == patch.Y && actor.Hp == patch.Hp && actor.MaxHp == patch.MaxHp && actor.Action == patch.Action && actor.Facing == facing && sameEquipment && SameAppearance(actor.Appearance,appearance)) return true;
        Unindex(map, actor); actor.X = patch.X; actor.Y = patch.Y; actor.Hp = patch.Hp; actor.MaxHp = patch.MaxHp; actor.Action = patch.Action; actor.Facing = facing;
        actor.Equipment = CopyEquipment(equipment); actor.Appearance = CopyAppearance(appearance);
        actor.Revision = checked(actor.Revision + 1); map.Actors[actor.Slot] = actor; Index(map, actor);
        return true;
    }
    public bool RetireActor(MapInstanceKey key, ActorHandle handle)
    {
        if (FindActor(key, handle) is not { } actor) return false;
        var map = _maps[key]; Unindex(map, actor); map.Actors.Remove(handle.Slot);
        if (handle.Generation < int.MaxValue) map.Free.Add(handle.Slot);
        return true;
    }
    public ActorHandle SpawnActor(MapInstanceKey key, Spawn spawn, int kind, string name, int hp, int maxHp, string action = "idle")
    {
        var map = _maps[key]; CheckPosition(map, spawn.X, spawn.Y);
        return Add(map, kind, spawn.ContentId, name, spawn.X, spawn.Y, hp, maxHp, action);
    }
    public ActorView Self(SessionProjection projection) => _maps[projection.Key].Actors[projection.Handle.Slot];
    // C의 마지막에 게시한 DTO는 다음 C까지 D가 읽기 전용으로 공유한다.
    // actor revision이 같으면 과거 불변 DTO를 재사용하며 실제 actor를 노출하지 않는다.
    public void PublishViewSnapshot()
    {
        foreach(var map in _maps.Values)
        {
            var previous=map.PublishedActors;var published=new Dictionary<int,ActorView>(map.Actors.Count);
            foreach(var (slot,actor) in map.Actors)
                published.Add(slot,previous is not null && previous.TryGetValue(slot,out var old) && old.Generation==actor.Generation && old.Revision==actor.Revision?old:Copy(actor));
            map.PublishedActors=published;
        }
    }
    public ActorView[] Visible(SessionProjection projection,bool publishedSnapshot=false)
    {
        var map = _maps[projection.Key]; var self = Self(projection);
        var minimum = Cell(self.X - AoiX, self.Y - AoiY); var maximum = Cell(self.X + AoiX, self.Y + AoiY);
        var result = new List<ActorView>();
        for (int x = minimum.Item1; x <= maximum.Item1; ++x)
            for (int y = minimum.Item2; y <= maximum.Item2; ++y)
                if (map.Cells.TryGetValue((x, y), out var slots))
                    foreach (int slot in slots)
                    {
                        var actor = map.Actors[slot];
                        if(actor.Action=="gm-hide" && actor.Slot!=projection.Handle.Slot)continue;
                        if (Math.Abs((long)actor.X - self.X) <= AoiX && Math.Abs((long)actor.Y - self.Y) <= AoiY)
                            result.Add(publishedSnapshot && map.PublishedActors is {} published?published[slot]:Copy(actor));
                    }
        return result.OrderBy(a => a.Slot).ToArray();
    }
    public int Section(SessionProjection projection)
    {
        var self = Self(projection);
        return SectionAt(projection.Key, self.X, self.Y);
    }
    public int SectionAt(MapInstanceKey key, int px, int py)
    {
        var map = _maps[key]; CheckPosition(map, px, py);
        int columns = (map.Definition.Bounds.Width + 255) / CellSize, rows = (map.Definition.Bounds.Height + 255) / CellSize;
        int x = Math.Clamp((px - map.Definition.Bounds.X) / CellSize, 0, columns - 1);
        int y = Math.Clamp((py - map.Definition.Bounds.Y) / CellSize, 0, rows - 1);
        return map.Offset + y * columns + x;
    }
    public int[] OwnedNeighborSections(int globalSection)
    {
        foreach (var map in _maps.Values)
            if (globalSection >= map.Offset && globalSection < map.Offset + map.Grid.Count)
            {
                Span<int> neighbors = stackalloc int[9];
                int count = map.Grid.NeighborsInto(globalSection - map.Offset, neighbors);
                var result = new int[count];
                for (int i = 0; i < count; ++i) result[i] = map.Offset + neighbors[i];
                return result;
            }
        return [];
    }
    public int[] Predecessors(int section)
    {
        if (section < 32) return _diagnosticGrid.PredecessorsOf(section);
        foreach (var map in _maps.Values)
            if (section >= map.Offset && section < map.Offset + map.Grid.Count)
                return map.Grid.PredecessorsOf(section - map.Offset).Select(p => p + map.Offset).ToArray();
        throw new ArgumentOutOfRangeException(nameof(section));
    }
    public static ActorView Copy(ActorView actor) => new()
    { Slot = actor.Slot, Generation = actor.Generation, Kind = actor.Kind, ContentId = actor.ContentId, Name = actor.Name, X = actor.X, Y = actor.Y, Revision = actor.Revision, Hp = actor.Hp, MaxHp = actor.MaxHp, Action = actor.Action, Facing = actor.Facing, Equipment = CopyEquipment(actor.Equipment), Appearance = CopyAppearance(actor.Appearance) };
    private static bool SameAppearance(NpcAppearanceView? left,NpcAppearanceView? right) =>
        left is null ? right is null : right is not null && left.Skin==right.Skin && left.Face==right.Face && left.Hair==right.Hair && left.Gender==right.Gender && left.Revision==right.Revision;
    public static NpcAppearanceView? CopyAppearance(NpcAppearanceView? value) => value is null ? null : new()
    {Skin=value.Skin,Face=value.Face,Hair=value.Hair,Gender=value.Gender,Revision=value.Revision};
    public static ActorEquipment[] CopyEquipment(ActorEquipment[] values) => values.Select(e => new ActorEquipment { Slot = e.Slot, ItemId = e.ItemId }).ToArray();
    private static void CheckPosition(MapState map, int x, int y)
    {
        var b = map.Definition.Bounds;
        // Feet anchors may touch the lower boundary; section ownership clamps
        // that edge to the final row. Body extents are bounded by physics.
        if (x < b.X || x >= (long)b.X + b.Width || y < b.Y || y > (long)b.Y + b.Height)
            throw new ProtocolViolationException("맵 bounds를 벗어난 위치다.");
    }
}
