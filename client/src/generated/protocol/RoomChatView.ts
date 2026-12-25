import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class RoomChatView {
    messageId: string;
    characterId: string;
    name: string | null;
    text: string | null;

    constructor() {
        this.messageId = "00000000-0000-0000-0000-000000000000";
        this.characterId = "00000000-0000-0000-0000-000000000000";
        this.name = null;
        this.text = null;

    }

    static serialize(value: RoomChatView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: RoomChatView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(4);
        writer.writeGuid(value.messageId);
        writer.writeGuid(value.characterId);
        writer.writeString(value.name);
        writer.writeString(value.text);

    }

    static serializeArray(value: (RoomChatView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (RoomChatView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => RoomChatView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): RoomChatView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): RoomChatView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new RoomChatView();
        if (count == 4) {
            value.messageId = reader.readGuid();
            value.characterId = reader.readGuid();
            value.name = reader.readString();
            value.text = reader.readString();

        }
        else if (count > 4) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.messageId = reader.readGuid(); if (count == 1) return value;
            value.characterId = reader.readGuid(); if (count == 2) return value;
            value.name = reader.readString(); if (count == 3) return value;
            value.text = reader.readString(); if (count == 4) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (RoomChatView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (RoomChatView | null)[] | null {
        return reader.readArray(reader => RoomChatView.deserializeCore(reader));
    }
}
