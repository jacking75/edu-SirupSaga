import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class CommunityResult {
    operationId: string;
    accepted: boolean;
    code: string | null;
    windowId: string;
    revision: bigint;
    fame: number;
    replayed: boolean;
    baselineId: bigint;
    sessionGeneration: bigint;
    ownerEpoch: bigint;

    constructor() {
        this.operationId = "00000000-0000-0000-0000-000000000000";
        this.accepted = false;
        this.code = null;
        this.windowId = "00000000-0000-0000-0000-000000000000";
        this.revision = 0n;
        this.fame = 0;
        this.replayed = false;
        this.baselineId = 0n;
        this.sessionGeneration = 0n;
        this.ownerEpoch = 0n;

    }

    static serialize(value: CommunityResult | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: CommunityResult | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(10);
        writer.writeGuid(value.operationId);
        writer.writeBoolean(value.accepted);
        writer.writeString(value.code);
        writer.writeGuid(value.windowId);
        writer.writeInt64(value.revision);
        writer.writeInt32(value.fame);
        writer.writeBoolean(value.replayed);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt64(value.ownerEpoch);

    }

    static serializeArray(value: (CommunityResult | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (CommunityResult | null)[] | null): void {
        writer.writeArray(value, (writer, x) => CommunityResult.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): CommunityResult | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): CommunityResult | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new CommunityResult();
        if (count == 10) {
            value.operationId = reader.readGuid();
            value.accepted = reader.readBoolean();
            value.code = reader.readString();
            value.windowId = reader.readGuid();
            value.revision = reader.readInt64();
            value.fame = reader.readInt32();
            value.replayed = reader.readBoolean();
            value.baselineId = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.ownerEpoch = reader.readInt64();

        }
        else if (count > 10) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.operationId = reader.readGuid(); if (count == 1) return value;
            value.accepted = reader.readBoolean(); if (count == 2) return value;
            value.code = reader.readString(); if (count == 3) return value;
            value.windowId = reader.readGuid(); if (count == 4) return value;
            value.revision = reader.readInt64(); if (count == 5) return value;
            value.fame = reader.readInt32(); if (count == 6) return value;
            value.replayed = reader.readBoolean(); if (count == 7) return value;
            value.baselineId = reader.readInt64(); if (count == 8) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 9) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 10) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (CommunityResult | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (CommunityResult | null)[] | null {
        return reader.readArray(reader => CommunityResult.deserializeCore(reader));
    }
}
