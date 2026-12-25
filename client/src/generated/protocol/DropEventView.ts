import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class DropEventView {
    dropId: string;
    phase: number;
    fromX: number;
    fromY: number;
    x: number;
    y: number;
    pickerSlot: number;
    pickerGeneration: number;

    constructor() {
        this.dropId = "00000000-0000-0000-0000-000000000000";
        this.phase = 0;
        this.fromX = 0;
        this.fromY = 0;
        this.x = 0;
        this.y = 0;
        this.pickerSlot = 0;
        this.pickerGeneration = 0;

    }

    static serialize(value: DropEventView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: DropEventView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(8);
        writer.writeGuid(value.dropId);
        writer.writeInt32(value.phase);
        writer.writeInt32(value.fromX);
        writer.writeInt32(value.fromY);
        writer.writeInt32(value.x);
        writer.writeInt32(value.y);
        writer.writeInt32(value.pickerSlot);
        writer.writeInt32(value.pickerGeneration);

    }

    static serializeArray(value: (DropEventView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (DropEventView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => DropEventView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): DropEventView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): DropEventView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new DropEventView();
        if (count == 8) {
            value.dropId = reader.readGuid();
            value.phase = reader.readInt32();
            value.fromX = reader.readInt32();
            value.fromY = reader.readInt32();
            value.x = reader.readInt32();
            value.y = reader.readInt32();
            value.pickerSlot = reader.readInt32();
            value.pickerGeneration = reader.readInt32();

        }
        else if (count > 8) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.dropId = reader.readGuid(); if (count == 1) return value;
            value.phase = reader.readInt32(); if (count == 2) return value;
            value.fromX = reader.readInt32(); if (count == 3) return value;
            value.fromY = reader.readInt32(); if (count == 4) return value;
            value.x = reader.readInt32(); if (count == 5) return value;
            value.y = reader.readInt32(); if (count == 6) return value;
            value.pickerSlot = reader.readInt32(); if (count == 7) return value;
            value.pickerGeneration = reader.readInt32(); if (count == 8) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (DropEventView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (DropEventView | null)[] | null {
        return reader.readArray(reader => DropEventView.deserializeCore(reader));
    }
}
