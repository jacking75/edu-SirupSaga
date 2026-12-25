import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class ChairFull {
    worldId: number;
    channelId: number;
    mapId: number;
    instanceId: string;
    baselineId: bigint;
    sessionGeneration: bigint;
    ownerEpoch: bigint;
    revision: bigint;
    itemInstanceId: string;
    itemId: number;
    x: number;
    y: number;
    nextHealAt: bigint;
    healSequence: bigint;
    serverTick: bigint;

    constructor() {
        this.worldId = 0;
        this.channelId = 0;
        this.mapId = 0;
        this.instanceId = "00000000-0000-0000-0000-000000000000";
        this.baselineId = 0n;
        this.sessionGeneration = 0n;
        this.ownerEpoch = 0n;
        this.revision = 0n;
        this.itemInstanceId = "00000000-0000-0000-0000-000000000000";
        this.itemId = 0;
        this.x = 0;
        this.y = 0;
        this.nextHealAt = 0n;
        this.healSequence = 0n;
        this.serverTick = 0n;

    }

    static serialize(value: ChairFull | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: ChairFull | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(15);
        writer.writeInt32(value.worldId);
        writer.writeInt32(value.channelId);
        writer.writeInt32(value.mapId);
        writer.writeGuid(value.instanceId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt64(value.ownerEpoch);
        writer.writeInt64(value.revision);
        writer.writeGuid(value.itemInstanceId);
        writer.writeInt32(value.itemId);
        writer.writeInt32(value.x);
        writer.writeInt32(value.y);
        writer.writeInt64(value.nextHealAt);
        writer.writeInt64(value.healSequence);
        writer.writeInt64(value.serverTick);

    }

    static serializeArray(value: (ChairFull | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (ChairFull | null)[] | null): void {
        writer.writeArray(value, (writer, x) => ChairFull.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): ChairFull | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): ChairFull | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new ChairFull();
        if (count == 15) {
            value.worldId = reader.readInt32();
            value.channelId = reader.readInt32();
            value.mapId = reader.readInt32();
            value.instanceId = reader.readGuid();
            value.baselineId = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.ownerEpoch = reader.readInt64();
            value.revision = reader.readInt64();
            value.itemInstanceId = reader.readGuid();
            value.itemId = reader.readInt32();
            value.x = reader.readInt32();
            value.y = reader.readInt32();
            value.nextHealAt = reader.readInt64();
            value.healSequence = reader.readInt64();
            value.serverTick = reader.readInt64();

        }
        else if (count > 15) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.worldId = reader.readInt32(); if (count == 1) return value;
            value.channelId = reader.readInt32(); if (count == 2) return value;
            value.mapId = reader.readInt32(); if (count == 3) return value;
            value.instanceId = reader.readGuid(); if (count == 4) return value;
            value.baselineId = reader.readInt64(); if (count == 5) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 6) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 7) return value;
            value.revision = reader.readInt64(); if (count == 8) return value;
            value.itemInstanceId = reader.readGuid(); if (count == 9) return value;
            value.itemId = reader.readInt32(); if (count == 10) return value;
            value.x = reader.readInt32(); if (count == 11) return value;
            value.y = reader.readInt32(); if (count == 12) return value;
            value.nextHealAt = reader.readInt64(); if (count == 13) return value;
            value.healSequence = reader.readInt64(); if (count == 14) return value;
            value.serverTick = reader.readInt64(); if (count == 15) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (ChairFull | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (ChairFull | null)[] | null {
        return reader.readArray(reader => ChairFull.deserializeCore(reader));
    }
}
