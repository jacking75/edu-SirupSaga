using SirupSaga.Content;

// 일반 맵 도달 검사(CL29·CL07): EventTool --reach <content-root> [--report <json>] [mapId...]
if (args.Length > 0 && args[0] == "--reach")
{
    string? reportPath = null; var mapIds = new List<int>();
    for (int index = 2; index < args.Length; index++)
        if (args[index] == "--report") reportPath = args[++index];
        else mapIds.Add(int.Parse(args[index]));
    Environment.Exit(MapReachability.Run(args.Length > 1 ? args[1] : "content", mapIds, reportPath));
}

static void Check(bool condition,string code){if(!condition)throw new InvalidDataException("Event contract FAIL: "+code);}
static void Reject(Action action,string code)
{
    try{action();}catch(InvalidDataException error)when(error.Message==code){return;}
    throw new InvalidDataException("Expected event rejection: "+code);
}
static PartyEventFence Fence(PartyEventState state)=>new(state.EventId,state.Generation,state.Revision);
var party=Enumerable.Range(0,4).Select(_=>new PartyEventMember(Guid.NewGuid(),25,1,2,103000000,Guid.Empty)).ToArray();
var leader=party[0].CharacterId;
var kerning=EventRules.Start(Guid.NewGuid(),1,PartyEventKind.Alley,leader,party,1_000);
Reject(()=>EventRules.Start(Guid.NewGuid(),1,PartyEventKind.Alley,leader,[..party.Take(3)],1_000),"event_party_size");
Reject(()=>EventRules.Start(Guid.NewGuid(),1,PartyEventKind.Alley,leader,[party[0],party[1],party[2],party[3] with {ChannelId=1}],1_000),"event_party_location");
Reject(()=>EventRules.Portal(kerning,Fence(kerning),leader,103000800,103000801,2_000),"event_portal_locked");
var cleared=EventRules.ClearStage(kerning,Fence(kerning),leader,103000800,2_000);
Check(EventRules.Portal(cleared,Fence(cleared),leader,103000800,103000801,2_001)==cleared,"clear opens only validated stage");
Reject(()=>EventRules.ClearStage(cleared,Fence(kerning),leader,103000801,2_002),"event_revision_changed");
var leave=EventRules.Leave(cleared,Fence(cleared),party[3].CharacterId);
Check(!leave.State.Finished && leave.State.Members.Length==3 && leave.Exits.Length==1,"member leave preserves three players");
var ended=EventRules.Leave(leave.State,Fence(leave.State),leader);
Check(ended.State.Finished && ended.Exits.Length==3 && ended.Exits.All(exit=>exit.ChannelId==2 && exit.MapId==103000890 && exit.RemoveItemIds.SequenceEqual(new[]{4001007,4001008})),"leader leave exits all remaining with cleanup on selected channel");
Check(EventRules.Leave(ended.State,Fence(ended.State),leader).Exits.Length==0,"duplicate termination has no effects");
var next=EventRules.Start(kerning.EventId,2,PartyEventKind.Alley,leader,party,3_000);
Reject(()=>EventRules.Timeout(next,new(kerning.EventId,1,kerning.TimerToken),long.MaxValue),"event_timer_changed");

