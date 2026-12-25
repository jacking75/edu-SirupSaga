using System.Text.Json;
using System.Text.RegularExpressions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static class AbilityExtendedRuntimeFixture
{
    internal static async Task InstallAsync(DbOptions options,GameRepository repository,string preparation,string contentRoot,bool deadMember=false)
    {
        var match=Regex.Match(preparation,@"(?s)### Result\s*(\{.*?\})\s*(?=###|$)");
        if(!match.Success)throw new PersistenceException("ability_extended_fixture_missing");
        using var result=JsonDocument.Parse(match.Groups[1].Value);
        var characters=result.RootElement.GetProperty("fixtureCharacters").EnumerateArray().Select(c=>(Id:Guid.Parse(c.GetProperty("characterId").GetString()!),Role:c.GetProperty("role").GetString()!,Job:c.GetProperty("job").GetInt32())).ToArray();
        if(characters.Length!=8||characters.Select(c=>c.Id).Distinct().Count()!=8||characters.Count(c=>c.Role=="secondary-231")!=1)throw new PersistenceException("ability_extended_fixture_invalid");
        bool owned=options.Provider==DbProviderKind.Sqlite?Path.GetFullPath(new Microsoft.Data.Sqlite.SqliteConnectionStringBuilder(options.ConnectionString).DataSource).StartsWith(Path.GetFullPath(Path.Combine(Path.GetTempPath(),"SirupSagaVerification"))+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase):Regex.IsMatch(new MySqlConnector.MySqlConnectionStringBuilder(options.ConnectionString).Database,@"^sirupsaga_verify_[0-9a-f]{16}$");
        if(!owned)throw new PersistenceException("ability_extended_fixture_requires_owned_database");
        var content=ContentCatalog.Load(contentRoot);var sessions=PersistenceSetup.Create(options);
        foreach(var character in characters)
        {
            var asset=await repository.LoadAssetCharacterAsync(character.Id.ToString("D"));
            if(asset.Inventory.Revision!=0||asset.Inventory.Items.Length!=4||asset.Abilities is not{SkillRevision:0,EffectRevision:0})throw new PersistenceException("ability_extended_fixture_not_fresh");
            await using var session=await sessions.OpenAsync(CancellationToken.None);await using var tx=await session.Connection.BeginTransactionAsync();
            async Task Execute(string sql,params(string Name,object Value)[] values){await using var command=session.Connection.CreateCommand();command.Transaction=tx;command.CommandText=sql;foreach(var value in values){var p=command.CreateParameter();p.ParameterName=value.Name;p.Value=value.Value;command.Parameters.Add(p);}await command.ExecuteNonQueryAsync();}
            string id=character.Id.ToString("N");
            await Execute("UPDATE Characters SET Job=@job,Level=70,X=450,Y=100,FixedX=115200,FixedY=25600,Hp=100,MaxHp=500,Mp=100,MaxMp=1000,Strength=35,Dexterity=25,Intelligence=25,Luck=25,Mesos=1000,StatsRevision=1,Revision=Revision+1 WHERE CharacterId=@id AND AdmissionId IS NULL",("@job",character.Job),("@id",id));
            int[] skills=character.Job switch{100=>[1000002],111=>[1110000],121=>[1210000],200=>[2000000],410=>[4100002],420=>[4200001],231=>[1002,2001002,2311001,2311002,2311004,2311005],_=>throw new PersistenceException("ability_extended_fixture_job_invalid")};
            foreach(int skill in skills)await Execute("INSERT INTO CharacterSkills(CharacterId,SkillId,Level) VALUES(@id,@skill,@level)",("@id",id),("@skill",skill),("@level",AbilityRules.IsRecoveryPassive(skill)?5:skill==2311005?30:skill==2001002?20:1));
            await Execute("UPDATE CharacterAbilities SET SkillRevision=1 WHERE CharacterId=@id",("@id",id));
            if(character.Job==231)
            {
                await Execute("UPDATE Characters SET Hp=500,Mp=1000 WHERE CharacterId=@id",("@id",id));
                if(deadMember&&character.Role=="secondary-231")await Execute("UPDATE Characters SET Hp=0 WHERE CharacterId=@id",("@id",id));
            }
            await tx.CommitAsync();
        }
    }
}
