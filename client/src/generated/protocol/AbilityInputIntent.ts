import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { AbilityTargetView } from "./AbilityTargetView.js";

export class AbilityInputIntent {
    operationId: string;
    action: number;
    stat: number;
    skillId: number;
    amount: number;
    castSequence: bigint;
    direction: number;
    targets: (AbilityTargetView | null)[] | null;
    buffInstanceId: string;
    expectedStatsRevision: bigint;
    expectedInventoryRevision: bigint;
    expectedSkillRevision: bigint;
    expectedEffectRevision: bigint;

    constructor() {
        this.operationId = "00000000-0000-0000-0000-000000000000";
        this.action = 0;
        this.stat = 0;
        this.skillId = 0;
        this.amount = 0;
        this.castSequence = 0n;
        this.direction = 0;
        this.targets = null;
        this.buffInstanceId = "00000000-0000-0000-0000-000000000000";
        this.expectedStatsRevision = 0n;
        this.expectedInventoryRevision = 0n;
        this.expectedSkillRevision = 0n;
        this.expectedEffectRevision = 0n;

    }

    static serialize(value: AbilityInputIntent | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: AbilityInputIntent | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(13);
        writer.writeGuid(value.operationId);
        writer.writeInt32(value.action);
        writer.writeInt32(value.stat);
        writer.writeInt32(value.skillId);
        writer.writeInt32(value.amount);
        writer.writeInt64(value.castSequence);
        writer.writeInt32(value.direction);
        writer.writeArray(value.targets, (writer, x) => AbilityTargetView.serializeCore(writer, x));
        writer.writeGuid(value.buffInstanceId);
        writer.writeInt64(value.expectedStatsRevision);
        writer.writeInt64(value.expectedInventoryRevision);
        writer.writeInt64(value.expectedSkillRevision);
        writer.writeInt64(value.expectedEffectRevision);

    }

    static serializeArray(value: (AbilityInputIntent | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (AbilityInputIntent | null)[] | null): void {
        writer.writeArray(value, (writer, x) => AbilityInputIntent.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): AbilityInputIntent | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): AbilityInputIntent | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new AbilityInputIntent();
        if (count == 13) {
            value.operationId = reader.readGuid();
            value.action = reader.readInt32();
            value.stat = reader.readInt32();
            value.skillId = reader.readInt32();
            value.amount = reader.readInt32();
            value.castSequence = reader.readInt64();
            value.direction = reader.readInt32();
            value.targets = reader.readArray(reader => AbilityTargetView.deserializeCore(reader));
            value.buffInstanceId = reader.readGuid();
            value.expectedStatsRevision = reader.readInt64();
            value.expectedInventoryRevision = reader.readInt64();
            value.expectedSkillRevision = reader.readInt64();
            value.expectedEffectRevision = reader.readInt64();

        }
        else if (count > 13) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.operationId = reader.readGuid(); if (count == 1) return value;
            value.action = reader.readInt32(); if (count == 2) return value;
            value.stat = reader.readInt32(); if (count == 3) return value;
            value.skillId = reader.readInt32(); if (count == 4) return value;
            value.amount = reader.readInt32(); if (count == 5) return value;
            value.castSequence = reader.readInt64(); if (count == 6) return value;
            value.direction = reader.readInt32(); if (count == 7) return value;
            value.targets = reader.readArray(reader => AbilityTargetView.deserializeCore(reader)); if (count == 8) return value;
            value.buffInstanceId = reader.readGuid(); if (count == 9) return value;
            value.expectedStatsRevision = reader.readInt64(); if (count == 10) return value;
            value.expectedInventoryRevision = reader.readInt64(); if (count == 11) return value;
            value.expectedSkillRevision = reader.readInt64(); if (count == 12) return value;
            value.expectedEffectRevision = reader.readInt64(); if (count == 13) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (AbilityInputIntent | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (AbilityInputIntent | null)[] | null {
        return reader.readArray(reader => AbilityInputIntent.deserializeCore(reader));
    }
}
