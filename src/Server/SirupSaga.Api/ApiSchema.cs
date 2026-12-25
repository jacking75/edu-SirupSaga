using System.Reflection;
using System.Text.Json;
using System.Text.Json.Nodes;
using SirupSaga.Persistence;
using SirupSaga.Content;

namespace SirupSaga.Api;

// JSON 계약의 필드명과 nullable은 서버 DTO에서 읽어 TypeScript 생성 입력으로 제공한다.
public static class ApiSchema
{
    public static JsonObject Build()
    {
        Type[] types = [typeof(RegisterRequest), typeof(LoginRequest), typeof(CreateCharacterRequest), typeof(AdmissionRequest),
            typeof(AccountView), typeof(LoginResponse), typeof(WorldView), typeof(ChannelView), typeof(Appearance), typeof(AppearanceOptionSet), typeof(CharacterView),
            typeof(CharacterState), typeof(TicketResult), typeof(ResumeTransferRequest), typeof(TransferResumeTicket), typeof(ApiProblem), typeof(CsrfResponse),
            typeof(ContentPreview), typeof(MapContent), typeof(ActorContent), typeof(MissingContent), typeof(Bounds), typeof(Point),
            typeof(Foothold), typeof(Portal), typeof(Ladder), typeof(Spawn), typeof(MapMovementRules),
            typeof(ItemDefinition), typeof(ItemRequirements), typeof(ItemStats), typeof(InventoryItem), typeof(InventoryCapacity), typeof(InventorySnapshot),
            typeof(NpcCharacterSnapshot), typeof(AssetCharacterSnapshot), typeof(CombatStats), typeof(NpcAppearance), typeof(NpcQuestSnapshot), typeof(NpcQuestState), typeof(QuestKillCount),
            typeof(AbilityCharacterSnapshot), typeof(AbilitySnapshot), typeof(LearnedAbility), typeof(AbilityCooldown), typeof(AbilityBuff),
            typeof(AbilityRecoveryTimer),typeof(PlayerAilment)];
        var schemas = new JsonObject();
        var nullability = new NullabilityInfoContext();
        foreach (var type in types)
        {
            var properties = new JsonObject();
            var required = new JsonArray();
            foreach (var property in type.GetProperties(BindingFlags.Public | BindingFlags.Instance))
            {
                var name = JsonNamingPolicy.CamelCase.ConvertName(property.Name);
                var nullable = nullability.Create(property).ReadState == NullabilityState.Nullable || Nullable.GetUnderlyingType(property.PropertyType) is not null;
                var schema = PropertySchema(Nullable.GetUnderlyingType(property.PropertyType) ?? property.PropertyType);
                if (nullable) schema["nullable"] = true;
                else required.Add(name);
                properties[name] = schema;
            }
            schemas[type.Name] = new JsonObject { ["type"] = "object", ["properties"] = properties, ["required"] = required };
        }
        return new JsonObject {
            ["openapi"] = "3.0.3", ["info"] = new JsonObject { ["title"] = "SirupSaga P02 API", ["version"] = "1" },
            ["paths"] = Paths(), ["components"] = new JsonObject { ["schemas"] = schemas,
                ["securitySchemes"] = new JsonObject { ["sessionCookie"] = new JsonObject { ["type"] = "apiKey", ["in"] = "cookie", ["name"] = RequestSecurity.SessionCookie } } }
        };
    }

    private static JsonObject PropertySchema(Type type)
    {
        if (type.IsArray) return new JsonObject { ["type"] = "array", ["items"] = PropertySchema(type.GetElementType()!) };
        if (type.IsGenericType && type.GetGenericTypeDefinition() == typeof(Dictionary<,>) && type.GenericTypeArguments[0] == typeof(string))
            return new JsonObject { ["type"] = "object", ["additionalProperties"] = PropertySchema(type.GenericTypeArguments[1]) };
        if (type == typeof(string) || type == typeof(Guid)) return new JsonObject { ["type"] = "string" };
        if (type.IsEnum) return new JsonObject { ["type"] = "integer", ["format"] = "int32", ["enum"] = new JsonArray(Enum.GetValues(type).Cast<object>().Select(v => JsonValue.Create(Convert.ToInt32(v))).ToArray<JsonNode?>()) };
        if (type == typeof(bool)) return new JsonObject { ["type"] = "boolean" };
        if (type == typeof(int)) return new JsonObject { ["type"] = "integer", ["format"] = "int32" };
        if (type == typeof(long)) return new JsonObject { ["type"] = "string", ["format"] = "int64" };
        return new JsonObject { ["$ref"] = "#/components/schemas/" + type.Name };
    }

