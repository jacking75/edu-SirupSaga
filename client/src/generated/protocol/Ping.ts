import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class Ping {
    clientTime: bigint;
    operationId: string;
    label: string | null;
    samples: bigint[] | null;

    constructor() {
        this.clientTime = 0n;
        this.operationId = "00000000-0000-0000-0000-000000000000";
        this.label = null;
        this.samples = null;

    }

    static serialize(value: Ping | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: Ping | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(4);
        writer.writeInt64(value.clientTime);
        writer.writeGuid(value.operationId);
        writer.writeString(value.label);
        writer.writeArray(value.samples, (writer, x) => writer.writeInt64(x));

    }

    static serializeArray(value: (Ping | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (Ping | null)[] | null): void {
        writer.writeArray(value, (writer, x) => Ping.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): Ping | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): Ping | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new Ping();
        if (count == 4) {
            value.clientTime = reader.readInt64();
            value.operationId = reader.readGuid();
            value.label = reader.readString();
            value.samples = reader.readArray(reader => reader.readInt64());

        }
        else if (count > 4) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.clientTime = reader.readInt64(); if (count == 1) return value;
            value.operationId = reader.readGuid(); if (count == 2) return value;
            value.label = reader.readString(); if (count == 3) return value;
            value.samples = reader.readArray(reader => reader.readInt64()); if (count == 4) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (Ping | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (Ping | null)[] | null {
        return reader.readArray(reader => Ping.deserializeCore(reader));
    }
}
