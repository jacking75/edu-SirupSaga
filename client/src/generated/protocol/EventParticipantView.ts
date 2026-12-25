import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class EventParticipantView {
    characterId: string;
    name: string | null;
    mapId: number;
    present: boolean;

    constructor() {
        this.characterId = "00000000-0000-0000-0000-000000000000";
        this.name = null;
        this.mapId = 0;
        this.present = false;

    }

    static serialize(value: EventParticipantView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: EventParticipantView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(4);
        writer.writeGuid(value.characterId);
        writer.writeString(value.name);
        writer.writeInt32(value.mapId);
        writer.writeBoolean(value.present);

    }

    static serializeArray(value: (EventParticipantView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (EventParticipantView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => EventParticipantView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): EventParticipantView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): EventParticipantView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new EventParticipantView();
        if (count == 4) {
            value.characterId = reader.readGuid();
            value.name = reader.readString();
            value.mapId = reader.readInt32();
            value.present = reader.readBoolean();

        }
        else if (count > 4) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.characterId = reader.readGuid(); if (count == 1) return value;
            value.name = reader.readString(); if (count == 2) return value;
            value.mapId = reader.readInt32(); if (count == 3) return value;
            value.present = reader.readBoolean(); if (count == 4) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (EventParticipantView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (EventParticipantView | null)[] | null {
        return reader.readArray(reader => EventParticipantView.deserializeCore(reader));
    }
}
