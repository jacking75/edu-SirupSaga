import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { ActorView } from "./ActorView.js";

export class SnapshotChunk {
    worldId: number;
    channelId: number;
    mapId: number;
    instanceId: string;
    baselineId: bigint;
    ownerEpoch: bigint;
    snapshotId: string;
    contentHash: string | null;
    chunkIndex: number;
    chunkCount: number;
    actors: (ActorView | null)[] | null;

    constructor() {
        this.worldId = 0;
        this.channelId = 0;
        this.mapId = 0;
        this.instanceId = "00000000-0000-0000-0000-000000000000";
        this.baselineId = 0n;
        this.ownerEpoch = 0n;
        this.snapshotId = "00000000-0000-0000-0000-000000000000";
        this.contentHash = null;
        this.chunkIndex = 0;
        this.chunkCount = 0;
        this.actors = null;

    }

    static serialize(value: SnapshotChunk | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: SnapshotChunk | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(11);
        writer.writeInt32(value.worldId);
        writer.writeInt32(value.channelId);
        writer.writeInt32(value.mapId);
        writer.writeGuid(value.instanceId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.ownerEpoch);
        writer.writeGuid(value.snapshotId);
        writer.writeString(value.contentHash);
        writer.writeInt32(value.chunkIndex);
        writer.writeInt32(value.chunkCount);
        writer.writeArray(value.actors, (writer, x) => ActorView.serializeCore(writer, x));

    }

    static serializeArray(value: (SnapshotChunk | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (SnapshotChunk | null)[] | null): void {
        writer.writeArray(value, (writer, x) => SnapshotChunk.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): SnapshotChunk | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): SnapshotChunk | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new SnapshotChunk();
        if (count == 11) {
            value.worldId = reader.readInt32();
            value.channelId = reader.readInt32();
            value.mapId = reader.readInt32();
            value.instanceId = reader.readGuid();
            value.baselineId = reader.readInt64();
            value.ownerEpoch = reader.readInt64();
            value.snapshotId = reader.readGuid();
            value.contentHash = reader.readString();
            value.chunkIndex = reader.readInt32();
            value.chunkCount = reader.readInt32();
            value.actors = reader.readArray(reader => ActorView.deserializeCore(reader));

        }
        else if (count > 11) {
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
            value.snapshotId = reader.readGuid(); if (count == 7) return value;
            value.contentHash = reader.readString(); if (count == 8) return value;
            value.chunkIndex = reader.readInt32(); if (count == 9) return value;
            value.chunkCount = reader.readInt32(); if (count == 10) return value;
            value.actors = reader.readArray(reader => ActorView.deserializeCore(reader)); if (count == 11) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (SnapshotChunk | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (SnapshotChunk | null)[] | null {
        return reader.readArray(reader => SnapshotChunk.deserializeCore(reader));
    }
}
