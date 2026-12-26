using System.Security.Cryptography;
using System.Diagnostics.CodeAnalysis;
using System.Text;
using System.Text.Json;

namespace SirupSaga.Content;

/// <summary>대화와 자산의 다음 상태 전체를 계산한다. I/O와 권위 RNG는 호출자 소유다.</summary>
public sealed partial class NpcRules
{
    private readonly Dictionary<int, NpcDefinition> definitions;
    private readonly ItemRules items;
    private readonly CombatRules combat;
    private readonly JsonElement pack;
    private readonly string contentHash;
    private readonly AbilityRules? abilities;
    private readonly JobAdvancementRules jobs;
    private readonly MapContent[] maps;
    public string Version { get; }
    public IReadOnlyCollection<NpcDefinition> Definitions => definitions.Values;

    private NpcRules(JsonElement pack, ItemRules items, CombatRules combat, string contentHash, AbilityRules? abilities, MapContent[]? maps)
    {
        this.pack = pack; this.items = items; this.combat = combat; this.contentHash = contentHash;
        this.abilities = abilities;
        this.maps = maps ?? [];
        jobs = new(items, pack.TryGetProperty("jobAdvancements", out var jobPack)
            ? jobPack.Deserialize<JobAdvancementDefinition[]>(ContentCatalog.JsonOptions)! : []);
        Version = pack.GetProperty("ruleVersion").GetString()!;
        Require(InteractionDistancePixels is >= 1 and <= 200, "invalid_npc_interaction_distance");
        definitions = pack.GetProperty("scripts").Deserialize<NpcDefinition[]>(ContentCatalog.JsonOptions)!
            .ToDictionary(v => v.NpcId);
        if (definitions.Count is < 1 or > 10000) throw new NpcException("invalid_npc_catalog");
        foreach (var d in definitions.Values)
            Require(d.NpcId >= 0 && d.SourceSha256.Length == 64 && d.SourceSha256.All(char.IsAsciiHexDigit) &&
                d.Kind is "unported" or "shop" or "storage" or "roger" or "stylist-vip" or "stylist-random" or "taxi" or "taxi-vip" or "craft" or "job-advancement" or "event" or "event-reward" or "dialogue" or "dialogue-appearance" or "dialogue-exchange" or "dialogue-stateful" or "taxi-custom" or "guild" or "repair-missing" or "repair-shop" or "repair-noop" or "pet-training" or "training" or "training-partial" or "training-timed" &&
                d.Shop.Length <= 128 && d.Shop.All(v => v.ItemId > 0 && v.Price is >= 0 and <= int.MaxValue &&
                    (v.UnitPrice is null or >= 0)), "invalid_npc_definition");
        collection = LoadCollectionQuest();
        foreach (var definition in definitions.Values.Where(value => IsDialogue(value))) ValidateDialogue(definition);
        foreach (var definition in definitions.Values.Where(value => value.Kind == "taxi-custom")) ValidateTaxiProgram(definition);
        foreach (var definition in definitions.Values.Where(value => value.Kind is "repair-missing" or "repair-shop" or "repair-noop")) ValidateRepairProgram(definition);
        foreach (var definition in definitions.Values.Where(value => value.Kind is "training" or "training-partial" or "training-timed")) ValidateTrainingProgram(definition);
    }
    public static NpcRules Load(string path, ItemRules items, CombatRules combat, string contentHash, AbilityRules? abilities = null,
        MapContent[]? maps = null)
    {
        using var doc = JsonDocument.Parse(File.ReadAllBytes(path));
        if (doc.RootElement.GetProperty("schemaVersion").GetInt32() != 1) throw new NpcException("invalid_npc_schema");
        return new(doc.RootElement.Clone(), items, combat, contentHash, abilities, maps);
    }
    public NpcDefinition Definition(int npcId) => definitions.TryGetValue(npcId, out var d)
        ? d : throw new NpcException("npc_definition_missing");
    public int InteractionDistancePixels => pack.GetProperty("policies").GetProperty("interactionDistancePixels").GetInt32();

