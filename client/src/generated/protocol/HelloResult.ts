import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class HelloResult {
    accepted: boolean;
    protocolHash: string | null;
    contentHash: string | null;
    message: string | null;
    sessionGeneration: bigint;
    serverTick: bigint;
    operationId: string;
    samples: bigint[] | null;

    constructor() {
        this.accepted = false;
        this.protocolHash = null;
        this.contentHash = null;
        this.message = null;
        this.sessionGeneration = 0n;
        this.serverTick = 0n;
        this.operationId = "00000000-0000-0000-0000-000000000000";
        this.samples = null;

    }

    static serialize(value: HelloResult | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: HelloResult | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(8);
        writer.writeBoolean(value.accepted);
        writer.writeString(value.protocolHash);
        writer.writeString(value.contentHash);
        writer.writeString(value.message);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt64(value.serverTick);
        writer.writeGuid(value.operationId);
        writer.writeArray(value.samples, (writer, x) => writer.writeInt64(x));

    }

    static serializeArray(value: (HelloResult | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (HelloResult | null)[] | null): void {
        writer.writeArray(value, (writer, x) => HelloResult.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): HelloResult | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): HelloResult | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new HelloResult();
        if (count == 8) {
            value.accepted = reader.readBoolean();
            value.protocolHash = reader.readString();
            value.contentHash = reader.readString();
            value.message = reader.readString();
            value.sessionGeneration = reader.readInt64();
            value.serverTick = reader.readInt64();
            value.operationId = reader.readGuid();
            value.samples = reader.readArray(reader => reader.readInt64());

        }
        else if (count > 8) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.accepted = reader.readBoolean(); if (count == 1) return value;
            value.protocolHash = reader.readString(); if (count == 2) return value;
            value.contentHash = reader.readString(); if (count == 3) return value;
            value.message = reader.readString(); if (count == 4) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 5) return value;
            value.serverTick = reader.readInt64(); if (count == 6) return value;
            value.operationId = reader.readGuid(); if (count == 7) return value;
            value.samples = reader.readArray(reader => reader.readInt64()); if (count == 8) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (HelloResult | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (HelloResult | null)[] | null {
        return reader.readArray(reader => HelloResult.deserializeCore(reader));
    }
}
