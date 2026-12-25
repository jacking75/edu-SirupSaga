import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class Hello {
    protocolHash: string | null;
    contentHash: string | null;
    label: string | null;
    operationId: string;
    clientTime: bigint;
    samples: bigint[] | null;

    constructor() {
        this.protocolHash = null;
        this.contentHash = null;
        this.label = null;
        this.operationId = "00000000-0000-0000-0000-000000000000";
        this.clientTime = 0n;
        this.samples = null;

    }

    static serialize(value: Hello | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: Hello | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(6);
        writer.writeString(value.protocolHash);
        writer.writeString(value.contentHash);
        writer.writeString(value.label);
        writer.writeGuid(value.operationId);
        writer.writeInt64(value.clientTime);
        writer.writeArray(value.samples, (writer, x) => writer.writeInt64(x));

    }

    static serializeArray(value: (Hello | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (Hello | null)[] | null): void {
        writer.writeArray(value, (writer, x) => Hello.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): Hello | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): Hello | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new Hello();
        if (count == 6) {
            value.protocolHash = reader.readString();
            value.contentHash = reader.readString();
            value.label = reader.readString();
            value.operationId = reader.readGuid();
            value.clientTime = reader.readInt64();
            value.samples = reader.readArray(reader => reader.readInt64());

        }
        else if (count > 6) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.protocolHash = reader.readString(); if (count == 1) return value;
            value.contentHash = reader.readString(); if (count == 2) return value;
            value.label = reader.readString(); if (count == 3) return value;
            value.operationId = reader.readGuid(); if (count == 4) return value;
            value.clientTime = reader.readInt64(); if (count == 5) return value;
            value.samples = reader.readArray(reader => reader.readInt64()); if (count == 6) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (Hello | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (Hello | null)[] | null {
        return reader.readArray(reader => Hello.deserializeCore(reader));
    }
}
