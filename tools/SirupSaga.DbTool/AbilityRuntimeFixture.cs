using System.Text.Json;
using System.Text.RegularExpressions;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static class AbilityRuntimeFixture
{
    internal static async Task InstallAsync(DbOptions options, GameRepository repository, string root, string cliResult, bool fullVitals = false, bool transferMap = false)
    {
        var match = Regex.Match(cliResult, @"(?s)### Result\s*(\{.*?\})\s*(?=###|$)");
        if (!match.Success) throw new PersistenceException("ability_fixture_result_missing");
        using var result = JsonDocument.Parse(match.Groups[1].Value);
        var characters = result.RootElement.GetProperty("fixtureCharacters").EnumerateArray()
            .Select(v => (Id:Guid.Parse(v.GetProperty("characterId").GetString()!),Role:v.GetProperty("role").GetString()!,Job:v.GetProperty("job").GetInt32())).ToArray();
        var required = new Dictionary<string,int> { ["primary-110"]=110,["primary-130"]=130,["primary-211"]=211,["primary-231"]=231,["primary-310"]=310,["primary-410"]=410,["secondary-231"]=231,["beginner"]=0 };
        if (characters.Length != required.Count || characters.Select(c => c.Id).Distinct().Count() != required.Count ||
            required.Any(role => characters.Count(c => c.Role == role.Key && c.Job == role.Value) != 1)) throw new PersistenceException("ability_fixture_characters_invalid");
        bool owned = options.Provider == DbProviderKind.Sqlite && Path.GetFullPath(new Microsoft.Data.Sqlite.SqliteConnectionStringBuilder(options.ConnectionString).DataSource)
            .StartsWith(Path.GetFullPath(Path.Combine(Path.GetTempPath(), "SirupSagaVerification"))+Path.DirectorySeparatorChar,StringComparison.OrdinalIgnoreCase) ||
            options.Provider == DbProviderKind.MySql && Regex.IsMatch(new MySqlConnector.MySqlConnectionStringBuilder(options.ConnectionString).Database,@"^sirupsaga_verify_[0-9a-f]{16}$");
        if (!owned) throw new PersistenceException("ability_fixture_requires_owned_database");
        var content=ContentCatalog.Load(Path.Combine(root,"content"));var sessions=PersistenceSetup.Create(options);
        var views=new List<(string Role,string Account)>();
        foreach(var character in characters) views.Add((character.Role,(await repository.GetCharacterAsync(character.Id.ToString("D"))??throw new PersistenceException("ability_fixture_character_missing")).AccountId));
        string primary=views.Single(c=>c.Role=="beginner").Account;
        if(views.Any(v=>v.Role.StartsWith("primary-",StringComparison.Ordinal)&&v.Account!=primary) || views.Single(v=>v.Role=="secondary-231").Account==primary)
            throw new PersistenceException("ability_fixture_account_binding_invalid");
        foreach(var character in characters)
        {
            var asset=await repository.LoadAssetCharacterAsync(character.Id.ToString("D"));
            if(asset.Inventory.Revision!=0 || asset.Inventory.Items.Length!=4 || asset.BaseState.StatsRevision!=0 || asset.Abilities is not {SkillRevision:0,EffectRevision:0})
                throw new PersistenceException("ability_fixture_character_not_fresh");
            var inventory=asset.Inventory;
            var grants=character.Job==310?new[]{(1452000,1),(2060000,100)}:character.Job==410?new[]{(1332063,1),(1472000,1),(2070000,100)}:
                character.Job/100==2?new[]{(1372005,1)}:Array.Empty<(int,int)>();
            if (transferMap) grants = grants.Concat(new[] { (2000000, 5) }).ToArray();
            foreach(var(item,quantity)in grants)inventory=content.Items.PlanGrant(inventory,item,quantity,Guid.NewGuid,Random.Shared.Next,DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()).Snapshot;
            if(character.Job==310)
            {
                var weapon=inventory.Items.Single(i=>i.ItemId==1452000);
                inventory=content.Items.PlanEquip(inventory,weapon.InstanceId,-11,CharacterBaseStats.FromCombat(new(70,310,0,100,1000,500,1000,5,10,35,25,25,25)),DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()).Snapshot;
            }
            inventory=inventory with{Revision=1};content.Items.Validate(inventory);
            await using var session=await sessions.OpenAsync(CancellationToken.None);await using var tx=await session.Connection.BeginTransactionAsync();
            string id=character.Id.ToString("N");
            async Task Execute(string sql,params(string Name,object? Value)[] values)
            {
                await using var cmd=session.Connection.CreateCommand();cmd.Transaction=tx;cmd.CommandText=sql;
                foreach(var value in values){var p=cmd.CreateParameter();p.ParameterName=value.Name;p.Value=value.Value??DBNull.Value;cmd.Parameters.Add(p);}await cmd.ExecuteNonQueryAsync();
            }
            await Execute("UPDATE Characters SET Revision=Revision WHERE CharacterId=@id",("@id",id));
            await using(var check=session.Connection.CreateCommand())
            {
                check.Transaction=tx;check.CommandText="SELECT AdmissionId FROM Characters WHERE CharacterId=@id";var p=check.CreateParameter();p.ParameterName="@id";p.Value=id;check.Parameters.Add(p);
                if(await check.ExecuteScalarAsync() is not DBNull)throw new PersistenceException("ability_fixture_character_active");
            }
            await Execute("DELETE FROM InventoryItems WHERE CharacterId=@id",("@id",id));
            foreach(var item in inventory.Items)await Execute("INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@instance,@id,@item,@category,@slot,@quantity,@flags,@expires,@upgrade,@scroll,@stats)",
                ("@instance",item.InstanceId.ToString("N")),("@id",id),("@item",item.ItemId),("@category",item.Category),("@slot",item.Slot),("@quantity",item.Quantity),("@flags",item.Flags),("@expires",item.ExpiresAt),("@upgrade",item.UpgradeSlots),("@scroll",item.ScrollLevel),("@stats",JsonSerializer.Serialize(item.Stats)));
            await Execute("UPDATE InventoryState SET Revision=1 WHERE CharacterId=@id",("@id",id));
            await Execute("UPDATE Characters SET Job=@job,Level=@level,Hp=100,Mp=1000,MaxHp=500,MaxMp=1000,Strength=35,Dexterity=25,Intelligence=25,Luck=25,Ap=5,Sp=10,Mesos=1000,MapId=100000000,X=450,Y=100,FixedX=115200,FixedY=25600,StatsRevision=1,Revision=Revision+1 WHERE CharacterId=@id",
                ("@job",character.Job),("@level",character.Job==0?30:70),("@id",id));
            if (fullVitals) await Execute("UPDATE Characters SET Hp=MaxHp WHERE CharacterId=@id", ("@id", id));
            if (transferMap && character.Role == "primary-110") await Execute("UPDATE Characters SET Hp=1,Exp=1000,MapId=100000001 WHERE CharacterId=@id", ("@id", id));
            if (transferMap && character.Role == "secondary-231") await Execute("UPDATE Characters SET MapId=100000001 WHERE CharacterId=@id", ("@id", id));
            // P08의 원래 payload 재시도는 다른 능력 변경 없이 검사한다. P11은 회복 timer도 인계한다.
            foreach(var skill in content.Abilities.Definitions.Where(d=>d.Executable&&content.Abilities.AllowsJob(character.Job,d.JobId)&&(fullVitals&&!transferMap||!AbilityRules.IsRecoveryPassive(d.SkillId))))
                await Execute("INSERT INTO CharacterSkills(CharacterId,SkillId,Level) VALUES(@id,@skill,1)",("@id",id),("@skill",skill.SkillId));
            await Execute("UPDATE CharacterAbilities SET SkillRevision=1 WHERE CharacterId=@id",("@id",id));
            await tx.CommitAsync();
        }
    }
}
