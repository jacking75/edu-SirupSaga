import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class WorldNoticeView {
    noticeId: string;
    channelId: number;
    kind: string | null;
    text: string | null;
    createdAt: bigint;

    constructor() {
        this.noticeId = "00000000-0000-0000-0000-000000000000";
        this.channelId = 0;
        this.kind = null;
        this.text = null;
        this.createdAt = 0n;

    }

    static serialize(value: WorldNoticeView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: WorldNoticeView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(5);
        writer.writeGuid(value.noticeId);
        writer.writeInt32(value.channelId);
        writer.writeString(value.kind);
        writer.writeString(value.text);
        writer.writeInt64(value.createdAt);

    }

    static serializeArray(value: (WorldNoticeView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (WorldNoticeView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => WorldNoticeView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): WorldNoticeView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): WorldNoticeView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new WorldNoticeView();
        if (count == 5) {
            value.noticeId = reader.readGuid();
            value.channelId = reader.readInt32();
            value.kind = reader.readString();
            value.text = reader.readString();
            value.createdAt = reader.readInt64();

        }
        else if (count > 5) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.noticeId = reader.readGuid(); if (count == 1) return value;
            value.channelId = reader.readInt32(); if (count == 2) return value;
            value.kind = reader.readString(); if (count == 3) return value;
            value.text = reader.readString(); if (count == 4) return value;
            value.createdAt = reader.readInt64(); if (count == 5) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (WorldNoticeView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (WorldNoticeView | null)[] | null {
        return reader.readArray(reader => WorldNoticeView.deserializeCore(reader));
    }
}
