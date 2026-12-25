import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class RoomSeatView {
    characterId: string;
    name: string | null;
    ready: boolean;
    exitRequested: boolean;

    constructor() {
        this.characterId = "00000000-0000-0000-0000-000000000000";
        this.name = null;
        this.ready = false;
        this.exitRequested = false;

    }

    static serialize(value: RoomSeatView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: RoomSeatView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(4);
        writer.writeGuid(value.characterId);
        writer.writeString(value.name);
        writer.writeBoolean(value.ready);
        writer.writeBoolean(value.exitRequested);

    }

    static serializeArray(value: (RoomSeatView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (RoomSeatView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => RoomSeatView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): RoomSeatView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): RoomSeatView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new RoomSeatView();
        if (count == 4) {
            value.characterId = reader.readGuid();
            value.name = reader.readString();
            value.ready = reader.readBoolean();
            value.exitRequested = reader.readBoolean();

        }
        else if (count > 4) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.characterId = reader.readGuid(); if (count == 1) return value;
            value.name = reader.readString(); if (count == 2) return value;
            value.ready = reader.readBoolean(); if (count == 3) return value;
            value.exitRequested = reader.readBoolean(); if (count == 4) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (RoomSeatView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (RoomSeatView | null)[] | null {
        return reader.readArray(reader => RoomSeatView.deserializeCore(reader));
    }
}
