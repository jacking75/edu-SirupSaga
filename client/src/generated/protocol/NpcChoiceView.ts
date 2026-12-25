import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class NpcChoiceView {
    id: number;
    label: string | null;
    value: number;

    constructor() {
        this.id = 0;
        this.label = null;
        this.value = 0;

    }

    static serialize(value: NpcChoiceView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: NpcChoiceView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(3);
        writer.writeInt32(value.id);
        writer.writeString(value.label);
        writer.writeInt32(value.value);

    }

    static serializeArray(value: (NpcChoiceView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (NpcChoiceView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => NpcChoiceView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): NpcChoiceView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): NpcChoiceView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new NpcChoiceView();
        if (count == 3) {
            value.id = reader.readInt32();
            value.label = reader.readString();
            value.value = reader.readInt32();

        }
        else if (count > 3) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.id = reader.readInt32(); if (count == 1) return value;
            value.label = reader.readString(); if (count == 2) return value;
            value.value = reader.readInt32(); if (count == 3) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (NpcChoiceView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (NpcChoiceView | null)[] | null {
        return reader.readArray(reader => NpcChoiceView.deserializeCore(reader));
    }
}
