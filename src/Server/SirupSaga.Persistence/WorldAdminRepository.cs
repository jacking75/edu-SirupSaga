using System.Data.Common;
using System.Globalization;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private async Task LockP14ProjectionWorld(DbSession s,DbTransaction tx,int world,CancellationToken ct)
    {
        await LockSocialProjectionWorld(s,tx,world,ct);
        if(sessions.Provider.Name!="mysql"){Require(await ExecuteAsync(s,"UPDATE P14WorldState SET Revision=Revision WHERE WorldId=@world",new{world},tx,ct)==1,"world_settings_missing");return;}
        Require((await ReadAsync(s,"SELECT WorldId FROM P14WorldState WHERE WorldId=@world FOR SHARE",new{world},tx,ct)).Count==1,"world_settings_missing");
    }
    private static async Task<WorldSettings> ReadWorldSettings(DbSession s,DbTransaction? tx,int world,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT SettingsVersion,ExpRate,DropRate,MesosRate,Message,Ribbon FROM P14WorldState WHERE WorldId=@world",new{world},tx,ct);Require(rows.Count==1,"world_settings_missing");var r=rows[0];long version=r.Long("SettingsVersion");return new(world,version,new(version,r.Int("ExpRate"),r.Int("DropRate"),r.Int("MesosRate")),r.Text("Message"),r.Int("Ribbon"));
    }
    public async Task<WorldSettings> LoadWorldSettingsAsync(int world,CancellationToken ct=default)
    {await using var s=await sessions.OpenAsync(ct);return await ReadWorldSettings(s,null,world,ct);}
    private static async Task<bool> P14Authorized(DbSession s,DbTransaction? tx,string character,long now,CancellationToken ct)
        =>await ScalarAsync(s,"SELECT COUNT(*) FROM AccountSkillAuthorities g JOIN Characters c ON g.AccountId=c.AccountId WHERE c.CharacterId=@character AND g.CanUseGmSkills=1 AND g.ExpiresAt>@now",new{character,now},tx,ct)==1;
    private async Task<WorldAdminProjection> ProjectWorldAdmin(DbSession s,DbTransaction tx,CombatOwner owner,CombatLocation location,long now,CancellationToken ct)
    {
        var settings=await ReadWorldSettings(s,tx,location.WorldId,ct);bool authorized=await P14Authorized(s,tx,owner.CharacterId,now,ct);
        var notices=await ReadAsync(s,"SELECT NoticeId,ChannelId,Kind,Text,CreatedAt FROM P14Notices WHERE WorldId=@world AND (ChannelId=0 OR ChannelId=@channel) ORDER BY CreatedAt DESC LIMIT 32",new{world=location.WorldId,channel=location.ChannelId},tx,ct);
        var sanctions=authorized?await ReadAsync(s,"SELECT s.SanctionId,c.CharacterId,c.Name,s.Reason,s.StartedAt,s.ExpiresAt,s.RevokedAt FROM AccountSanctions s JOIN Characters c ON c.AccountId=s.AccountId WHERE c.WorldId=@world ORDER BY s.StartedAt DESC LIMIT 100",new{world=location.WorldId},tx,ct):[];
        return new(settings,authorized,authorized?WorldAdminCommands.All:[],notices.Select(r=>new WorldNotice(Guid.Parse(r.Text("NoticeId")),r.Int("ChannelId"),r.Text("Kind"),r.Text("Text"),r.Long("CreatedAt"))).ToArray(),sanctions.Select(r=>new AccountSanction(Guid.Parse(r.Text("SanctionId")),Guid.Parse(r.Text("CharacterId")),r.Text("Name"),r.Text("Reason"),r.Long("StartedAt"),r.Long("ExpiresAt"),r.Null("RevokedAt")?null:r.Long("RevokedAt"))).ToArray(),await ReadAdminMap(s,tx,location,ct),await ReadAdminPlacement(s,tx,owner.CharacterId,ct),await ReadAdminEventStart(s,tx,owner.CharacterId,ct));
    }
    public Task<WorldAdminProjection> LoadWorldAdminAsync(CombatOwner owner,CombatLocation location,CancellationToken ct=default)
    {
        owner=Normalize(owner);ValidateLocation(location);
        return TransactionAsync(async(s,tx,now,token)=>{await LockP14ProjectionWorld(s,tx,location.WorldId,token);await LockCombatOwner(s,tx,now,owner,location,token);var result=await ProjectWorldAdmin(s,tx,owner,location,await NowAsync(s,tx,token),token);await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,location,token);return result;},ct);
    }
    private static async Task AssertNotBanned(DbSession s,DbTransaction? tx,string account,long now,CancellationToken ct)
        =>Require(await ScalarAsync(s,"SELECT COUNT(*) FROM AccountSanctions WHERE AccountId=@account AND RevokedAt IS NULL AND ExpiresAt>@now",new{account,now},tx,ct)==0,"account_banned");
    private static async Task<string> ResolveAdminTarget(DbSession s,DbTransaction tx,CombatOwner owner,int world,WorldAdminCommand command,CancellationToken ct)
    {
        var rows=command.TargetId!=Guid.Empty?await ReadAsync(s,"SELECT CharacterId,Name FROM Characters WHERE CharacterId=@id AND WorldId=@world",new{id=command.TargetId.ToString("N"),world},tx,ct):command.TargetName.Length>0?await ReadAsync(s,"SELECT CharacterId,Name FROM Characters WHERE NameKey=@name AND WorldId=@world",new{name=NameKey(command.TargetName),world},tx,ct):await ReadAsync(s,"SELECT CharacterId,Name FROM Characters WHERE CharacterId=@id",new{id=owner.CharacterId},tx,ct);
        Require(rows.Count==1,"admin_target_missing");if(command.TargetName.Length>0)Require(NameKey(rows[0].Text("Name"))==NameKey(command.TargetName),"admin_target_mismatch");return rows[0].Text("CharacterId");
    }
    private async Task<WorldAdminCharacter[]> LoadAdminCharacters(DbSession s,DbTransaction tx,WorldAdminReceipt receipt,CancellationToken ct)
    {
        var values=new List<WorldAdminCharacter>();foreach(var id in (receipt.ChangedCharacterIds??[]).OrderBy(id=>id.ToString("N"),StringComparer.Ordinal))
        {var snapshot=await ReadNpcCharacter(s,tx,id.ToString("N"),ct);values.Add(new(id,snapshot.Assets,snapshot));}return values.ToArray();
    }
    public Task<WorldAdminExecution?> QueryWorldAdminOperationAsync(Guid operation,CombatOwner owner,CombatLocation location,CancellationToken ct=default)
    {
        owner=Normalize(owner);ValidateLocation(location);Require(operation!=Guid.Empty,"invalid_operation");
        return TransactionAsync<WorldAdminExecution?>(async(s,tx,now,token)=>
        {
            await LockP14World(s,tx,location.WorldId,token);
            var receipt=await ReadP14Receipt<WorldAdminReceipt>(s,tx,operation,location.WorldId,owner.CharacterId,"admin",null,token);
            foreach(string id in (receipt?.ChangedCharacterIds??[]).Select(id=>id.ToString("N")).Append(owner.CharacterId).Distinct().OrderBy(id=>id,StringComparer.Ordinal))Require(await ExecuteAsync(s,"UPDATE Characters SET Revision=Revision WHERE CharacterId=@id",new{id},tx,token)==1,"character_not_found");
            await LockCombatOwner(s,tx,now,owner,location,token);await LockSkillAuthority(s,tx,owner.CharacterId,await NowAsync(s,tx,token),token);if(receipt is null)return null;
            var characters=await LoadAdminCharacters(s,tx,receipt,token);var projection=await ProjectWorldAdmin(s,tx,owner,location,await NowAsync(s,tx,token),token);await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,location,token);return new(receipt,projection,characters,true);
        },ct);
    }
    public Task<WorldAdminExecution> ExecuteWorldAdminAsync(CombatOwner owner,CombatLocation location,WorldAdminCommand command,AdminActor[] actors,ContentCatalog? content=null,CancellationToken ct=default,WorldAdminMapCapture? mapCapture=null)
    {
        owner=Normalize(owner);ValidateLocation(location);Require(command.OperationId!=Guid.Empty && WorldAdminCommands.All.Contains(command.Name) && command.Arguments.Length<=512 && command.TargetName.Length<=24,"admin_command_invalid");
        actors=actors.Select(a=>a with{Owner=Normalize(a.Owner)}).OrderBy(a=>a.Owner.CharacterId,StringComparer.Ordinal).ToArray();Require(actors.Length<=32 && actors.Select(a=>a.Owner.CharacterId).Distinct().Count()==actors.Length,"admin_actors_invalid");
        string hash=CombatHash(new{actor=owner.CharacterId,world=location.WorldId,command});
        return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockP14World(s,tx,location.WorldId,token);
            if(command.Name is "nx" or "maplepoints")
            {
                string cashTarget=await ResolveAdminTarget(s,tx,owner,location.WorldId,command,token);
                await LockCashAccount(s,tx,await CashAccountId(s,tx,cashTarget,token),cashTarget,token);
            }
            foreach(var captured in actors.Select(a=>(Owner:a.Owner,Location:a.Location)).Append((Owner:owner,Location:location)).GroupBy(a=>a.Owner.CharacterId).Select(g=>g.First()).OrderBy(a=>a.Owner.CharacterId,StringComparer.Ordinal))await LockCombatOwner(s,tx,now,captured.Owner,captured.Location,token);
            long authorityUntil=await LockSkillAuthority(s,tx,owner.CharacterId,await NowAsync(s,tx,token),token);
            var receipt=await ReadP14Receipt<WorldAdminReceipt>(s,tx,command.OperationId,location.WorldId,owner.CharacterId,"admin",hash,token);bool replay=receipt is not null;
            var settings=await ReadWorldSettings(s,tx,location.WorldId,token);
            var changed=new List<WorldAdminCharacter>();
            if(receipt is null)
            {
                var targetRows=command.TargetId!=Guid.Empty?await ReadAsync(s,"SELECT CharacterId,AccountId,Name FROM Characters WHERE CharacterId=@id AND WorldId=@world",new{id=command.TargetId.ToString("N"),world=location.WorldId},tx,token):command.TargetName.Length>0?await ReadAsync(s,"SELECT CharacterId,AccountId,Name FROM Characters WHERE NameKey=@name AND WorldId=@world",new{name=NameKey(command.TargetName),world=location.WorldId},tx,token):await ReadAsync(s,"SELECT CharacterId,AccountId,Name FROM Characters WHERE CharacterId=@id",new{id=owner.CharacterId},tx,token);
                Require(targetRows.Count==1,"admin_target_missing");string target=targetRows[0].Text("CharacterId"),account=targetRows[0].Text("AccountId");
                if(command.TargetName.Length>0)Require(NameKey(targetRows[0].Text("Name"))==NameKey(command.TargetName),"admin_target_mismatch");
                var effects=new List<WorldAdminEffect>();var lines=new List<string>();
                string[] args=command.Arguments.Split(' ',StringSplitOptions.RemoveEmptyEntries);
                switch(command.Name)
                {
                    case "rate":
                        Require(args.Length==2 && args[0] is "exp" or "drop" or "mesos" && decimal.TryParse(args[1],NumberStyles.AllowDecimalPoint,CultureInfo.InvariantCulture,out _),"admin_rate_invalid");
                        decimal rate=decimal.Parse(args[1],CultureInfo.InvariantCulture);Require(rate is >=0 and <=100 && rate*1000==decimal.Truncate(rate*1000),"admin_rate_invalid");
                        Require(command.ExpectedSettingsVersion==settings.Version,"world_settings_version_conflict");int permille=(int)(rate*1000);
                        var rates=settings.Rates with{Version=settings.Version+1,ExpPermille=args[0]=="exp"?permille:settings.Rates.ExpPermille,DropPermille=args[0]=="drop"?permille:settings.Rates.DropPermille,MesosPermille=args[0]=="mesos"?permille:settings.Rates.MesosPermille};
                        Require(await ExecuteAsync(s,"UPDATE P14WorldState SET SettingsVersion=@version,ExpRate=@exp,DropRate=@drop,MesosRate=@mesos WHERE WorldId=@world AND SettingsVersion=@previous",new{world=location.WorldId,version=rates.Version,exp=rates.ExpPermille,drop=rates.DropPermille,mesos=rates.MesosPermille,previous=settings.Version},tx,token)==1,"world_settings_version_conflict");
                        await ExecuteAsync(s,"INSERT INTO WorldRateVersions(WorldId,Version,ExpRate,DropRate,MesosRate) VALUES(@world,@version,@exp,@drop,@mesos)",new{world=location.WorldId,version=rates.Version,exp=rates.ExpPermille,drop=rates.DropPermille,mesos=rates.MesosPermille},tx,token);break;
                    case "setWorldMessage":
                    case "wheader":
                        Require(command.Arguments.Length<=256&&!command.Arguments.Any(char.IsControl),"admin_message_invalid");Require(command.ExpectedSettingsVersion==settings.Version,"world_settings_version_conflict");
                        int ribbon=0;string message=command.Arguments;if(command.Name=="setWorldMessage"){Require(args.Length>=1&&int.TryParse(args[0],out ribbon)&&ribbon is >=0 and <=255,"admin_ribbon_invalid");message=string.Join(' ',args.Skip(1));}
                        await ExecuteAsync(s,"UPDATE P14WorldState SET SettingsVersion=SettingsVersion+1,Message=@message,Ribbon=@ribbon WHERE WorldId=@world",new{world=location.WorldId,message,ribbon},tx,token);
                        await ExecuteAsync(s,"INSERT INTO WorldRateVersions(WorldId,Version,ExpRate,DropRate,MesosRate) SELECT WorldId,SettingsVersion,ExpRate,DropRate,MesosRate FROM P14WorldState WHERE WorldId=@world",new{world=location.WorldId},tx,token);break;
                    case "notice":case "msgBox":case "header":
                        Require(!string.IsNullOrWhiteSpace(command.Arguments)&&command.Arguments.Length<=256&&!command.Arguments.Any(char.IsControl),"admin_message_invalid");
                        await ExecuteAsync(s,"INSERT INTO P14Notices(NoticeId,WorldId,ChannelId,Kind,Text,CreatedAt) VALUES(@id,@world,@channel,@kind,@text,@now)",new{id=command.OperationId.ToString("N"),world=location.WorldId,channel=command.Name=="notice"?0:location.ChannelId,kind=command.Name,text=command.Arguments,now=await NowAsync(s,tx,token)},tx,token);break;
                    case "showRates":lines.Add($"exp={settings.Rates.ExpPermille}/1000 drop={settings.Rates.DropPermille}/1000 mesos={settings.Rates.MesosPermille}/1000 version={settings.Version}");break;
                    case "ban":
                        Require(target!=owner.CharacterId,"admin_self_ban_forbidden");
                        long hours=168;if(args.Length>0){if(args[0]=="perm")hours=0;else Require(long.TryParse(args[0],out hours)&&hours is >=1 and <=87600,"admin_ban_hours_invalid");}
                        string reason=args.Length>1?string.Join(' ',args.Skip(1)):"Banned by GM";Require(reason.Length<=256&&!reason.Any(char.IsControl),"admin_ban_reason_invalid");now=await NowAsync(s,tx,token);
                        await ExecuteAsync(s,"UPDATE Accounts SET AuthRevision=AuthRevision+1 WHERE AccountId=@account",new{account},tx,token);
                        await ExecuteAsync(s,"INSERT INTO AccountSanctions(SanctionId,AccountId,IssuerCharacterId,Reason,StartedAt,ExpiresAt) VALUES(@id,@account,@issuer,@reason,@now,@expires)",new{id=command.OperationId.ToString("N"),account,issuer=owner.CharacterId,reason,now,expires=hours==0?long.MaxValue:now+hours*3_600_000L},tx,token);
                        await ExecuteAsync(s,"DELETE FROM AuthSessions WHERE AccountId=@account",new{account},tx,token);
                        await ExecuteAsync(s,"UPDATE CharacterLeases SET LeaseUntil=@now WHERE CharacterId IN(SELECT CharacterId FROM Characters WHERE AccountId=@account)",new{account,now},tx,token);
                        await ExecuteAsync(s,"UPDATE ChannelAdmissions SET ExpiresAt=@now WHERE AccountId=@account AND State IN('pending','active')",new{account,now},tx,token);break;
                    case "unban":await ExecuteAsync(s,"UPDATE AccountSanctions SET RevokedAt=@now WHERE AccountId=@account AND RevokedAt IS NULL",new{account,now=await NowAsync(s,tx,token)},tx,token);break;
                    case "banhistory":
                        var history=await ReadAsync(s,"SELECT Reason,StartedAt,ExpiresAt,RevokedAt FROM AccountSanctions WHERE AccountId=@account ORDER BY StartedAt DESC LIMIT 10",new{account},tx,token);foreach(var h in history)lines.Add($"{h.Long("StartedAt")} {h.Long("ExpiresAt")} {(h.Null("RevokedAt")?"active":"revoked")} {h.Text("Reason")}");break;
                    default:
                        Require(content is not null,"admin_content_required");
                        var outcome=await ApplyWorldAdminAssetsAsync(s,tx,await NowAsync(s,tx,token),command,target,actors,content!,token)??await ApplyWorldAdminMapAsync(s,tx,await NowAsync(s,tx,token),owner,location,command,target,actors,content!,mapCapture,token);
                        Require(outcome is not null,"admin_command_not_connected");changed.AddRange(outcome!.Characters);effects.AddRange(outcome.Effects);lines.AddRange(outcome.Lines);break;
                }
                await BumpP14(s,tx,location.WorldId,token);settings=await ReadWorldSettings(s,tx,location.WorldId,token);
                receipt=new(command.OperationId,true,"ok",settings.Version,effects.ToArray(),lines.ToArray(),changed.Select(c=>c.CharacterId).ToArray());await WriteP14Receipt(s,tx,command.OperationId,location.WorldId,owner.CharacterId,"admin",hash,receipt,await NowAsync(s,tx,token),token);
                await WriteAdminDurableEffects(s,tx,await NowAsync(s,tx,token),owner,location,receipt,actors,token);
                await WriteAdminEventStart(s,tx,await NowAsync(s,tx,token),owner,location,receipt,token);
            }
            if(replay)changed.AddRange(await LoadAdminCharacters(s,tx,receipt,token));
            var projection=await ProjectWorldAdmin(s,tx,owner,location,await NowAsync(s,tx,token),token);
            now=await NowAsync(s,tx,token);Require(now<authorityUntil,"ability_gm_permission_expired");foreach(var actor in actors)await ValidateCombatOwner(s,tx,now,actor.Owner,actor.Location,token);await ValidateCombatOwner(s,tx,now,owner,location,token);
            return new WorldAdminExecution(receipt,projection,changed.ToArray(),replay);
        },ct);
    }
}
