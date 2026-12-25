import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class NpcMarkupView {
    kind: string | null;
    text: string | null;
    value: number;

    constructor() {
        this.kind = null;
        this.text = null;
        this.value = 0;

    }

    static serialize(value: NpcMarkupView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: NpcMarkupView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(3);
        writer.writeString(value.kind);
        writer.writeString(value.text);
        writer.writeInt32(value.value);

    }

    static serializeArray(value: (NpcMarkupView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (NpcMarkupView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => NpcMarkupView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): NpcMarkupView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): NpcMarkupView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new NpcMarkupView();
        if (count == 3) {
            value.kind = reader.readString();
            value.text = reader.readString();
            value.value = reader.readInt32();

        }
        else if (count > 3) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.kind = reader.readString(); if (count == 1) return value;
            value.text = reader.readString(); if (count == 2) return value;
            value.value = reader.readInt32(); if (count == 3) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (NpcMarkupView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (NpcMarkupView | null)[] | null {
        return reader.readArray(reader => NpcMarkupView.deserializeCore(reader));
    }
}
