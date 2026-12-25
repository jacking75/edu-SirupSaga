import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { InventoryCapacityView } from "./InventoryCapacityView.js";
import { GrowthState } from "./GrowthState.js";
import { InventoryItemView } from "./InventoryItemView.js";

export class InventoryFull {
    skillRevision: bigint;
    effectRevision: bigint;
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
    snapshotId: string;
    chunkIndex: number;
    chunkCount: number;
    totalItems: number;
    revision: bigint;
    capacity: InventoryCapacityView | null;
    stats: GrowthState | null;
    items: (InventoryItemView | null)[] | null;

    constructor() {
        this.skillRevision = 0n;
        this.effectRevision = 0n;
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
        this.snapshotId = "00000000-0000-0000-0000-000000000000";
        this.chunkIndex = 0;
        this.chunkCount = 0;
        this.totalItems = 0;
        this.revision = 0n;
        this.capacity = null;
        this.stats = null;
        this.items = null;

    }

    static serialize(value: InventoryFull | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: InventoryFull | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(21);
        writer.writeInt64(value.skillRevision);
        writer.writeInt64(value.effectRevision);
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
        writer.writeGuid(value.snapshotId);
        writer.writeInt32(value.chunkIndex);
        writer.writeInt32(value.chunkCount);
        writer.writeInt32(value.totalItems);
        writer.writeInt64(value.revision);
        InventoryCapacityView.serializeCore(writer, value.capacity);
        GrowthState.serializeCore(writer, value.stats);
        writer.writeArray(value.items, (writer, x) => InventoryItemView.serializeCore(writer, x));

    }

    static serializeArray(value: (InventoryFull | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (InventoryFull | null)[] | null): void {
        writer.writeArray(value, (writer, x) => InventoryFull.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): InventoryFull | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): InventoryFull | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new InventoryFull();
        if (count == 21) {
            value.skillRevision = reader.readInt64();
            value.effectRevision = reader.readInt64();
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
            value.snapshotId = reader.readGuid();
            value.chunkIndex = reader.readInt32();
            value.chunkCount = reader.readInt32();
            value.totalItems = reader.readInt32();
            value.revision = reader.readInt64();
            value.capacity = InventoryCapacityView.deserializeCore(reader);
            value.stats = GrowthState.deserializeCore(reader);
            value.items = reader.readArray(reader => InventoryItemView.deserializeCore(reader));

        }
        else if (count > 21) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.skillRevision = reader.readInt64(); if (count == 1) return value;
            value.effectRevision = reader.readInt64(); if (count == 2) return value;
            value.worldId = reader.readInt32(); if (count == 3) return value;
            value.channelId = reader.readInt32(); if (count == 4) return value;
            value.mapId = reader.readInt32(); if (count == 5) return value;
            value.instanceId = reader.readGuid(); if (count == 6) return value;
            value.baselineId = reader.readInt64(); if (count == 7) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 8) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 9) return value;
            value.serverTick = reader.readInt64(); if (count == 10) return value;
            value.characterId = reader.readGuid(); if (count == 11) return value;
            value.contentHash = reader.readString(); if (count == 12) return value;
            value.operationId = reader.readGuid(); if (count == 13) return value;
            value.snapshotId = reader.readGuid(); if (count == 14) return value;
            value.chunkIndex = reader.readInt32(); if (count == 15) return value;
            value.chunkCount = reader.readInt32(); if (count == 16) return value;
            value.totalItems = reader.readInt32(); if (count == 17) return value;
            value.revision = reader.readInt64(); if (count == 18) return value;
            value.capacity = InventoryCapacityView.deserializeCore(reader); if (count == 19) return value;
            value.stats = GrowthState.deserializeCore(reader); if (count == 20) return value;
            value.items = reader.readArray(reader => InventoryItemView.deserializeCore(reader)); if (count == 21) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (InventoryFull | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (InventoryFull | null)[] | null {
        return reader.readArray(reader => InventoryFull.deserializeCore(reader));
    }
}
