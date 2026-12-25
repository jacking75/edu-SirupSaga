using System.Security.Cryptography;
using System.Text.Json;

namespace SirupSaga.Content;

public sealed record Bounds(int X, int Y, int Width, int Height);
public sealed record Point(int X, int Y);
public sealed record Foothold(int Id, int X1, int Y1, int X2, int Y2, int Previous, int Next, bool OneWay);
public sealed record Portal(string Id, int X, int Y, int TargetMapId, string TargetPortal, string Kind);
public sealed record Ladder(string Id, int X, int Y1, int Y2, string Kind);
public sealed record Spawn(string Id, string ContentId, int X, int Y, int FootholdId);
public sealed record MapMovementRules(bool Swim = false, bool JumpAllowed = true, long? FieldLimitRaw = null, string ReconstructionStatus = "provisional",int ReturnMapId=100000000);
public sealed record MapContent(int MapId, string Name, Bounds Bounds, Foothold[] Footholds, Portal[] Portals, Ladder[] Ladders, Spawn[] Spawns, string ReconstructionStatus, string[] EvidenceIds, MapMovementRules? Rules = null);
public sealed record ActorContent(string ContentId, string Category, string Name, Bounds VisualBounds, Bounds CollisionBounds, Bounds Hitbox, Point Anchor, Dictionary<string, Point> AttachmentPoints, int Layer, string[] AnimationActions, string AssetStatus, string ReconstructionStatus, string[] EvidenceIds);
public sealed record MissingContent(string ContentId, string Category, string[] Properties, string Reason);
public sealed record ContentPreview(int SchemaVersion, string ContentVersion, string ContentHash, string CoordinateSystem, int UnitsPerPixel, MapContent[] Maps, ActorContent[] Actors, MissingContent[] Missing);

/// <summary>원본의 검증 여부와 테스트용 숫자를 분리한 읽기 전용 콘텐츠 로더다.</summary>
public sealed class ContentCatalog
{
    public static JsonSerializerOptions JsonOptions { get; } = new(JsonSerializerDefaults.Web) { WriteIndented = true };
    private readonly ContentPreview preview;
    private readonly string root;
    public CombatRules Combat { get; }
    public ItemRules Items { get; }
    public NpcRules Npcs { get; }
    public AbilityRules Abilities { get; }
    public EventContentRules? Events { get; }
    public string Hash => preview.ContentHash;

    private ContentCatalog(string root, ContentPreview preview)
    {
        this.root = root;
        this.preview = preview;
        Combat = CombatRules.Load(Path.Combine(root, "rules", "combat.json"));
        Items = ItemRules.Load(Path.Combine(root, "rules", "items.json"));
        Abilities = AbilityRules.Load(Path.Combine(root, "rules", "abilities.json"), Items);
        Npcs = NpcRules.Load(Path.Combine(root, "rules", "npcs.json"), Items, Combat, preview.ContentHash, Abilities, preview.Maps);
        if(File.Exists(Path.Combine(root,"rules","events.json")))
            Events=EventContentRules.Load(Path.Combine(root,"rules","events.json"),Path.Combine(root,"rules","event-maps.json"));
    }

