using System.Diagnostics;
using Mmo.Data;
using MySqlConnector;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

// 로컬 실습 서버(start-local.ps1)에 붙는 공통 도구. 실습 SQLite만 건드린다.
internal sealed class Lab
{
    public const string Api = "http://127.0.0.1:25042";
    public const string Ws = "ws://127.0.0.1:25043/game";
    public const string Origin = "http://127.0.0.1:25041";
    public const string Node = "http://127.0.0.1:25045";

    public readonly string Root;
    public readonly ContentCatalog Content;
    public readonly IDbSessionFactory Db;
    public readonly GameRepository Repository;

    public Lab(string? contentRoot = null)
    {
        Root = FindRoot();
        Db = PersistenceSetup.Create(Options(Root));
        Content = ContentCatalog.Load(contentRoot is null ? Path.Combine(Root, "content") : Path.GetFullPath(contentRoot, Root));
        Repository = new GameRepository(Db, Content.Items, Content.Abilities);
    }

    public string Runtime(string name) => Path.Combine(Root, ".runtime", name);

    // 기본은 실습 SQLite다. MySQL 대조는 SIRUP_PRACTICE_MYSQL을 지정할 때만 하고, 이름이 실습용인 DB만 건드린다.
    private static DbOptions Options(string root)
    {
        if (Environment.GetEnvironmentVariable("SIRUP_PRACTICE_MYSQL") is { } mysql)
        {
            if (!new MySqlConnectionStringBuilder(mysql).Database.StartsWith("sirupsaga_practice", StringComparison.Ordinal))
                throw new InvalidOperationException("SIRUP_PRACTICE_MYSQL의 Database 이름은 sirupsaga_practice로 시작해야 한다.");
            return new DbOptions { AutoMigrate = false, Provider = DbProviderKind.MySql, ConnectionString = mysql };
        }
        if (Environment.GetEnvironmentVariable("Database__ConnectionString") is not null || Environment.GetEnvironmentVariable("Database__Provider") is not null)
            throw new InvalidOperationException("Database__ 환경 변수가 설정돼 있다. 이 도구는 실습 DB만 사용한다. 새 창에서 실행한다.");
        var database = Path.Combine(root, ".runtime", "sirupsaga-p02.sqlite");
        if (!File.Exists(database)) throw new InvalidOperationException("실습 DB가 없다. docs/book/index.html의 처음 준비에서 --migrate로 DB를 준비한 뒤 tools/start-local.ps1을 실행한다.");
        return new DbOptions { AutoMigrate = false, ConnectionString = "Data Source=" + database };
    }

    private static string FindRoot()
    {
        for (var d = new DirectoryInfo(Environment.CurrentDirectory); d is not null; d = d.Parent)
            if (File.Exists(Path.Combine(d.FullName, "content", "manifest.json"))) return d.FullName;
        throw new InvalidOperationException("저장소 루트를 찾지 못했다.");
    }

    public async Task<long> SqlAsync(string sql, bool scalar = false, params (string Name, object Value)[] values)
    {
        await using var session = await Db.OpenAsync(CancellationToken.None);
        await using var command = session.Connection.CreateCommand();
        command.CommandText = sql;
        foreach (var (name, value) in values)
        {
            var parameter = command.CreateParameter();
            parameter.ParameterName = "@" + name;
            parameter.Value = value;
            command.Parameters.Add(parameter);
        }
        return scalar ? Convert.ToInt64(await command.ExecuteScalarAsync() ?? 0L) : await command.ExecuteNonQueryAsync();
    }

    // 실습 배치용이다. 접속하기 전에만 캐릭터의 저장 위치를 옮긴다.
    public Task PlaceAsync(Player player, int mapId, int x, int y) => SqlAsync(
        "UPDATE Characters SET MapId=@map,X=@x,Y=@y,FixedX=NULL,FixedY=NULL WHERE CharacterId=@id", false,
        ("map", mapId), ("x", x), ("y", y), ("id", Guid.Parse(player.Character.CharacterId).ToString("N")));

    public Player NewPlayer(double lifetimeSeconds = 300) => new(default, Api, Ws, Origin, lifetimeSeconds);

    public async Task<Bot> JoinAsync(string prefix, int channel = 1, Func<Player, Task>? beforeJoin = null, double lifetimeSeconds = 300)
    {
        var player = NewPlayer(lifetimeSeconds);
        await player.Create(prefix);
        if (beforeJoin is not null) await beforeJoin(player);
        await player.Join(Content, channel);
        var bot = new Bot(player);
        for (int chunk = 0; chunk < player.Map.ChunkCount; chunk++)
            bot.Apply(await player.Wait<SnapshotChunk>(s => s.SnapshotId == player.Map.SnapshotId));
        return bot;
    }
}

