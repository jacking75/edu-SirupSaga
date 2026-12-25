using Mmo.Data;

namespace SirupSaga.Persistence;

public sealed record AccountView(string AccountId, string Username, bool EulaAccepted, bool PinEnabled);
public sealed record LoginResult(string SessionToken, AccountView Account, long ExpiresAt);
public sealed record WorldView(int WorldId, string Name, string State);
public sealed record ChannelView(int WorldId, int ChannelId, int Capacity, int Pending, int Active, string State, long Revision, long UpdatedAt)
{
    public int Number => ChannelId;
    public string Status => State;
    public int Population => Pending + Active;
    public string Congestion => Population >= Capacity ? "full" : Population >= Capacity * 0.8 ? "busy" : "normal";
}
public sealed record Appearance(int Skin = 0, int Face = 20000, int Hair = 30000, int Gender = 0);
public sealed record AppearanceOptionSet(int[] Skins, int[] Faces, int[] Hairs, int[] Genders);
public sealed record CharacterView(string CharacterId, string AccountId, int WorldId, string Name, Appearance Appearance, CharacterState State, long Revision, bool IsActive);
public sealed record CharacterState(int MapId = 100000000, int X = 0, int Y = 300, int Hp = 50, int Mp = 50, int MaxHp = 50, int MaxMp = 50, int Level = 1, int Job = 0, long Exp = 0, long Mesos = 0, int? FixedX = null, int? FixedY = null,
    int Ap = 0, int Sp = 0, int Strength = 12, int Dexterity = 5, int Intelligence = 4, int Luck = 4, long StatsRevision = 0);
public sealed record TicketResult(string Ticket, string AdmissionId, int WorldId, int ChannelId, string CharacterId, long ExpiresAt);
public sealed record ConsumedTicket(string AdmissionId, string AccountId, int WorldId, int ChannelId, string CharacterId, long ExpiresAt, Guid? TransferId = null, long OwnerEpoch = 0, long RouteEpoch = 0);
public sealed record CharacterLeaseView(string CharacterId, string AdmissionId, string OwnerNodeId, long OwnerEpoch, long LeaseUntil, int WorldId, int ChannelId);
public sealed record AdmissionActivation(CharacterLeaseView Lease, CharacterView Character, AssetCharacterSnapshot? Assets = null, NpcCharacterSnapshot? Npc = null, long RouteEpoch = 0,Guid InstanceId=default);
public sealed class PersistenceException(string code) : Exception(code)
{
    public string Code { get; } = code;
}

public static class PersistenceSetup
{
    public static IDbSessionFactory Create(DbOptions options)
    {
        options.Validate();
        if (options.Provider == DbProviderKind.MySql && new MySqlConnector.MySqlConnectionStringBuilder(options.ConnectionString).UseAffectedRows)
            throw new InvalidOperationException("MySQL에는 UseAffectedRows=false가 필요하다.");
        IDbProvider provider = options.Provider switch
        {
            DbProviderKind.Sqlite => new SqliteDbProvider(options),
            DbProviderKind.MySql => new MySqlDbProvider(options),
            _ => throw new ArgumentOutOfRangeException(nameof(options))
        };
        return new DbSessionFactory(provider, options);
    }
}
