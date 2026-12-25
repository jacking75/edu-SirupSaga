import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class InventoryCapacityView {
    equipment: number;
    use: number;
    setup: number;
    etc: number;
    cash: number;

    constructor() {
        this.equipment = 0;
        this.use = 0;
        this.setup = 0;
        this.etc = 0;
        this.cash = 0;

    }

    static serialize(value: InventoryCapacityView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: InventoryCapacityView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(5);
        writer.writeInt32(value.equipment);
        writer.writeInt32(value.use);
        writer.writeInt32(value.setup);
        writer.writeInt32(value.etc);
        writer.writeInt32(value.cash);

    }

    static serializeArray(value: (InventoryCapacityView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (InventoryCapacityView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => InventoryCapacityView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): InventoryCapacityView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): InventoryCapacityView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new InventoryCapacityView();
        if (count == 5) {
            value.equipment = reader.readInt32();
            value.use = reader.readInt32();
            value.setup = reader.readInt32();
            value.etc = reader.readInt32();
            value.cash = reader.readInt32();

        }
        else if (count > 5) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.equipment = reader.readInt32(); if (count == 1) return value;
            value.use = reader.readInt32(); if (count == 2) return value;
            value.setup = reader.readInt32(); if (count == 3) return value;
            value.etc = reader.readInt32(); if (count == 4) return value;
            value.cash = reader.readInt32(); if (count == 5) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (InventoryCapacityView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (InventoryCapacityView | null)[] | null {
        return reader.readArray(reader => InventoryCapacityView.deserializeCore(reader));
    }
}
