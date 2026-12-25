using System.Text;

namespace SirupSaga.Content;

// 정적 변환된 대화 그래프다. 원본 JavaScript를 런타임에서 실행하지 않는다.
public sealed partial class NpcRules
{
    private void ValidateDialogue(NpcDefinition definition)
    {
        var graph = definition.Dialogue;
        Require(graph is not null && graph.Nodes is not null && graph.Nodes.Length <= 128,
            "invalid_npc_dialogue");
        var nodes = graph!.Nodes;
        Require(nodes.Select(node => node.Key).Distinct(StringComparer.Ordinal).Count() == nodes.Length,
            "invalid_npc_dialogue_key");
        var keys = nodes.Select(node => node.Key).ToHashSet(StringComparer.Ordinal);
        Require(nodes.Length == 0 ? graph.Start == "" : keys.Contains(graph.Start), "invalid_npc_dialogue_start");
        foreach (var node in nodes)
        {
            Require(node.Key is not null && node.Key.Length is >= 1 and <= 64 && node.Text is not null &&
                Encoding.UTF8.GetByteCount(node.Text) <= 16384 && node.Kind is "message" or "selection" or "confirm" or "warp" or "style" or "branch" or "assets" or "grant" or "exchange" &&
                node.Choices is not null && node.Choices.Length <= 128 &&
                (node.Next is null || keys.Contains(node.Next)), "invalid_npc_dialogue_node");
            Require(node.Kind is "selection" or "confirm" ? node.Choices.Length > 0 && node.Next is null : node.Choices.Length == 0,
                "invalid_npc_dialogue_choice");
            Require(node.Kind == "warp" ? node.MapId > 0 && node.Text.Length == 0 &&
                (node.PortalName is null || node.PortalName.Length is >= 1 and <= 64) &&
                node.WarpPortalId is null or >= 0 && (node.PortalName is null || node.WarpPortalId is null)
                : node.MapId == 0 && node.PortalName is null && node.WarpPortalId is null,
                "invalid_npc_dialogue_warp");
            Require(node.Kind != "confirm" || node.Choices.Length == 2 && node.Choices.Select(choice => choice.Id).Order().SequenceEqual([0, 1]),
                "invalid_npc_dialogue_confirm");
            if (node.Kind == "style")
            {
                var style = node.Style;
                Require(style is not null && style.CouponId > 0 && style.Field is "skin" or "hair" or "face" &&
                    style.Value is >= 0 and <= 99999 && (style.Field != "skin" || style.Value <= 255) &&
                    node.Next is null && (style.Success is null || keys.Contains(style.Success)) &&
                    (style.Failure is null || keys.Contains(style.Failure)), "invalid_npc_dialogue_style");
                _ = items.Definition(style!.CouponId);
                ValidateDialogueStyle(style);
                Require(definition.Kind == "dialogue-appearance" || style.Transform == "fixed" && style.RandomValues is null,
                    "npc_appearance_feature_gate_required");
                Require((style.Success is null || DialogueNode(definition, style.Success).Kind == "message") &&
                    (style.Failure is null || DialogueNode(definition, style.Failure).Kind == "message"),
                    "invalid_npc_dialogue_style_continuation");
            }
            else Require(node.Style is null, "invalid_npc_dialogue_style");
            if (node.Kind == "branch")
            {
                Require(node.Predicate is not null && node.Next is null &&
                    (node.True is null || keys.Contains(node.True)) && (node.False is null || keys.Contains(node.False)), "invalid_npc_dialogue_branch");
                ValidateDialoguePredicate(node.Predicate!, 0);
            }
            else Require(node.Predicate is null && node.True is null && node.False is null, "invalid_npc_dialogue_branch");
            if (node.Kind == "assets")
            {
                Require(node.Assets is not null && node.Assets.Items is not null && node.Assets.Items.Length <= 32 &&
                    node.Assets.MesosDelta is >= -int.MaxValue and <= int.MaxValue &&
                    node.Assets.BuddyCapacityDelta is 0 or 5 &&
                    node.Assets.Items.All(item => item.ItemId > 0 && item.Quantity is >= -32767 and <= 32767 && item.Quantity != 0),
                    "invalid_npc_dialogue_assets");
                foreach (var item in node.Assets!.Items) _ = items.Definition(item.ItemId);
                var bundle=node.Assets;
                Require(bundle.Experience is >=0 and <=int.MaxValue && (bundle.QuestCompletions?.Length??0)<=16 &&
                    (bundle.RemoveAllItemIds?.Length??0)<=32 && (bundle.QuestCompletions??[]).All(id=>id>0) &&
                    (bundle.RemoveAllItemIds??[]).All(id=>id>0),"invalid_npc_dialogue_assets");
                Require(definition.Kind is "dialogue-stateful" or "dialogue-exchange" || bundle.Experience==0 && bundle.QuestCompletions is null &&
                    bundle.RemoveAllItemIds is null,"npc_stateful_feature_gate_required");
                foreach(var itemId in bundle.RemoveAllItemIds??[])_=items.Definition(itemId);
            }
            else Require(node.Assets is null, "invalid_npc_dialogue_assets");
            if(node.Kind == "grant")
            {
                Require(node.Grant is not null && node.Grant.ItemId > 0 && node.Grant.Quantity is >= 1 and <= 32767 &&
                    node.Next is null && (node.Grant.Success is null || keys.Contains(node.Grant.Success)) &&
                    (node.Grant.Failure is null || keys.Contains(node.Grant.Failure)), "invalid_npc_dialogue_grant");
                _ = items.Definition(node.Grant!.ItemId);
                Require(!node.Grant.Consume || definition.Kind=="dialogue-stateful","npc_stateful_feature_gate_required");
            }
            else Require(node.Grant is null, "invalid_npc_dialogue_grant");
            if (node.Kind == "exchange") ValidateDialogueExchange(definition, node, keys);
            else Require(node.Exchange is null, "invalid_npc_dialogue_exchange");
            Require(node.Choices.Select(choice => choice.Id).Distinct().Count() == node.Choices.Length &&
                node.Choices.All(choice => choice.Id >= 0 && choice.Label is not null &&
                    Encoding.UTF8.GetByteCount(choice.Label) <= 2048 && (choice.Next is null || keys.Contains(choice.Next))),
                "invalid_npc_dialogue_choice");
        }
        ValidateDialogueAcyclic(definition);
    }