    // Before reserving the effect, the map owner verifies this destination's
    // normalized map and spawn. The repository remains the authority for step,
    // cost and receipt; stale steps return no proposed new warp.
    public int? PendingWarpTarget(NpcConversation conversation, NpcIntent intent)
    {
        if (IsDialogue(Definition(conversation.NpcId))) return PendingDialogueWarp(conversation, intent);
        if (Definition(conversation.NpcId).Kind == "taxi-custom") return PendingCustomTaxiWarp(conversation, intent);
        if(conversation.ConversationId!=intent.ConversationId || conversation.StepId!=intent.ExpectedStepId ||
            conversation.State!=NpcConversationStatus.Active || conversation.NodeKey!="taxi-confirm" || intent.Action!=NpcAction.Yes)return null;
        var kind=Definition(conversation.NpcId).Kind;
        if(kind=="taxi-vip")return pack.GetProperty("taxi").GetProperty("vipDestination").GetInt32();
        if(kind!="taxi")return null;
        var selection=conversation.History.LastOrDefault(v=>v.NodeKey=="destinations");
        var destinations=pack.GetProperty("taxi").GetProperty("destinations");
        Require(selection is not null && selection.Choice>=0 && selection.Choice<destinations.GetArrayLength(),"npc_choice_invalid");
        return destinations[selection.Choice].GetInt32();
    }
    public int[] PendingWarpTargets(NpcConversation conversation, NpcIntent intent) =>
        IsDialogue(Definition(conversation.NpcId)) ? PotentialDialogueWarpMaps(conversation, intent)
            : PendingWarpTarget(conversation, intent) is { } destination ? new[] { destination } : Array.Empty<int>();
    public NpcWarp[] PendingWarpDestinations(NpcConversation conversation,NpcIntent intent)
    {
        var definition=Definition(conversation.NpcId);
        if(definition.Kind is "training" or "training-partial" or "training-timed")return TrainingWarpDestinations(conversation,intent);
        if(!IsDialogue(definition))return PendingWarpTargets(conversation,intent).Select(map=>new NpcWarp(map,0,300)).ToArray();
        if(conversation.ConversationId!=intent.ConversationId || conversation.StepId!=intent.ExpectedStepId ||
            conversation.State!=NpcConversationStatus.Active || intent.Action is NpcAction.Cancel or NpcAction.Back)return [];
        return DialogueWarpCandidates(definition,DialogueDestination(DialogueNode(definition,conversation.NodeKey),intent));
    }
    public NpcWarp[] OpeningWarpDestinations(int npcId)
    {
        var definition=Definition(npcId);
        return IsDialogue(definition)?DialogueWarpCandidates(definition,definition.Dialogue!.Start):[];
    }
    private NpcWarp[] DialogueWarpCandidates(NpcDefinition definition,string? start)
    {
        var work=new Stack<string>();var seen=new HashSet<string>(StringComparer.Ordinal);var result=new HashSet<NpcWarp>();
        if(!string.IsNullOrEmpty(start))work.Push(start);
        while(work.TryPop(out var key))
        {
            if(!seen.Add(key))continue;var node=DialogueNode(definition,key);
            if(node.Kind=="warp")result.Add(ResolveDialogueWarp(node));
            if(node.Kind is "branch" or "assets" or "grant" or "exchange" or "warp")
                foreach(var link in DialogueLinks(node))work.Push(link);
        }
        return result.ToArray();
    }
    public QuestKillCount[] RequiredMobKills(int questId)
    {
        if (!pack.TryGetProperty("quests", out var quests)) return [];
        foreach (var quest in quests.EnumerateArray())
            if (quest.GetProperty("questId").GetInt32() == questId)
                return quest.GetProperty("requiredKills").Deserialize<QuestKillCount[]>(ContentCatalog.JsonOptions) ?? [];
        return [];
    }

    public static void ValidateIntent(NpcIntent value)
    {
        Require(value.OperationId != Guid.Empty && value.ConversationId != Guid.Empty && value.ExpectedStepId > 0 &&
            value.ExpectedInventoryRevision >= 0 && value.ExpectedStorageRevision >= 0 &&
            value.Text is not null && Encoding.UTF8.GetByteCount(value.Text) <= 256 &&
            value.Quantity is >= 0 and <= 32767 && value.MesosAmount is >= 0 and <= int.MaxValue &&
            value.Number is >= 0 and <= int.MaxValue && value.Choice >= 0, "invalid_npc_intent");
        bool item = value.ItemInstanceId != Guid.Empty;
        bool valid = value.Action switch
        {
            NpcAction.Choose or NpcAction.Style => !item && value.Quantity == 0 && value.Number == 0 && value.MesosAmount == 0 && value.Text.Length == 0,
            NpcAction.Buy => !item && value.Quantity > 0 && value.Number == 0 && value.MesosAmount == 0 && value.Text.Length == 0,
            NpcAction.Sell or NpcAction.StoreItem or NpcAction.WithdrawItem => item && value.Quantity > 0 && value.Choice == 0 && value.Number == 0 && value.MesosAmount == 0 && value.Text.Length == 0,
            NpcAction.Recharge => item && value.Quantity == 0 && value.Choice == 0 && value.Number == 0 && value.MesosAmount == 0 && value.Text.Length == 0,
            NpcAction.StoreMesos or NpcAction.WithdrawMesos => !item && value.MesosAmount > 0 && value.Choice == 0 && value.Quantity == 0 && value.Number == 0 && value.Text.Length == 0,
            NpcAction.Number => !item && value.Choice == 0 && value.Quantity == 0 && value.MesosAmount == 0 && value.Text.Length == 0,
            NpcAction.Text => !item && value.Choice == 0 && value.Quantity == 0 && value.Number == 0 && value.MesosAmount == 0,
            >= NpcAction.Next and <= NpcAction.Cancel => !item && value.Choice == 0 && value.Quantity == 0 && value.Number == 0 && value.MesosAmount == 0 && value.Text.Length == 0,
            _ => false
        };
        Require(valid, "invalid_npc_payload");
    }

    public NpcOpenResult Open(int npcId, Guid conversationId, NpcCharacterState character, NpcStorageSnapshot? storage, long now,
        Func<Guid>? newId = null, Func<int,int>? random = null)
    {
        var d = Definition(npcId);
        Require(d.Kind != "unported" && conversationId != Guid.Empty, "npc_script_unported");
        ValidateCharacter(character);
        Require(!d.NeedsStorage || storage is not null, "storage_missing");
        var openingNode = IsDialogue(d) ? DialogueOpeningNode(d, character) : d.Kind == "guild" ? OpenGuild(npcId, character)
            : d.Kind is "repair-missing" or "repair-shop" or "repair-noop" ? OpenRepair(d) : d.NeedsPet ? OpenPet(npcId,character,now)
            : d.Kind is "training" or "training-partial" or "training-timed" ? OpenTraining(npcId,character,now) : "menu";
        var conversation = new NpcConversation(conversationId, npcId, d.SourceSha256, Version, contentHash,
            openingNode, 1, IsDialogue(d) && openingNode == ""
                ? NpcConversationStatus.Closed : NpcConversationStatus.Active, [], checked(now + 120000));
        if(IsDialogue(d) && openingNode != "" && DialogueNode(d,openingNode).Kind is not ("message" or "confirm" or "selection"))
        {
            Require(newId is not null && random is not null, "npc_open_effect_requires_receipt");
            var expired=items.PlanExpire(character.Inventory,character.BaseStats,character.Vitals,now);
            var current=character with{Inventory=expired.Snapshot};
            var advanced=FollowDialogue(d,conversation,openingNode,current,now,newId!,random!);
            current=advanced.Character;
            if(current.Inventory!=character.Inventory || current.Mesos!=character.Mesos)
                current=current with{Inventory=current.Inventory with{Revision=checked(character.Inventory.Revision+1)}};
            current=current with{Vitals=abilities is null?items.ClampVitals(current.BaseStats,current.Vitals,current.Inventory)
                :abilities.ClampVitals(AbilityState(current))};
            ValidateCharacter(current,requireAlive:false);
            return new(advanced.Conversation,Render(advanced.Conversation,current,storage,now),current,advanced.Warp);
        }
        return new(conversation, Render(conversation, character, storage, now));
    }

