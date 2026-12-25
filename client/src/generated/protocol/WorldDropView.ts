import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class WorldDropView {
    dropId: string;
    ownerCharacterId: string;
    isMesos: boolean;
    itemId: number;
    quantity: bigint;
    x: number;
    y: number;
    ownerUntil: bigint;
    expiresAt: bigint;

    constructor() {
        this.dropId = "00000000-0000-0000-0000-000000000000";
        this.ownerCharacterId = "00000000-0000-0000-0000-000000000000";
        this.isMesos = false;
        this.itemId = 0;
        this.quantity = 0n;
        this.x = 0;
        this.y = 0;
        this.ownerUntil = 0n;
        this.expiresAt = 0n;

    }

    static serialize(value: WorldDropView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: WorldDropView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(9);
        writer.writeGuid(value.dropId);
        writer.writeGuid(value.ownerCharacterId);
        writer.writeBoolean(value.isMesos);
        writer.writeInt32(value.itemId);
        writer.writeInt64(value.quantity);
        writer.writeInt32(value.x);
        writer.writeInt32(value.y);
        writer.writeInt64(value.ownerUntil);
        writer.writeInt64(value.expiresAt);

    }

    static serializeArray(value: (WorldDropView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (WorldDropView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => WorldDropView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): WorldDropView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): WorldDropView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new WorldDropView();
        if (count == 9) {
            value.dropId = reader.readGuid();
            value.ownerCharacterId = reader.readGuid();
            value.isMesos = reader.readBoolean();
            value.itemId = reader.readInt32();
            value.quantity = reader.readInt64();
            value.x = reader.readInt32();
            value.y = reader.readInt32();
            value.ownerUntil = reader.readInt64();
            value.expiresAt = reader.readInt64();

        }
        else if (count > 9) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.dropId = reader.readGuid(); if (count == 1) return value;
            value.ownerCharacterId = reader.readGuid(); if (count == 2) return value;
            value.isMesos = reader.readBoolean(); if (count == 3) return value;
            value.itemId = reader.readInt32(); if (count == 4) return value;
            value.quantity = reader.readInt64(); if (count == 5) return value;
            value.x = reader.readInt32(); if (count == 6) return value;
            value.y = reader.readInt32(); if (count == 7) return value;
            value.ownerUntil = reader.readInt64(); if (count == 8) return value;
            value.expiresAt = reader.readInt64(); if (count == 9) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (WorldDropView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (WorldDropView | null)[] | null {
        return reader.readArray(reader => WorldDropView.deserializeCore(reader));
    }
}
