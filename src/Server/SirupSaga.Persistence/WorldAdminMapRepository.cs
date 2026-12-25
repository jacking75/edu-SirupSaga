using System.Data.Common;
using System.Globalization;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private const string P14MapWhere="WorldId=@world AND ChannelId=@channel AND MapId=@map AND InstanceId=@instance";
    private static object P14MapArgs(CombatLocation l)=>new{world=l.WorldId,channel=l.ChannelId,map=l.MapId,instance=l.InstanceId.ToString("N")};
    private static async Task<WorldAdminMapState> ReadAdminMap(DbSession s,DbTransaction? tx,CombatLocation location,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT StateJson FROM P14MapAdministration WHERE "+P14MapWhere,P14MapArgs(location),tx,ct);
        return rows.Count==0?new(location,0,"",true,"",[],[]):JsonSerializer.Deserialize<WorldAdminMapState>(rows[0].Text("StateJson"))??throw new PersistenceException("admin_map_state_invalid");
    }
    public async Task<WorldAdminMapState> LoadWorldAdminMapAsync(CombatLocation location,CancellationToken ct=default)
    {ValidateLocation(location);await using var s=await sessions.OpenAsync(ct);return await ReadAdminMap(s,null,location,ct);}
    private static async Task WriteAdminMap(DbSession s,DbTransaction tx,WorldAdminMapState before,WorldAdminMapState after,CancellationToken ct)
    {
        var l=after.Location;var args=new{world=l.WorldId,channel=l.ChannelId,map=l.MapId,instance=l.InstanceId.ToString("N"),revision=after.Revision,previous=before.Revision,json=JsonSerializer.Serialize(after)};
        if(before.Revision==0)await ExecuteAsync(s,"INSERT INTO P14MapAdministration(WorldId,ChannelId,MapId,InstanceId,Revision,StateJson) VALUES(@world,@channel,@map,@instance,@revision,@json)",args,tx,ct);
        else Require(await ExecuteAsync(s,"UPDATE P14MapAdministration SET Revision=@revision,StateJson=@json WHERE "+P14MapWhere+" AND Revision=@previous",args,tx,ct)==1,"admin_map_revision_conflict");
    }
    private async Task<WorldAdminAssetOutcome?> ApplyWorldAdminMapAsync(DbSession s,DbTransaction tx,long now,CombatOwner owner,CombatLocation location,WorldAdminCommand command,string target,AdminActor[] actors,ContentCatalog content,WorldAdminMapCapture? capture,CancellationToken ct)
    {
        if(command.Name is "kill" or "revive" or "hp" or "mp" or "setMaxHP" or "setMaxMP" or "str" or "dex" or "int" or "luk" or "exp" or "gexp" or "ap" or "sp" or "level" or "levelup" or "job" or "item" or "mesos" or "nx" or "maplepoints" or "loadout" or "questFinish" or "questUntil" or "questReset" or "skillLv" or "maxSkills" or "resetSkills")return null;
        string[] args=command.Arguments.Split(' ',StringSplitOptions.RemoveEmptyEntries);var effects=new List<WorldAdminEffect>();var lines=new List<string>();
        void Count(int low,int high)=>Require(args.Length>=low&&args.Length<=high,"admin_arguments_invalid");
        int Number(int index,int low,int high){Require(index<args.Length&&int.TryParse(args[index],NumberStyles.AllowLeadingSign,CultureInfo.InvariantCulture,out _),"admin_number_invalid");int n=int.Parse(args[index],CultureInfo.InvariantCulture);Require(n>=low&&n<=high,"admin_number_invalid");return n;}
        AdminActor Actor(string id)=>actors.SingleOrDefault(a=>a.Owner.CharacterId==id)??throw new PersistenceException("admin_target_owner_required");
        MapContent Map(int id)=>content.Preview().Maps.SingleOrDefault(m=>m.MapId==id)??throw new PersistenceException("admin_map_content_missing");
        int MapId(string text){if(int.TryParse(text,out int id))return id;return text.ToLowerInvariant() switch{"henesys"=>100000000,"kerning"=>103000000,"perion"=>102000000,"ellinia"=>101000000,"lith"=>104000000,"sleepy"=>105040300,"orbis"=>200000000,"elnath"=>211000000,"ludi"=>220000000,"omega"=>221000000,"aqua"=>230000000,"amherst"=>1010000,"southperry"=>60000,"gm"=>180000000,"balrog"=>105090900,"guild"=>200000301,"pap"=>220080001,"pianus"=>230040420,"zakum"=>280030000,"kerningpq"=>103000800,"ludipq"=>922010100,_=>throw new PersistenceException("admin_map_name_invalid")};}
        var actor=actors.SingleOrDefault(a=>a.Owner.CharacterId==owner.CharacterId);var source=(await ReadAsync(s,"SELECT X,Y FROM Characters WHERE CharacterId=@id",new{id=owner.CharacterId},tx,ct)).Single();int x=capture?.X??actor?.X??source.Int("X"),y=capture?.Y??actor?.Y??source.Int("Y");
        bool mapMutation=command.Name is not("pos" or "whereami" or "mapInfo" or "packet" or "events" or "properties" or "partyCreate" or "guildCreate" or "guildDisband" or "guildPoints");
        if(mapMutation)
        {
            if(await ScalarAsync(s,"SELECT COUNT(*) FROM CharacterRoutes WHERE CharacterId=@id",new{id=owner.CharacterId},tx,ct)>0)Require(capture?.Fence is not null,"admin_map_owner_required");
            if(capture?.Fence is{} fence){Require(fence.Location==location&&fence.Owner.OwnerId==owner.NodeId,"admin_map_owner_required");await ValidateMapLease(s,tx,await NowAsync(s,tx,ct),fence,true,ct);}
        }
        switch(command.Name)
        {
            case "warp":
                Count(1,1);var destination=Map(MapId(args[0]));var moved=Actor(target);Require(moved.Location.WorldId==location.WorldId&&moved.Location.ChannelId==location.ChannelId,"admin_target_channel_mismatch");
                var spawn=destination.Portals.FirstOrDefault(p=>p.Kind=="spawn")??destination.Portals.FirstOrDefault();Require(spawn is not null,"admin_spawn_portal_missing");effects.Add(new("warp",Guid.Parse(target),destination.MapId,spawn!.X,spawn.Y,moved.Location.InstanceId));break;
            case "warpTo":
                Count(0,0);var person=Actor(target);Require(person.Location.WorldId==location.WorldId&&person.Location.ChannelId==location.ChannelId,"admin_target_channel_mismatch");var closest=Map(person.Location.MapId).Portals.Where(p=>p.Kind=="spawn").OrderBy(p=>Math.Abs((long)p.X-(person.X??x))+Math.Abs((long)p.Y-(person.Y??y))).FirstOrDefault()??Map(person.Location.MapId).Portals.FirstOrDefault();Require(closest is not null,"admin_spawn_portal_missing");effects.Add(new("warp",Guid.Parse(owner.CharacterId),person.Location.MapId,closest!.X,closest.Y,person.Location.InstanceId));break;
            case "createInstance":
                Count(0,0);await ExecuteAsync(s,"INSERT INTO P14MapInstances(InstanceId,WorldId,ChannelId,MapId,Active,CreatedAt) VALUES(@id,@world,@channel,@map,1,@now)",new{id=command.OperationId.ToString("N"),world=location.WorldId,channel=location.ChannelId,map=location.MapId,now},tx,ct);effects.Add(new("pinInstance",Guid.Parse(owner.CharacterId),location.MapId,InstanceId:command.OperationId));lines.Add(command.OperationId.ToString());break;
            case "changeInstance":
                Count(1,1);Require(Guid.TryParse(args[0],out var instance),"admin_instance_invalid");var member=Actor(target);Require(member.Location.ChannelId==location.ChannelId,"admin_target_channel_mismatch");
                if(instance!=Guid.Empty)Require(await ScalarAsync(s,"SELECT COUNT(*) FROM P14MapInstances WHERE InstanceId=@id AND WorldId=@world AND ChannelId=@channel AND MapId=@map AND Active=1",new{id=instance.ToString("N"),world=location.WorldId,channel=location.ChannelId,map=member.Location.MapId},tx,ct)==1,"admin_instance_missing");
                effects.Add(new("warp",Guid.Parse(target),member.Location.MapId,member.X??x,member.Y??y,instance));break;
            case "deleteInstance":
                Count(1,1);Require(Guid.TryParse(args[0],out var removed)&&removed!=Guid.Empty&&removed!=location.InstanceId,"admin_instance_invalid");
                Require(await ScalarAsync(s,"SELECT COUNT(*) FROM CharacterRoutes r JOIN CharacterLeases l ON r.CharacterId=l.CharacterId WHERE r.InstanceId=@id AND r.WorldId=@world AND r.ChannelId=@channel AND l.LeaseUntil>@now",new{id=removed.ToString("N"),world=location.WorldId,channel=location.ChannelId,now},tx,ct)==0,"admin_instance_occupied");
                var pending=await ReadAsync(s,"SELECT t.ResultJson FROM CharacterTransfers t LEFT JOIN CharacterTransferSupersessions z ON t.TransferId=z.TransferId WHERE t.WorldId=@world AND t.State IN('Prepared','TargetReady','OwnerTransferred') AND z.TransferId IS NULL",new{world=location.WorldId},tx,ct);Require(!pending.Select(r=>JsonSerializer.Deserialize<TransferReceipt>(r.Text("ResultJson"))!).Any(t=>t.SourceMap.Location.InstanceId==removed||t.TargetMap.Location.InstanceId==removed),"admin_instance_transferring");
                Require(await ScalarAsync(s,"SELECT COUNT(*) FROM WorldAdminPlacements WHERE InstanceId=@id AND CompletedAt IS NULL",new{id=removed.ToString("N")},tx,ct)==0,"admin_instance_placement_pending");
                Require(await ExecuteAsync(s,"UPDATE P14MapInstances SET Active=0,DeletedAt=@now WHERE InstanceId=@id AND WorldId=@world AND ChannelId=@channel AND MapId=@map AND Active=1",new{id=removed.ToString("N"),world=location.WorldId,channel=location.ChannelId,map=location.MapId,now},tx,ct)==1,"admin_instance_missing");
                await ExecuteAsync(s,"UPDATE WorldAdminMobSeeds SET Status='Expired',Revision=Revision+1 WHERE InstanceId=@id AND Status='Alive'",new{id=removed.ToString("N")},tx,ct);
                await ExecuteAsync(s,"UPDATE SackMobSeeds SET Status='Expired',Revision=Revision+1 WHERE InstanceId=@id AND Status='Alive'",new{id=removed.ToString("N")},tx,ct);effects.Add(new("unpinInstance",Guid.Parse(owner.CharacterId),location.MapId,InstanceId:removed));break;
            case "spawn":case "spawnMob":case "spawnBoss":case "testMob":
                Count(command.Name=="testMob"?0:1,command.Name=="testMob"?0:2);int[] ids=command.Name=="testMob"?[5100001]:command.Name=="spawnBoss"?args[0].ToLowerInvariant() switch{"balrog"=>[8130100],"cbalrog"=>[8150000],"zakum"=>[8800003,8800004,8800005,8800006,8800007,8800008,8800009,8800010,8800000],"pap"=>[8500000],"pianus"=>[8510000],"mushmom"=>[6130101],"zmushmom"=>[6300005],_=>throw new PersistenceException("admin_boss_name_invalid") }:[Number(0,1,int.MaxValue)];int count=args.Length>1?Number(1,1,32):1;
                Require((capture?.Mobs.Length??0)+ids.Length*count<=256,"admin_mob_capacity");foreach(int id in ids){Require(content.Preview().Actors.Any(a=>a.ContentId=="mob:"+id),"admin_mob_content_missing");try{_=content.Combat.Mob(id);}catch(InvalidDataException){throw new PersistenceException("admin_mob_content_missing");}effects.Add(new("spawnMob",Guid.Parse(owner.CharacterId),location.MapId,x,y,location.InstanceId,id,count));}break;
            case "killMob":case "killAll":case "killmobs":
                Count(command.Name=="killMob"?1:0,command.Name=="killMob"?1:0);Require(capture is not null,"admin_map_capture_required");var victims=capture!.Mobs.Where(m=>m.Hp>0&&(command.Name!="killMob"||m.Slot==Number(0,0,int.MaxValue))).ToArray();Require(command.Name!="killMob"||victims.Length==1,"admin_mob_missing");foreach(var victim in victims)effects.Add(new("killMob",Guid.Parse(owner.CharacterId),location.MapId,InstanceId:location.InstanceId,TemplateId:victim.Slot,ActorGeneration:victim.Generation));break;
            case "drop":case "dropr":case "clearDrops":
                Count(command.Name=="dropr"?1:0,command.Name=="dropr"?1:0);await ApplyAdminDrops(s,tx,now,owner,location,command,args,x,y,ct);effects.Add(new("reloadDrops",Guid.Parse(owner.CharacterId),location.MapId,InstanceId:location.InstanceId));break;
            case "changeBgm":case "wrong":case "clear":case "gate":case "removeTimer":case "clearInstProps":case "enablePortal":
                var before=await ReadAdminMap(s,tx,location,ct);var after=before with{Revision=before.Revision+1};
                if(command.Name=="changeBgm"){Count(0,1);Require(!command.Arguments.Any(char.IsControl),"admin_bgm_invalid");after=after with{Bgm=command.Arguments};}
                else if(command.Name=="enablePortal"){Count(2,2);Require(Map(location.MapId).Portals.Any(p=>p.Id==args[0])&&bool.TryParse(args[1],out _),"admin_portal_invalid");after=after with{Portals=[..before.Portals.Where(p=>p.Id!=args[0]),new(args[0],bool.Parse(args[1]))]};}
                else {Count(0,0);after=command.Name switch{"removeTimer"=>after with{TimerVisible=false},"clearInstProps"=>after with{Properties=[]},_=>after with{ScreenEffect=command.Name}};}
                if(command.Name=="clearInstProps"&&location.InstanceId!=Guid.Empty)
                {
                    var currentEvents=await ReadAsync(s,"SELECT * FROM PartyEvents WHERE EventId=@id AND Status='Active'",new{id=location.InstanceId.ToString("N")},tx,ct);
                    if(currentEvents.Count>0)
                    {
                        Require(capture?.Coordinator is not null,"admin_event_coordinator_required");await ValidateCoordinator(s,tx,await NowAsync(s,tx,ct),capture!.Coordinator!,ct);
                        var checkpoint=EventOf(currentEvents.Single());Require(checkpoint.State.WorldId==location.WorldId&&checkpoint.State.ChannelId==location.ChannelId&&checkpoint.InstanceOwner.Owner.OwnerId==owner.NodeId,"admin_event_owner_required");
                        await ValidateMapLease(s,tx,await NowAsync(s,tx,ct),checkpoint.InstanceOwner,true,ct);
                        var reset=checkpoint with{State=checkpoint.State with{Revision=checked(checkpoint.State.Revision+1),ClearedMaps=checkpoint.State.ClearedMaps.Where(m=>m!=location.MapId).ToArray()}};
                        await WriteEvent(s,tx,checkpoint,reset,now,ct);lines.Add("event_stage_progress_reset_rewards_preserved");
                    }
                }
                await WriteAdminMap(s,tx,before,after,ct);effects.Add(new("mapRefresh",Guid.Parse(owner.CharacterId),location.MapId,InstanceId:location.InstanceId));break;
            case "partyCreate":case "guildCreate":case "guildDisband":case "guildPoints":
                return await ApplyWorldAdminGroups(s,tx,now,owner,location,command,target,actors,content,ct);
            case "eventStart":
                Count(1,1);int kind=args[0].ToLowerInvariant() switch{"kerning" or "party1"=>0,"ludibrium" or "ludi" or "party2"=>1,"zakum" or "zakumdeadmine"=>2,_=>throw new PersistenceException("admin_event_name_invalid")};Require(location.InstanceId==Guid.Empty,"admin_event_instance_invalid");await ValidateAdminEventStart(s,tx,now,owner,location,kind,ct);effects.Add(new("eventStart",Guid.Parse(owner.CharacterId),TemplateId:kind));lines.Add("event_start_queued");break;
            case "events":
                Count(0,0);var events=await ReadAsync(s,"SELECT EventId,Generation,Status,Revision FROM PartyEvents WHERE WorldId=@world AND ChannelId=@channel AND Status='Active'",new{world=location.WorldId,channel=location.ChannelId},tx,ct);foreach(var e in events.Take(32))lines.Add($"{e.Text("EventId")} generation={e.Long("Generation")} revision={e.Long("Revision")} {e.Text("Status")}");break;
            case "properties":
                Count(0,0);var map=await ReadAdminMap(s,tx,location,ct);lines.Add($"mapRevision={map.Revision} timerVisible={map.TimerVisible} bgm={map.Bgm} screen={map.ScreenEffect}");foreach(var p in map.Properties)lines.Add(p.Key+"="+p.Value);foreach(var p in map.Portals)lines.Add(p.Id+"="+p.Enabled);break;
            case "whereami":case "pos":case "mapInfo":case "packet":case "portal":case "npco":
                Count(0,command.Name=="packet"?1:0);if(command.Name=="packet")Require(args.Length==0||args[0] is "full" or "map","admin_packet_diagnostic_only");
                lines.Add($"world={location.WorldId} channel={location.ChannelId} map={location.MapId} instance={location.InstanceId} x={x} y={y} ownerEpoch={owner.OwnerEpoch}");
                if(command.Name=="mapInfo")lines.Add($"portals={Map(location.MapId).Portals.Length} spawns={Map(location.MapId).Spawns.Length} mobs={capture?.Mobs.Length??0}");
                if(command.Name is "portal" or "npco")lines.Add("원본은 주석 처리되었거나 작동하지 않는 v28 디버그 패킷이다. 현재 typed 진단을 반환한다.");break;
            default:return null;
        }
        if(capture?.Fence is{} finalFence && mapMutation)await ValidateMapLease(s,tx,await NowAsync(s,tx,ct),finalFence,true,ct);
        return new([],effects.ToArray(),lines.ToArray());
    }
}
