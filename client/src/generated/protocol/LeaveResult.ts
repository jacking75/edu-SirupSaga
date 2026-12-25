import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class LeaveResult {
    saved: boolean;

    constructor() {
        this.saved = false;

    }

    static serialize(value: LeaveResult | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: LeaveResult | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(1);
        writer.writeBoolean(value.saved);

    }

    static serializeArray(value: (LeaveResult | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (LeaveResult | null)[] | null): void {
        writer.writeArray(value, (writer, x) => LeaveResult.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): LeaveResult | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): LeaveResult | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new LeaveResult();
        if (count == 1) {
            value.saved = reader.readBoolean();

        }
        else if (count > 1) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.saved = reader.readBoolean(); if (count == 1) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (LeaveResult | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (LeaveResult | null)[] | null {
        return reader.readArray(reader => LeaveResult.deserializeCore(reader));
    }
}
