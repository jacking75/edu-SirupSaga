import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class ChairUse {
    operationId: string;
    action: number;
    itemInstanceId: string;
    expectedRevision: bigint;
    inventoryRevision: bigint;
    statsRevision: bigint;
    readOnly: boolean;
    requestFull: boolean;
    mapId: number;
    baselineId: bigint;
    sessionGeneration: bigint;
    ownerEpoch: bigint;

    constructor() {
        this.operationId = "00000000-0000-0000-0000-000000000000";
        this.action = 0;
        this.itemInstanceId = "00000000-0000-0000-0000-000000000000";
        this.expectedRevision = 0n;
        this.inventoryRevision = 0n;
        this.statsRevision = 0n;
        this.readOnly = false;
        this.requestFull = false;
        this.mapId = 0;
        this.baselineId = 0n;
        this.sessionGeneration = 0n;
        this.ownerEpoch = 0n;

    }

    static serialize(value: ChairUse | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: ChairUse | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(12);
        writer.writeGuid(value.operationId);
        writer.writeInt32(value.action);
        writer.writeGuid(value.itemInstanceId);
        writer.writeInt64(value.expectedRevision);
        writer.writeInt64(value.inventoryRevision);
        writer.writeInt64(value.statsRevision);
        writer.writeBoolean(value.readOnly);
        writer.writeBoolean(value.requestFull);
        writer.writeInt32(value.mapId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt64(value.ownerEpoch);

    }

    static serializeArray(value: (ChairUse | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (ChairUse | null)[] | null): void {
        writer.writeArray(value, (writer, x) => ChairUse.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): ChairUse | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): ChairUse | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new ChairUse();
        if (count == 12) {
            value.operationId = reader.readGuid();
            value.action = reader.readInt32();
            value.itemInstanceId = reader.readGuid();
            value.expectedRevision = reader.readInt64();
            value.inventoryRevision = reader.readInt64();
            value.statsRevision = reader.readInt64();
            value.readOnly = reader.readBoolean();
            value.requestFull = reader.readBoolean();
            value.mapId = reader.readInt32();
            value.baselineId = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.ownerEpoch = reader.readInt64();

        }
        else if (count > 12) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.operationId = reader.readGuid(); if (count == 1) return value;
            value.action = reader.readInt32(); if (count == 2) return value;
            value.itemInstanceId = reader.readGuid(); if (count == 3) return value;
            value.expectedRevision = reader.readInt64(); if (count == 4) return value;
            value.inventoryRevision = reader.readInt64(); if (count == 5) return value;
            value.statsRevision = reader.readInt64(); if (count == 6) return value;
            value.readOnly = reader.readBoolean(); if (count == 7) return value;
            value.requestFull = reader.readBoolean(); if (count == 8) return value;
            value.mapId = reader.readInt32(); if (count == 9) return value;
            value.baselineId = reader.readInt64(); if (count == 10) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 11) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 12) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (ChairUse | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (ChairUse | null)[] | null {
        return reader.readArray(reader => ChairUse.deserializeCore(reader));
    }
}