    public NpcEffectPlan Advance(NpcConversation conversation, NpcIntent intent, NpcCharacterState character,
        NpcStorageSnapshot? storage, Func<int, int> nextInt, long now)
    {
        ValidateIntent(intent); ValidateCharacter(character);
        Require(conversation.ConversationId == intent.ConversationId && conversation.StepId == intent.ExpectedStepId, "npc_step_conflict");
        Require(conversation.State == NpcConversationStatus.Active && conversation.ExpiresAt > now, "npc_conversation_closed");
        var d = Definition(conversation.NpcId);
        Require(conversation.ScriptSha == d.SourceSha256 && conversation.ScriptVersion == Version && conversation.ContentHash == contentHash, "npc_content_changed");
        Require(character.Inventory.Revision == intent.ExpectedInventoryRevision, "inventory_revision_conflict");
        var view = Render(conversation, character, storage, now);
        Require(view.AllowedActions.Contains(intent.Action), "npc_action_forbidden");
        var next = conversation with { StepId = checked(conversation.StepId + 1) };
        if (intent.Action == NpcAction.Cancel) return new(next with { State = NpcConversationStatus.Closed, History = [] }, character, storage, null, [], "Cancelled", true);
        if (intent.Action == NpcAction.Back)
        {
            Require(conversation.History.Length > 0, "npc_back_forbidden");
            return new(next with { NodeKey = conversation.History[^1].NodeKey, History = conversation.History[..^1] }, character, storage, null, [], "Applied", true);
        }
        next = next with { History = [..conversation.History, new(conversation.NodeKey, intent.Action, intent.Choice, intent.Number, intent.Text)] };
        Require(next.History.Length <= 64, "npc_history_limit");
        int ordinal = 0;
        Guid NewId() => new(SHA256.HashData(Encoding.UTF8.GetBytes($"{intent.OperationId:N}:{ordinal++}"))[..16]);
        var abilityExpired = abilities?.Expire(AbilityState(character), now).Character;
        var expired = items.PlanExpire(character.Inventory, character.BaseStats, abilities is null ? character.Vitals : new(0, 0), now);
        var state = character with { Inventory = expired.Snapshot,
            Vitals = abilities is null ? expired.Vitals ?? character.Vitals : abilityExpired!.Vitals,
            Abilities = abilityExpired?.Abilities ?? character.Abilities };
        if (abilities is not null)
        {
            state = state with { Vitals = abilities.ClampVitals(AbilityState(state)) };
        }
        NpcWarp? warp = null; NpcQuestChange[] changes = []; NpcGuildMutation? guildMutation = null; NpcPetMutation? petMutation=null;NpcTimedWarpPlan? timedWarp=null;
        bool effect = false;
        switch (d.Kind)
        {
            case "guild":
                (next, guildMutation) = AdvanceGuild(next, intent, state); effect = guildMutation is not null; break;
            case "pet-training":
                (next,state,petMutation)=AdvancePet(next,intent,state,nextInt,now);effect=petMutation is not null;break;
            case "repair-missing":
            case "repair-shop":
            case "repair-noop":
                (next, state, effect) = AdvanceRepair(d, next, intent, state, NewId, nextInt, now); break;
            case "training":
            case "training-partial":
            case "training-timed":
                (next,state,warp,effect,timedWarp)=AdvanceTraining(next,intent,state,NewId,nextInt,now);break;
            case "dialogue":
            case "dialogue-appearance":
            case "dialogue-exchange":
            case "dialogue-stateful":
                (next, state, warp, effect) = AdvanceDialogue(d, next, intent, state, now, NewId, nextInt); break;
            case "taxi-custom":
                (next, state, warp, effect) = AdvanceCustomTaxi(d, next, intent, state); break;
            case "event":
            case "event-reward":
                // 자산/파티/단계 처리는 instance owner의 EventUse 계약으로 수행한다.
                // 범용 NPC 대화가 별도 경로에서 보상을 다시 지급하지 않는다.
                next=next with{State=NpcConversationStatus.Closed};break;
            case "shop":
                state = Shop(d, intent, state, NewId, nextInt, now); effect = true; break;
            case "storage":
                Require(storage is not null && storage.Revision == intent.ExpectedStorageRevision, "storage_revision_conflict");
                (state, storage) = Storage(intent, state, storage!, NewId, now); effect = true; break;
            case "roger":
                (next, state, changes, effect) = Roger(next, intent, state, NewId, nextInt, now); break;
            case "craft" when next.NodeKey == "collection" || next.NodeKey == "menu" && intent.Choice == CollectionChoice:
                (next, state, changes, effect) = AdvanceCollection(next, intent, state, NewId, nextInt, now); break;
            case "craft":
                (next, state, effect) = Craft(next, intent, state, NewId, nextInt, now); break;
            case "job-advancement":
                (next, state, effect) = jobs.Advance(next, intent, state, NewId, nextInt, now); break;
            case "stylist-vip":
            case "stylist-random":
                (next, state, effect) = Style(next, intent, state, nextInt, now); break;
            case "taxi":
            case "taxi-vip":
                (next, state, warp, effect) = Taxi(next, intent, state); break;
            default: throw new NpcException("npc_script_unported");
        }
        if (effect) next = next with { History = [] };
        // 여러 내부 item 계획도 하나의 durable 자산 operation revision으로 수렴한다.
        if (state.Inventory != character.Inventory || state.Mesos != character.Mesos)
            state = state with { Inventory = state.Inventory with { Revision = checked(character.Inventory.Revision + 1) } };
        state = state with { Vitals = abilities is null ? items.ClampVitals(state.BaseStats, state.Vitals, state.Inventory)
            : abilities.ClampVitals(AbilityState(state)) };
        ValidateCharacter(state, requireAlive: false);
        return new(next, state, storage, warp, changes, "Applied", true, guildMutation,petMutation,timedWarp);
    }

