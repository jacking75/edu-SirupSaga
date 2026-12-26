#:package Microsoft.Data.Sqlite@10.0.13
using Microsoft.Data.Sqlite;

// 보관할 필요가 없는 실습용 DB다. 같은 실행 안에서 연결만 여러 번 연다.
var path = Path.Combine(Path.GetTempPath(), $"collect-{Guid.NewGuid():N}.sqlite");
var options = new SqliteConnectionStringBuilder { DataSource = path, Pooling = false };
Console.WriteLine($"실습 DB  {path}");

using (var db = Open())
{
    using var setup = db.CreateCommand();
    setup.CommandText = """
        CREATE TABLE Bag (
            State TEXT NOT NULL,
            Shells INTEGER NOT NULL CHECK (Shells >= 0),
            Potions INTEGER NOT NULL CHECK (Potions >= 0)
        );
        INSERT INTO Bag VALUES ('시작 전', 0, 0);
        CREATE TABLE Receipt (Id TEXT PRIMARY KEY, Action TEXT NOT NULL);
        """;
    setup.ExecuteNonQuery();
}

Console.WriteLine("수락, 줍기, 버리기, 포기, 반납, 유실, 조회, 끝");
Console.WriteLine("변경할 때는 명령 뒤에 요청 번호를 붙인다. 예) 줍기 1");
while (Console.ReadLine() is { } line && line.Trim() != "끝")
{
    var parts = line.TrimStart('\uFEFF').Split(' ', StringSplitOptions.RemoveEmptyEntries);
    if (parts is ["조회"])
    {
        // 매번 새 연결에서 저장된 값만 읽는다.
        using var db = Open();
        using var query = db.CreateCommand();
        query.CommandText = """
            SELECT State, Shells, Potions, (SELECT count(*) FROM Receipt) FROM Bag
            """;
        using var row = query.ExecuteReader();
        row.Read();
        Console.WriteLine($"{row[0]} / 껍질 {row[1]} / 포션 {row[2]} / 영수증 {row[3]}");
    }
    else if (parts is [var action, var id] &&
             action is "수락" or "포기" or "줍기" or "버리기" or "반납" or "유실")
    {
        bool loseReply = action == "유실";
        string result = Apply(loseReply ? "반납" : action, id);
        Console.WriteLine(loseReply ? "응답 없음" : result);
    }
    else Console.WriteLine("조회 또는 명령과 요청 번호를 입력한다.");
}

SqliteConnection Open()
{
    var db = new SqliteConnection(options.ConnectionString);
    db.Open();
    return db;
}

string Apply(string action, string id)
{
    using var db = Open();
    using var tx = db.BeginTransaction();
    using var cmd = db.CreateCommand();
    cmd.Transaction = tx;
    cmd.Parameters.AddWithValue("$id", id);
    cmd.CommandText = "SELECT Action FROM Receipt WHERE Id = $id";
    if (cmd.ExecuteScalar() is string previous)
        return previous == action ? "이미 성공" : "요청 번호 충돌";

    cmd.CommandText = action switch
    {
        "수락" => "UPDATE Bag SET State = '진행' WHERE State = '시작 전'",
        "포기" => "UPDATE Bag SET State = '시작 전' WHERE State = '진행'",
        "줍기" => "UPDATE Bag SET Shells = Shells + 1",
        "버리기" => "UPDATE Bag SET Shells = Shells - 1 WHERE Shells > 0",
        "반납" => """
            UPDATE Bag
            SET Shells = Shells - 2, Potions = Potions + 1, State = '완료'
            WHERE State = '진행' AND Shells >= 2
            """,
        _ => throw new ArgumentException("지원하지 않는 명령이다.")
    };
    if (cmd.ExecuteNonQuery() != 1) return "조건 미충족";

    cmd.Parameters.AddWithValue("$action", action);
    cmd.CommandText = "INSERT INTO Receipt (Id, Action) VALUES ($id, $action)";
    cmd.ExecuteNonQuery();
    tx.Commit();
    return "성공";
}
