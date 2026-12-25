import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { GrowthState } from "./GrowthState.js";
import { WorldDropView } from "./WorldDropView.js";

export class CombatFull {
    skillRevision: bigint;
    effectRevision: bigint;
    inventoryRevision: bigint;
    worldId: number;
    channelId: number;
    mapId: number;
    instanceId: string;
    baselineId: bigint;
    ownerEpoch: bigint;
    sessionGeneration: bigint;
    serverTick: bigint;
    characterId: string;
    contentHash: string | null;
    operationId: string;
    reason: string | null;
    stats: GrowthState | null;
    dropSnapshotId: string;
    dropChunkIndex: number;
    dropChunkCount: number;
    drops: (WorldDropView | null)[] | null;

    constructor() {
        this.skillRevision = 0n;
        this.effectRevision = 0n;
        this.inventoryRevision = 0n;
        this.worldId = 0;
        this.channelId = 0;
        this.mapId = 0;
        this.instanceId = "00000000-0000-0000-0000-000000000000";
        this.baselineId = 0n;
        this.ownerEpoch = 0n;
        this.sessionGeneration = 0n;
        this.serverTick = 0n;
        this.characterId = "00000000-0000-0000-0000-000000000000";
        this.contentHash = null;
        this.operationId = "00000000-0000-0000-0000-000000000000";
        this.reason = null;
        this.stats = null;
        this.dropSnapshotId = "00000000-0000-0000-0000-000000000000";
        this.dropChunkIndex = 0;
        this.dropChunkCount = 0;
        this.drops = null;

    }

    static serialize(value: CombatFull | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: CombatFull | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(20);
        writer.writeInt64(value.skillRevision);
        writer.writeInt64(value.effectRevision);
        writer.writeInt64(value.inventoryRevision);
        writer.writeInt32(value.worldId);
        writer.writeInt32(value.channelId);
        writer.writeInt32(value.mapId);
        writer.writeGuid(value.instanceId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.ownerEpoch);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt64(value.serverTick);
        writer.writeGuid(value.characterId);
        writer.writeString(value.contentHash);
        writer.writeGuid(value.operationId);
        writer.writeString(value.reason);
        GrowthState.serializeCore(writer, value.stats);
        writer.writeGuid(value.dropSnapshotId);
        writer.writeInt32(value.dropChunkIndex);
        writer.writeInt32(value.dropChunkCount);
        writer.writeArray(value.drops, (writer, x) => WorldDropView.serializeCore(writer, x));

    }

    static serializeArray(value: (CombatFull | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (CombatFull | null)[] | null): void {
        writer.writeArray(value, (writer, x) => CombatFull.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): CombatFull | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): CombatFull | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new CombatFull();
        if (count == 20) {
            value.skillRevision = reader.readInt64();
            value.effectRevision = reader.readInt64();
            value.inventoryRevision = reader.readInt64();
            value.worldId = reader.readInt32();
            value.channelId = reader.readInt32();
            value.mapId = reader.readInt32();
            value.instanceId = reader.readGuid();
            value.baselineId = reader.readInt64();
            value.ownerEpoch = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.serverTick = reader.readInt64();
            value.characterId = reader.readGuid();
            value.contentHash = reader.readString();
            value.operationId = reader.readGuid();
            value.reason = reader.readString();
            value.stats = GrowthState.deserializeCore(reader);
            value.dropSnapshotId = reader.readGuid();
            value.dropChunkIndex = reader.readInt32();
            value.dropChunkCount = reader.readInt32();
            value.drops = reader.readArray(reader => WorldDropView.deserializeCore(reader));

        }
        else if (count > 20) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.skillRevision = reader.readInt64(); if (count == 1) return value;
            value.effectRevision = reader.readInt64(); if (count == 2) return value;
            value.inventoryRevision = reader.readInt64(); if (count == 3) return value;
            value.worldId = reader.readInt32(); if (count == 4) return value;
            value.channelId = reader.readInt32(); if (count == 5) return value;
            value.mapId = reader.readInt32(); if (count == 6) return value;
            value.instanceId = reader.readGuid(); if (count == 7) return value;
            value.baselineId = reader.readInt64(); if (count == 8) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 9) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 10) return value;
            value.serverTick = reader.readInt64(); if (count == 11) return value;
            value.characterId = reader.readGuid(); if (count == 12) return value;
            value.contentHash = reader.readString(); if (count == 13) return value;
            value.operationId = reader.readGuid(); if (count == 14) return value;
            value.reason = reader.readString(); if (count == 15) return value;
            value.stats = GrowthState.deserializeCore(reader); if (count == 16) return value;
            value.dropSnapshotId = reader.readGuid(); if (count == 17) return value;
            value.dropChunkIndex = reader.readInt32(); if (count == 18) return value;
            value.dropChunkCount = reader.readInt32(); if (count == 19) return value;
            value.drops = reader.readArray(reader => WorldDropView.deserializeCore(reader)); if (count == 20) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (CombatFull | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (CombatFull | null)[] | null {
        return reader.readArray(reader => CombatFull.deserializeCore(reader));
    }
}
