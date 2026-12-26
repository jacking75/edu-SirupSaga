using System.Net.WebSockets;
using System.Text;
using System.Threading.Channels;

var builder = WebApplication.CreateBuilder(args);
builder.WebHost.UseUrls("http://127.0.0.1:25049");
var room = new Room();
builder.Services.AddHostedService(_ => room);
var app = builder.Build();
app.UseWebSockets();
app.UseDefaultFiles();
app.UseStaticFiles();
app.Map("/room", async (HttpContext http) =>
{
    if (!http.WebSockets.IsWebSocketRequest ||
        http.Request.Headers.Origin != "http://127.0.0.1:25049")
    {
        http.Response.StatusCode = 400;
        return;
    }

    using var socket = await http.WebSockets.AcceptWebSocketAsync();
    using var stop = CancellationTokenSource.CreateLinkedTokenSource(
        http.RequestAborted, app.Lifetime.ApplicationStopping);
    var player = new Player();
    await room.Enter(player, stop.Token);
    try
    {
        var read = Receive(socket, player, stop.Token);
        var write = Send(socket, player, stop.Token);
        var first = await Task.WhenAny(read, write);
        // 만석 안내를 전송한 쪽이 끝나면 브라우저의 닫기 응답을 잠깐 기다린다.
        if (first == write && write.IsCompletedSuccessfully)
        {
            stop.CancelAfter(TimeSpan.FromSeconds(2));
            await socket.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, "full", stop.Token);
            await read;
        }
        stop.Cancel();
        await Task.WhenAll(read, write);
    }
    catch (OperationCanceledException) when (stop.IsCancellationRequested) { }
    catch (WebSocketException) { /* 탭을 갑자기 닫아도 아래에서 퇴장한다. */ }
    finally
    {
        player.Leave();
    }
});
await app.RunAsync();

static async Task Receive(WebSocket socket, Player player, CancellationToken token)
{
    var one = new byte[1];
    while (!token.IsCancellationRequested)
    {
        var message = await socket.ReceiveAsync(one.AsMemory(), token);
        if (message.MessageType != WebSocketMessageType.Text ||
            !message.EndOfMessage || message.Count != 1) return;
        int direction = (char)one[0] switch
        {
            'L' => -1,
            'R' => 1,
            'S' => 0,
            _ => 2
        };
        if (direction == 2) return;
        player.Input.Writer.TryWrite(direction);
    }
}

static async Task Send(WebSocket socket, Player player, CancellationToken token)
{
    await foreach (var body in player.Frames.Reader.ReadAllAsync(token))
        await socket.SendAsync(body.AsMemory(), WebSocketMessageType.Text, true, token);
}

sealed class Player
{
    // 방향과 전체 화면은 각각 가장 최근 값 하나로 대체할 수 있다.
    public readonly Channel<int> Input = Latest<int>();
    public readonly Channel<byte[]> Frames = Latest<byte[]>();
    private static Channel<T> Latest<T>() =>
        Channel.CreateBounded<T>(new BoundedChannelOptions(1)
        {
            SingleReader = true,
            SingleWriter = true,
            FullMode = BoundedChannelFullMode.DropOldest
        });

    public bool Left => Volatile.Read(ref left) != 0;
    private int left;
    public void Leave() => Interlocked.Exchange(ref left, 1);

    // 아래 세 필드는 방을 돌리는 작업만 읽고 쓴다.
    public int Id;
    public int X;
    public int Direction;
}

sealed class Room : BackgroundService
{
    private readonly Channel<Player> arrivals = Channel.CreateBounded<Player>(8);
    private readonly List<Player> players = [];
    private int serial;
    private long tick;

    public ValueTask Enter(Player player, CancellationToken token) =>
        arrivals.Writer.WriteAsync(player, token);

    protected override async Task ExecuteAsync(CancellationToken token)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(50));
        while (await timer.WaitForNextTickAsync(token)) Step();
    }

    private void Step()
    {
        ++tick;
        players.RemoveAll(player => player.Left);
        for (int i = 0; i < 8 && arrivals.Reader.TryRead(out var newcomer); i++)
        {
            if (newcomer.Left) continue;
            if (players.Count >= 2)
            {
                newcomer.Frames.Writer.TryWrite("full"u8.ToArray());
                newcomer.Frames.Writer.Complete();
                continue;
            }
            newcomer.Id = ++serial;
            newcomer.X = players.Count == 0 ? 25 : 75;
            players.Add(newcomer);
        }
        if (players.Count == 0) return;

        foreach (var player in players)
        {
            if (player.Input.Reader.TryRead(out int direction))
                player.Direction = direction;
            player.X = Math.Clamp(player.X + player.Direction * 2, 0, 100);
        }
        string positions = string.Join(" ", players.Select(p => $"{p.Id},{p.X}"));
        foreach (var player in players)
        {
            var packet = Encoding.UTF8.GetBytes($"{tick} {player.Id} {positions}");
            player.Frames.Writer.TryWrite(packet);
        }
    }
}
