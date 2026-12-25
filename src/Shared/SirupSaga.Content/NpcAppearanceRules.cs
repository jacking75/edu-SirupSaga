namespace SirupSaga.Content;

public sealed partial class NpcRules
{
    private static bool IsDialogue(NpcDefinition definition) => definition.Kind is "dialogue" or "dialogue-appearance" or "dialogue-exchange" or "dialogue-stateful";

    private static void ValidateDialogueStyle(NpcDialogueStyle style)
    {
        Require(style.Transform switch
        {
            "fixed" => true,
            "keep-hair-color" or "hair-color-base" => style.Field == "hair",
            "keep-face-variant" or "keep-face-color" or "lens-base" or "lens-base-male" => style.Field == "face",
            _ => false
        }, "invalid_npc_appearance_transform");
        Require(style.RandomValues is null || style.RandomValues.Length is >= 1 and <= 128 &&
            style.RandomValues.All(value => value is >= 0 and <= 99999 && (style.Field != "skin" || value <= 255)),
            "invalid_npc_appearance_random_values");
        var values = style.RandomValues ?? [style.Value];
        Require(style.Transform switch
        {
            "keep-hair-color" => values.All(value => value is >= 30000 and < 40000 && value % 10 == 0),
            "hair-color-base" => values.All(value => value is >= 0 and <= 9),
            "keep-face-variant" or "keep-face-color" => values.All(value => value is >= 20000 and < 22000),
            "lens-base" or "lens-base-male" => values.All(value => value is >= 100 and <= 700 && value % 100 == 0),
            _ => true
        }, "invalid_npc_appearance_transform_value");
    }

    private static int DialogueStyleValue(NpcDialogueStyle style, NpcAppearance current, Func<int, int> random)
    {
        int value = style.Value;
        if (style.RandomValues is { } values)
        {
            int index = random(values.Length);
            Require(index >= 0 && index < values.Length, "invalid_npc_appearance_random_index");
            value = values[index];
        }
        value = checked(style.Transform switch
        {
            "fixed" => value,
            "keep-hair-color" => value + current.Hair % 10,
            "hair-color-base" => current.Hair / 10 * 10 + value,
            "keep-face-variant" => value + current.Face % 1000,
            "keep-face-color" => value + current.Face / 100 % 10 * 100,
            "lens-base" => value + current.Face % 100 + (current.Gender < 1 ? 20000 : 21000),
            "lens-base-male" => value + current.Face % 100 + 20000,
            _ => throw new NpcException("invalid_npc_appearance_transform")
        });
        Require(value is >= 0 and <= 99999 && (style.Field != "skin" || value <= 255), "invalid_npc_appearance_result");
        return value;
    }
}
