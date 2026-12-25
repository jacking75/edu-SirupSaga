import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class NpcInputIntent {
    operationId: string;
    conversationId: string;
    expectedStepId: bigint;
    action: number;
    choice: number;
    number: bigint;
    text: string | null;
    itemInstanceId: string;
    quantity: number;
    mesosAmount: bigint;
    expectedInventoryRevision: bigint;
    expectedStorageRevision: bigint;

    constructor() {
        this.operationId = "00000000-0000-0000-0000-000000000000";
        this.conversationId = "00000000-0000-0000-0000-000000000000";
        this.expectedStepId = 0n;
        this.action = 0;
        this.choice = 0;
        this.number = 0n;
        this.text = null;
        this.itemInstanceId = "00000000-0000-0000-0000-000000000000";
        this.quantity = 0;
        this.mesosAmount = 0n;
        this.expectedInventoryRevision = 0n;
        this.expectedStorageRevision = 0n;

    }

    static serialize(value: NpcInputIntent | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: NpcInputIntent | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(12);
        writer.writeGuid(value.operationId);
        writer.writeGuid(value.conversationId);
        writer.writeInt64(value.expectedStepId);
        writer.writeInt32(value.action);
        writer.writeInt32(value.choice);
        writer.writeInt64(value.number);
        writer.writeString(value.text);
        writer.writeGuid(value.itemInstanceId);
        writer.writeInt32(value.quantity);
        writer.writeInt64(value.mesosAmount);
        writer.writeInt64(value.expectedInventoryRevision);
        writer.writeInt64(value.expectedStorageRevision);

    }

    static serializeArray(value: (NpcInputIntent | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (NpcInputIntent | null)[] | null): void {
        writer.writeArray(value, (writer, x) => NpcInputIntent.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): NpcInputIntent | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): NpcInputIntent | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new NpcInputIntent();
        if (count == 12) {
            value.operationId = reader.readGuid();
            value.conversationId = reader.readGuid();
            value.expectedStepId = reader.readInt64();
            value.action = reader.readInt32();
            value.choice = reader.readInt32();
            value.number = reader.readInt64();
            value.text = reader.readString();
            value.itemInstanceId = reader.readGuid();
            value.quantity = reader.readInt32();
            value.mesosAmount = reader.readInt64();
            value.expectedInventoryRevision = reader.readInt64();
            value.expectedStorageRevision = reader.readInt64();

        }
        else if (count > 12) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.operationId = reader.readGuid(); if (count == 1) return value;
            value.conversationId = reader.readGuid(); if (count == 2) return value;
            value.expectedStepId = reader.readInt64(); if (count == 3) return value;
            value.action = reader.readInt32(); if (count == 4) return value;
            value.choice = reader.readInt32(); if (count == 5) return value;
            value.number = reader.readInt64(); if (count == 6) return value;
            value.text = reader.readString(); if (count == 7) return value;
            value.itemInstanceId = reader.readGuid(); if (count == 8) return value;
            value.quantity = reader.readInt32(); if (count == 9) return value;
            value.mesosAmount = reader.readInt64(); if (count == 10) return value;
            value.expectedInventoryRevision = reader.readInt64(); if (count == 11) return value;
            value.expectedStorageRevision = reader.readInt64(); if (count == 12) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (NpcInputIntent | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (NpcInputIntent | null)[] | null {
        return reader.readArray(reader => NpcInputIntent.deserializeCore(reader));
    }
}