var ludiParty=party.Select(member=>member with {Level=40,MapId=922010000}).ToArray();
var ludi=EventRules.Start(Guid.NewGuid(),1,PartyEventKind.ToyCastle,leader,ludiParty,10_000);
Reject(()=>EventRules.Portal(ludi,Fence(ludi),leader,922010100,922010200,11_000),"event_portal_locked");
Check(EventRules.Portal(ludi,Fence(ludi),leader,922010200,922010100,11_000)==ludi,"backtracking remains allowed");
Check(EventRules.Portal(ludi,Fence(ludi),leader,922010500,922010600,11_000)==ludi,"tower exception remains allowed");
Reject(()=>EventRules.Portal(ludi,Fence(ludi),leader,922010900,922011000,20_000),"event_portal_locked");
var ludiFinal=EventRules.ClearStage(ludi,Fence(ludi),leader,922010900,20_000);
var bonus=EventRules.Portal(ludiFinal,Fence(ludiFinal),leader,922010900,922011000,20_000);
Check(bonus.Deadline==80_000 && bonus.TimerToken==2,"bonus replaces deadline and token");
Reject(()=>EventRules.Timeout(bonus,new(ludi.EventId,ludi.Generation,ludi.TimerToken),ludi.Deadline),"event_timer_changed");
Check(EventRules.Portal(bonus,Fence(bonus),party[1].CharacterId,922010900,922011000,30_000).Deadline==80_000,"second bonus entrant cannot extend deadline");
Reject(()=>EventRules.Portal(bonus,Fence(bonus),leader,922011000,922010900,30_000),"event_portal_locked");
Check(EventRules.Timeout(bonus,new(bonus.EventId,bonus.Generation,bonus.TimerToken),79_999).Exits.Length==0,"deadline not reached");
var timeout=EventRules.Timeout(bonus,new(bonus.EventId,bonus.Generation,bonus.TimerToken),80_000);
Check(timeout.State.Finished && timeout.Exits.Length==4 && timeout.Exits.All(exit=>exit.MapId==922011100 && exit.ChannelId==2),"bonus timeout enters bonus exit for whole party");
Reject(()=>EventRules.LeaveBonus(ludi,Fence(ludi),leader),"event_bonus_required");
var bonusLeave=EventRules.LeaveBonus(bonus,Fence(bonus),party[1].CharacterId);
Check(bonusLeave.State.Members.Length==3 && bonusLeave.Exits.Single().MapId==221024500 && bonusLeave.Exits.Single().RemoveItemIds.SequenceEqual(new[]{4001022,4001023}),"bonus NPC exit cleans quest items and preserves remaining party");
Check(EventRules.LeaveBonus(bonus,Fence(bonus),leader).Exits.All(exit=>exit.MapId==221024500),"bonus leader exit closes all to original destination");
var zakumParty=new[]{party[0] with {Level=50,MapId=211042300},party[1] with {Level=25,MapId=211042300}};
var zakum=EventRules.Start(Guid.NewGuid(),1,PartyEventKind.AbandonedMine,leader,zakumParty,1_000);
Check(EventRules.Portal(zakum,Fence(zakum),leader,280010000,280011006,2_000)==zakum,"Zakum internal portal is free");
Check(EventRules.Leave(zakum,Fence(zakum),party[1].CharacterId).State.Members.Length==1,"Zakum single leader party remains valid");

Check(!BoatScheduleRules.At(599_999).Boarding && BoatScheduleRules.At(600_000).Boarding,"boarding starts five minutes before boundary");
var before=BoatScheduleRules.At(899_999);var at=BoatScheduleRules.At(900_000);
Check(before.NextDeparture==at.LastDeparture && at.CycleId==before.CycleId+1 && !at.Boarding && at.NextDeparture==1_800_000,"departure rollover closes boarding and advances cycle token");
Check(!BoatScheduleRules.At(299_999).InvasionWindow && BoatScheduleRules.At(300_000).InvasionWindow && !at.InvasionWindow,"invasion starts after five minutes and resets on landing");
Console.WriteLine("Event contracts PASS: party/channel gates, stage revision, generation/timer fencing, bonus deadline, selected-channel exits and boat boundaries. Runtime/DB/browser checks remain separate.");
ReactorChecks.Run();
PuzzleChecks.Run();
if(args.Length is 2 or 3)GeometryChecks.Run(args[0],args[1]);
else if(args.Length!=0)throw new ArgumentException("EventTool [events.json event-maps.json [content-root]]");
if(args.Length==3)
{
    var content=ContentCatalog.Load(Path.GetFullPath(args[2]));
    foreach(var map in content.Preview().Maps)
        foreach(var spawn in map.Spawns.Where(spawn=>spawn.ContentId.StartsWith("mob:",StringComparison.Ordinal)))
            _=content.Combat.Mob(int.Parse(spawn.ContentId.AsSpan(4)));
    foreach(var definition in content.Events!.World.Definitions)
        foreach(var effect in definition.Rule.Steps.SelectMany(step=>step.Effects))
        {
            if(effect.Kind==ReactorEffectKind.SpawnMob)
            {_=content.Combat.Mob(effect.ContentId);if(!content.Preview().Actors.Any(actor=>actor.ContentId=="mob:"+effect.ContentId))throw new InvalidDataException("reactor_mob_actor_missing");}
            if(effect.Kind==ReactorEffectKind.Drop)_=content.Items.Definition(effect.ContentId);
        }
    Console.WriteLine($"Event content load PASS: {content.Preview().Maps.Length} maps/{content.Preview().Actors.Length} actors, hash {content.Hash}. 실제 전투·브라우저 검증은 별도다.");
}
