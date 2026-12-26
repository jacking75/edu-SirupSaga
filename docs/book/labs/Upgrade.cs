#:package Microsoft.Data.Sqlite@10.0.13
using Microsoft.Data.Sqlite;

// 매 실행마다 독립된 파일에서 시작한다. 같은 파일을 닫았다가 다시 연다.
var path = Path.Combine(Path.GetTempPath(), $"upgrade-{Guid.NewGuid():N}.sqlite");
SqliteConnection Open()
{
    var db = new SqliteConnection($"Data Source={path};Pooling=False");
    db.Open();
    return db;
}

static long Run(SqliteConnection db, string sql, SqliteTransaction? transaction = null)
{
    using var cmd = db.CreateCommand();
    cmd.Transaction = transaction;
    cmd.CommandText = sql;
    return Convert.ToInt64(cmd.ExecuteScalar());
}

using (var old = Open())
{
    Run(old, """
        CREATE TABLE Bag (Owner INTEGER PRIMARY KEY, Shells INTEGER NOT NULL,
                          Potions INTEGER NOT NULL);
        CREATE TABLE Receipt (Owner INTEGER, Op INTEGER, Award INTEGER,
                              PRIMARY KEY (Owner, Op));
        INSERT INTO Bag VALUES (1, 4, 1), (2, 3, 0);
        INSERT INTO Receipt VALUES (1, 37, 1);
        PRAGMA user_version=1;
        """);
}

void Migrate(bool interrupt)
{
    using var db = Open();
    using var tx = db.BeginTransaction();
    var version = Run(db, "PRAGMA user_version", tx);
    if (version == 2) return;
    if (version != 1) throw new InvalidOperationException("알 수 없는 버전");
    Run(db, "ALTER TABLE Receipt ADD COLUMN Rule INTEGER NOT NULL DEFAULT 1", tx);
    if (interrupt) return; // 커밋하지 않은 채 범위를 벗어난다.
    Run(db, "PRAGMA user_version=2", tx);
    tx.Commit();
}

void Inspect()
{
    using var db = Open();
    var version = Run(db, "PRAGMA user_version");
    var count = Run(db, "SELECT count(*) FROM pragma_table_info('Receipt') WHERE name='Rule'");
    Console.WriteLine($"구조 {version}, Rule 열 {count}개");
    if (version != count + 1) throw new Exception("중간 상태가 보인다");
}

// 명령 한 종류뿐인 반납 실습이다. 규칙 2는 껍질 3개에 포션 2개를 준다.
void Exchange(int owner, int op)
{
    using var db = Open();
    using var tx = db.BeginTransaction();
    using var cmd = db.CreateCommand();
    cmd.Transaction = tx;
    cmd.Parameters.AddWithValue("$owner", owner);
    cmd.Parameters.AddWithValue("$op", op);
    cmd.CommandText = "SELECT Rule, Award FROM Receipt WHERE Owner=$owner AND Op=$op";
    using (var previous = cmd.ExecuteReader())
    {
        if (previous.Read())
        {
            Console.WriteLine($"{owner}/{op} 이전 규칙 {previous.GetInt32(0)}, 보상 {previous.GetInt32(1)}");
            return;
        }
    }

    cmd.CommandText = """
        UPDATE Bag SET Shells=Shells-3, Potions=Potions+2
        WHERE Owner=$owner AND Shells>=3
        """;
    if (cmd.ExecuteNonQuery() != 1) throw new Exception("재료 부족");
    cmd.CommandText = "INSERT INTO Receipt VALUES ($owner, $op, 2, 2)";
    cmd.ExecuteNonQuery();
    tx.Commit();
    Console.WriteLine($"{owner}/{op} 신규 규칙 2, 보상 2");
}

Inspect();
Migrate(true);
Inspect();
Migrate(false);
Migrate(false);
Inspect();
Exchange(1, 37);
Exchange(2, 37);
Exchange(2, 37);
using var final = Open();
if (Run(final, "SELECT count(*) FROM Receipt") != 2 ||
    Run(final, "SELECT count(*) FROM Bag WHERE Owner=1 AND Shells=4 AND Potions=1") != 1 ||
    Run(final, "SELECT count(*) FROM Bag WHERE Owner=2 AND Shells=0 AND Potions=2") != 1)
    throw new Exception("기존 보상이나 새 지급 횟수가 달라졌다");
Console.WriteLine("가방 일치 · 영수증 2건");
