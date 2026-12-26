#:package Microsoft.Data.Sqlite@10.0.13
using Microsoft.Data.Sqlite;

// 단일 파티와 한 번뿐인 의뢰. A는 대표, B는 동료다.
// 첫 장면에서 두 사람은 각자 껍질 하나를 주웠다.
var file = Path.Combine(Path.GetTempPath(), $"team-{Guid.NewGuid():N}.sqlite");
SqliteConnection Open()
{
    var db = new SqliteConnection($"Data Source={file};Pooling=False");
    db.Open();
    return db;
}

using (var db = Open())
{
    using var cmd = db.CreateCommand();
    cmd.CommandText = """
        CREATE TABLE Member(
            Name TEXT PRIMARY KEY,
            Inside INTEGER NOT NULL,
            Shell INTEGER NOT NULL CHECK(Shell>=0),
            Held INTEGER NOT NULL CHECK(Held IN (0,1)),
            Potion INTEGER NOT NULL CHECK(Potion IN (0,1))
        );
        INSERT INTO Member VALUES ('A',1,1,0,0),('B',1,1,0,0);
        CREATE TABLE Delivery(Id INTEGER PRIMARY KEY CHECK(Id=1), Op INTEGER NOT NULL);
        CREATE TABLE Reply(
            Name TEXT, Op INTEGER, Action TEXT, Result TEXT,
            PRIMARY KEY(Name, Op)
        );
        """;
    cmd.ExecuteNonQuery();
}

string Act(string name, int op, string action)
{
    using var db = Open();
    using var tx = db.BeginTransaction();
    using var cmd = db.CreateCommand();
    cmd.Transaction = tx;
    cmd.Parameters.AddWithValue("$who", name);
    cmd.Parameters.AddWithValue("$op", op);
    cmd.Parameters.AddWithValue("$action", action);

    cmd.CommandText = "SELECT Action,Result FROM Reply WHERE Name=$who AND Op=$op";
    using (var reader = cmd.ExecuteReader())
        if (reader.Read())
            return reader.GetString(0) == action ? reader.GetString(1) : "번호 충돌";

    bool Exists(string sql)
    {
        cmd.CommandText = sql;
        return cmd.ExecuteScalar() is not null;
    }

    int Change(string sql)
    {
        cmd.CommandText = sql;
        return cmd.ExecuteNonQuery();
    }

    string Plan()
    {
        if (Exists("SELECT 1 FROM Delivery")) return "이미 완료";
        if (!Exists("SELECT 1 FROM Member WHERE Name=$who AND Inside=1")) return "참가자 아님";
        if (action == "맡김")
        {
            int count = Change("""
                UPDATE Member SET Shell=Shell-1,Held=1
                WHERE Name=$who AND Held=0 AND Shell>=1
                """);
            return count == 1 ? "보관" : "기여 불가";
        }
        if (action == "탈퇴")
        {
            Change("UPDATE Member SET Shell=Shell+Held,Held=0");
            Change("UPDATE Member SET Inside=0 WHERE Name=$who");
            return "전원 반환";
        }
        if (action != "반납" || name != "A") return "권한 없음";
        if (Exists("SELECT 1 FROM Member WHERE Held=0 OR Inside=0")) return "조건 부족";
        Change("INSERT INTO Delivery VALUES (1,$op)");
        if (Change("UPDATE Member SET Held=0,Potion=Potion+1") != 2)
            throw new Exception("참가자 수 불일치");
        return "두 명 지급";
    }

    string result = Plan();
    cmd.Parameters.AddWithValue("$result", result);
    Change("INSERT INTO Reply VALUES ($who,$op,$action,$result)");
    tx.Commit();
    return result;
}

void Show()
{
    using var db = Open();
    using var cmd = db.CreateCommand();
    cmd.CommandText = """
        SELECT Name,Shell,Held,Potion,(SELECT count(*) FROM Delivery)
        FROM Member ORDER BY Name
        """;
    using var rows = cmd.ExecuteReader();
    int total = 0;
    while (rows.Read())
    {
        var name = rows.GetString(0);
        var shell = rows.GetInt32(1);
        var held = rows.GetInt32(2);
        var potion = rows.GetInt32(3);
        if (potion != rows.GetInt32(4)) throw new Exception("한 사람만 지급됨");
        total += shell + held + potion;
        Console.WriteLine($"{name} · 가방 {shell} · 보관 {held} · 포션 {potion}");
    }
    if (total != 2) throw new Exception("총량 오류");
}

void Expect(string name, int op, string action, string expected)
{
    var result = Act(name, op, action);
    Console.WriteLine($"{name} {op} {action} → {result}");
    if (result != expected) throw new Exception($"기대 결과는 {expected}");
    Show();
}

Expect("A", 1, "맡김", "보관");
Expect("A", 2, "반납", "조건 부족");
Expect("B", 1, "맡김", "보관");
Expect("B", 2, "반납", "권한 없음");
Expect("A", 2, "반납", "조건 부족"); // 과거 거절은 그대로다.
if (args.Contains("leave"))
{
    Expect("B", 3, "탈퇴", "전원 반환");
    Expect("A", 3, "반납", "조건 부족");
    Expect("B", 4, "맡김", "참가자 아님");
}
else
{
    _ = Act("A", 3, "반납"); // 응답을 사용하지 않는다.
    Show(); // 새 연결에서 확인한다.
    Expect("A", 3, "반납", "두 명 지급");
    Expect("A", 3, "탈퇴", "번호 충돌");
    Expect("A", 4, "반납", "이미 완료");
    Expect("B", 3, "탈퇴", "이미 완료");
}
