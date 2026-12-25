import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class RoomInvitationView {
    roomId: string;
    generation: bigint;
    fromId: string;
    fromName: string | null;
    title: string | null;

    constructor() {
        this.roomId = "00000000-0000-0000-0000-000000000000";
        this.generation = 0n;
        this.fromId = "00000000-0000-0000-0000-000000000000";
        this.fromName = null;
        this.title = null;

    }

    static serialize(value: RoomInvitationView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: RoomInvitationView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(5);
        writer.writeGuid(value.roomId);
        writer.writeInt64(value.generation);
        writer.writeGuid(value.fromId);
        writer.writeString(value.fromName);
        writer.writeString(value.title);

    }

    static serializeArray(value: (RoomInvitationView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (RoomInvitationView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => RoomInvitationView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): RoomInvitationView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): RoomInvitationView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new RoomInvitationView();
        if (count == 5) {
            value.roomId = reader.readGuid();
            value.generation = reader.readInt64();
            value.fromId = reader.readGuid();
            value.fromName = reader.readString();
            value.title = reader.readString();

        }
        else if (count > 5) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.roomId = reader.readGuid(); if (count == 1) return value;
            value.generation = reader.readInt64(); if (count == 2) return value;
            value.fromId = reader.readGuid(); if (count == 3) return value;
            value.fromName = reader.readString(); if (count == 4) return value;
            value.title = reader.readString(); if (count == 5) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (RoomInvitationView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (RoomInvitationView | null)[] | null {
        return reader.readArray(reader => RoomInvitationView.deserializeCore(reader));
    }
}