    private static NpcDialogueNode DialogueNode(NpcDefinition definition, string key) =>
        definition.Dialogue!.Nodes.SingleOrDefault(node => node.Key == key)
            ?? throw new NpcException("npc_dialogue_node_missing");

    private static string? DialogueDestination(NpcDialogueNode node, NpcIntent intent)
    {
        if (node.Kind is "selection" or "confirm")
        {
            Require(node.Kind == "selection" ? intent.Action == NpcAction.Choose : intent.Action is NpcAction.Yes or NpcAction.No,
                "npc_action_forbidden");
            var selected = node.Kind == "selection" ? intent.Choice : intent.Action == NpcAction.Yes ? 1 : 0;
            var choice = node.Choices.SingleOrDefault(value => value.Id == selected);
            Require(choice is not null, "npc_choice_invalid");
            return choice!.Next;
        }
        Require(node.Kind == "message" && node.CanNext && intent.Action == NpcAction.Next, "npc_action_forbidden");
        return node.Next;
    }

    private (NpcConversation Conversation, NpcCharacterState Character, NpcWarp? Warp, bool Effect) AdvanceDialogue(
        NpcDefinition definition, NpcConversation next, NpcIntent intent, NpcCharacterState state, long now,
        Func<Guid> newId, Func<int, int> random)
    {
        var destination = DialogueDestination(DialogueNode(definition, next.NodeKey), intent);
        return FollowDialogue(definition,next,destination,state,now,newId,random);
    }
    private (NpcConversation Conversation, NpcCharacterState Character, NpcWarp? Warp, bool Effect) FollowDialogue(
        NpcDefinition definition, NpcConversation next, string? destination, NpcCharacterState state, long now,
        Func<Guid> newId, Func<int,int> random)
    {
        var incoming = state;
        NpcWarp? warp = null;
        bool changed = false;
        for (var count = 0; destination is not null && count < 128; count++)
        {
            var internalNode = DialogueNode(definition, destination);
            if (internalNode.Kind == "branch") destination = EvaluateDialoguePredicate(internalNode.Predicate!, state) ? internalNode.True : internalNode.False;
            else if(internalNode.Kind == "warp")
            {
                warp=ResolveDialogueWarp(internalNode);
                state=state with{MapId=warp.MapId,PositionX=warp.X,PositionY=warp.Y};
                changed=true;destination=internalNode.Next;
            }
            else if(internalNode.Kind == "grant")
            {
                var grant=internalNode.Grant!;
                try
                {
                    var inventory=grant.Consume?RemoveById(state.Inventory,grant.ItemId,grant.Quantity,now)
                        :items.PlanGrant(state.Inventory,grant.ItemId,grant.Quantity,newId,random,now).Snapshot;
                    state=state with{Inventory=inventory};changed=true;destination=grant.Success;
                }
                catch(InventoryException error) when(error.Code=="inventory_full")
                {
                    // 실패 문구로 이동할 때 같은 선택의 선행 비용도 확정하지 않는다.
                    state=incoming;changed=false;warp=null;destination=grant.Failure;
                }
                catch(NpcException error) when(grant.Consume && error.Code=="npc_coupon_missing")
                {state=incoming;changed=false;warp=null;destination=grant.Failure;}
            }
            else if (internalNode.Kind == "exchange")
            {
                var exchange = internalNode.Exchange!;
                try { state = PlanDialogueExchange(exchange, state, now, newId, random); changed = true; destination = exchange.Success; }
                catch (Exception error) when (error is NpcException { Code: "npc_coupon_missing" or "insufficient_mesos" }
                    or InventoryException { Code: "inventory_full" })
                { state = incoming; changed = false; warp = null; destination = exchange.Failure; }
            }
            else if (internalNode.Kind == "assets")
            {
                var bundle = internalNode.Assets!;
                var mesos = checked(state.Mesos + bundle.MesosDelta);
                Require(mesos >= 0, "insufficient_mesos"); Mesos(mesos);
                var inventory = state.Inventory;
                foreach (var item in bundle.Items)
                    inventory = item.Quantity < 0 ? RemoveById(inventory, item.ItemId, -item.Quantity, now)
                        : items.PlanGrant(inventory, item.ItemId, item.Quantity, newId, random, now).Snapshot;
                foreach(var itemId in bundle.RemoveAllItemIds??[])
                {
                    int quantity=Count(inventory,itemId);
                    if(quantity>0)inventory=RemoveById(inventory,itemId,quantity,now);
                }
                var social = state.Social ?? new NpcSocialContext();
                if (bundle.BuddyCapacityDelta != 0)
                {
                    Require(social.BuddyCapacity <= 199, "buddy_capacity_maximum");
                    social = social with { BuddyCapacity = checked(social.BuddyCapacity + bundle.BuddyCapacityDelta), Revision = checked(social.Revision + 1) };
                }
                state = state with { Inventory = inventory, Mesos = mesos, Social = social }; changed = true;
                if(bundle.Experience>0)
                {
                    if(abilities is not null)
                    {
                        var grown=abilities.AddExperience(AbilityState(state),combat,bundle.Experience,()=>random(3)+1).Character;
                        state=state with{BaseStats=grown.BaseStats,Vitals=grown.Vitals,Abilities=grown.Abilities};
                    }
                    else
                    {
                        var grown=items.AddExperience(state.BaseStats,state.Vitals,state.Inventory,combat,bundle.Experience,()=>random(3)+1);
                        state=state with{BaseStats=grown.BaseStats,Vitals=grown.Vitals};
                    }
                }
                foreach(var questId in bundle.QuestCompletions??[])
                {
                    var existing=state.Quests.Quests.SingleOrDefault(quest=>quest.QuestId==questId);
                    Require(existing?.Status==1,"quest_not_ready");
                    state=SetQuest(state,existing! with{Status=2,Record="end",CompletedAt=now});
                }
                destination = internalNode.Next;
            }
            else break;
        }
        if (destination is null || warp is not null) return (next with { State = NpcConversationStatus.Closed }, state, warp, changed);
        var node = DialogueNode(definition, destination);
        Require(node.Kind is not ("branch" or "assets" or "grant" or "exchange" or "warp"), "npc_dialogue_transition_limit");
        if (node.Kind == "style")
        {
            var style = node.Style!;
            bool available = Count(state.Inventory, style.CouponId) > 0;
            if (available)
            {
                int value = DialogueStyleValue(style, state.Appearance, random);
                var appearance = state.Appearance with { Revision = checked(state.Appearance.Revision + 1) };
                appearance = style.Field switch { "skin" => appearance with { Skin = value },
                    "hair" => appearance with { Hair = value }, "face" => appearance with { Face = value },
                    _ => throw new NpcException("invalid_npc_dialogue_style") };
                state = state with { Inventory = RemoveById(state.Inventory, style.CouponId, 1, now), Appearance = appearance };
            }
            destination = available ? style.Success : style.Failure;
            return (destination is null ? next with { State = NpcConversationStatus.Closed } : next with { NodeKey = destination },
                state, null, changed || available);
        }
        return (next with { NodeKey = destination }, state, null, changed);
    }

