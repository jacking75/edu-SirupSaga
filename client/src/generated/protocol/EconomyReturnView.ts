import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { InventoryItemView } from "./InventoryItemView.js";

export class EconomyReturnView {
    returnId: string;
    item: InventoryItemView | null;

    constructor() {
        this.returnId = "00000000-0000-0000-0000-000000000000";
        this.item = null;

    }

    static serialize(value: EconomyReturnView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: EconomyReturnView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(2);
        writer.writeGuid(value.returnId);
        InventoryItemView.serializeCore(writer, value.item);

    }

    static serializeArray(value: (EconomyReturnView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (EconomyReturnView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => EconomyReturnView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): EconomyReturnView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): EconomyReturnView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new EconomyReturnView();
        if (count == 2) {
            value.returnId = reader.readGuid();
            value.item = InventoryItemView.deserializeCore(reader);

        }
        else if (count > 2) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.returnId = reader.readGuid(); if (count == 1) return value;
            value.item = InventoryItemView.deserializeCore(reader); if (count == 2) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (EconomyReturnView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (EconomyReturnView | null)[] | null {
        return reader.readArray(reader => EconomyReturnView.deserializeCore(reader));
    }
}
