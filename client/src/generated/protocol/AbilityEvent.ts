import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { AbilityTargetView } from "./AbilityTargetView.js";

export class AbilityEvent {
    worldId: number;
    channelId: number;
    mapId: number;
    instanceId: string;
    baselineId: bigint;
    ownerEpoch: bigint;
    sessionGeneration: bigint;
    serverTick: bigint;
    contentHash: string | null;
    operationId: string;
    castSequence: bigint;
    skillId: number;
    skillLevel: number;
    effect: number;
    direction: number;
    effectInstanceId: string;
    sourceSlot: number;
    sourceGeneration: number;
    targets: (AbilityTargetView | null)[] | null;

    constructor() {
        this.worldId = 0;
        this.channelId = 0;
        this.mapId = 0;
        this.instanceId = "00000000-0000-0000-0000-000000000000";
        this.baselineId = 0n;
        this.ownerEpoch = 0n;
        this.sessionGeneration = 0n;
        this.serverTick = 0n;
        this.contentHash = null;
        this.operationId = "00000000-0000-0000-0000-000000000000";
        this.castSequence = 0n;
        this.skillId = 0;
        this.skillLevel = 0;
        this.effect = 0;
        this.direction = 0;
        this.effectInstanceId = "00000000-0000-0000-0000-000000000000";
        this.sourceSlot = 0;
        this.sourceGeneration = 0;
        this.targets = null;

    }

    static serialize(value: AbilityEvent | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: AbilityEvent | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(19);
        writer.writeInt32(value.worldId);
        writer.writeInt32(value.channelId);
        writer.writeInt32(value.mapId);
        writer.writeGuid(value.instanceId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.ownerEpoch);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt64(value.serverTick);
        writer.writeString(value.contentHash);
        writer.writeGuid(value.operationId);
        writer.writeInt64(value.castSequence);
        writer.writeInt32(value.skillId);
        writer.writeInt32(value.skillLevel);
        writer.writeInt32(value.effect);
        writer.writeInt32(value.direction);
        writer.writeGuid(value.effectInstanceId);
        writer.writeInt32(value.sourceSlot);
        writer.writeInt32(value.sourceGeneration);
        writer.writeArray(value.targets, (writer, x) => AbilityTargetView.serializeCore(writer, x));

    }

    static serializeArray(value: (AbilityEvent | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (AbilityEvent | null)[] | null): void {
        writer.writeArray(value, (writer, x) => AbilityEvent.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): AbilityEvent | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): AbilityEvent | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new AbilityEvent();
        if (count == 19) {
            value.worldId = reader.readInt32();
            value.channelId = reader.readInt32();
            value.mapId = reader.readInt32();
            value.instanceId = reader.readGuid();
            value.baselineId = reader.readInt64();
            value.ownerEpoch = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.serverTick = reader.readInt64();
            value.contentHash = reader.readString();
            value.operationId = reader.readGuid();
            value.castSequence = reader.readInt64();
            value.skillId = reader.readInt32();
            value.skillLevel = reader.readInt32();
            value.effect = reader.readInt32();
            value.direction = reader.readInt32();
            value.effectInstanceId = reader.readGuid();
            value.sourceSlot = reader.readInt32();
            value.sourceGeneration = reader.readInt32();
            value.targets = reader.readArray(reader => AbilityTargetView.deserializeCore(reader));

        }
        else if (count > 19) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.worldId = reader.readInt32(); if (count == 1) return value;
            value.channelId = reader.readInt32(); if (count == 2) return value;
            value.mapId = reader.readInt32(); if (count == 3) return value;
            value.instanceId = reader.readGuid(); if (count == 4) return value;
            value.baselineId = reader.readInt64(); if (count == 5) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 6) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 7) return value;
            value.serverTick = reader.readInt64(); if (count == 8) return value;
            value.contentHash = reader.readString(); if (count == 9) return value;
            value.operationId = reader.readGuid(); if (count == 10) return value;
            value.castSequence = reader.readInt64(); if (count == 11) return value;
            value.skillId = reader.readInt32(); if (count == 12) return value;
            value.skillLevel = reader.readInt32(); if (count == 13) return value;
            value.effect = reader.readInt32(); if (count == 14) return value;
            value.direction = reader.readInt32(); if (count == 15) return value;
            value.effectInstanceId = reader.readGuid(); if (count == 16) return value;
            value.sourceSlot = reader.readInt32(); if (count == 17) return value;
            value.sourceGeneration = reader.readInt32(); if (count == 18) return value;
            value.targets = reader.readArray(reader => AbilityTargetView.deserializeCore(reader)); if (count == 19) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (AbilityEvent | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (AbilityEvent | null)[] | null {
        return reader.readArray(reader => AbilityEvent.deserializeCore(reader));
    }
}