    private NpcCharacterState Shop(NpcDefinition definition, NpcIntent intent, NpcCharacterState state,
        Func<Guid> newId, Func<int,int> nextInt, long now)
    {
        if (intent.Action == NpcAction.Buy)
        {
            Require(intent.Choice < definition.Shop.Length, "npc_choice_invalid");
            var row = definition.Shop[intent.Choice];
            bool rechargeable = row.ItemId / 10000 is 207 or 233;
            Require((row.ItemId / 1000000 != 1 && !rechargeable) || intent.Quantity == 1, "npc_purchase_quantity_invalid");
            Require(!rechargeable || row.Price > 0, "npc_rechargeable_not_for_sale");
            long cost = checked(row.Price * intent.Quantity);
            Require(state.Mesos >= cost, "insufficient_mesos");
            var plan = items.PlanGrant(state.Inventory, row.ItemId, intent.Quantity, newId, nextInt, now);
            return state with { Inventory = plan.Snapshot, Mesos = state.Mesos - cost };
        }
        var item = Find(state.Inventory, intent.ItemInstanceId, now);
        var entry = definition.Shop.FirstOrDefault(v => v.ItemId == item.ItemId);
        if (intent.Action == NpcAction.Sell)
        {
            // CL33: 판매가는 상점 목록과 무관한 아이템 판매가(자체 산식)다. 표창·탄환은 묶음 전체를 묶음당 값으로 판다.
            long? price = items.Definition(item.ItemId).SellPrice;
            Require(price is not null, "npc_sell_price_missing");
            bool stack = item.ItemId / 10000 is 207 or 233;
            Require(!stack || intent.Quantity == item.Quantity, "npc_sell_quantity_invalid");
            var plan = items.PlanDrop(state.Inventory, item.InstanceId, intent.Quantity, newId, now);
            return state with { Inventory = plan.Snapshot, Mesos = Mesos(checked(state.Mesos + price!.Value * (stack ? 1 : intent.Quantity))) };
        }
        Require(intent.Action == NpcAction.Recharge && entry?.UnitPrice is not null, "npc_recharge_price_missing");
        Require(item.ItemId / 10000 is 207 or 233 && item.Slot > 0, "npc_item_not_rechargeable");
        int max = items.Definition(item.ItemId).StackMax;
        long fee = checked((long)Math.Ceiling(entry!.UnitPrice!.Value * (max - item.Quantity)));
        Require(state.Mesos >= fee, "insufficient_mesos");
        var snapshot = state.Inventory with { Items = state.Inventory.Items.Select(v => v.InstanceId == item.InstanceId ? v with { Quantity = max } : v).ToArray() };
        return state with { Inventory = snapshot, Mesos = state.Mesos - fee };
    }

    private (NpcCharacterState, NpcStorageSnapshot) Storage(NpcIntent intent, NpcCharacterState state,
        NpcStorageSnapshot storage, Func<Guid> newId, long now)
    {
        Require(storage.Capacity is >= 20 and <= 255 && storage.Items.Length <= storage.Capacity &&
            storage.Items.Select(v => v.InstanceId).Distinct().Count() == storage.Items.Length &&
            storage.Items.Select(v => v.Slot).Distinct().Count() == storage.Items.Length &&
            storage.Items.All(v => v.Slot > 0 && v.Slot <= storage.Capacity), "invalid_storage_snapshot");
        storage = storage with { Items = storage.Items.Where(v => v.ExpiresAt == 0 || v.ExpiresAt > now).ToArray() };
        if (intent.Action == NpcAction.StoreMesos)
        {
            Require(state.Mesos >= intent.MesosAmount, "insufficient_mesos");
            state = state with { Mesos = state.Mesos - intent.MesosAmount };
            storage = storage with { Mesos = Mesos(checked(storage.Mesos + intent.MesosAmount)) };
        }
        else if (intent.Action == NpcAction.WithdrawMesos)
        {
            Require(storage.Mesos >= intent.MesosAmount, "insufficient_storage_mesos");
            state = state with { Mesos = Mesos(checked(state.Mesos + intent.MesosAmount)) };
            storage = storage with { Mesos = storage.Mesos - intent.MesosAmount };
        }
        else if (intent.Action == NpcAction.StoreItem)
        {
            var item = Find(state.Inventory, intent.ItemInstanceId, now);
            Require(item.Slot > 0 && storage.Items.Length < storage.Capacity, "storage_full_or_item_equipped");
            var plan = items.PlanDrop(state.Inventory, item.InstanceId, intent.Quantity, newId, now);
            int slot = Enumerable.Range(1, storage.Capacity).First(v => storage.Items.All(i => i.Slot != v));
            storage = storage with { Items = [..storage.Items, plan.DroppedItem! with { Slot = slot }] };
            state = state with { Inventory = plan.Snapshot };
        }
        else
        {
            Require(intent.Action == NpcAction.WithdrawItem, "npc_action_forbidden");
            var item = storage.Items.FirstOrDefault(v => v.InstanceId == intent.ItemInstanceId);
            Require(item is not null && intent.Quantity <= item.Quantity, "storage_item_missing");
            var grant = item! with { Quantity = intent.Quantity, InstanceId = intent.Quantity == item.Quantity ? item.InstanceId : newId() };
            var plan = items.PlanGrant(state.Inventory, grant, newId, now);
            storage = storage with { Items = intent.Quantity == item.Quantity ? storage.Items.Where(v => v.InstanceId != item.InstanceId).ToArray()
                : storage.Items.Select(v => v.InstanceId == item.InstanceId ? v with { Quantity = v.Quantity - intent.Quantity } : v).ToArray() };
            state = state with { Inventory = plan.Snapshot };
        }
        return (state, storage with { Revision = checked(storage.Revision + 1) });
    }

