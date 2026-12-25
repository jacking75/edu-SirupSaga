import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class MovementClockOrigin {
    clientTick: bigint;
    serverTick: bigint;

    constructor() {
        this.clientTick = 0n;
        this.serverTick = 0n;

    }

    static serialize(value: MovementClockOrigin | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: MovementClockOrigin | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(2);
        writer.writeInt64(value.clientTick);
        writer.writeInt64(value.serverTick);

    }

    static serializeArray(value: (MovementClockOrigin | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (MovementClockOrigin | null)[] | null): void {
        writer.writeArray(value, (writer, x) => MovementClockOrigin.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): MovementClockOrigin | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): MovementClockOrigin | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new MovementClockOrigin();
        if (count == 2) {
            value.clientTick = reader.readInt64();
            value.serverTick = reader.readInt64();

        }
        else if (count > 2) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.clientTick = reader.readInt64(); if (count == 1) return value;
            value.serverTick = reader.readInt64(); if (count == 2) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (MovementClockOrigin | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (MovementClockOrigin | null)[] | null {
        return reader.readArray(reader => MovementClockOrigin.deserializeCore(reader));
    }
}
