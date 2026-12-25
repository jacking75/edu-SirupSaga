import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class CashEffectView {
    operationId: string;
    itemId: number;
    text: string | null;
    sourceName: string | null;
    expiresAt: bigint;

    constructor() {
        this.operationId = "00000000-0000-0000-0000-000000000000";
        this.itemId = 0;
        this.text = null;
        this.sourceName = null;
        this.expiresAt = 0n;

    }

    static serialize(value: CashEffectView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: CashEffectView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(5);
        writer.writeGuid(value.operationId);
        writer.writeInt32(value.itemId);
        writer.writeString(value.text);
        writer.writeString(value.sourceName);
        writer.writeInt64(value.expiresAt);

    }

    static serializeArray(value: (CashEffectView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (CashEffectView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => CashEffectView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): CashEffectView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): CashEffectView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new CashEffectView();
        if (count == 5) {
            value.operationId = reader.readGuid();
            value.itemId = reader.readInt32();
            value.text = reader.readString();
            value.sourceName = reader.readString();
            value.expiresAt = reader.readInt64();

        }
        else if (count > 5) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.operationId = reader.readGuid(); if (count == 1) return value;
            value.itemId = reader.readInt32(); if (count == 2) return value;
            value.text = reader.readString(); if (count == 3) return value;
            value.sourceName = reader.readString(); if (count == 4) return value;
            value.expiresAt = reader.readInt64(); if (count == 5) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (CashEffectView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (CashEffectView | null)[] | null {
        return reader.readArray(reader => CashEffectView.deserializeCore(reader));
    }
}