    private static JsonObject Paths()
    {
        (string Path, string Method, string? Request, string? Response, bool Array)[] routes = [
            ("/api/auth/csrf", "get", null, nameof(CsrfResponse), false),
            ("/api/content/preview", "get", null, nameof(ContentPreview), false),
            ("/api/accounts", "post", nameof(RegisterRequest), nameof(AccountView), false),
            ("/api/auth/login", "post", nameof(LoginRequest), nameof(LoginResponse), false),
            ("/api/auth/logout", "post", null, null, false),
            ("/api/worlds", "get", null, nameof(WorldView), true),
            ("/api/worlds/{worldId}/channels", "get", null, nameof(ChannelView), true),
            ("/api/worlds/{worldId}/characters", "get", null, nameof(CharacterView), true),
            ("/api/characters", "get", null, nameof(CharacterView), true),
            ("/api/characters/{characterId}/inventory", "get", null, nameof(InventorySnapshot), false),
            ("/api/characters/{characterId}/npc-state", "get", null, nameof(NpcCharacterSnapshot), false),
            ("/api/characters/{characterId}/ability-state", "get", null, nameof(AbilityCharacterSnapshot), false),
            ("/api/characters/appearance-options", "get", null, nameof(AppearanceOptionSet), false),
            ("/api/characters", "post", nameof(CreateCharacterRequest), nameof(CharacterView), false),
            ("/api/characters/{characterId}", "delete", null, null, false),
            ("/api/game-tickets", "post", nameof(AdmissionRequest), nameof(TicketResult), false),
            ("/api/transfers/{transferId}/resume", "post", nameof(ResumeTransferRequest), nameof(TransferResumeTicket), false)
        ];
        var paths = new JsonObject();
        foreach (var route in routes)
        {
            JsonObject Schema(string name, bool array) => array
                ? new JsonObject { ["type"] = "array", ["items"] = new JsonObject { ["$ref"] = "#/components/schemas/" + name } }
                : new JsonObject { ["$ref"] = "#/components/schemas/" + name };
            var success = new JsonObject { ["description"] = "성공이다." };
            if (route.Response is not null) success["content"] = new JsonObject { ["application/json"] = new JsonObject { ["schema"] = Schema(route.Response, route.Array) } };
            var operation = new JsonObject { ["responses"] = new JsonObject { ["200"] = success } };
            if (route.Request is not null) operation["requestBody"] = new JsonObject { ["required"] = true, ["content"] = new JsonObject { ["application/json"] = new JsonObject { ["schema"] = Schema(route.Request, false) } } };
            var parameters = new JsonArray();
            if (route.Method != "get") parameters.Add(new JsonObject { ["name"] = "X-CSRF-Token", ["in"] = "header", ["required"] = true, ["schema"] = new JsonObject { ["type"] = "string" } });
            if (route.Path is not ("/api/accounts" or "/api/auth/login" or "/api/auth/csrf" or "/api/content/preview"))
                operation["security"] = new JsonArray(new JsonObject { ["sessionCookie"] = new JsonArray() });
            foreach (var part in route.Path.Split('/').Where(part => part.StartsWith('{')))
                parameters.Add(new JsonObject { ["name"] = part.Trim('{', '}'), ["in"] = "path", ["required"] = true, ["schema"] = new JsonObject { ["type"] = "string" } });
            if (parameters.Count > 0) operation["parameters"] = parameters;
            if (paths[route.Path] is not JsonObject path) paths[route.Path] = path = new JsonObject();
            path[route.Method] = operation;
        }
        return paths;
    }
}
