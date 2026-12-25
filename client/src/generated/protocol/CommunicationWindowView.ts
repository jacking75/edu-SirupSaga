import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { CommunicationMemberView } from "./CommunicationMemberView.js";
import { RoomChatView } from "./RoomChatView.js";

export class CommunicationWindowView {
    windowId: string;
    revision: bigint;
    members: (CommunicationMemberView | null)[] | null;
    invitees: string[] | null;
    chats: (RoomChatView | null)[] | null;

    constructor() {
        this.windowId = "00000000-0000-0000-0000-000000000000";
        this.revision = 0n;
        this.members = null;
        this.invitees = null;
        this.chats = null;

    }

    static serialize(value: CommunicationWindowView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: CommunicationWindowView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(5);
        writer.writeGuid(value.windowId);
        writer.writeInt64(value.revision);
        writer.writeArray(value.members, (writer, x) => CommunicationMemberView.serializeCore(writer, x));
        writer.writeArray(value.invitees, (writer, x) => writer.writeGuid(x));
        writer.writeArray(value.chats, (writer, x) => RoomChatView.serializeCore(writer, x));

    }

    static serializeArray(value: (CommunicationWindowView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (CommunicationWindowView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => CommunicationWindowView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): CommunicationWindowView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): CommunicationWindowView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new CommunicationWindowView();
        if (count == 5) {
            value.windowId = reader.readGuid();
            value.revision = reader.readInt64();
            value.members = reader.readArray(reader => CommunicationMemberView.deserializeCore(reader));
            value.invitees = reader.readArray(reader => reader.readGuid());
            value.chats = reader.readArray(reader => RoomChatView.deserializeCore(reader));

        }
        else if (count > 5) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.windowId = reader.readGuid(); if (count == 1) return value;
            value.revision = reader.readInt64(); if (count == 2) return value;
            value.members = reader.readArray(reader => CommunicationMemberView.deserializeCore(reader)); if (count == 3) return value;
            value.invitees = reader.readArray(reader => reader.readGuid()); if (count == 4) return value;
            value.chats = reader.readArray(reader => RoomChatView.deserializeCore(reader)); if (count == 5) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (CommunicationWindowView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (CommunicationWindowView | null)[] | null {
        return reader.readArray(reader => CommunicationWindowView.deserializeCore(reader));
    }
}