    private (NpcConversation, NpcCharacterState, NpcQuestChange[], bool) Roger(NpcConversation next, NpcIntent intent,
        NpcCharacterState state, Func<Guid> newId, Func<int,int> random, long now)
    {
        var quest = state.Quests.Quests.FirstOrDefault(v => v.QuestId == 2);
        if (intent.Action == NpcAction.QuestForfeit)
        {
            Require(quest?.Status == 1, "quest_not_active");
            var reset = quest! with { Status = 0, Record = "", Generation = checked(quest.Generation + 1), Kills = [] };
            return (next with { NodeKey = "menu" }, SetQuest(state, reset), [new(2, reset)], true);
        }
        if (next.NodeKey == "menu")
        {
            Require(intent.Action == NpcAction.Choose && intent.Choice == 0, "npc_choice_invalid");
            string node = quest?.Status == 2 ? "completed" : quest?.Status == 1 ? Count(state.Inventory, 2010000) == 0 ? "reward-intro" : "eat-apple" : "intro";
            return (next with { NodeKey = node }, state, [], false);
        }
        if (intent.Action == NpcAction.No) return (next with { State = NpcConversationStatus.Closed }, state, [], false);
        if (next.NodeKey == "intro") return (next with { NodeKey = "kindness" }, state, [], false);
        if (next.NodeKey == "kindness") return (next with { NodeKey = "confirm" }, state, [], false);
        if (next.NodeKey == "confirm")
        {
            Require(intent.Action is NpcAction.Yes or NpcAction.QuestStart && quest?.Status != 1 && quest?.Status != 2, "quest_start_invalid");
            var plan = items.PlanGrant(state.Inventory, 2010000, 1, newId, random, now);
            var started = new NpcQuestState(2, 1, "1", checked((quest?.Generation ?? 0) + 1), 0, []);
            state = SetQuest(state with { Inventory = plan.Snapshot, Vitals = state.Vitals with { Hp = Math.Max(0, state.Vitals.Hp - 25) } }, started);
            return (next with { NodeKey = "eat-apple" }, state, [new(2, started)], true);
        }
        if (next.NodeKey == "reward-intro") return (next with { NodeKey = "reward-confirm" }, state, [], false);
        if (next.NodeKey == "reward-confirm")
        {
            Require(quest?.Status == 1 && Count(state.Inventory, 2010000) == 0, "quest_not_ready");
            var plan = items.PlanGrant(state.Inventory, 2010000, 3, newId, random, now);
            var completed = quest! with { Status = 2, Record = "end", CompletedAt = now };
            state = state with { Inventory = plan.Snapshot };
            if (abilities is not null)
            {
                var growth = abilities.AddExperience(AbilityState(state), combat, 10, () => random(3) + 1).Character;
                state = state with { BaseStats = growth.BaseStats, Vitals = growth.Vitals, Abilities = growth.Abilities };
            }
            else
            {
                var growth = items.AddExperience(state.BaseStats, state.Vitals, plan.Snapshot, combat, 10, () => random(3) + 1);
                state = state with { BaseStats = growth.BaseStats, Vitals = growth.Vitals };
            }
            state = SetQuest(state, completed);
            return (next with { NodeKey = "completed" }, state, [new(2, completed)], true);
        }
        return (next with { State = NpcConversationStatus.Closed }, state, [], false);
    }

