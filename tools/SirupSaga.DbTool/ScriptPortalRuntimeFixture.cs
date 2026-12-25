using System.Text.Json;
using System.Text.RegularExpressions;
using Mmo.Data;
using SirupSaga.Persistence;

// 실제 UI 계정의 원본 레벨/입구 분기를 격리 DB에서 준비한다. 이동 자체는 UI와 생산 인계 TX로 실행한다.
internal static class ScriptPortalRuntimeFixture
{
    public static async Task InstallAsync(DbOptions options,GameRepository repository,string preparation)
    {
        foreach(var character in Characters(options,preparation))
        {
            var asset=await repository.LoadAssetCharacterAsync(character.Id.ToString("D"));
            if(asset.Inventory.Revision!=0||asset.Inventory.Items.Length!=4)throw new PersistenceException("script_portal_fixture_not_fresh");
            await Set(options,character.Id,100000000,character.Role=="primary"?120:9,character.Role=="primary"?-120:-200);
        }
    }
    public static async Task ShiftAsync(DbOptions options,string result,string phase)
    {
        var characters=Characters(options,result);
        foreach(var character in characters)
        {
            var (map,level)=phase switch
            {
                "pap"=>(220080000,character.Role=="primary"?120:119),
                "zakum"=>(211042300,character.Role=="primary"?50:49),
                "pianus"=>(230000000,1),
                _=>throw new PersistenceException("script_portal_fixture_phase_invalid")
            };
            await Set(options,character.Id,map,level,200);
        }
    }
    private static (Guid Id,string Role)[] Characters(DbOptions options,string preparation)
    {
        bool owned=options.Provider==DbProviderKind.Sqlite
            ?Path.GetFullPath(new Microsoft.Data.Sqlite.SqliteConnectionStringBuilder(options.ConnectionString).DataSource).StartsWith(Path.GetFullPath(Path.Combine(Path.GetTempPath(),"SirupSagaVerification"))+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase)
            :Regex.IsMatch(new MySqlConnector.MySqlConnectionStringBuilder(options.ConnectionString).Database,@"^sirupsaga_verify_[0-9a-f]{16}$");
        if(!owned)throw new PersistenceException("script_portal_fixture_requires_owned_database");
        var match=Regex.Match(preparation,@"(?s)### Result\s*(\{.*?\})\s*(?=###|$)");
        if(!match.Success)throw new PersistenceException("script_portal_fixture_missing");
        using var result=JsonDocument.Parse(match.Groups[1].Value);
        var characters=result.RootElement.GetProperty("fixtureCharacters").EnumerateArray()
            .Select(character=>(Id:Guid.Parse(character.GetProperty("characterId").GetString()!),Role:character.GetProperty("role").GetString()!)).ToArray();
        if(characters.Length!=2||characters.Select(character=>character.Id).Distinct().Count()!=2||characters.Count(character=>character.Role=="primary")!=1||characters.Count(character=>character.Role=="secondary")!=1)
            throw new PersistenceException("script_portal_fixture_invalid");
        return characters;
    }
    private static async Task Set(DbOptions options,Guid character,int map,int level,int x)
    {
        await using var session=await PersistenceSetup.Create(options).OpenAsync(CancellationToken.None);
        await using var command=session.Connection.CreateCommand();
        command.CommandText="UPDATE Characters SET MapId=@map,X=@x,Y=300,FixedX=@fixedX,FixedY=76800,Level=@level,Hp=42,MaxHp=200,Mp=17,MaxMp=100,Mesos=4321,StatsRevision=StatsRevision+1,Revision=Revision+1 WHERE CharacterId=@id AND AdmissionId IS NULL";
        foreach(var value in new(string Name,object Value)[]{("@id",character.ToString("N")),("@map",map),("@x",x),("@fixedX",x*256),("@level",level)})
        {var parameter=command.CreateParameter();parameter.ParameterName=value.Name;parameter.Value=value.Value;command.Parameters.Add(parameter);}
        if(await command.ExecuteNonQueryAsync()!=1)throw new PersistenceException("script_portal_fixture_character_still_active");
    }
}