// 받은 메시지에서 눈에 보이는 actor 위치를 따라간다.
internal sealed class Bot(Player player) : IAsyncDisposable
{
    public readonly Player Player = player;
    public readonly Dictionary<(int Slot, int Generation), ActorView> Actors = [];
    // Seen에서 여기까지 반영했다. Player.Discard()는 Seen을 비워 이 위치와 어긋나므로 Refresh를 쓰는 동안에는 부르지 않는다.
    private int _seen;
    private long _input, _attack;
    public long SentInput => _input;

    public void Apply(SnapshotChunk chunk) { foreach (var actor in chunk.Actors) Actors[(actor.Slot, actor.Generation)] = actor; }

    // 반영한 메시지를 버린다. 오래 도는 부하에서 받은 메시지가 쌓이지 않게 한다.
    public void Compact() { Refresh(); Player.Discard(); _seen = 0; }

    public void Refresh()
    {
        foreach (var body in Player.Seen.Skip(_seen).ToArray())
        {
            _seen++;
            switch (body)
            {
                case SnapshotChunk chunk: Apply(chunk); break;
                case ActorSpawn spawn: Actors[(spawn.Actor.Slot, spawn.Actor.Generation)] = spawn.Actor; break;
                case ActorDespawn despawn: Actors.Remove((despawn.Slot, despawn.Generation)); break;
                case ActorDelta delta: Move(delta); break;
                case ActorDeltaBatch batch: foreach (var delta in batch.Deltas) Move(delta); break;
            }
        }
    }

    private void Move(ActorDelta delta)
    {
        if (Actors.TryGetValue((delta.Slot, delta.Generation), out var actor)) { actor.X = delta.X; actor.Y = delta.Y; actor.Hp = delta.Hp; }
    }

    // 좌표까지 걷는다. 가로 거리만 본다.
    public async Task<bool> WalkToAsync(int x, int tolerance, int seconds = 15)
    {
        var deadline = Stopwatch.GetTimestamp() + seconds * Stopwatch.Frequency;
        while (Stopwatch.GetTimestamp() < deadline)
        {
            Refresh();
            int dx = x - Self.X;
            if (Math.Abs(dx) <= tolerance) { await MoveAsync(0); await Task.Delay(150); Refresh(); return true; }
            await MoveAsync(Math.Sign(dx));
            await Task.Delay(50);
        }
        return false;
    }

    public ActorView Self => Actors[(Player.Map.SelfSlot, Player.Map.SelfGeneration)];

    public ActorView? NearestMonster() => Actors.Values.Where(a => a.Kind == 3 && a.Hp > 0)
        .OrderBy(a => Math.Abs(a.X - Self.X) + Math.Abs(a.Y - Self.Y)).FirstOrDefault();

    public Task MoveAsync(int horizontal) => Player.Send(PacketId.MoveInput, new MoveInput
    {
        InputSequence = ++_input, ClientTick = Math.Max(Player.ServerTick, Player.Map.ServerTick), SessionGeneration = Player.Auth.SessionGeneration,
        OwnerEpoch = Player.Map.OwnerEpoch, MapId = Player.Map.MapId, BaselineId = Player.Map.BaselineId, Horizontal = horizontal
    });

    // 대상과의 가로 거리가 [minimum, maximum]이 될 때까지 걷는다.
    public async Task<bool> ApproachAsync((int Slot, int Generation) target, int minimum, int maximum, int seconds = 15)
    {
        var deadline = Stopwatch.GetTimestamp() + seconds * Stopwatch.Frequency;
        while (Stopwatch.GetTimestamp() < deadline)
        {
            Refresh();
            if (!Actors.TryGetValue(target, out var mob)) return false;
            int dx = mob.X - Self.X, distance = Math.Abs(dx);
            if (distance >= minimum && distance <= maximum) { await MoveAsync(0); await Task.Delay(100); Refresh(); return true; }
            await MoveAsync(distance > maximum ? Math.Sign(dx) : dx >= 0 ? -1 : 1);
            await Task.Delay(50);
        }
        return false;
    }

    public AttackUse Attack((int Slot, int Generation) target)
    {
        int direction = Actors.TryGetValue(target, out var mob) && mob.X > Self.X ? 1 : -1;
        return new AttackUse
        {
            AttackId = Guid.NewGuid(), AttackSequence = ++_attack, TargetSlot = target.Slot, TargetGeneration = target.Generation,
            Direction = direction, Kind = 0, MapId = Player.Map.MapId, BaselineId = Player.Map.BaselineId,
            SessionGeneration = Player.Auth.SessionGeneration, OwnerEpoch = Player.Map.OwnerEpoch
        };
    }

    public ValueTask DisposeAsync() => Player.DisposeAsync();
}
