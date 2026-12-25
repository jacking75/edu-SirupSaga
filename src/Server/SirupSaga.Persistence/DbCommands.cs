using System.Data.Common;
using System.Globalization;
using Mmo.Data;
using SqlKata;

namespace SirupSaga.Persistence;

internal static class DbCommands
{
    internal static async Task<int> ExecuteAsync(DbSession session, string sql, object? values, DbTransaction? tx, CancellationToken ct)
    {
        await using var command = Command(session, sql, values, tx);
        return await command.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
    }

    internal static async Task<long> ScalarAsync(DbSession session, string sql, object? values, DbTransaction? tx, CancellationToken ct)
    {
        await using var command = Command(session, sql, values, tx);
        return Convert.ToInt64(await command.ExecuteScalarAsync(ct).ConfigureAwait(false), CultureInfo.InvariantCulture);
    }

    internal static async Task<List<Row>> ReadAsync(DbSession session, string sql, object? values, DbTransaction? tx, CancellationToken ct)
    {
        await using var command = Command(session, sql, values, tx);
        await using var reader = await command.ExecuteReaderAsync(ct).ConfigureAwait(false);
        var rows = new List<Row>();
        while (await reader.ReadAsync(ct).ConfigureAwait(false))
        {
            var row = new Row();
            for (var index = 0; index < reader.FieldCount; index++) row[reader.GetName(index)] = reader.IsDBNull(index) ? null : reader.GetValue(index);
            rows.Add(row);
        }
        return rows;
    }

    internal static Task<List<Row>> QueryAsync(DbSession session, IDbProvider provider, Query query, DbTransaction? tx, CancellationToken ct)
    {
        var compiled = provider.CreateCompiler().Compile(query);
        return ReadAsync(session, compiled.Sql, compiled.NamedBindings, tx, ct);
    }

    private static DbCommand Command(DbSession session, string sql, object? values, DbTransaction? tx)
    {
        var command = session.Connection.CreateCommand();
        command.CommandText = sql;
        command.CommandTimeout = session.Db.QueryTimeout;
        command.Transaction = tx;
        var bindings = values switch
        {
            null => [],
            IDictionary<string, object> dictionary => dictionary.Select(pair => new KeyValuePair<string, object?>(pair.Key, pair.Value)),
            _ => values.GetType().GetProperties().Select(property => new KeyValuePair<string, object?>(property.Name, property.GetValue(values)))
        };
        foreach (var binding in bindings)
        {
            var parameter = command.CreateParameter();
            parameter.ParameterName = binding.Key.StartsWith('@') ? binding.Key : "@" + binding.Key;
            parameter.Value = binding.Value ?? DBNull.Value;
            command.Parameters.Add(parameter);
        }
        return command;
    }
}

internal sealed class Row : Dictionary<string, object?>
{
    public Row() : base(StringComparer.OrdinalIgnoreCase) { }
    public string Text(string key) => Convert.ToString(this[key], CultureInfo.InvariantCulture) ?? "";
    public long Long(string key) => Convert.ToInt64(this[key], CultureInfo.InvariantCulture);
    public int Int(string key) => checked((int)Long(key));
    public bool Null(string key) => this[key] is null;
}