    private (NpcConversation, NpcCharacterState, bool) Style(NpcConversation next, NpcIntent intent,
        NpcCharacterState state, Func<int,int> random, long now)
    {
        bool vip = Definition(next.NpcId).Kind == "stylist-vip";
        if (next.NodeKey == "menu")
        {
            Require(intent.Action == NpcAction.Choose && intent.Choice is 0 or 1, "npc_choice_invalid");
            next = next with { NodeKey = intent.Choice == 0 ? "hair" : "dye" };
            if (vip) return (next, state, false);
        }
        var choices = StyleChoices(next, state);
        int index = vip ? intent.Choice : random(choices.Length);
        Require(index >= 0 && index < choices.Length, "npc_choice_invalid");
        int coupon = next.NodeKey == "hair" ? vip ? 5150001 : 5150000 : vip ? 5151001 : 5151000;
        var inventory = RemoveById(state.Inventory, coupon, 1, now);
        state = state with { Inventory = inventory, Appearance = state.Appearance with { Hair = choices[index], Revision = checked(state.Appearance.Revision + 1) } };
        return (next with { NodeKey = "styled", State = NpcConversationStatus.Closed }, state, true);
    }
    private NpcCraftRecipe[] Recipes => pack.GetProperty("crafts").Deserialize<NpcCraftRecipe[]>(ContentCatalog.JsonOptions)!;
    private (NpcConversation, NpcCharacterState, bool) Craft(NpcConversation next, NpcIntent intent,
        NpcCharacterState state, Func<Guid> newId, Func<int,int> random, long now)
    {
        if (next.NodeKey == "menu")
        {
            Require(intent.Choice <= 2,"npc_choice_invalid");
            return (next with {NodeKey="recipes"},state,false);
        }
        int group = next.History.Last(v=>v.NodeKey=="menu").Choice;
        if (next.NodeKey == "recipes")
        {
            Require(Recipes.Any(v=>v.Group==group && v.Index==intent.Choice),"npc_choice_invalid");
            return (next with {NodeKey=group==2?"quantity":"craft-confirm"},state,false);
        }
        var selected = Recipes.Single(v=>v.Group==group && v.Index==next.History.Last(h=>h.NodeKey=="recipes").Choice);
        if (next.NodeKey == "quantity")
        {
            Require(intent.Number>=selected.MinimumQuantity && intent.Number<=selected.MaximumQuantity,"npc_number_invalid");
            return (next with {NodeKey="craft-confirm"},state,false);
        }
        if (intent.Action==NpcAction.No) return (next with {State=NpcConversationStatus.Closed},state,false);
        int quantity=group==2?checked((int)next.History.Last(v=>v.NodeKey=="quantity").Number):1;
        long cost=checked(selected.Price*quantity);
        Require(state.Mesos>=cost,"insufficient_mesos");
        var snapshot=state.Inventory;
        foreach(var material in selected.Materials)
        {
            int count=checked(material.Quantity*quantity);
            Require(Count(snapshot,material.ItemId)>=count,"npc_material_missing");
            snapshot=RemoveById(snapshot,material.ItemId,count,now);
        }
        snapshot=items.PlanGrant(snapshot,selected.ItemId,checked(selected.OutputQuantity*quantity),newId,random,now).Snapshot;
        return (next with {State=NpcConversationStatus.Closed},state with {Inventory=snapshot,Mesos=state.Mesos-cost},true);
    }
    private int[] StyleChoices(NpcConversation conversation, NpcCharacterState state)
    {
        if (conversation.NodeKey == "dye") return Enumerable.Range(0,8).Select(v => state.Appearance.Hair / 10 * 10 + v).ToArray();
        string key = Definition(conversation.NpcId).Kind == "stylist-vip" ? "vip" : "random";
        key += state.Appearance.Gender == 0 ? "Male" : "Female";
        return pack.GetProperty("stylist").GetProperty(key).EnumerateArray().Select(v => v.GetInt32() + state.Appearance.Hair % 10).ToArray();
    }

    private (NpcConversation, NpcCharacterState, NpcWarp?, bool) Taxi(NpcConversation next, NpcIntent intent, NpcCharacterState state)
    {
        bool vip = Definition(next.NpcId).Kind == "taxi-vip";
        if (next.NodeKey == "menu") return (next with { NodeKey = vip ? "taxi-confirm" : "destinations" }, state, null, false);
        var taxi = pack.GetProperty("taxi");
        int[] maps = vip ? [taxi.GetProperty("vipDestination").GetInt32()] : taxi.GetProperty("destinations").EnumerateArray().Select(v => v.GetInt32()).ToArray();
        if (next.NodeKey == "destinations")
        {
            Require(intent.Choice < maps.Length, "npc_choice_invalid");
            return (next with { NodeKey = "taxi-confirm" }, state, null, false);
        }
        if (intent.Action == NpcAction.No) return (next with { State = NpcConversationStatus.Closed }, state, null, false);
        int choice = vip ? 0 : next.History.Last(v => v.NodeKey == "destinations").Choice;
        long cost = vip ? state.BaseStats.Job == 0 ? 1000 : 10000 : taxi.GetProperty("prices")[choice].GetInt32();
        if (!vip && state.BaseStats.Job == 0) cost /= 10;
        Require(state.Mesos >= cost, "insufficient_mesos");
        return (next with { State = NpcConversationStatus.Closed }, state with { Mesos = state.Mesos - cost }, new(maps[choice], 0, 300), true);
    }

