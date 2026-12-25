import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class AttackResult {
    attackId: string;
    kind: number;
    direction: number;
    accepted: boolean;
    code: string | null;
    worldId: number;
    channelId: number;
    mapId: number;
    instanceId: string;
    baselineId: bigint;
    ownerEpoch: bigint;
    sessionGeneration: bigint;
    serverTick: bigint;
    sourceSlot: number;
    sourceGeneration: number;
    targetSlot: number;
    targetGeneration: number;
    damage: number;
    targetHp: number;
    killed: boolean;
    killRewardId: string;
    critical: boolean;
    miss: boolean;

    constructor() {
        this.attackId = "00000000-0000-0000-0000-000000000000";
        this.kind = 0;
        this.direction = 0;
        this.accepted = false;
        this.code = null;
        this.worldId = 0;
        this.channelId = 0;
        this.mapId = 0;
        this.instanceId = "00000000-0000-0000-0000-000000000000";
        this.baselineId = 0n;
        this.ownerEpoch = 0n;
        this.sessionGeneration = 0n;
        this.serverTick = 0n;
        this.sourceSlot = 0;
        this.sourceGeneration = 0;
        this.targetSlot = 0;
        this.targetGeneration = 0;
        this.damage = 0;
        this.targetHp = 0;
        this.killed = false;
        this.killRewardId = "00000000-0000-0000-0000-000000000000";
        this.critical = false;
        this.miss = false;

    }

    static serialize(value: AttackResult | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: AttackResult | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(23);
        writer.writeGuid(value.attackId);
        writer.writeInt32(value.kind);
        writer.writeInt32(value.direction);
        writer.writeBoolean(value.accepted);
        writer.writeString(value.code);
        writer.writeInt32(value.worldId);
        writer.writeInt32(value.channelId);
        writer.writeInt32(value.mapId);
        writer.writeGuid(value.instanceId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.ownerEpoch);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt64(value.serverTick);
        writer.writeInt32(value.sourceSlot);
        writer.writeInt32(value.sourceGeneration);
        writer.writeInt32(value.targetSlot);
        writer.writeInt32(value.targetGeneration);
        writer.writeInt32(value.damage);
        writer.writeInt32(value.targetHp);
        writer.writeBoolean(value.killed);
        writer.writeGuid(value.killRewardId);
        writer.writeBoolean(value.critical);
        writer.writeBoolean(value.miss);

    }

    static serializeArray(value: (AttackResult | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (AttackResult | null)[] | null): void {
        writer.writeArray(value, (writer, x) => AttackResult.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): AttackResult | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): AttackResult | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new AttackResult();
        if (count == 23) {
            value.attackId = reader.readGuid();
            value.kind = reader.readInt32();
            value.direction = reader.readInt32();
            value.accepted = reader.readBoolean();
            value.code = reader.readString();
            value.worldId = reader.readInt32();
            value.channelId = reader.readInt32();
            value.mapId = reader.readInt32();
            value.instanceId = reader.readGuid();
            value.baselineId = reader.readInt64();
            value.ownerEpoch = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.serverTick = reader.readInt64();
            value.sourceSlot = reader.readInt32();
            value.sourceGeneration = reader.readInt32();
            value.targetSlot = reader.readInt32();
            value.targetGeneration = reader.readInt32();
            value.damage = reader.readInt32();
            value.targetHp = reader.readInt32();
            value.killed = reader.readBoolean();
            value.killRewardId = reader.readGuid();
            value.critical = reader.readBoolean();
            value.miss = reader.readBoolean();

        }
        else if (count > 23) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.attackId = reader.readGuid(); if (count == 1) return value;
            value.kind = reader.readInt32(); if (count == 2) return value;
            value.direction = reader.readInt32(); if (count == 3) return value;
            value.accepted = reader.readBoolean(); if (count == 4) return value;
            value.code = reader.readString(); if (count == 5) return value;
            value.worldId = reader.readInt32(); if (count == 6) return value;
            value.channelId = reader.readInt32(); if (count == 7) return value;
            value.mapId = reader.readInt32(); if (count == 8) return value;
            value.instanceId = reader.readGuid(); if (count == 9) return value;
            value.baselineId = reader.readInt64(); if (count == 10) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 11) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 12) return value;
            value.serverTick = reader.readInt64(); if (count == 13) return value;
            value.sourceSlot = reader.readInt32(); if (count == 14) return value;
            value.sourceGeneration = reader.readInt32(); if (count == 15) return value;
            value.targetSlot = reader.readInt32(); if (count == 16) return value;
            value.targetGeneration = reader.readInt32(); if (count == 17) return value;
            value.damage = reader.readInt32(); if (count == 18) return value;
            value.targetHp = reader.readInt32(); if (count == 19) return value;
            value.killed = reader.readBoolean(); if (count == 20) return value;
            value.killRewardId = reader.readGuid(); if (count == 21) return value;
            value.critical = reader.readBoolean(); if (count == 22) return value;
            value.miss = reader.readBoolean(); if (count == 23) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (AttackResult | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (AttackResult | null)[] | null {
        return reader.readArray(reader => AttackResult.deserializeCore(reader));
    }
}
