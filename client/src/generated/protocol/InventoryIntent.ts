import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class InventoryIntent {
    operationId: string;
    expectedRevision: bigint;
    action: number;
    instanceId: string;
    targetSlot: number;
    quantity: number;
    targetInstanceId: string;
    mesosAmount: bigint;

    constructor() {
        this.operationId = "00000000-0000-0000-0000-000000000000";
        this.expectedRevision = 0n;
        this.action = 0;
        this.instanceId = "00000000-0000-0000-0000-000000000000";
        this.targetSlot = 0;
        this.quantity = 0;
        this.targetInstanceId = "00000000-0000-0000-0000-000000000000";
        this.mesosAmount = 0n;

    }

    static serialize(value: InventoryIntent | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: InventoryIntent | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(8);
        writer.writeGuid(value.operationId);
        writer.writeInt64(value.expectedRevision);
        writer.writeInt32(value.action);
        writer.writeGuid(value.instanceId);
        writer.writeInt32(value.targetSlot);
        writer.writeInt32(value.quantity);
        writer.writeGuid(value.targetInstanceId);
        writer.writeInt64(value.mesosAmount);

    }

    static serializeArray(value: (InventoryIntent | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (InventoryIntent | null)[] | null): void {
        writer.writeArray(value, (writer, x) => InventoryIntent.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): InventoryIntent | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): InventoryIntent | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new InventoryIntent();
        if (count == 8) {
            value.operationId = reader.readGuid();
            value.expectedRevision = reader.readInt64();
            value.action = reader.readInt32();
            value.instanceId = reader.readGuid();
            value.targetSlot = reader.readInt32();
            value.quantity = reader.readInt32();
            value.targetInstanceId = reader.readGuid();
            value.mesosAmount = reader.readInt64();

        }
        else if (count > 8) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.operationId = reader.readGuid(); if (count == 1) return value;
            value.expectedRevision = reader.readInt64(); if (count == 2) return value;
            value.action = reader.readInt32(); if (count == 3) return value;
            value.instanceId = reader.readGuid(); if (count == 4) return value;
            value.targetSlot = reader.readInt32(); if (count == 5) return value;
            value.quantity = reader.readInt32(); if (count == 6) return value;
            value.targetInstanceId = reader.readGuid(); if (count == 7) return value;
            value.mesosAmount = reader.readInt64(); if (count == 8) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (InventoryIntent | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (InventoryIntent | null)[] | null {
        return reader.readArray(reader => InventoryIntent.deserializeCore(reader));
    }
}
