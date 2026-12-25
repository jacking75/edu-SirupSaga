using SirupSaga.Content;

internal static class ReactorChecks
{
    public static void Run()
    {
        static void Check(bool condition,string code){if(!condition)throw new InvalidDataException("Reactor contract FAIL: "+code);}
        static void Reject(Action action,string code)
        {
            try{action();}catch(InvalidDataException error)when(error.Message==code){return;}
            throw new InvalidDataException("Expected reactor rejection: "+code);
        }
        var rules=new ReactorRules([new(2000,100,1_000,[
            new(0,1,false,0,0,[]),new(1,2,true,4001008,3,[new(ReactorEffectKind.Drop,2000000,1,0,0)])])]);
        var state=new ReactorState(Guid.NewGuid(),2,7,3,2000,100,300,0,1,false,0);
        ReactorFence Fence(ReactorState value)=>new(value.InstanceId,value.InstanceGeneration,value.Slot,value.ActorGeneration,value.Revision);
        ReactorInput Hit(ReactorState value)=>new(Guid.NewGuid(),Fence(value),100,300,10,Guid.Empty,0,0);
        Reject(()=>rules.Interact(state,Hit(state) with {Fence=Fence(state) with {InstanceGeneration=1}},100),"reactor_instance_changed");
        Reject(()=>rules.Interact(state,Hit(state) with {PlayerX=int.MinValue},100),"reactor_out_of_range");
        var first=rules.Interact(state,Hit(state),100);
        Check(first.Next.State==1 && first.Effects.Length==0,"first hit only advances its state");
        Reject(()=>rules.Interact(first.Next,Hit(state),100),"reactor_revision_changed");
        Reject(()=>rules.Interact(first.Next,Hit(first.Next),200),"reactor_drop_required");
        var offer=Hit(first.Next) with {DropId=Guid.NewGuid(),ItemId=4001008,Quantity=3};
        var terminal=rules.Interact(first.Next,offer,200);
        Check(terminal.Next.Retired && terminal.Next.RespawnAt==1_200 && terminal.ConsumeDropId==offer.DropId && terminal.Effects is [{ContentId:2000000,Quantity:1}],"terminal consumes one authoritative drop and plans one reward");
        Reject(()=>rules.Interact(terminal.Next,offer with {OperationId=Guid.NewGuid(),Fence=Fence(terminal.Next)},201),"reactor_not_active");
        var token=new ReactorRespawnToken(state.InstanceId,2,7,3,1_200);
        Check(rules.Respawn(terminal.Next,token,1_199)==terminal.Next,"early respawn has no effects");
        var respawn=rules.Respawn(terminal.Next,token,1_200);
        Check(!respawn.Retired && respawn.ActorGeneration==4 && respawn.State==0,"respawn advances actor generation");
        Reject(()=>rules.Respawn(respawn,token,1_201),"reactor_respawn_changed");
        Reject(()=>rules.Interact(respawn,Hit(state) with {Fence=Fence(state) with {Revision=respawn.Revision}},1_201),"reactor_actor_changed");
        Console.WriteLine("Reactor contracts PASS: required drop, range, state CAS, terminal one-time effect and respawn generation. SQL/actor/browser checks remain separate.");
    }
}
