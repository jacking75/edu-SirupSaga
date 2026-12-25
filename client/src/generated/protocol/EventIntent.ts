import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class EventIntent {
    operationId: string;
    action: number;
    kind: number;
    eventId: string;
    instanceGeneration: bigint;
    stageRevision: bigint;
    actorSlot: number;
    actorGeneration: number;
    answer: number;
    dropId: string;
    itemId: number;
    quantity: number;
    routeId: string | null;

    constructor() {
        this.operationId = "00000000-0000-0000-0000-000000000000";
        this.action = 0;
        this.kind = 0;
        this.eventId = "00000000-0000-0000-0000-000000000000";
        this.instanceGeneration = 0n;
        this.stageRevision = 0n;
        this.actorSlot = 0;
        this.actorGeneration = 0;
        this.answer = 0;
        this.dropId = "00000000-0000-0000-0000-000000000000";
        this.itemId = 0;
        this.quantity = 0;
        this.routeId = null;

    }

    static serialize(value: EventIntent | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: EventIntent | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(13);
        writer.writeGuid(value.operationId);
        writer.writeInt32(value.action);
        writer.writeInt32(value.kind);
        writer.writeGuid(value.eventId);
        writer.writeInt64(value.instanceGeneration);
        writer.writeInt64(value.stageRevision);
        writer.writeInt32(value.actorSlot);
        writer.writeInt32(value.actorGeneration);
        writer.writeInt32(value.answer);
        writer.writeGuid(value.dropId);
        writer.writeInt32(value.itemId);
        writer.writeInt32(value.quantity);
        writer.writeString(value.routeId);

    }

    static serializeArray(value: (EventIntent | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (EventIntent | null)[] | null): void {
        writer.writeArray(value, (writer, x) => EventIntent.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): EventIntent | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): EventIntent | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new EventIntent();
        if (count == 13) {
            value.operationId = reader.readGuid();
            value.action = reader.readInt32();
            value.kind = reader.readInt32();
            value.eventId = reader.readGuid();
            value.instanceGeneration = reader.readInt64();
            value.stageRevision = reader.readInt64();
            value.actorSlot = reader.readInt32();
            value.actorGeneration = reader.readInt32();
            value.answer = reader.readInt32();
            value.dropId = reader.readGuid();
            value.itemId = reader.readInt32();
            value.quantity = reader.readInt32();
            value.routeId = reader.readString();

        }
        else if (count > 13) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.operationId = reader.readGuid(); if (count == 1) return value;
            value.action = reader.readInt32(); if (count == 2) return value;
            value.kind = reader.readInt32(); if (count == 3) return value;
            value.eventId = reader.readGuid(); if (count == 4) return value;
            value.instanceGeneration = reader.readInt64(); if (count == 5) return value;
            value.stageRevision = reader.readInt64(); if (count == 6) return value;
            value.actorSlot = reader.readInt32(); if (count == 7) return value;
            value.actorGeneration = reader.readInt32(); if (count == 8) return value;
            value.answer = reader.readInt32(); if (count == 9) return value;
            value.dropId = reader.readGuid(); if (count == 10) return value;
            value.itemId = reader.readInt32(); if (count == 11) return value;
            value.quantity = reader.readInt32(); if (count == 12) return value;
            value.routeId = reader.readString(); if (count == 13) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (EventIntent | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (EventIntent | null)[] | null {
        return reader.readArray(reader => EventIntent.deserializeCore(reader));
    }
}
