import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { WorldAdminIntent } from "./WorldAdminIntent.js";

export class WorldAdminUse {
    intent: WorldAdminIntent | null;
    readOnly: boolean;
    requestFull: boolean;
    mapId: number;
    baselineId: bigint;
    sessionGeneration: bigint;
    ownerEpoch: bigint;

    constructor() {
        this.intent = null;
        this.readOnly = false;
        this.requestFull = false;
        this.mapId = 0;
        this.baselineId = 0n;
        this.sessionGeneration = 0n;
        this.ownerEpoch = 0n;

    }

    static serialize(value: WorldAdminUse | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: WorldAdminUse | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(7);
        WorldAdminIntent.serializeCore(writer, value.intent);
        writer.writeBoolean(value.readOnly);
        writer.writeBoolean(value.requestFull);
        writer.writeInt32(value.mapId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt64(value.ownerEpoch);

    }

    static serializeArray(value: (WorldAdminUse | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (WorldAdminUse | null)[] | null): void {
        writer.writeArray(value, (writer, x) => WorldAdminUse.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): WorldAdminUse | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): WorldAdminUse | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new WorldAdminUse();
        if (count == 7) {
            value.intent = WorldAdminIntent.deserializeCore(reader);
            value.readOnly = reader.readBoolean();
            value.requestFull = reader.readBoolean();
            value.mapId = reader.readInt32();
            value.baselineId = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.ownerEpoch = reader.readInt64();

        }
        else if (count > 7) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.intent = WorldAdminIntent.deserializeCore(reader); if (count == 1) return value;
            value.readOnly = reader.readBoolean(); if (count == 2) return value;
            value.requestFull = reader.readBoolean(); if (count == 3) return value;
            value.mapId = reader.readInt32(); if (count == 4) return value;
            value.baselineId = reader.readInt64(); if (count == 5) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 6) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 7) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (WorldAdminUse | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (WorldAdminUse | null)[] | null {
        return reader.readArray(reader => WorldAdminUse.deserializeCore(reader));
    }
}
