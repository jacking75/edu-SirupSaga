import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { InventoryItemView } from "./InventoryItemView.js";

export class StorageFull {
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
    capacity: number;
    mesos: bigint;
    items: (InventoryItemView | null)[] | null;

    constructor() {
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
        this.capacity = 0;
        this.mesos = 0n;
        this.items = null;

    }

    static serialize(value: StorageFull | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: StorageFull | null): void {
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
        writer.writeGuid(value.characterId);
        writer.writeString(value.contentHash);
        writer.writeGuid(value.operationId);
        writer.writeGuid(value.snapshotId);
        writer.writeInt32(value.chunkIndex);
        writer.writeInt32(value.chunkCount);
        writer.writeInt32(value.totalItems);
        writer.writeInt64(value.revision);
        writer.writeInt32(value.capacity);
        writer.writeInt64(value.mesos);
        writer.writeArray(value.items, (writer, x) => InventoryItemView.serializeCore(writer, x));

    }

    static serializeArray(value: (StorageFull | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (StorageFull | null)[] | null): void {
        writer.writeArray(value, (writer, x) => StorageFull.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): StorageFull | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): StorageFull | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new StorageFull();
        if (count == 19) {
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
            value.capacity = reader.readInt32();
            value.mesos = reader.readInt64();
            value.items = reader.readArray(reader => InventoryItemView.deserializeCore(reader));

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
            value.characterId = reader.readGuid(); if (count == 9) return value;
            value.contentHash = reader.readString(); if (count == 10) return value;
            value.operationId = reader.readGuid(); if (count == 11) return value;
            value.snapshotId = reader.readGuid(); if (count == 12) return value;
            value.chunkIndex = reader.readInt32(); if (count == 13) return value;
            value.chunkCount = reader.readInt32(); if (count == 14) return value;
            value.totalItems = reader.readInt32(); if (count == 15) return value;
            value.revision = reader.readInt64(); if (count == 16) return value;
            value.capacity = reader.readInt32(); if (count == 17) return value;
            value.mesos = reader.readInt64(); if (count == 18) return value;
            value.items = reader.readArray(reader => InventoryItemView.deserializeCore(reader)); if (count == 19) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (StorageFull | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (StorageFull | null)[] | null {
        return reader.readArray(reader => StorageFull.deserializeCore(reader));
    }
}
