import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class WorldAdminPropertyView {
    key: string | null;
    value: string | null;

    constructor() {
        this.key = null;
        this.value = null;

    }

    static serialize(value: WorldAdminPropertyView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: WorldAdminPropertyView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(2);
        writer.writeString(value.key);
        writer.writeString(value.value);

    }

    static serializeArray(value: (WorldAdminPropertyView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (WorldAdminPropertyView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => WorldAdminPropertyView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): WorldAdminPropertyView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): WorldAdminPropertyView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new WorldAdminPropertyView();
        if (count == 2) {
            value.key = reader.readString();
            value.value = reader.readString();

        }
        else if (count > 2) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.key = reader.readString(); if (count == 1) return value;
            value.value = reader.readString(); if (count == 2) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (WorldAdminPropertyView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (WorldAdminPropertyView | null)[] | null {
        return reader.readArray(reader => WorldAdminPropertyView.deserializeCore(reader));
    }
}
