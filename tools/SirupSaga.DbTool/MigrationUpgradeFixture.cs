using System.Text.RegularExpressions;
using Mmo.Data;
using SirupSaga.Persistence;

// 격리 verification DB만 호출한다. 기존 계정·캐릭터를 보존한 실제 v1 schema를
// 구성하고 production migrator의 전체 재적용과 데이터 보존을 검사한다.
internal static class MigrationUpgradeFixture
{
    public static async Task RestoreVersionOneAsync(IDbSessionFactory sessions)
    {
        var assembly=typeof(GameSchemaMigrator).Assembly;
        var names=assembly.GetManifestResourceNames().Where(name=>name.EndsWith($".{sessions.Provider.Name}.sql",StringComparison.Ordinal)).Order(StringComparer.Ordinal).ToArray();
        var scripts=new List<string>();
        foreach(var name in names)
        {
            await using var stream=assembly.GetManifestResourceStream(name)!;
            using var reader=new StreamReader(stream);scripts.Add(await reader.ReadToEndAsync());
        }
        if(scripts.Count==0)throw new PersistenceException("verification_migration_resources_missing");
        var create=new Regex(@"\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?<table>[A-Za-z_][A-Za-z0-9_]*)",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
        var alter=new Regex(@"\bALTER\s+TABLE\s+(?<table>[A-Za-z_][A-Za-z0-9_]*)\s+(?<changes>[^;]+);",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
        var added=new Regex(@"\bADD\s+COLUMN\s+(?<column>[A-Za-z_][A-Za-z0-9_]*)",RegexOptions.IgnoreCase|RegexOptions.CultureInvariant);
        var original=create.Matches(scripts[0]).Select(match=>match.Groups["table"].Value).ToHashSet(StringComparer.OrdinalIgnoreCase);
        await using var session=await sessions.OpenAsync(CancellationToken.None);
        var owned=session.Connection.Database;
        bool isolated=sessions.Provider.Name=="mysql"
            ?owned.StartsWith("sirupsaga_verify_",StringComparison.Ordinal)&&owned.Length==33
            :Path.GetFileName(Path.GetDirectoryName(Path.GetFullPath(session.Connection.DataSource)))=="SirupSagaVerification"&&Guid.TryParseExact(Path.GetFileNameWithoutExtension(session.Connection.DataSource),"N",out _);
        if(!isolated)throw new PersistenceException("verification_migration_database_not_owned");
        async Task Execute(string sql)
        {await using var command=session.Connection.CreateCommand();command.CommandText=sql;await command.ExecuteNonQueryAsync();}
        foreach(var script in scripts.Skip(1).Reverse())
            foreach(var match in create.Matches(script).Reverse())
            {
                var table=match.Groups["table"].Value;
                if(original.Contains(table))throw new PersistenceException("verification_migration_recreates_base_table");
                await Execute("DROP TABLE "+table);
            }
        foreach(var script in scripts.Skip(1).Reverse())
            foreach(var match in alter.Matches(script).Reverse())
                if(original.Contains(match.Groups["table"].Value))
                    foreach(var column in added.Matches(match.Groups["changes"].Value).Reverse())
                        await Execute("ALTER TABLE "+match.Groups["table"].Value+" DROP COLUMN "+column.Groups["column"].Value);
        await Execute("DELETE FROM SirupSchemaVersions WHERE Version>1");
    }
}
