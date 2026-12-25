import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class ProtocolError {
    code: string | null;
    message: string | null;

    constructor() {
        this.code = null;
        this.message = null;

    }

    static serialize(value: ProtocolError | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: ProtocolError | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(2);
        writer.writeString(value.code);
        writer.writeString(value.message);

    }

    static serializeArray(value: (ProtocolError | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (ProtocolError | null)[] | null): void {
        writer.writeArray(value, (writer, x) => ProtocolError.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): ProtocolError | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): ProtocolError | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new ProtocolError();
        if (count == 2) {
            value.code = reader.readString();
            value.message = reader.readString();

        }
        else if (count > 2) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.code = reader.readString(); if (count == 1) return value;
            value.message = reader.readString(); if (count == 2) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (ProtocolError | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (ProtocolError | null)[] | null {
        return reader.readArray(reader => ProtocolError.deserializeCore(reader));
    }
}
