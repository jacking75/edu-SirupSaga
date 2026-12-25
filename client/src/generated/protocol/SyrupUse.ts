import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class SyrupUse {
    mapId: number;
    baselineId: bigint;
    ownerEpoch: bigint;
    sessionGeneration: bigint;
    slotId: number;
    expectedActiveSlotId: number;

    constructor() {
        this.mapId = 0;
        this.baselineId = 0n;
        this.ownerEpoch = 0n;
        this.sessionGeneration = 0n;
        this.slotId = 0;
        this.expectedActiveSlotId = 0;

    }

    static serialize(value: SyrupUse | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: SyrupUse | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(6);
        writer.writeInt32(value.mapId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.ownerEpoch);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt32(value.slotId);
        writer.writeInt32(value.expectedActiveSlotId);

    }

    static serializeArray(value: (SyrupUse | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (SyrupUse | null)[] | null): void {
        writer.writeArray(value, (writer, x) => SyrupUse.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): SyrupUse | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): SyrupUse | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new SyrupUse();
        if (count == 6) {
            value.mapId = reader.readInt32();
            value.baselineId = reader.readInt64();
            value.ownerEpoch = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.slotId = reader.readInt32();
            value.expectedActiveSlotId = reader.readInt32();

        }
        else if (count > 6) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.mapId = reader.readInt32(); if (count == 1) return value;
            value.baselineId = reader.readInt64(); if (count == 2) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 3) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 4) return value;
            value.slotId = reader.readInt32(); if (count == 5) return value;
            value.expectedActiveSlotId = reader.readInt32(); if (count == 6) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (SyrupUse | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (SyrupUse | null)[] | null {
        return reader.readArray(reader => SyrupUse.deserializeCore(reader));
    }
}
