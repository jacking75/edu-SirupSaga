import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class BaselineRequest {
    baselineId: bigint;

    constructor() {
        this.baselineId = 0n;

    }

    static serialize(value: BaselineRequest | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: BaselineRequest | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(1);
        writer.writeInt64(value.baselineId);

    }

    static serializeArray(value: (BaselineRequest | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (BaselineRequest | null)[] | null): void {
        writer.writeArray(value, (writer, x) => BaselineRequest.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): BaselineRequest | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): BaselineRequest | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new BaselineRequest();
        if (count == 1) {
            value.baselineId = reader.readInt64();

        }
        else if (count > 1) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.baselineId = reader.readInt64(); if (count == 1) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (BaselineRequest | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (BaselineRequest | null)[] | null {
        return reader.readArray(reader => BaselineRequest.deserializeCore(reader));
    }
}
