namespace SirupSaga.Content;

public enum ReactorEffectKind { SpawnMob, Drop, Warp,Mesos }
public sealed record ReactorEffect(ReactorEffectKind Kind,int ContentId,int Quantity,int X,int Y);
public sealed record ReactorStep(int State,int NextState,bool Terminal,int RequiredItemId,int RequiredQuantity,ReactorEffect[] Effects);
public sealed record ReactorDefinition(int TemplateId,int InteractionRange,long RespawnMilliseconds,ReactorStep[] Steps);
public sealed record ReactorState(Guid InstanceId,long InstanceGeneration,int Slot,int ActorGeneration,int TemplateId,
    int X,int Y,int State,long Revision,bool Retired,long RespawnAt);
public sealed record ReactorFence(Guid InstanceId,long InstanceGeneration,int Slot,int ActorGeneration,long Revision);
public sealed record ReactorInput(Guid OperationId,ReactorFence Fence,int PlayerX,int PlayerY,int Hp,Guid DropId,int ItemId,int Quantity);
public sealed record ReactorPlan(Guid OperationId,ReactorState Next,Guid ConsumeDropId,ReactorEffect[] Effects);
public sealed record ReactorRespawnToken(Guid InstanceId,long InstanceGeneration,int Slot,int ActorGeneration,long Deadline);

/// <summary>원본 reactor state/drop 효과를 권위 입력으로 계획한다. 외부 효과는 확정 후 별도 처리한다.</summary>
public sealed class ReactorRules
{
    private readonly Dictionary<int,ReactorDefinition> _definitions=[];
    public ReactorRules(IEnumerable<ReactorDefinition> definitions)
    {
        foreach(var rule in definitions)
        {
            Require(rule.TemplateId>0 && rule.InteractionRange is >0 and <=200 && rule.RespawnMilliseconds is >=0 and <=3_600_000 && rule.Steps.Length is >0 and <=32,"reactor_rule_invalid");
            var states=rule.Steps.Select(step=>step.State).ToHashSet();
            Require(states.Count==rule.Steps.Length && states.Contains(0),"reactor_states_invalid");
            foreach(var step in rule.Steps)
            {
                Require(step.State is >=0 and <=255 && step.NextState is >=0 and <=255 && step.State!=step.NextState &&
                    (step.Terminal || states.Contains(step.NextState)) && step.RequiredItemId>=0 && step.RequiredQuantity is >=0 and <=32767 &&
                    (step.RequiredItemId>0 || step.RequiredQuantity==0) && step.Effects.Length<=32,"reactor_step_invalid");
                Require(step.Effects.All(effect=>Enum.IsDefined(effect.Kind) && (effect.Kind==ReactorEffectKind.Mesos
                    ?effect.ContentId==0 && effect.Quantity is >0 and <=1_000_000_000
                    :effect.ContentId>0 && effect.Quantity is >0 and <=100)),"reactor_effect_invalid");
            }
            Require(_definitions.TryAdd(rule.TemplateId,rule with {Steps=rule.Steps.Select(step=>step with {Effects=[..step.Effects]}).ToArray()}),"reactor_rule_duplicate");
        }
    }
    private static void Require(bool condition,string code){if(!condition)throw new InvalidDataException(code);}
    private ReactorDefinition Definition(int id)=>_definitions.TryGetValue(id,out var rule)?rule:throw new InvalidDataException("reactor_rule_missing");
    public int InteractionRange(int templateId)=>Definition(templateId).InteractionRange;
    public ReactorPlan Interact(ReactorState state,ReactorInput input,long now)
    {
        var fence=input.Fence;
        Require(input.OperationId!=Guid.Empty && now>=0,"reactor_input_invalid");
        Require(fence.InstanceId==state.InstanceId && fence.InstanceGeneration==state.InstanceGeneration,"reactor_instance_changed");
        Require(fence.Slot==state.Slot && fence.ActorGeneration==state.ActorGeneration,"reactor_actor_changed");
        Require(fence.Revision==state.Revision,"reactor_revision_changed");
        Require(!state.Retired && input.Hp>0,"reactor_not_active");
        var rule=Definition(state.TemplateId);
        Require(Math.Abs((long)input.PlayerX-state.X)<=rule.InteractionRange && Math.Abs((long)input.PlayerY-state.Y)<=rule.InteractionRange,"reactor_out_of_range");
        var step=rule.Steps.SingleOrDefault(value=>value.State==state.State)??throw new InvalidDataException("reactor_state_invalid");
        if(step.RequiredItemId>0)
            Require(input.DropId!=Guid.Empty && input.ItemId==step.RequiredItemId && input.Quantity>0 &&
                (step.RequiredQuantity==0 || input.Quantity==step.RequiredQuantity),"reactor_drop_required");
        else Require(input.DropId==Guid.Empty && input.ItemId==0 && input.Quantity==0,"reactor_hit_required");
        var next=state with {State=step.NextState,Revision=checked(state.Revision+1),Retired=step.Terminal,
            RespawnAt=step.Terminal && rule.RespawnMilliseconds>0?checked(now+rule.RespawnMilliseconds):0};
        return new(input.OperationId,next,step.RequiredItemId>0?input.DropId:Guid.Empty,[..step.Effects]);
    }
    public ReactorState Respawn(ReactorState state,ReactorRespawnToken token,long now)
    {
        Require(now>=0,"reactor_time_invalid");
        Require(token.InstanceId==state.InstanceId && token.InstanceGeneration==state.InstanceGeneration && token.Slot==state.Slot &&
            token.ActorGeneration==state.ActorGeneration && token.Deadline==state.RespawnAt,"reactor_respawn_changed");
        if(!state.Retired || state.RespawnAt==0 || now<state.RespawnAt)return state;
        return state with {ActorGeneration=checked(state.ActorGeneration+1),State=0,Revision=checked(state.Revision+1),Retired=false,RespawnAt=0};
    }
}
