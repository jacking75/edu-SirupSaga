import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class PetActorView {
    ownerCharacterId: string;
    ownerSlot: number;
    ownerGeneration: bigint;
    instanceId: string;
    generation: bigint;
    name: string | null;
    itemId: number;
    level: number;
    closeness: number;
    fullness: number;
    expiresAt: bigint;
    x: number;
    y: number;

    constructor() {
        this.ownerCharacterId = "00000000-0000-0000-0000-000000000000";
        this.ownerSlot = 0;
        this.ownerGeneration = 0n;
        this.instanceId = "00000000-0000-0000-0000-000000000000";
        this.generation = 0n;
        this.name = null;
        this.itemId = 0;
        this.level = 0;
        this.closeness = 0;
        this.fullness = 0;
        this.expiresAt = 0n;
        this.x = 0;
        this.y = 0;

    }

    static serialize(value: PetActorView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: PetActorView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(13);
        writer.writeGuid(value.ownerCharacterId);
        writer.writeInt32(value.ownerSlot);
        writer.writeInt64(value.ownerGeneration);
        writer.writeGuid(value.instanceId);
        writer.writeInt64(value.generation);
        writer.writeString(value.name);
        writer.writeInt32(value.itemId);
        writer.writeInt32(value.level);
        writer.writeInt32(value.closeness);
        writer.writeInt32(value.fullness);
        writer.writeInt64(value.expiresAt);
        writer.writeInt32(value.x);
        writer.writeInt32(value.y);

    }

    static serializeArray(value: (PetActorView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (PetActorView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => PetActorView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): PetActorView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): PetActorView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new PetActorView();
        if (count == 13) {
            value.ownerCharacterId = reader.readGuid();
            value.ownerSlot = reader.readInt32();
            value.ownerGeneration = reader.readInt64();
            value.instanceId = reader.readGuid();
            value.generation = reader.readInt64();
            value.name = reader.readString();
            value.itemId = reader.readInt32();
            value.level = reader.readInt32();
            value.closeness = reader.readInt32();
            value.fullness = reader.readInt32();
            value.expiresAt = reader.readInt64();
            value.x = reader.readInt32();
            value.y = reader.readInt32();

        }
        else if (count > 13) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.ownerCharacterId = reader.readGuid(); if (count == 1) return value;
            value.ownerSlot = reader.readInt32(); if (count == 2) return value;
            value.ownerGeneration = reader.readInt64(); if (count == 3) return value;
            value.instanceId = reader.readGuid(); if (count == 4) return value;
            value.generation = reader.readInt64(); if (count == 5) return value;
            value.name = reader.readString(); if (count == 6) return value;
            value.itemId = reader.readInt32(); if (count == 7) return value;
            value.level = reader.readInt32(); if (count == 8) return value;
            value.closeness = reader.readInt32(); if (count == 9) return value;
            value.fullness = reader.readInt32(); if (count == 10) return value;
            value.expiresAt = reader.readInt64(); if (count == 11) return value;
            value.x = reader.readInt32(); if (count == 12) return value;
            value.y = reader.readInt32(); if (count == 13) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (PetActorView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (PetActorView | null)[] | null {
        return reader.readArray(reader => PetActorView.deserializeCore(reader));
    }
}
