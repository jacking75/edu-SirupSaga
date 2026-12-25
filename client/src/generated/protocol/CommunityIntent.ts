import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class CommunityIntent {
    operationId: string;
    action: number;
    windowId: string;
    expectedRevision: bigint;
    targetId: string;
    targetName: string | null;
    text: string | null;

    constructor() {
        this.operationId = "00000000-0000-0000-0000-000000000000";
        this.action = 0;
        this.windowId = "00000000-0000-0000-0000-000000000000";
        this.expectedRevision = 0n;
        this.targetId = "00000000-0000-0000-0000-000000000000";
        this.targetName = null;
        this.text = null;

    }

    static serialize(value: CommunityIntent | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: CommunityIntent | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(7);
        writer.writeGuid(value.operationId);
        writer.writeInt32(value.action);
        writer.writeGuid(value.windowId);
        writer.writeInt64(value.expectedRevision);
        writer.writeGuid(value.targetId);
        writer.writeString(value.targetName);
        writer.writeString(value.text);

    }

    static serializeArray(value: (CommunityIntent | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (CommunityIntent | null)[] | null): void {
        writer.writeArray(value, (writer, x) => CommunityIntent.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): CommunityIntent | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): CommunityIntent | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new CommunityIntent();
        if (count == 7) {
            value.operationId = reader.readGuid();
            value.action = reader.readInt32();
            value.windowId = reader.readGuid();
            value.expectedRevision = reader.readInt64();
            value.targetId = reader.readGuid();
            value.targetName = reader.readString();
            value.text = reader.readString();

        }
        else if (count > 7) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.operationId = reader.readGuid(); if (count == 1) return value;
            value.action = reader.readInt32(); if (count == 2) return value;
            value.windowId = reader.readGuid(); if (count == 3) return value;
            value.expectedRevision = reader.readInt64(); if (count == 4) return value;
            value.targetId = reader.readGuid(); if (count == 5) return value;
            value.targetName = reader.readString(); if (count == 6) return value;
            value.text = reader.readString(); if (count == 7) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (CommunityIntent | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (CommunityIntent | null)[] | null {
        return reader.readArray(reader => CommunityIntent.deserializeCore(reader));
    }
}