    public NpcView Render(NpcConversation conversation, NpcCharacterState character, NpcStorageSnapshot? storage, long now)
    {
        var d = Definition(conversation.NpcId);
        string text = "대화를 종료했다."; NpcAction[] actions = []; NpcChoice[] choices = [];
        if (conversation.State == NpcConversationStatus.Active && conversation.ExpiresAt > now)
        {
            switch (d.Kind)
            {
                case "guild":
                    (text, actions, choices) = RenderGuild(conversation); break;
                case "pet-training":
                    (text,actions,choices)=RenderPet(conversation);break;
                case "repair-missing":
                case "repair-shop":
                case "repair-noop":
                    (text, actions, choices) = RenderRepair(d, conversation); break;
                case "training":
                case "training-partial":
            case "training-timed":
                    (text,actions,choices)=RenderTraining(conversation,character,now);break;
                case "dialogue":
                case "dialogue-appearance":
                case "dialogue-exchange":
                case "dialogue-stateful":
                    (text, actions, choices) = RenderDialogue(d, conversation); break;
                case "taxi-custom":
                    (text, actions, choices) = RenderCustomTaxi(d, conversation, character); break;
                case "event":
                case "event-reward":text="이벤트 창에서 입장·단계·보상·퇴장을 선택한다. 파티와 선택 채널을 유지한다.";actions=[NpcAction.Next];break;
                case "shop": text = "구매할 아이템과 수량을 선택한다. 판매·충전 가격이 확인되지 않은 아이템은 처리할 수 없다.";
                    actions = [NpcAction.Buy, NpcAction.Sell, NpcAction.Recharge]; break;
                case "storage": text = "같은 계정의 캐릭터가 공유하는 창고다. 아이템 능력치와 만료를 보존한다.";
                    actions = [NpcAction.StoreItem, NpcAction.WithdrawItem, NpcAction.StoreMesos, NpcAction.WithdrawMesos]; break;
                case "craft":
                    if (conversation.NodeKey == "collection")
                    {
                        (text, actions) = RenderCollection(character);
                        break;
                    }
                    text="제작할 종류와 아이템을 선택한다.";
                    if (conversation.NodeKey=="menu")
                    {
                        actions=[NpcAction.Choose];
                        choices=[new(0,"장갑 제작"),new(1,"장갑 업그레이드"),new(2,"재료 제작")];
                        if (CanOfferCollection(d.NpcId, character))
                            choices = [..choices, new(CollectionChoice, $"[퀘스트] {collection!.Name}")];
                    }
                    else if (conversation.NodeKey=="recipes") { actions=[NpcAction.Choose]; int group=conversation.History.Last(v=>v.NodeKey=="menu").Choice; choices=Recipes.Where(v=>v.Group==group).Select(v=>new NpcChoice(v.Index,$"제작 아이템 {v.ItemId}",v.ItemId)).ToArray(); }
                    else
                    {
                        int group=conversation.History.Last(v=>v.NodeKey=="menu").Choice;
                        var recipe=Recipes.Single(v=>v.Group==group && v.Index==conversation.History.Last(v=>v.NodeKey=="recipes").Choice);
                        int quantity=group==2 && conversation.NodeKey!="quantity"?checked((int)conversation.History.Last(v=>v.NodeKey=="quantity").Number):1;
                        string materials=string.Join(", ",recipe.Materials.Select(v=>$"#t{v.ItemId}# {checked(v.Quantity*quantity)}개"));
                        text=$"#t{recipe.ItemId}# {checked(recipe.OutputQuantity*quantity)}개를 제작한다.\n재료: {materials}\n비용: {checked(recipe.Price*quantity)}메소다.";
                        if(conversation.NodeKey=="quantity") {text+=$"\n제작 횟수를 {recipe.MinimumQuantity}~{recipe.MaximumQuantity} 사이로 입력한다.";actions=[NpcAction.Number];}
                        else actions=[NpcAction.Yes,NpcAction.No];
                    }
                    break;
                case "stylist-vip": case "stylist-random":
                    text = "외형 변경에는 원본 script에 지정된 쿠폰이 필요하다.";
                    if (conversation.NodeKey == "menu") { actions = [NpcAction.Choose]; choices = d.Kind=="stylist-random"?[new(0,"일반 쿠폰 · 무작위 머리 모양"),new(1,"일반 쿠폰 · 무작위 머리 색상")]:[new(0,"고급 쿠폰 · 머리 모양 선택"),new(1,"고급 쿠폰 · 머리 색상 선택")]; }
                    else { actions = [NpcAction.Style]; choices = StyleChoices(conversation, character).Select((v,i) => new NpcChoice(i,$"임시 외형 {v}",v)).ToArray(); }
                    break;
                case "taxi": case "taxi-vip":
                    text = "목적지를 선택하고 요금을 내면 이동한다. 초보자는 일반 택시 요금의 10퍼센트를 낸다.";
                    if (conversation.NodeKey == "menu") actions = [NpcAction.Next];
                    else if (conversation.NodeKey == "destinations")
                    {
                        actions = [NpcAction.Choose];
                        choices = pack.GetProperty("taxi").GetProperty("destinations").EnumerateArray().Select((v,i) =>
                        {
                            int cost=pack.GetProperty("taxi").GetProperty("prices")[i].GetInt32();
                            if(character.BaseStats.Job==0)cost/=10;
                            return new NpcChoice(i,$"맵 {v.GetInt32()} · {cost}메소",v.GetInt32());
                        }).ToArray();
                    }
                    else
                    {
                        var taxi=pack.GetProperty("taxi");bool vip=d.Kind=="taxi-vip";
                        int selected=vip?0:conversation.History.Last(v=>v.NodeKey=="destinations").Choice;
                        int destination=vip?taxi.GetProperty("vipDestination").GetInt32():taxi.GetProperty("destinations")[selected].GetInt32();
                        int cost=vip?character.BaseStats.Job==0?1000:10000:taxi.GetProperty("prices")[selected].GetInt32();
                        if(!vip && character.BaseStats.Job==0)cost/=10;
                        text=$"#m{destination}#까지 요금 {cost}메소를 내고 이동하겠는가?";
                        actions = [NpcAction.Yes, NpcAction.No];
                    }
                    break;
                case "job-advancement":
                    (text, actions, choices) = jobs.Render(conversation, character); break;
                case "roger":
                    (text, actions) = conversation.NodeKey switch
                    {
                        "menu" => ("#b길잡이의 사과#k 퀘스트를 선택한다.", new[] { NpcAction.Choose }),
                        "intro" => ("초보 길잡이가 회복 아이템 사용법을 알려준다.", new[] { NpcAction.Next }),
                        "kindness" => ("사과를 받으면 HP가 25 감소한다.", new[] { NpcAction.Next }),
                        "confirm" => ("퀘스트를 시작하겠는가?", new[] { NpcAction.Yes, NpcAction.No, NpcAction.QuestStart }),
                        "eat-apple" => ("가방의 사과를 먹고 다시 대화한다.", new[] { NpcAction.Next, NpcAction.QuestForfeit }),
                        "reward-intro" => ("사과를 먹었다. 보상 내용을 확인한다.", new[] { NpcAction.Next }),
                        "reward-confirm" => ("#e보상#n: #i2010000# 사과 3개와 EXP 10을 받는다.", new[] { NpcAction.Next, NpcAction.QuestComplete }),
                        _ => ("길잡이의 사과 퀘스트를 완료했다.", new[] { NpcAction.Next })
                    };
                    if (conversation.NodeKey == "menu") choices = [new(0,"길잡이의 사과",2)];
                    break;
            }
            actions = [..actions, NpcAction.Cancel];
            if (conversation.History.Length > 0 && d.Kind is not ("taxi-custom" or "guild" or "repair-missing" or "repair-shop" or "repair-noop" or "pet-training" or "training" or "training-partial" or "training-timed") && (!IsDialogue(d) || DialogueNode(d, conversation.NodeKey).CanBack))
                actions = [..actions, NpcAction.Back];
        }
        return new($"NPC {d.NpcId}", ParseMarkup(text), actions, choices, d.Kind=="craft"?1:0, d.Kind=="craft"?100:int.MaxValue, 256,
            d.Shop, d.NeedsStorage ? storage : null, character.Quests, actions.Contains(NpcAction.Back));
    }

