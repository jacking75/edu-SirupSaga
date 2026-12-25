import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class CashPetResult {
    operationId: string;
    accepted: boolean;
    code: string | null;
    status: string | null;
    effectItemId: number;
    effectText: string | null;
    mapId: number;
    baselineId: bigint;
    sessionGeneration: bigint;
    ownerEpoch: bigint;
    serverTick: bigint;

    constructor() {
        this.operationId = "00000000-0000-0000-0000-000000000000";
        this.accepted = false;
        this.code = null;
        this.status = null;
        this.effectItemId = 0;
        this.effectText = null;
        this.mapId = 0;
        this.baselineId = 0n;
        this.sessionGeneration = 0n;
        this.ownerEpoch = 0n;
        this.serverTick = 0n;

    }

    static serialize(value: CashPetResult | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: CashPetResult | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(11);
        writer.writeGuid(value.operationId);
        writer.writeBoolean(value.accepted);
        writer.writeString(value.code);
        writer.writeString(value.status);
        writer.writeInt32(value.effectItemId);
        writer.writeString(value.effectText);
        writer.writeInt32(value.mapId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt64(value.ownerEpoch);
        writer.writeInt64(value.serverTick);

    }

    static serializeArray(value: (CashPetResult | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (CashPetResult | null)[] | null): void {
        writer.writeArray(value, (writer, x) => CashPetResult.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): CashPetResult | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): CashPetResult | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new CashPetResult();
        if (count == 11) {
            value.operationId = reader.readGuid();
            value.accepted = reader.readBoolean();
            value.code = reader.readString();
            value.status = reader.readString();
            value.effectItemId = reader.readInt32();
            value.effectText = reader.readString();
            value.mapId = reader.readInt32();
            value.baselineId = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.ownerEpoch = reader.readInt64();
            value.serverTick = reader.readInt64();

        }
        else if (count > 11) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.operationId = reader.readGuid(); if (count == 1) return value;
            value.accepted = reader.readBoolean(); if (count == 2) return value;
            value.code = reader.readString(); if (count == 3) return value;
            value.status = reader.readString(); if (count == 4) return value;
            value.effectItemId = reader.readInt32(); if (count == 5) return value;
            value.effectText = reader.readString(); if (count == 6) return value;
            value.mapId = reader.readInt32(); if (count == 7) return value;
            value.baselineId = reader.readInt64(); if (count == 8) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 9) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 10) return value;
            value.serverTick = reader.readInt64(); if (count == 11) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (CashPetResult | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (CashPetResult | null)[] | null {
        return reader.readArray(reader => CashPetResult.deserializeCore(reader));
    }
}
