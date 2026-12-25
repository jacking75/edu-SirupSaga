import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class TransferResult {
    transferId: string;
    accepted: boolean;
    code: string | null;
    state: string | null;
    worldId: number;
    channelId: number;
    mapId: number;
    instanceId: string;
    admissionId: string;
    ownerEpoch: bigint;
    routeEpoch: bigint;
    baselineId: bigint;
    sessionGeneration: bigint;

    constructor() {
        this.transferId = "00000000-0000-0000-0000-000000000000";
        this.accepted = false;
        this.code = null;
        this.state = null;
        this.worldId = 0;
        this.channelId = 0;
        this.mapId = 0;
        this.instanceId = "00000000-0000-0000-0000-000000000000";
        this.admissionId = "00000000-0000-0000-0000-000000000000";
        this.ownerEpoch = 0n;
        this.routeEpoch = 0n;
        this.baselineId = 0n;
        this.sessionGeneration = 0n;

    }

    static serialize(value: TransferResult | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: TransferResult | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(13);
        writer.writeGuid(value.transferId);
        writer.writeBoolean(value.accepted);
        writer.writeString(value.code);
        writer.writeString(value.state);
        writer.writeInt32(value.worldId);
        writer.writeInt32(value.channelId);
        writer.writeInt32(value.mapId);
        writer.writeGuid(value.instanceId);
        writer.writeGuid(value.admissionId);
        writer.writeInt64(value.ownerEpoch);
        writer.writeInt64(value.routeEpoch);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.sessionGeneration);

    }

    static serializeArray(value: (TransferResult | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (TransferResult | null)[] | null): void {
        writer.writeArray(value, (writer, x) => TransferResult.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): TransferResult | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): TransferResult | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new TransferResult();
        if (count == 13) {
            value.transferId = reader.readGuid();
            value.accepted = reader.readBoolean();
            value.code = reader.readString();
            value.state = reader.readString();
            value.worldId = reader.readInt32();
            value.channelId = reader.readInt32();
            value.mapId = reader.readInt32();
            value.instanceId = reader.readGuid();
            value.admissionId = reader.readGuid();
            value.ownerEpoch = reader.readInt64();
            value.routeEpoch = reader.readInt64();
            value.baselineId = reader.readInt64();
            value.sessionGeneration = reader.readInt64();

        }
        else if (count > 13) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.transferId = reader.readGuid(); if (count == 1) return value;
            value.accepted = reader.readBoolean(); if (count == 2) return value;
            value.code = reader.readString(); if (count == 3) return value;
            value.state = reader.readString(); if (count == 4) return value;
            value.worldId = reader.readInt32(); if (count == 5) return value;
            value.channelId = reader.readInt32(); if (count == 6) return value;
            value.mapId = reader.readInt32(); if (count == 7) return value;
            value.instanceId = reader.readGuid(); if (count == 8) return value;
            value.admissionId = reader.readGuid(); if (count == 9) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 10) return value;
            value.routeEpoch = reader.readInt64(); if (count == 11) return value;
            value.baselineId = reader.readInt64(); if (count == 12) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 13) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (TransferResult | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (TransferResult | null)[] | null {
        return reader.readArray(reader => TransferResult.deserializeCore(reader));
    }
}
