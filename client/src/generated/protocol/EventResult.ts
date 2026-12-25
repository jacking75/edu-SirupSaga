import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class EventResult {
    operationId: string;
    accepted: boolean;
    code: string | null;
    eventId: string;
    instanceGeneration: bigint;
    stageRevision: bigint;

    constructor() {
        this.operationId = "00000000-0000-0000-0000-000000000000";
        this.accepted = false;
        this.code = null;
        this.eventId = "00000000-0000-0000-0000-000000000000";
        this.instanceGeneration = 0n;
        this.stageRevision = 0n;

    }

    static serialize(value: EventResult | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: EventResult | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(6);
        writer.writeGuid(value.operationId);
        writer.writeBoolean(value.accepted);
        writer.writeString(value.code);
        writer.writeGuid(value.eventId);
        writer.writeInt64(value.instanceGeneration);
        writer.writeInt64(value.stageRevision);

    }

    static serializeArray(value: (EventResult | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (EventResult | null)[] | null): void {
        writer.writeArray(value, (writer, x) => EventResult.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): EventResult | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): EventResult | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new EventResult();
        if (count == 6) {
            value.operationId = reader.readGuid();
            value.accepted = reader.readBoolean();
            value.code = reader.readString();
            value.eventId = reader.readGuid();
            value.instanceGeneration = reader.readInt64();
            value.stageRevision = reader.readInt64();

        }
        else if (count > 6) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.operationId = reader.readGuid(); if (count == 1) return value;
            value.accepted = reader.readBoolean(); if (count == 2) return value;
            value.code = reader.readString(); if (count == 3) return value;
            value.eventId = reader.readGuid(); if (count == 4) return value;
            value.instanceGeneration = reader.readInt64(); if (count == 5) return value;
            value.stageRevision = reader.readInt64(); if (count == 6) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (EventResult | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (EventResult | null)[] | null {
        return reader.readArray(reader => EventResult.deserializeCore(reader));
    }
}
