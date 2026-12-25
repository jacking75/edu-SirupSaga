import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class AttackUse {
    attackId: string;
    attackSequence: bigint;
    targetSlot: number;
    targetGeneration: number;
    direction: number;
    kind: number;
    mapId: number;
    baselineId: bigint;
    sessionGeneration: bigint;
    ownerEpoch: bigint;

    constructor() {
        this.attackId = "00000000-0000-0000-0000-000000000000";
        this.attackSequence = 0n;
        this.targetSlot = 0;
        this.targetGeneration = 0;
        this.direction = 0;
        this.kind = 0;
        this.mapId = 0;
        this.baselineId = 0n;
        this.sessionGeneration = 0n;
        this.ownerEpoch = 0n;

    }

    static serialize(value: AttackUse | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: AttackUse | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(10);
        writer.writeGuid(value.attackId);
        writer.writeInt64(value.attackSequence);
        writer.writeInt32(value.targetSlot);
        writer.writeInt32(value.targetGeneration);
        writer.writeInt32(value.direction);
        writer.writeInt32(value.kind);
        writer.writeInt32(value.mapId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt64(value.ownerEpoch);

    }

    static serializeArray(value: (AttackUse | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (AttackUse | null)[] | null): void {
        writer.writeArray(value, (writer, x) => AttackUse.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): AttackUse | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): AttackUse | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new AttackUse();
        if (count == 10) {
            value.attackId = reader.readGuid();
            value.attackSequence = reader.readInt64();
            value.targetSlot = reader.readInt32();
            value.targetGeneration = reader.readInt32();
            value.direction = reader.readInt32();
            value.kind = reader.readInt32();
            value.mapId = reader.readInt32();
            value.baselineId = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.ownerEpoch = reader.readInt64();

        }
        else if (count > 10) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.attackId = reader.readGuid(); if (count == 1) return value;
            value.attackSequence = reader.readInt64(); if (count == 2) return value;
            value.targetSlot = reader.readInt32(); if (count == 3) return value;
            value.targetGeneration = reader.readInt32(); if (count == 4) return value;
            value.direction = reader.readInt32(); if (count == 5) return value;
            value.kind = reader.readInt32(); if (count == 6) return value;
            value.mapId = reader.readInt32(); if (count == 7) return value;
            value.baselineId = reader.readInt64(); if (count == 8) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 9) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 10) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (AttackUse | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (AttackUse | null)[] | null {
        return reader.readArray(reader => AttackUse.deserializeCore(reader));
    }
}
