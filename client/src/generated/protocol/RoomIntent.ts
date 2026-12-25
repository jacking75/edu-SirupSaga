import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class RoomIntent {
    operationId: string;
    action: number;
    roomId: string;
    generation: bigint;
    expectedRevision: bigint;
    kind: number;
    boardType: number;
    title: string | null;
    password: string | null;
    targetId: string;
    targetName: string | null;
    x: number;
    y: number;
    card: number;
    accept: boolean;
    text: string | null;

    constructor() {
        this.operationId = "00000000-0000-0000-0000-000000000000";
        this.action = 0;
        this.roomId = "00000000-0000-0000-0000-000000000000";
        this.generation = 0n;
        this.expectedRevision = 0n;
        this.kind = 0;
        this.boardType = 0;
        this.title = null;
        this.password = null;
        this.targetId = "00000000-0000-0000-0000-000000000000";
        this.targetName = null;
        this.x = 0;
        this.y = 0;
        this.card = 0;
        this.accept = false;
        this.text = null;

    }

    static serialize(value: RoomIntent | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: RoomIntent | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(16);
        writer.writeGuid(value.operationId);
        writer.writeInt32(value.action);
        writer.writeGuid(value.roomId);
        writer.writeInt64(value.generation);
        writer.writeInt64(value.expectedRevision);
        writer.writeInt32(value.kind);
        writer.writeInt32(value.boardType);
        writer.writeString(value.title);
        writer.writeString(value.password);
        writer.writeGuid(value.targetId);
        writer.writeString(value.targetName);
        writer.writeInt32(value.x);
        writer.writeInt32(value.y);
        writer.writeInt32(value.card);
        writer.writeBoolean(value.accept);
        writer.writeString(value.text);

    }

    static serializeArray(value: (RoomIntent | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (RoomIntent | null)[] | null): void {
        writer.writeArray(value, (writer, x) => RoomIntent.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): RoomIntent | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): RoomIntent | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new RoomIntent();
        if (count == 16) {
            value.operationId = reader.readGuid();
            value.action = reader.readInt32();
            value.roomId = reader.readGuid();
            value.generation = reader.readInt64();
            value.expectedRevision = reader.readInt64();
            value.kind = reader.readInt32();
            value.boardType = reader.readInt32();
            value.title = reader.readString();
            value.password = reader.readString();
            value.targetId = reader.readGuid();
            value.targetName = reader.readString();
            value.x = reader.readInt32();
            value.y = reader.readInt32();
            value.card = reader.readInt32();
            value.accept = reader.readBoolean();
            value.text = reader.readString();

        }
        else if (count > 16) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.operationId = reader.readGuid(); if (count == 1) return value;
            value.action = reader.readInt32(); if (count == 2) return value;
            value.roomId = reader.readGuid(); if (count == 3) return value;
            value.generation = reader.readInt64(); if (count == 4) return value;
            value.expectedRevision = reader.readInt64(); if (count == 5) return value;
            value.kind = reader.readInt32(); if (count == 6) return value;
            value.boardType = reader.readInt32(); if (count == 7) return value;
            value.title = reader.readString(); if (count == 8) return value;
            value.password = reader.readString(); if (count == 9) return value;
            value.targetId = reader.readGuid(); if (count == 10) return value;
            value.targetName = reader.readString(); if (count == 11) return value;
            value.x = reader.readInt32(); if (count == 12) return value;
            value.y = reader.readInt32(); if (count == 13) return value;
            value.card = reader.readInt32(); if (count == 14) return value;
            value.accept = reader.readBoolean(); if (count == 15) return value;
            value.text = reader.readString(); if (count == 16) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (RoomIntent | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (RoomIntent | null)[] | null {
        return reader.readArray(reader => RoomIntent.deserializeCore(reader));
    }
}
