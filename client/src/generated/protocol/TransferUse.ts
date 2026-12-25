import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class TransferUse {
    transferId: string;
    targetChannelId: number;
    targetMapId: number;
    portalId: string | null;
    mapId: number;
    baselineId: bigint;
    sessionGeneration: bigint;
    ownerEpoch: bigint;

    constructor() {
        this.transferId = "00000000-0000-0000-0000-000000000000";
        this.targetChannelId = 0;
        this.targetMapId = 0;
        this.portalId = null;
        this.mapId = 0;
        this.baselineId = 0n;
        this.sessionGeneration = 0n;
        this.ownerEpoch = 0n;

    }

    static serialize(value: TransferUse | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: TransferUse | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(8);
        writer.writeGuid(value.transferId);
        writer.writeInt32(value.targetChannelId);
        writer.writeInt32(value.targetMapId);
        writer.writeString(value.portalId);
        writer.writeInt32(value.mapId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt64(value.ownerEpoch);

    }

    static serializeArray(value: (TransferUse | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (TransferUse | null)[] | null): void {
        writer.writeArray(value, (writer, x) => TransferUse.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): TransferUse | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): TransferUse | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new TransferUse();
        if (count == 8) {
            value.transferId = reader.readGuid();
            value.targetChannelId = reader.readInt32();
            value.targetMapId = reader.readInt32();
            value.portalId = reader.readString();
            value.mapId = reader.readInt32();
            value.baselineId = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.ownerEpoch = reader.readInt64();

        }
        else if (count > 8) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.transferId = reader.readGuid(); if (count == 1) return value;
            value.targetChannelId = reader.readInt32(); if (count == 2) return value;
            value.targetMapId = reader.readInt32(); if (count == 3) return value;
            value.portalId = reader.readString(); if (count == 4) return value;
            value.mapId = reader.readInt32(); if (count == 5) return value;
            value.baselineId = reader.readInt64(); if (count == 6) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 7) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 8) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (TransferUse | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (TransferUse | null)[] | null {
        return reader.readArray(reader => TransferUse.deserializeCore(reader));
    }
}