    public static ContentCatalog Load(string contentRoot)
    {
        var root = Path.GetFullPath(contentRoot);
        var bytes = File.ReadAllBytes(Path.Combine(root, "preview.json"));
        var preview = JsonSerializer.Deserialize<ContentPreview>(bytes, JsonOptions)
            ?? throw new InvalidDataException("콘텐츠 preview가 비어 있다.");
        var manifest = JsonDocument.Parse(File.ReadAllBytes(Path.Combine(root, "manifest.json")));
        using (manifest)
        {
            bool hasCombat = false, hasItems = false, hasNpcs = false, hasAbilities = false, hasEvents=false, hasEventMaps=false;
            foreach (var pack in manifest.RootElement.GetProperty("packs").EnumerateArray())
            {
                var relative = pack.GetProperty("path").GetString()!;
                hasCombat |= relative == "rules/combat.json";
                hasItems |= relative == "rules/items.json";
                hasNpcs |= relative == "rules/npcs.json";
                hasAbilities |= relative == "rules/abilities.json";
                hasEvents |= relative == "rules/events.json";
                hasEventMaps |= relative == "rules/event-maps.json";
                var path = Path.GetFullPath(Path.Combine(root, relative));
                if (!path.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase))
                    throw new InvalidDataException("콘텐츠 pack 경로가 루트를 벗어난다.");
                var hash = Convert.ToHexStringLower(SHA256.HashData(File.ReadAllBytes(path)));
                if (hash != pack.GetProperty("sha256").GetString())
                    throw new InvalidDataException($"콘텐츠 pack hash가 일치하지 않는다: {relative}");
            }
            if (preview.ContentHash != manifest.RootElement.GetProperty("contentHash").GetString())
                throw new InvalidDataException("콘텐츠 버전 hash가 일치하지 않는다.");
            if (!hasCombat) throw new InvalidDataException("검증된 전투 rule pack이 누락되었다.");
            if (!hasItems) throw new InvalidDataException("아이템 rule pack이 누락되었다.");
            if (!hasNpcs) throw new InvalidDataException("NPC rule pack이 누락되었다.");
            if (!hasAbilities) throw new InvalidDataException("능력 rule pack이 누락되었다.");
            if(hasEvents!=hasEventMaps || File.Exists(Path.Combine(root,"rules","events.json"))!=hasEvents ||
                File.Exists(Path.Combine(root,"rules","event-maps.json"))!=hasEventMaps)
                throw new InvalidDataException("이벤트 규칙과 지형의 검증 pack이 누락되었다.");
        }
        Validate(preview);
        return new ContentCatalog(root, preview);
    }

    public ContentPreview Preview() => preview;
    public JsonDocument ReadRuleEvidence(string name)
    {
        if (name is not ("combat" or "items" or "npcs" or "abilities" or "events")) throw new ArgumentOutOfRangeException(nameof(name));
        return JsonDocument.Parse(File.ReadAllBytes(Path.Combine(root, "rules", name + ".json")));
    }
    public JsonDocument ReadEvidence(string name)
    {
        if (name is not ("source-manifest" or "migration-cards" or "references" or "source-index" or "code-reference-cards" or "runtime-content-cards"))
            throw new ArgumentOutOfRangeException(nameof(name));
        return JsonDocument.Parse(File.ReadAllBytes(Path.Combine(root, "evidence", name + ".json")));
    }

    private static void Validate(ContentPreview value)
    {
        if (value.SchemaVersion != 1 || value.UnitsPerPixel != 1)
            throw new InvalidDataException("지원하지 않는 콘텐츠 schema 또는 좌표 단위다.");
        var actorIds = value.Actors.Select(actor => actor.ContentId).ToHashSet(StringComparer.Ordinal);
        var mapIds = value.Maps.Select(map => map.MapId).ToHashSet();
        if (actorIds.Count != value.Actors.Length || mapIds.Count != value.Maps.Length)
            throw new InvalidDataException("콘텐츠 ID가 중복된다.");
        foreach (var actor in value.Actors)
            if (actor.VisualBounds.Width <= 0 || actor.VisualBounds.Height <= 0 || actor.CollisionBounds.Width <= 0 || actor.CollisionBounds.Height <= 0 || actor.Hitbox.Width <= 0 || actor.Hitbox.Height <= 0)
                throw new InvalidDataException("actor bounds 크기는 양수여야 한다.");
        foreach (var map in value.Maps)
        {
            if (map.Rules is { } rules && rules.ReconstructionStatus is not ("verified" or "inferred" or "provisional" or "missing"))
                throw new InvalidDataException("맵 이동 정책의 근거 상태가 잘못되었다.");
            var footholds = map.Footholds.Select(foothold => foothold.Id).ToHashSet();
            if (map.Bounds.Width <= 0 || map.Bounds.Height <= 0 || footholds.Count != map.Footholds.Length || map.Portals.Select(portal => portal.Id).Distinct().Count() != map.Portals.Length)
                throw new InvalidDataException("맵 bounds 또는 발판 ID가 잘못되었다.");
            foreach (var foothold in map.Footholds)
                if (foothold.X1 >= foothold.X2 || foothold.Previous != 0 && !footholds.Contains(foothold.Previous) || foothold.Next != 0 && !footholds.Contains(foothold.Next))
                    throw new InvalidDataException("발판 연결이 잘못되었다.");
            foreach (var portal in map.Portals)
                if (!mapIds.Contains(portal.TargetMapId) || !value.Maps.Single(target => target.MapId == portal.TargetMapId).Portals.Any(target => target.Id == portal.TargetPortal))
                    throw new InvalidDataException("포탈 목적지가 존재하지 않는다.");
            foreach (var spawn in map.Spawns)
                if (!actorIds.Contains(spawn.ContentId) || !footholds.Contains(spawn.FootholdId))
                    throw new InvalidDataException("spawn 콘텐츠 또는 발판 참조가 누락되었다.");
        }
    }
}
