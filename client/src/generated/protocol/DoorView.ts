import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class DoorView {
    instanceId: string;
    ownerCharacterId: string;
    canUse: boolean;
    mapId: number;
    x: number;
    y: number;
    targetMapId: number;
    expiresAt: bigint;

    constructor() {
        this.instanceId = "00000000-0000-0000-0000-000000000000";
        this.ownerCharacterId = "00000000-0000-0000-0000-000000000000";
        this.canUse = false;
        this.mapId = 0;
        this.x = 0;
        this.y = 0;
        this.targetMapId = 0;
        this.expiresAt = 0n;

    }

    static serialize(value: DoorView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: DoorView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(8);
        writer.writeGuid(value.instanceId);
        writer.writeGuid(value.ownerCharacterId);
        writer.writeBoolean(value.canUse);
        writer.writeInt32(value.mapId);
        writer.writeInt32(value.x);
        writer.writeInt32(value.y);
        writer.writeInt32(value.targetMapId);
        writer.writeInt64(value.expiresAt);

    }

    static serializeArray(value: (DoorView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (DoorView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => DoorView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): DoorView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): DoorView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new DoorView();
        if (count == 8) {
            value.instanceId = reader.readGuid();
            value.ownerCharacterId = reader.readGuid();
            value.canUse = reader.readBoolean();
            value.mapId = reader.readInt32();
            value.x = reader.readInt32();
            value.y = reader.readInt32();
            value.targetMapId = reader.readInt32();
            value.expiresAt = reader.readInt64();

        }
        else if (count > 8) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.instanceId = reader.readGuid(); if (count == 1) return value;
            value.ownerCharacterId = reader.readGuid(); if (count == 2) return value;
            value.canUse = reader.readBoolean(); if (count == 3) return value;
            value.mapId = reader.readInt32(); if (count == 4) return value;
            value.x = reader.readInt32(); if (count == 5) return value;
            value.y = reader.readInt32(); if (count == 6) return value;
            value.targetMapId = reader.readInt32(); if (count == 7) return value;
            value.expiresAt = reader.readInt64(); if (count == 8) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (DoorView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (DoorView | null)[] | null {
        return reader.readArray(reader => DoorView.deserializeCore(reader));
    }
}
