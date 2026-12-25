import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class MoveInput {
    inputSequence: bigint;
    clientTick: bigint;
    sessionGeneration: bigint;
    ownerEpoch: bigint;
    mapId: number;
    baselineId: bigint;
    horizontal: number;
    vertical: number;
    jump: boolean;
    dropThrough: boolean;

    constructor() {
        this.inputSequence = 0n;
        this.clientTick = 0n;
        this.sessionGeneration = 0n;
        this.ownerEpoch = 0n;
        this.mapId = 0;
        this.baselineId = 0n;
        this.horizontal = 0;
        this.vertical = 0;
        this.jump = false;
        this.dropThrough = false;

    }

    static serialize(value: MoveInput | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: MoveInput | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(10);
        writer.writeInt64(value.inputSequence);
        writer.writeInt64(value.clientTick);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt64(value.ownerEpoch);
        writer.writeInt32(value.mapId);
        writer.writeInt64(value.baselineId);
        writer.writeInt32(value.horizontal);
        writer.writeInt32(value.vertical);
        writer.writeBoolean(value.jump);
        writer.writeBoolean(value.dropThrough);

    }

    static serializeArray(value: (MoveInput | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (MoveInput | null)[] | null): void {
        writer.writeArray(value, (writer, x) => MoveInput.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): MoveInput | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): MoveInput | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new MoveInput();
        if (count == 10) {
            value.inputSequence = reader.readInt64();
            value.clientTick = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.ownerEpoch = reader.readInt64();
            value.mapId = reader.readInt32();
            value.baselineId = reader.readInt64();
            value.horizontal = reader.readInt32();
            value.vertical = reader.readInt32();
            value.jump = reader.readBoolean();
            value.dropThrough = reader.readBoolean();

        }
        else if (count > 10) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.inputSequence = reader.readInt64(); if (count == 1) return value;
            value.clientTick = reader.readInt64(); if (count == 2) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 3) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 4) return value;
            value.mapId = reader.readInt32(); if (count == 5) return value;
            value.baselineId = reader.readInt64(); if (count == 6) return value;
            value.horizontal = reader.readInt32(); if (count == 7) return value;
            value.vertical = reader.readInt32(); if (count == 8) return value;
            value.jump = reader.readBoolean(); if (count == 9) return value;
            value.dropThrough = reader.readBoolean(); if (count == 10) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (MoveInput | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (MoveInput | null)[] | null {
        return reader.readArray(reader => MoveInput.deserializeCore(reader));
    }
}
