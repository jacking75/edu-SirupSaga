import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class ActorEquipment {
    slot: number;
    itemId: number;

    constructor() {
        this.slot = 0;
        this.itemId = 0;

    }

    static serialize(value: ActorEquipment | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: ActorEquipment | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(2);
        writer.writeInt32(value.slot);
        writer.writeInt32(value.itemId);

    }

    static serializeArray(value: (ActorEquipment | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (ActorEquipment | null)[] | null): void {
        writer.writeArray(value, (writer, x) => ActorEquipment.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): ActorEquipment | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): ActorEquipment | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new ActorEquipment();
        if (count == 2) {
            value.slot = reader.readInt32();
            value.itemId = reader.readInt32();

        }
        else if (count > 2) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.slot = reader.readInt32(); if (count == 1) return value;
            value.itemId = reader.readInt32(); if (count == 2) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (ActorEquipment | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (ActorEquipment | null)[] | null {
        return reader.readArray(reader => ActorEquipment.deserializeCore(reader));
    }
}
