import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class QuestKillView {
    mobId: number;
    count: number;

    constructor() {
        this.mobId = 0;
        this.count = 0;

    }

    static serialize(value: QuestKillView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: QuestKillView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(2);
        writer.writeInt32(value.mobId);
        writer.writeInt32(value.count);

    }

    static serializeArray(value: (QuestKillView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (QuestKillView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => QuestKillView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): QuestKillView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): QuestKillView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new QuestKillView();
        if (count == 2) {
            value.mobId = reader.readInt32();
            value.count = reader.readInt32();

        }
        else if (count > 2) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.mobId = reader.readInt32(); if (count == 1) return value;
            value.count = reader.readInt32(); if (count == 2) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (QuestKillView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (QuestKillView | null)[] | null {
        return reader.readArray(reader => QuestKillView.deserializeCore(reader));
    }
}