    public static NpcMarkupNode[] ParseMarkup(string text)
    {
        Require(text is not null && Encoding.UTF8.GetByteCount(text) <= 16384, "npc_markup_limit");
        var nodes = new List<NpcMarkupNode>(); var literal = new StringBuilder();
        void Flush()
        {
            if (literal.Length == 0) return;
            var part = new StringBuilder(); int bytes = 0;
            foreach (var rune in literal.ToString().EnumerateRunes())
            {
                // Both wire string encodings fit the per-string byte bound.
                // Splitting at rune boundaries preserves surrogate pairs.
                if (bytes + rune.Utf8SequenceLength > 4096 || part.Length + rune.Utf16SequenceLength > 2048)
                { nodes.Add(new("text", part.ToString())); part.Clear(); bytes = 0; }
                part.Append(rune.ToString()); bytes += rune.Utf8SequenceLength;
            }
            if (part.Length > 0) nodes.Add(new("text", part.ToString()));
            literal.Clear();
        }
        for (int i = 0; i < text.Length; i++)
        {
            if (text[i] != '#' || i + 1 >= text.Length) { literal.Append(text[i]); continue; }
            char code = text[i + 1];
            if ("brgkewn".Contains(code)) { Flush(); nodes.Add(new(code is 'e' or 'n' ? "weight" : "color", code.ToString())); i++; continue; }
            if (code == 'l') { Flush(); nodes.Add(new("choice-end")); i++; continue; }
            if ("itmpL".Contains(code))
            {
                int end = text.IndexOf('#', i + 2);
                if (end > i + 2 && int.TryParse(text.AsSpan(i + 2, end - i - 2), out int value) && value >= 0)
                {
                    Flush(); nodes.Add(new(code switch { 'i' => "item-icon", 't' => "item-name", 'm' => "map-name", 'p' => "npc-name", _ => "choice-start" }, "", value));
                    i = end; continue;
                }
            }
            literal.Append('#');
        }
        Flush(); Require(nodes.Count <= 128, "npc_markup_nodes_limit"); return nodes.ToArray();
    }
    private InventorySnapshot RemoveById(InventorySnapshot snapshot, int itemId, int count, long now)
    {
        Require(Count(snapshot,itemId) >= count, "npc_coupon_missing");
        var result = snapshot.Items.ToList();
        foreach (var item in result.Where(v => v.ItemId == itemId && v.Slot > 0).OrderBy(v => v.Slot).ToArray())
        {
            Require(item.ExpiresAt == 0 || item.ExpiresAt > now, "item_expired");
            int take = Math.Min(count,item.Quantity); count -= take;
            if (take == item.Quantity) result.Remove(item); else result[result.IndexOf(item)] = item with { Quantity = item.Quantity - take };
            if (count == 0) break;
        }
        return snapshot with { Items = result.ToArray() };
    }
    private static NpcCharacterState SetQuest(NpcCharacterState state, NpcQuestState quest) => state with
    {
        Quests = new(checked(state.Quests.Revision + 1), [..state.Quests.Quests.Where(v => v.QuestId != quest.QuestId), quest])
    };
    private void ValidateCharacter(NpcCharacterState state, bool requireAlive = true)
    {
        items.Validate(state.Inventory);
        if (abilities is null) _ = items.EffectiveStats(state.BaseStats,state.Vitals,state.Inventory);
        else _ = abilities.EffectiveStats(AbilityState(state));
        Mesos(state.Mesos); Require(!requireAlive || state.Vitals.Hp > 0, "character_dead");
        Require(state.Social is null || state.Social.BuddyCapacity is >= 20 and <= 255 && state.Social.Revision >= 0,
            "invalid_npc_social_context");
    }
    private static AbilityCharacterState AbilityState(NpcCharacterState state) => new(state.BaseStats, state.Vitals,
        state.Inventory, state.Mesos, state.Abilities ?? AbilitySnapshot.Empty);
    private static int Count(InventorySnapshot snapshot,int id) => snapshot.Items.Where(v => v.ItemId == id && v.Slot > 0).Sum(v => v.Quantity);
    private static InventoryItem Find(InventorySnapshot snapshot, Guid id, long now)
    {
        var item = snapshot.Items.FirstOrDefault(v => v.InstanceId == id);
        Require(item is not null && (item.ExpiresAt == 0 || item.ExpiresAt > now), "inventory_item_missing"); return item!;
    }
    private static long Mesos(long value) { Require(value is >= 0 and <= int.MaxValue, "mesos_overflow"); return value; }
    private static void Require([DoesNotReturnIf(false)] bool value, string code) { if (!value) throw new NpcException(code); }
}
