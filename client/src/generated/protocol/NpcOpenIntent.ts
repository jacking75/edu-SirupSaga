import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class NpcOpenIntent {
    operationId: string;
    actorSlot: number;
    actorGeneration: number;

    constructor() {
        this.operationId = "00000000-0000-0000-0000-000000000000";
        this.actorSlot = 0;
        this.actorGeneration = 0;

    }

    static serialize(value: NpcOpenIntent | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: NpcOpenIntent | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(3);
        writer.writeGuid(value.operationId);
        writer.writeInt32(value.actorSlot);
        writer.writeInt32(value.actorGeneration);

    }

    static serializeArray(value: (NpcOpenIntent | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (NpcOpenIntent | null)[] | null): void {
        writer.writeArray(value, (writer, x) => NpcOpenIntent.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): NpcOpenIntent | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): NpcOpenIntent | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new NpcOpenIntent();
        if (count == 3) {
            value.operationId = reader.readGuid();
            value.actorSlot = reader.readInt32();
            value.actorGeneration = reader.readInt32();

        }
        else if (count > 3) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.operationId = reader.readGuid(); if (count == 1) return value;
            value.actorSlot = reader.readInt32(); if (count == 2) return value;
            value.actorGeneration = reader.readInt32(); if (count == 3) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (NpcOpenIntent | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (NpcOpenIntent | null)[] | null {
        return reader.readArray(reader => NpcOpenIntent.deserializeCore(reader));
    }
}
