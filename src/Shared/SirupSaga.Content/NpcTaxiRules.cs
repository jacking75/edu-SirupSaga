using System.Globalization;
using System.Text;

namespace SirupSaga.Content;

public sealed partial class NpcRules
{
    private static void ValidateTaxiProgram(NpcDefinition definition)
    {
        var program = definition.Taxi;
        Require(program is not null && program.Destinations is not null && program.Prices is not null &&
            program.Destinations.Length is >= 1 and <= 128 && program.Prices.Length == program.Destinations.Length &&
            program.Destinations.All(value => value > 0) && program.Prices.All(value => value >= 0) &&
            program.BeginnerPricePercent is >= 0 and <= 100, "invalid_npc_taxi_program");
        foreach (var text in new[] { program!.Intro, program.Menu, program.Confirmation, program.MissingMesos, program.Declined })
            Require(text is not null && Encoding.UTF8.GetByteCount(text) <= 16384, "invalid_npc_taxi_text");
    }
    private static long CustomTaxiCost(NpcTaxiProgram program, NpcCharacterState character, int selection) =>
        character.BaseStats.Job == 0 ? (long)program.Prices[selection] * program.BeginnerPricePercent / 100 : program.Prices[selection];
    private static int CustomTaxiSelection(NpcTaxiProgram program, NpcConversation conversation)
    {
        var history = conversation.History.LastOrDefault(value => value.NodeKey == "destinations");
        Require(history is not null && history.Choice >= 0 && history.Choice < program.Destinations.Length, "npc_choice_invalid");
        return history!.Choice;
    }
    private int? PendingCustomTaxiWarp(NpcConversation conversation, NpcIntent intent)
    {
        if (conversation.ConversationId != intent.ConversationId || conversation.StepId != intent.ExpectedStepId ||
            conversation.State != NpcConversationStatus.Active || conversation.NodeKey != "taxi-confirm" || intent.Action != NpcAction.Yes) return null;
        var program = Definition(conversation.NpcId).Taxi!;
        return program.Destinations[CustomTaxiSelection(program, conversation)];
    }
    private static (NpcConversation, NpcCharacterState, NpcWarp?, bool) AdvanceCustomTaxi(
        NpcDefinition definition, NpcConversation next, NpcIntent intent, NpcCharacterState character)
    {
        var program = definition.Taxi!;
        if (next.NodeKey == "menu") return (next with { NodeKey = "destinations" }, character, null, false);
        if (next.NodeKey == "destinations")
        {
            Require(intent.Action == NpcAction.Choose && intent.Choice >= 0 && intent.Choice < program.Destinations.Length, "npc_choice_invalid");
            return (next with { NodeKey = "taxi-confirm" }, character, null, false);
        }
        if (next.NodeKey != "taxi-confirm") return (next with { State = NpcConversationStatus.Closed }, character, null, false);
        if (intent.Action == NpcAction.No) return (next with { NodeKey = "taxi-declined" }, character, null, false);
        Require(intent.Action == NpcAction.Yes, "npc_action_forbidden");
        var selection = CustomTaxiSelection(program, next); var cost = CustomTaxiCost(program, character, selection);
        if (character.Mesos < cost) return (next with { NodeKey = "taxi-insufficient" }, character, null, false);
        return (next with { State = NpcConversationStatus.Closed }, character with { Mesos = character.Mesos - cost },
            new(program.Destinations[selection], 0, 300), true);
    }
    private static (string, NpcAction[], NpcChoice[]) RenderCustomTaxi(
        NpcDefinition definition, NpcConversation conversation, NpcCharacterState character)
    {
        var program = definition.Taxi!;
        switch (conversation.NodeKey)
        {
            case "menu": return (program.Intro, [NpcAction.Next], []);
            case "destinations": return (program.Menu, [NpcAction.Choose], program.Destinations.Select((map, index) =>
                new NpcChoice(index, $"#b#m{map}# ({CustomTaxiCost(program, character, index).ToString("N0", CultureInfo.InvariantCulture)} 메소)", map)).ToArray());
            case "taxi-confirm":
                var selected = CustomTaxiSelection(program, conversation);
                return (program.Confirmation.Replace("{map}", program.Destinations[selected].ToString(CultureInfo.InvariantCulture), StringComparison.Ordinal)
                    .Replace("{price}", CustomTaxiCost(program, character, selected).ToString("N0", CultureInfo.InvariantCulture), StringComparison.Ordinal),
                    [NpcAction.Yes, NpcAction.No], []);
            case "taxi-insufficient": return (program.MissingMesos, [NpcAction.Next], []);
            case "taxi-declined": return (program.Declined, [NpcAction.Next], []);
            default: throw new NpcException("npc_dialogue_node_missing");
        }
    }
}
