import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class CashLockerView {
    instanceId: string;
    sn: number;
    itemId: number;
    quantity: number;
    expiresAt: bigint;

    constructor() {
        this.instanceId = "00000000-0000-0000-0000-000000000000";
        this.sn = 0;
        this.itemId = 0;
        this.quantity = 0;
        this.expiresAt = 0n;

    }

    static serialize(value: CashLockerView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: CashLockerView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(5);
        writer.writeGuid(value.instanceId);
        writer.writeInt32(value.sn);
        writer.writeInt32(value.itemId);
        writer.writeInt32(value.quantity);
        writer.writeInt64(value.expiresAt);

    }

    static serializeArray(value: (CashLockerView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (CashLockerView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => CashLockerView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): CashLockerView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): CashLockerView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new CashLockerView();
        if (count == 5) {
            value.instanceId = reader.readGuid();
            value.sn = reader.readInt32();
            value.itemId = reader.readInt32();
            value.quantity = reader.readInt32();
            value.expiresAt = reader.readInt64();

        }
        else if (count > 5) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.instanceId = reader.readGuid(); if (count == 1) return value;
            value.sn = reader.readInt32(); if (count == 2) return value;
            value.itemId = reader.readInt32(); if (count == 3) return value;
            value.quantity = reader.readInt32(); if (count == 4) return value;
            value.expiresAt = reader.readInt64(); if (count == 5) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (CashLockerView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (CashLockerView | null)[] | null {
        return reader.readArray(reader => CashLockerView.deserializeCore(reader));
    }
}
