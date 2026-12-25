import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class SocialResult {
    operationId: string;
    accepted: boolean;
    code: string | null;
    revision: bigint;
    baselineId: bigint;
    sessionGeneration: bigint;
    ownerEpoch: bigint;

    constructor() {
        this.operationId = "00000000-0000-0000-0000-000000000000";
        this.accepted = false;
        this.code = null;
        this.revision = 0n;
        this.baselineId = 0n;
        this.sessionGeneration = 0n;
        this.ownerEpoch = 0n;

    }

    static serialize(value: SocialResult | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: SocialResult | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(7);
        writer.writeGuid(value.operationId);
        writer.writeBoolean(value.accepted);
        writer.writeString(value.code);
        writer.writeInt64(value.revision);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt64(value.ownerEpoch);

    }

    static serializeArray(value: (SocialResult | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (SocialResult | null)[] | null): void {
        writer.writeArray(value, (writer, x) => SocialResult.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): SocialResult | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): SocialResult | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new SocialResult();
        if (count == 7) {
            value.operationId = reader.readGuid();
            value.accepted = reader.readBoolean();
            value.code = reader.readString();
            value.revision = reader.readInt64();
            value.baselineId = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.ownerEpoch = reader.readInt64();

        }
        else if (count > 7) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.operationId = reader.readGuid(); if (count == 1) return value;
            value.accepted = reader.readBoolean(); if (count == 2) return value;
            value.code = reader.readString(); if (count == 3) return value;
            value.revision = reader.readInt64(); if (count == 4) return value;
            value.baselineId = reader.readInt64(); if (count == 5) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 6) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 7) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (SocialResult | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (SocialResult | null)[] | null {
        return reader.readArray(reader => SocialResult.deserializeCore(reader));
    }
}
