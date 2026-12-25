using System.Text.Json;
using SirupSaga.Content;
using SirupSaga.Physics;

internal static class GeometryChecks
{
    public static void Run(string rulesPath,string geometryPath)
    {
        static void Check(bool value,string code){if(!value)throw new InvalidDataException("Event geometry FAIL: "+code);}
        var rules=EventContentRules.Load(rulesPath,geometryPath);
        using var geometry=JsonDocument.Parse(File.ReadAllBytes(geometryPath));
        var maps=geometry.RootElement.GetProperty("maps").Deserialize<MapContent[]>(ContentCatalog.JsonOptions)!;
        foreach(var map in maps)
        {
            var world=PhysicsWorld.FromMap(map);
            PhysicsEngine.ValidateWorld(world);
            var spawn=map.Spawns.Single(spawn=>spawn.ContentId=="character:test");
            var position=PhysicsEngine.StepTick(world,PhysicsEngine.CreateState(world,spawn.X,spawn.Y),new());
            Check(position.FootholdId==1 && position.Y==PhysicsEngine.ToFixed(300),"entry feet land on playable ground");
        }
        foreach(var puzzle in rules.Puzzles)
        {
            var kind=puzzle.MapId==922010800?PartyEventKind.ToyCastle:PartyEventKind.Alley;
            var count=kind==PartyEventKind.Alley?4:5;
            var members=Enumerable.Range(0,count).Select(_=>new PartyEventMember(Guid.NewGuid(),kind==PartyEventKind.Alley?25:40,1,2,kind==PartyEventKind.Alley?103000000:922010000,Guid.Empty)).ToArray();
            var state=EventRules.Start(Guid.NewGuid(),1,kind,members[0].CharacterId,members,1000);
            var stage=EventPuzzleRules.Requirement(kind,puzzle.MapId);
            var answer=EventPuzzleRules.ChoosePattern(kind,puzzle.MapId,_=>0);
            var world=PhysicsWorld.FromMap(maps.Single(map=>map.MapId==puzzle.MapId));
            var positions=new List<EventMemberPosition>();int member=0;
            foreach(var area in puzzle.Areas)
            {
                int x=area.X+area.Width/2;
                var position=PhysicsEngine.CreateState(world,x,300);
                for(int tick=0;tick<25;++tick)position=PhysicsEngine.StepTick(world,position,new(Vertical:-1));
                Check(position.FootholdId==area.Index+2 && position.Y==PhysicsEngine.ToFixed(area.FeetY),"every puzzle platform reachable by authoritative climbing");
                if(answer[area.Index]=='1')positions.Add(new(members[member++].CharacterId,1,2,puzzle.MapId,state.EventId,x,area.FeetY,100));
            }
            Check(EventPuzzleRules.Matches(stage,answer,rules.CountOccupants(state,puzzle.MapId,positions)),"exact authoritative occupants solve authored geometry");
            var wrong=positions.ToArray();wrong[0]=wrong[0] with {ChannelId=1};
            Check(!EventPuzzleRules.Matches(stage,answer,rules.CountOccupants(state,puzzle.MapId,wrong)),"other channel cannot satisfy puzzle");
            wrong=positions.ToArray();wrong[0]=wrong[0] with {InstanceId=Guid.NewGuid()};
            Check(!EventPuzzleRules.Matches(stage,answer,rules.CountOccupants(state,puzzle.MapId,wrong)),"other instance cannot satisfy puzzle");
            wrong=positions.ToArray();wrong[0]=wrong[0] with {Hp=0};
            Check(!EventPuzzleRules.Matches(stage,answer,rules.CountOccupants(state,puzzle.MapId,wrong)),"dead actor cannot satisfy puzzle");
            wrong=positions.ToArray();wrong[1]=wrong[1] with {X=wrong[0].X,Y=wrong[0].Y};
            Check(!EventPuzzleRules.Matches(stage,answer,rules.CountOccupants(state,puzzle.MapId,wrong)),"duplicate occupants do not collapse into one bit");
        }
        if(maps.SingleOrDefault(map=>map.MapId==280020000) is {} jumpMap && jumpMap.Spawns.Any(spawn=>spawn.ContentId=="npc:2032003"))
        {
            var world=PhysicsWorld.FromMap(jumpMap);var position=PhysicsEngine.CreateState(world,0,300);
            for(int target=2;target<=7;++target)
            {
                var from=world.Footholds.Single(foothold=>foothold.Id==target-1);
                int walk=0;while(position.X<PhysicsEngine.ToFixed(from.X2-10) && walk++<100)
                    position=PhysicsEngine.StepTick(world,position,new(Horizontal:1));
                Check(position.FootholdId==target-1,"jump approach retains prior foothold");
                position=PhysicsEngine.StepTick(world,position,new(Horizontal:1,Jump:true));
                int flight=0;while(position.FootholdId!=target && flight++<20)
                    position=PhysicsEngine.StepTick(world,position,new(Horizontal:1));
                Check(position.FootholdId==target,"all six jump quest platforms reachable without teleport");
            }
            var npc=jumpMap.Spawns.Single(spawn=>spawn.ContentId=="npc:2032003");
            Check(Math.Abs(position.X/PhysicsEngine.UnitsPerPixel-npc.X)<=100 && Math.Abs(position.Y/PhysicsEngine.UnitsPerPixel-npc.Y)<=100,
                "final jump platform reaches reward NPC authority range");
        }
        Console.WriteLine($"Event geometry PASS: {maps.Length} playable map spawns; four reachable puzzles and world/channel/instance/alive occupancy fences. Runtime admission and browser checks remain separate.");
    }
}
