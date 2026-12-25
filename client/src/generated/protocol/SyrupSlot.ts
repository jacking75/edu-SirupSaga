import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class SyrupSlot {
    id: number;
    footholdId: number;
    x1: number;
    x2: number;
    y: number;
    leftBankId: number;
    rightBankId: number;

    constructor() {
        this.id = 0;
        this.footholdId = 0;
        this.x1 = 0;
        this.x2 = 0;
        this.y = 0;
        this.leftBankId = 0;
        this.rightBankId = 0;

    }

    static serialize(value: SyrupSlot | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: SyrupSlot | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(7);
        writer.writeInt32(value.id);
        writer.writeInt32(value.footholdId);
        writer.writeInt32(value.x1);
        writer.writeInt32(value.x2);
        writer.writeInt32(value.y);
        writer.writeInt32(value.leftBankId);
        writer.writeInt32(value.rightBankId);

    }

    static serializeArray(value: (SyrupSlot | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (SyrupSlot | null)[] | null): void {
        writer.writeArray(value, (writer, x) => SyrupSlot.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): SyrupSlot | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): SyrupSlot | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new SyrupSlot();
        if (count == 7) {
            value.id = reader.readInt32();
            value.footholdId = reader.readInt32();
            value.x1 = reader.readInt32();
            value.x2 = reader.readInt32();
            value.y = reader.readInt32();
            value.leftBankId = reader.readInt32();
            value.rightBankId = reader.readInt32();

        }
        else if (count > 7) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.id = reader.readInt32(); if (count == 1) return value;
            value.footholdId = reader.readInt32(); if (count == 2) return value;
            value.x1 = reader.readInt32(); if (count == 3) return value;
            value.x2 = reader.readInt32(); if (count == 4) return value;
            value.y = reader.readInt32(); if (count == 5) return value;
            value.leftBankId = reader.readInt32(); if (count == 6) return value;
            value.rightBankId = reader.readInt32(); if (count == 7) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (SyrupSlot | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (SyrupSlot | null)[] | null {
        return reader.readArray(reader => SyrupSlot.deserializeCore(reader));
    }
}
