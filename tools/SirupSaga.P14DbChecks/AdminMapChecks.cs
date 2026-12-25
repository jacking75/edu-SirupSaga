using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static partial class Checks
{
    static async Task AdminMaps(GameRepository repo,IDbSessionFactory sessions,ContentCatalog content,CombatOwner gm,CombatOwner target,CombatLocation location)
    {
        async Task<AdminActor> Capture(CombatOwner owner)
        {var c=await repo.LoadAssetCharacterAsync(owner.CharacterId);var a=c.Abilities??AbilitySnapshot.Empty;return new(owner,location,new(c.BaseState.Hp,c.BaseState.Mp),c.BaseState.StatsRevision,c.Inventory.Revision,a.SkillRevision,a.EffectRevision,50,50);}
        var mapCapture=new WorldAdminMapCapture(null,50,50,[new(5,7,100100,10)]);
        async Task<WorldAdminExecution> Run(WorldAdminCommand command)=>await repo.ExecuteWorldAdminAsync(gm,location,command,[await Capture(gm),await Capture(target)],content,mapCapture:mapCapture);
        async Task<WorldAdminExecution> Apply(string name,string args="",bool toTarget=false)=>await Run(new(Guid.NewGuid(),name,args,toTarget?Guid.Parse(target.CharacterId):Guid.Empty));
        string portal=content.Preview().Maps.Single(m=>m.MapId==location.MapId).Portals.First().Id;
        var disabled=await Apply("enablePortal",portal+" false");Check(disabled.Current.Map!.Portals.Single(p=>p.Id==portal).Enabled==false,"admin_portal_disabled_projection");
        var bgm=new WorldAdminCommand(Guid.NewGuid(),"changeBgm","Bgm/test");var before=await Run(bgm);await Apply("wrong");var query=await repo.QueryWorldAdminOperationAsync(bgm.OperationId,gm,location);
        Check(query is{Replayed:true}&&query.Current.Map!.Revision>before.Current.Map!.Revision&&query.Current.Map.Bgm=="Bgm/test"&&query.Current.Map.ScreenEffect=="wrong","admin_historical_map_current_projection");
        var replay=await Run(bgm);Check(replay.Replayed&&replay.Current.Map!.Revision==query!.Current.Map!.Revision,"admin_bgm_replay_no_revision");
        await Apply("removeTimer");Check(!(await repo.LoadWorldAdminMapAsync(location)).TimerVisible,"admin_remove_timer");await Apply("enablePortal",portal+" true");
        var createCommand=new WorldAdminCommand(Guid.NewGuid(),"createInstance");var instance=await Run(createCommand);Check(instance.Receipt.Effects.Single().InstanceId==createCommand.OperationId,"admin_guid_instance_receipt");
        await Run(createCommand);Check(await Sql(sessions,"SELECT COUNT(*) FROM P14MapInstances WHERE InstanceId=@id",new{id=createCommand.OperationId.ToString("N")},true)==1,"admin_instance_replay_one");
        var entered=await Apply("changeInstance",createCommand.OperationId.ToString());Check(entered.Receipt.Effects.Single().InstanceId==createCommand.OperationId,"admin_change_instance_guid");
        await Reject(()=>Apply("deleteInstance",createCommand.OperationId.ToString()),"admin_instance_placement_pending");
        await repo.CompleteWorldAdminPlacementAsync(entered.Receipt.OperationId,gm,location with{InstanceId=createCommand.OperationId});await Apply("deleteInstance",createCommand.OperationId.ToString());
        await Reject(()=>Apply("changeInstance",createCommand.OperationId.ToString()),"admin_instance_missing");
        var warp=await Apply("warp",location.MapId.ToString(),true);Check(warp.Receipt.Effects.Single() is{Kind:"warp"}&&warp.Receipt.Effects.Single().TargetId==Guid.Parse(target.CharacterId),"admin_warp_target_receipt");
        await repo.CompleteWorldAdminPlacementAsync(warp.Receipt.OperationId,target,location);
        var spawn=await Apply("spawnMob","100100 2");Check(spawn.Receipt.Effects.Single() is{Kind:"spawnMob",Quantity:2,TemplateId:100100},"admin_registered_spawn");await Reject(()=>Apply("spawnMob","2147483647"),"admin_mob_content_missing");
        var kill=await Apply("killMob","5");Check(kill.Receipt.Effects.Single().ActorGeneration==7,"admin_kill_mob_generation");await Reject(()=>Apply("killMob","6"),"admin_mob_missing");
        var drop=new WorldAdminCommand(Guid.NewGuid(),"drop");await Run(drop);var ground=(await repo.LoadCombatDropsAsync(location)).Where(d=>d.X==50&&d.Y==50).ToArray();Check(ground.Length==18&&ground.Count(d=>d.IsMesos)==1,"admin_ground_exact_18");
        await Run(drop);Check((await repo.LoadCombatDropsAsync(location)).Count(d=>d.X==50&&d.Y==50)==18,"admin_drop_replay_zero_spawn");
        var mesos=ground.Single(d=>d.IsMesos);var current=await repo.LoadAssetCharacterAsync(target.CharacterId);var pickup=new DropPickupCommand(Guid.NewGuid(),mesos.DropId,target,location,50,50,current.BaseState.Hp,current.BaseState.Mp,current.BaseState.StatsRevision);
        var picked=await repo.PickupCombatDropAsync(pickup);Check(picked.Character.State.Mesos==current.BaseState.Mesos+1000,"admin_drop_existing_pickup_union");await repo.PickupCombatDropAsync(pickup);Check((await repo.LoadAssetCharacterAsync(target.CharacterId)).BaseState.Mesos==picked.Character.State.Mesos,"admin_drop_pickup_replay_zero");
        await Apply("dropr",ground.First(d=>!d.IsMesos).DropId.ToString());Check((await repo.LoadCombatDropsAsync(location)).Count(d=>d.X==50&&d.Y==50)==16,"admin_specific_drop_remove");await Apply("clearDrops");Check((await repo.LoadCombatDropsAsync(location)).Length==0,"admin_clear_all_drop_sources");
        var party=new WorldAdminCommand(Guid.NewGuid(),"partyCreate",TargetId:Guid.Parse(target.CharacterId));await Run(party);await Run(party);Check((await repo.LoadSocialAsync(target,location)).PartyMembers.Length==1,"admin_party_atomic_once");
        await Apply("mesos","6000000",true);var guild=new WorldAdminCommand(Guid.NewGuid(),"guildCreate","P14Guild",Guid.Parse(target.CharacterId));var joined=await Run(guild);await Run(guild);
        Check(joined.Characters.Single().Character.BaseState.Mesos==1000000&&(await repo.LoadAssetCharacterAsync(target.CharacterId)).BaseState.Mesos==1000000,"admin_guild_fee_replay_once");await Apply("guildPoints","123",true);
        Check((await repo.LoadEconomyAsync(target,location)).Guild!.Points==123,"admin_guild_points");await Apply("guildDisband","",true);Check((await repo.LoadEconomyAsync(target,location)).Guild is null,"admin_guild_disband");
        var diagnostic=await Apply("packet","map");Check(diagnostic.Receipt.Lines.Length==1&&diagnostic.Receipt.Lines[0].Contains("ownerEpoch="),"admin_typed_diagnostic");await Reject(()=>Apply("packet","0x00"),"admin_packet_diagnostic_only");
        Console.WriteLine("P14 named GM map revision/portal/BGM/timer/instance/spawn handles/drop pickup union/party/guild fee/points/disband/current query/replay PASS");
    }
}
