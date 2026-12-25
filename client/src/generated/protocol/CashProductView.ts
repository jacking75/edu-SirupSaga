import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class CashProductView {
    sn: number;
    itemId: number;
    name: string | null;
    price: number;
    count: number;
    periodDays: number;
    packageItems: number[] | null;

    constructor() {
        this.sn = 0;
        this.itemId = 0;
        this.name = null;
        this.price = 0;
        this.count = 0;
        this.periodDays = 0;
        this.packageItems = null;

    }

    static serialize(value: CashProductView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: CashProductView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(7);
        writer.writeInt32(value.sn);
        writer.writeInt32(value.itemId);
        writer.writeString(value.name);
        writer.writeInt32(value.price);
        writer.writeInt32(value.count);
        writer.writeInt32(value.periodDays);
        writer.writeArray(value.packageItems, (writer, x) => writer.writeInt32(x));

    }

    static serializeArray(value: (CashProductView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (CashProductView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => CashProductView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): CashProductView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): CashProductView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new CashProductView();
        if (count == 7) {
            value.sn = reader.readInt32();
            value.itemId = reader.readInt32();
            value.name = reader.readString();
            value.price = reader.readInt32();
            value.count = reader.readInt32();
            value.periodDays = reader.readInt32();
            value.packageItems = reader.readArray(reader => reader.readInt32());

        }
        else if (count > 7) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.sn = reader.readInt32(); if (count == 1) return value;
            value.itemId = reader.readInt32(); if (count == 2) return value;
            value.name = reader.readString(); if (count == 3) return value;
            value.price = reader.readInt32(); if (count == 4) return value;
            value.count = reader.readInt32(); if (count == 5) return value;
            value.periodDays = reader.readInt32(); if (count == 6) return value;
            value.packageItems = reader.readArray(reader => reader.readInt32()); if (count == 7) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (CashProductView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (CashProductView | null)[] | null {
        return reader.readArray(reader => CashProductView.deserializeCore(reader));
    }
}
