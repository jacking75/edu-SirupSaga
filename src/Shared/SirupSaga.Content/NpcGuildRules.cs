using System.Globalization;
using System.Text;

namespace SirupSaga.Content;

public sealed partial class NpcRules
{
    private static NpcGuildContext GuildContext(NpcCharacterState state) =>
        state.Guild ?? throw new NpcException("npc_guild_context_missing");

    private static string OpenGuild(int npcId, NpcCharacterState state)
    {
        var guild = GuildContext(state);
        return npcId switch
        {
            2010007 => guild.GuildId != Guid.Empty && guild.Rank == 1 ? "guild-leader-menu" : "guild-intro",
            2010008 => guild.GuildId != Guid.Empty && guild.Rank == 1 ? "guild-emblem-confirm" : "guild-leader-required",
            9040004 => "guild-name",
            9040008 => guild.GuildId != Guid.Empty && guild.Rank == 1 ? "guild-titles" : "guild-leader-required",
            _ => throw new NpcException("npc_guild_program_missing")
        };
    }

    private static (string Text, NpcAction[] Actions, NpcChoice[] Choices) RenderGuild(NpcConversation conversation)
        => conversation.NodeKey switch
        {
            "guild-intro" => ("어이, 혹시 길드에 관심 있나?", [NpcAction.Next], []),
            "guild-menu" => ("길드에 대해 선택한다.", [NpcAction.Choose],
                [new(0, "길드가 뭐죠?"), new(1, "길드를 만들려면 어떻게 해야 하죠?"), new(2, "길드를 만들고 싶어요")]),
            "guild-leader-menu" => ("무엇을 하겠나?", [NpcAction.Choose],
                [new(0, "길드 정원 늘리기"), new(1, "길드 해산하기")]),
            "guild-about" => ("길드란 뜻이 맞는 모험가들이 모여 함께 성장하는 모임이지.", [NpcAction.Back], []),
            "guild-requirements" => ("길드를 만들려면 5명이 모인 파티의 파티장이어야 하고, 5,000,000 메소 이상을 가지고 있어야 하네.", [NpcAction.Back], []),
            "guild-create-confirm" => ("정말 길드를 만들겠나?", [NpcAction.Yes, NpcAction.No], []),
            "guild-disband-confirm" => ("정말 길드를 해산하겠나?", [NpcAction.Yes, NpcAction.No], []),
            "guild-emblem-confirm" => ("길드 문장을 바꾸겠나? 1,000,000 메소가 든다네.", [NpcAction.Yes, NpcAction.No], []),
            "guild-name" => ("길드 이름을 입력한다. UTF-8 기준4~12바이트이며 비용은500만 메소다.", [NpcAction.Text], []),
            "guild-emblem" => ("문장 배경(0~255)|모양(0~255)|색(0~15)을 입력한다. 저장 비용은100만 메소다.", [NpcAction.Text], []),
            "guild-titles" => ("직급 이름 다섯 개를 |로 구분해 입력한다. 각 이름은1~12자다.", [NpcAction.Text], []),
            "guild-capacity-unimplemented-source" => ("현재 길드 정원은50명이다. 정원 확장은 이용할 수 없다.", [NpcAction.Next], []),
            "guild-leader-required" => ("길드장이 되면 다시 찾아오게.", [NpcAction.Next], []),
            "guild-declined" => ("길드를 만들 마음이 서면 다시 오게.", [NpcAction.Next], []),
            "guild-contract-pending" => ("길드 계약을 등록했다. 같은 방의 파티원이 모두 서명하면 길드를 만들고500만 메소를 차감한다.", [NpcAction.Next], []),
            "guild-done" => ("길드 작업을 확정했다.", [NpcAction.Next], []),
            _ => throw new NpcException("npc_guild_node_missing")
        };

    private static (NpcConversation Conversation, NpcGuildMutation? Mutation) AdvanceGuild(
        NpcConversation next, NpcIntent intent, NpcCharacterState state)
    {
        var context = GuildContext(state);
        bool leader = context.GuildId != Guid.Empty && context.Rank == 1;
        NpcConversation Go(string node) => next with { NodeKey = node };
        switch (next.NodeKey)
        {
            case "guild-intro": return (Go("guild-menu"), null);
            case "guild-menu":
                Require(intent.Choice is >= 0 and <= 2, "npc_choice_invalid");
                return (Go(intent.Choice switch { 0 => "guild-about", 1 => "guild-requirements", _ => "guild-create-confirm" }), null);
            case "guild-leader-menu":
                Require(leader, "guild_leader_required");
                Require(intent.Choice is 0 or 1, "npc_choice_invalid");
                return (Go(intent.Choice == 0 ? "guild-capacity-unimplemented-source" : "guild-disband-confirm"), null);
            case "guild-create-confirm":
                if (intent.Action == NpcAction.No) return (Go("guild-declined"), null);
                Require(context.GuildId == Guid.Empty, "guild_already_member");
                Require(context.PartyId != Guid.Empty, "guild_party_required");
                Require(context.PartyLeader, "guild_party_leader_required");
                Require(context.PartyMembersOnMap >= 5, "guild_party_members_required");
                Require(state.Mesos >= 5_000_000, "insufficient_mesos");
                return (Go("guild-name"), null);
            case "guild-name":
                Require(context.GuildId == Guid.Empty, "guild_already_member");
                if (next.NpcId == 2010007)
                {
                    Require(context.PartyId != Guid.Empty && context.PartyLeader && context.PartyMembersOnMap >= 5,
                        "guild_party_members_required");
                }
                string name = intent.Text.Trim();
                Require(Encoding.UTF8.GetByteCount(name) is >= 4 and <= 12 && !name.Any(char.IsControl), "guild_name_invalid");
                Require(state.Mesos >= 5_000_000, "insufficient_mesos");
                return (Go(context.PartyMembersOnMap>1?"guild-contract-pending":"guild-done"),
                    new("create", name, MinimumPartyMembers: next.NpcId == 9040004 ? 1 : 5));
            case "guild-disband-confirm":
                if (intent.Action == NpcAction.No) return (Go("guild-declined"), null);
                Require(leader, "guild_leader_required");
                return (Go("guild-done"), new("disband"));
            case "guild-emblem-confirm":
                if (intent.Action == NpcAction.No) return (Go("guild-declined"), null);
                Require(leader, "guild_leader_required");
                Require(state.Mesos >= 1_000_000, "insufficient_mesos");
                return (Go("guild-emblem"), null);
            case "guild-emblem":
                Require(leader, "guild_leader_required");
                var parts = intent.Text.Split('|');
                Require(parts.Length == 3, "guild_emblem_invalid");
                int[] values = parts.Select(value => int.TryParse(value, NumberStyles.None, CultureInfo.InvariantCulture, out int number)
                    ? number : throw new NpcException("guild_emblem_invalid")).ToArray();
                Require(values[0] is >= 0 and <= 255 && values[1] is >= 0 and <= 255 && values[2] is >= 0 and <= 15,
                    "guild_emblem_invalid");
                Require(state.Mesos >= 1_000_000, "insufficient_mesos");
                return (Go("guild-done"), new("emblem", "", values[0], values[1], values[2]));
            case "guild-titles":
                Require(leader, "guild_leader_required");
                var titles = intent.Text.Split('|');
                Require(titles.Length == 5 && titles.All(value => value.Length is >= 1 and <= 12 && !value.Any(char.IsControl)),
                    "guild_titles_invalid");
                return (Go("guild-done"), new("titles", intent.Text));
            default: return (next with { State = NpcConversationStatus.Closed }, null);
        }
    }
}
