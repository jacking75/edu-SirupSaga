import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { QuestKillView } from "./QuestKillView.js";

export class QuestStateView {
    questId: number;
    status: number;
    record: string | null;
    generation: bigint;
    completedAt: bigint;
    kills: (QuestKillView | null)[] | null;

    constructor() {
        this.questId = 0;
        this.status = 0;
        this.record = null;
        this.generation = 0n;
        this.completedAt = 0n;
        this.kills = null;

    }

    static serialize(value: QuestStateView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: QuestStateView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(6);
        writer.writeInt32(value.questId);
        writer.writeInt32(value.status);
        writer.writeString(value.record);
        writer.writeInt64(value.generation);
        writer.writeInt64(value.completedAt);
        writer.writeArray(value.kills, (writer, x) => QuestKillView.serializeCore(writer, x));

    }

    static serializeArray(value: (QuestStateView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (QuestStateView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => QuestStateView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): QuestStateView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): QuestStateView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new QuestStateView();
        if (count == 6) {
            value.questId = reader.readInt32();
            value.status = reader.readInt32();
            value.record = reader.readString();
            value.generation = reader.readInt64();
            value.completedAt = reader.readInt64();
            value.kills = reader.readArray(reader => QuestKillView.deserializeCore(reader));

        }
        else if (count > 6) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.questId = reader.readInt32(); if (count == 1) return value;
            value.status = reader.readInt32(); if (count == 2) return value;
            value.record = reader.readString(); if (count == 3) return value;
            value.generation = reader.readInt64(); if (count == 4) return value;
            value.completedAt = reader.readInt64(); if (count == 5) return value;
            value.kills = reader.readArray(reader => QuestKillView.deserializeCore(reader)); if (count == 6) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (QuestStateView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (QuestStateView | null)[] | null {
        return reader.readArray(reader => QuestStateView.deserializeCore(reader));
    }
}
