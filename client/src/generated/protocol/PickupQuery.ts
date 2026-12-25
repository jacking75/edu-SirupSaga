import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class PickupQuery {
    operationId: string;
    dropId: string;
    mapId: number;
    baselineId: bigint;
    sessionGeneration: bigint;
    ownerEpoch: bigint;

    constructor() {
        this.operationId = "00000000-0000-0000-0000-000000000000";
        this.dropId = "00000000-0000-0000-0000-000000000000";
        this.mapId = 0;
        this.baselineId = 0n;
        this.sessionGeneration = 0n;
        this.ownerEpoch = 0n;

    }

    static serialize(value: PickupQuery | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: PickupQuery | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(6);
        writer.writeGuid(value.operationId);
        writer.writeGuid(value.dropId);
        writer.writeInt32(value.mapId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt64(value.ownerEpoch);

    }

    static serializeArray(value: (PickupQuery | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (PickupQuery | null)[] | null): void {
        writer.writeArray(value, (writer, x) => PickupQuery.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): PickupQuery | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): PickupQuery | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new PickupQuery();
        if (count == 6) {
            value.operationId = reader.readGuid();
            value.dropId = reader.readGuid();
            value.mapId = reader.readInt32();
            value.baselineId = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.ownerEpoch = reader.readInt64();

        }
        else if (count > 6) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.operationId = reader.readGuid(); if (count == 1) return value;
            value.dropId = reader.readGuid(); if (count == 2) return value;
            value.mapId = reader.readInt32(); if (count == 3) return value;
            value.baselineId = reader.readInt64(); if (count == 4) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 5) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 6) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (PickupQuery | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (PickupQuery | null)[] | null {
        return reader.readArray(reader => PickupQuery.deserializeCore(reader));
    }
}
