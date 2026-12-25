import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { ActorDelta } from "./ActorDelta.js";

export class ActorDeltaBatch {
    deltas: (ActorDelta | null)[] | null;

    constructor() {
        this.deltas = null;

    }

    static serialize(value: ActorDeltaBatch | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: ActorDeltaBatch | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(1);
        writer.writeArray(value.deltas, (writer, x) => ActorDelta.serializeCore(writer, x));

    }

    static serializeArray(value: (ActorDeltaBatch | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (ActorDeltaBatch | null)[] | null): void {
        writer.writeArray(value, (writer, x) => ActorDeltaBatch.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): ActorDeltaBatch | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): ActorDeltaBatch | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new ActorDeltaBatch();
        if (count == 1) {
            value.deltas = reader.readArray(reader => ActorDelta.deserializeCore(reader));

        }
        else if (count > 1) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.deltas = reader.readArray(reader => ActorDelta.deserializeCore(reader)); if (count == 1) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (ActorDeltaBatch | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (ActorDeltaBatch | null)[] | null {
        return reader.readArray(reader => ActorDeltaBatch.deserializeCore(reader));
    }
}
