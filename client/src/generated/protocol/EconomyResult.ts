import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class EconomyResult {
    operationId: string;
    accepted: boolean;
    code: string | null;
    status: string | null;
    revision: bigint;
    changedCharacterIds: string[] | null;
    baselineId: bigint;
    sessionGeneration: bigint;
    ownerEpoch: bigint;

    constructor() {
        this.operationId = "00000000-0000-0000-0000-000000000000";
        this.accepted = false;
        this.code = null;
        this.status = null;
        this.revision = 0n;
        this.changedCharacterIds = null;
        this.baselineId = 0n;
        this.sessionGeneration = 0n;
        this.ownerEpoch = 0n;

    }

    static serialize(value: EconomyResult | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: EconomyResult | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(9);
        writer.writeGuid(value.operationId);
        writer.writeBoolean(value.accepted);
        writer.writeString(value.code);
        writer.writeString(value.status);
        writer.writeInt64(value.revision);
        writer.writeArray(value.changedCharacterIds, (writer, x) => writer.writeGuid(x));
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt64(value.ownerEpoch);

    }

    static serializeArray(value: (EconomyResult | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (EconomyResult | null)[] | null): void {
        writer.writeArray(value, (writer, x) => EconomyResult.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): EconomyResult | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): EconomyResult | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new EconomyResult();
        if (count == 9) {
            value.operationId = reader.readGuid();
            value.accepted = reader.readBoolean();
            value.code = reader.readString();
            value.status = reader.readString();
            value.revision = reader.readInt64();
            value.changedCharacterIds = reader.readArray(reader => reader.readGuid());
            value.baselineId = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.ownerEpoch = reader.readInt64();

        }
        else if (count > 9) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.operationId = reader.readGuid(); if (count == 1) return value;
            value.accepted = reader.readBoolean(); if (count == 2) return value;
            value.code = reader.readString(); if (count == 3) return value;
            value.status = reader.readString(); if (count == 4) return value;
            value.revision = reader.readInt64(); if (count == 5) return value;
            value.changedCharacterIds = reader.readArray(reader => reader.readGuid()); if (count == 6) return value;
            value.baselineId = reader.readInt64(); if (count == 7) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 8) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 9) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (EconomyResult | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (EconomyResult | null)[] | null {
        return reader.readArray(reader => EconomyResult.deserializeCore(reader));
    }
}