    private NpcWarp ResolveDialogueWarp(NpcDialogueNode node)
    {
        if(node.PortalName is null && node.WarpPortalId is null or 0)return new(node.MapId,0,300);
        var map=maps.SingleOrDefault(value=>value.MapId==node.MapId);
        Require(map is not null,"npc_warp_destination_missing");
        string name=node.PortalName??node.WarpPortalId!.Value.ToString(System.Globalization.CultureInfo.InvariantCulture);
        var portal=map!.Portals.SingleOrDefault(value=>value.Id==name);
        Require(portal is not null,"npc_warp_portal_missing");
        return new(node.MapId,portal!.X,portal.Y,name);
    }

    private int? PendingDialogueWarp(NpcConversation conversation, NpcIntent intent)
    {
        if (conversation.ConversationId != intent.ConversationId || conversation.StepId != intent.ExpectedStepId ||
            conversation.State != NpcConversationStatus.Active || intent.Action is NpcAction.Cancel or NpcAction.Back) return null;
        var definition = Definition(conversation.NpcId);
        var destination = DialogueDestination(DialogueNode(definition, conversation.NodeKey), intent);
        return destination is not null && DialogueNode(definition, destination) is { Kind: "warp" } target ? target.MapId : null;
    }

    private static (string Text, NpcAction[] Actions, NpcChoice[] Choices) RenderDialogue(
        NpcDefinition definition, NpcConversation conversation)
    {
        var node = DialogueNode(definition, conversation.NodeKey);
        NpcAction[] actions = node.Kind switch { "selection" => [NpcAction.Choose], "confirm" => [NpcAction.Yes, NpcAction.No],
            _ => node.CanNext ? new[] { NpcAction.Next } : Array.Empty<NpcAction>() };
        NpcChoice[] choices = node.Kind == "selection" ? node.Choices.Select(value => new NpcChoice(value.Id, value.Label)).ToArray() : [];
        return (node.Text, actions, choices);
    }
}
