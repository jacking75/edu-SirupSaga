import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class MapEnter {
    worldId: number;
    channelId: number;
    mapId: number;
    instanceId: string;
    baselineId: bigint;
    ownerEpoch: bigint;
    selfSlot: number;
    selfGeneration: number;
    contentHash: string | null;
    serverTick: bigint;
    snapshotId: string;
    chunkCount: number;

    constructor() {
        this.worldId = 0;
        this.channelId = 0;
        this.mapId = 0;
        this.instanceId = "00000000-0000-0000-0000-000000000000";
        this.baselineId = 0n;
        this.ownerEpoch = 0n;
        this.selfSlot = 0;
        this.selfGeneration = 0;
        this.contentHash = null;
        this.serverTick = 0n;
        this.snapshotId = "00000000-0000-0000-0000-000000000000";
        this.chunkCount = 0;

    }

    static serialize(value: MapEnter | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: MapEnter | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(12);
        writer.writeInt32(value.worldId);
        writer.writeInt32(value.channelId);
        writer.writeInt32(value.mapId);
        writer.writeGuid(value.instanceId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.ownerEpoch);
        writer.writeInt32(value.selfSlot);
        writer.writeInt32(value.selfGeneration);
        writer.writeString(value.contentHash);
        writer.writeInt64(value.serverTick);
        writer.writeGuid(value.snapshotId);
        writer.writeInt32(value.chunkCount);

    }

    static serializeArray(value: (MapEnter | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (MapEnter | null)[] | null): void {
        writer.writeArray(value, (writer, x) => MapEnter.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): MapEnter | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): MapEnter | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new MapEnter();
        if (count == 12) {
            value.worldId = reader.readInt32();
            value.channelId = reader.readInt32();
            value.mapId = reader.readInt32();
            value.instanceId = reader.readGuid();
            value.baselineId = reader.readInt64();
            value.ownerEpoch = reader.readInt64();
            value.selfSlot = reader.readInt32();
            value.selfGeneration = reader.readInt32();
            value.contentHash = reader.readString();
            value.serverTick = reader.readInt64();
            value.snapshotId = reader.readGuid();
            value.chunkCount = reader.readInt32();

        }
        else if (count > 12) {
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
            value.selfSlot = reader.readInt32(); if (count == 7) return value;
            value.selfGeneration = reader.readInt32(); if (count == 8) return value;
            value.contentHash = reader.readString(); if (count == 9) return value;
            value.serverTick = reader.readInt64(); if (count == 10) return value;
            value.snapshotId = reader.readGuid(); if (count == 11) return value;
            value.chunkCount = reader.readInt32(); if (count == 12) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (MapEnter | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (MapEnter | null)[] | null {
        return reader.readArray(reader => MapEnter.deserializeCore(reader));
    }
}
