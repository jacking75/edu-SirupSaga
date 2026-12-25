import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class EventReactorView {
    slot: number;
    actorGeneration: number;
    templateId: number;
    state: number;
    revision: bigint;
    retired: boolean;
    x: number;
    y: number;
    requiredItemId: number;
    requiredQuantity: number;
    interactionRange: number;

    constructor() {
        this.slot = 0;
        this.actorGeneration = 0;
        this.templateId = 0;
        this.state = 0;
        this.revision = 0n;
        this.retired = false;
        this.x = 0;
        this.y = 0;
        this.requiredItemId = 0;
        this.requiredQuantity = 0;
        this.interactionRange = 0;

    }

    static serialize(value: EventReactorView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: EventReactorView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(11);
        writer.writeInt32(value.slot);
        writer.writeInt32(value.actorGeneration);
        writer.writeInt32(value.templateId);
        writer.writeInt32(value.state);
        writer.writeInt64(value.revision);
        writer.writeBoolean(value.retired);
        writer.writeInt32(value.x);
        writer.writeInt32(value.y);
        writer.writeInt32(value.requiredItemId);
        writer.writeInt32(value.requiredQuantity);
        writer.writeInt32(value.interactionRange);

    }

    static serializeArray(value: (EventReactorView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (EventReactorView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => EventReactorView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): EventReactorView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): EventReactorView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new EventReactorView();
        if (count == 11) {
            value.slot = reader.readInt32();
            value.actorGeneration = reader.readInt32();
            value.templateId = reader.readInt32();
            value.state = reader.readInt32();
            value.revision = reader.readInt64();
            value.retired = reader.readBoolean();
            value.x = reader.readInt32();
            value.y = reader.readInt32();
            value.requiredItemId = reader.readInt32();
            value.requiredQuantity = reader.readInt32();
            value.interactionRange = reader.readInt32();

        }
        else if (count > 11) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.slot = reader.readInt32(); if (count == 1) return value;
            value.actorGeneration = reader.readInt32(); if (count == 2) return value;
            value.templateId = reader.readInt32(); if (count == 3) return value;
            value.state = reader.readInt32(); if (count == 4) return value;
            value.revision = reader.readInt64(); if (count == 5) return value;
            value.retired = reader.readBoolean(); if (count == 6) return value;
            value.x = reader.readInt32(); if (count == 7) return value;
            value.y = reader.readInt32(); if (count == 8) return value;
            value.requiredItemId = reader.readInt32(); if (count == 9) return value;
            value.requiredQuantity = reader.readInt32(); if (count == 10) return value;
            value.interactionRange = reader.readInt32(); if (count == 11) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (EventReactorView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (EventReactorView | null)[] | null {
        return reader.readArray(reader => EventReactorView.deserializeCore(reader));
    }
}
