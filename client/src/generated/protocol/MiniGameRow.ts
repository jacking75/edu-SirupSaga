import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class MiniGameRow {
    cells: number[] | null;

    constructor() {
        this.cells = null;

    }

    static serialize(value: MiniGameRow | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: MiniGameRow | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(1);
        writer.writeArray(value.cells, (writer, x) => writer.writeInt32(x));

    }

    static serializeArray(value: (MiniGameRow | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (MiniGameRow | null)[] | null): void {
        writer.writeArray(value, (writer, x) => MiniGameRow.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): MiniGameRow | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): MiniGameRow | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new MiniGameRow();
        if (count == 1) {
            value.cells = reader.readArray(reader => reader.readInt32());

        }
        else if (count > 1) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.cells = reader.readArray(reader => reader.readInt32()); if (count == 1) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (MiniGameRow | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (MiniGameRow | null)[] | null {
        return reader.readArray(reader => MiniGameRow.deserializeCore(reader));
    }
}
