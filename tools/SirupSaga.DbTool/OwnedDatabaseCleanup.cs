using MySqlConnector;
using SirupSaga.Persistence;

internal static class OwnedDatabaseCleanup
{
    internal static async Task<int> RunAsync(string[] args)
    {
        try
        {
            var secret = Environment.GetEnvironmentVariable("Database__ConnectionString") ?? Environment.GetEnvironmentVariable("ConnectionStrings__GameDatabase");
            if (string.IsNullOrEmpty(secret)) throw new PersistenceException("connection_environment_missing");
            var options = new MySqlConnectionStringBuilder(secret) { Database = "" };
            await using var connection = new MySqlConnection(options.ConnectionString);
            await connection.OpenAsync();
            await using var command = connection.CreateCommand();
            if (args[0] == "list-verification-dbs")
            {
                command.CommandText = "SELECT SCHEMA_NAME FROM INFORMATION_SCHEMA.SCHEMATA WHERE SCHEMA_NAME LIKE 'sirupsaga_verify_%'";
                await using var reader = await command.ExecuteReaderAsync();
                while (await reader.ReadAsync())
                {
                    var name = reader.GetString(0);
                    if (Valid(name)) Console.WriteLine(name);
                }
            }
            else
            {
                if (args.Length != 2 || !Valid(args[1])) throw new PersistenceException("owned_verification_database_required");
                command.CommandText = $"DROP DATABASE IF EXISTS `{args[1]}`";
                await command.ExecuteNonQueryAsync();
                Console.WriteLine("명시한 격리 검증 DB만 정리했다.");
            }
            return 0;
        }
        catch (Exception error)
        {
            Console.Error.WriteLine($"격리 DB 정리 FAIL: {error.GetType().Name}");
            return 1;
        }
    }
    private static bool Valid(string name) => name.StartsWith("sirupsaga_verify_", StringComparison.Ordinal) && name.Length == 33 && name[17..].All(char.IsAsciiHexDigit);
}
