import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class WorldAdminIntent {
    operationId: string;
    name: string | null;
    arguments: string | null;
    targetId: string;
    targetName: string | null;
    expectedSettingsVersion: bigint;

    constructor() {
        this.operationId = "00000000-0000-0000-0000-000000000000";
        this.name = null;
        this.arguments = null;
        this.targetId = "00000000-0000-0000-0000-000000000000";
        this.targetName = null;
        this.expectedSettingsVersion = 0n;

    }

    static serialize(value: WorldAdminIntent | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: WorldAdminIntent | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(6);
        writer.writeGuid(value.operationId);
        writer.writeString(value.name);
        writer.writeString(value.arguments);
        writer.writeGuid(value.targetId);
        writer.writeString(value.targetName);
        writer.writeInt64(value.expectedSettingsVersion);

    }

    static serializeArray(value: (WorldAdminIntent | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (WorldAdminIntent | null)[] | null): void {
        writer.writeArray(value, (writer, x) => WorldAdminIntent.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): WorldAdminIntent | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): WorldAdminIntent | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new WorldAdminIntent();
        if (count == 6) {
            value.operationId = reader.readGuid();
            value.name = reader.readString();
            value.arguments = reader.readString();
            value.targetId = reader.readGuid();
            value.targetName = reader.readString();
            value.expectedSettingsVersion = reader.readInt64();

        }
        else if (count > 6) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.operationId = reader.readGuid(); if (count == 1) return value;
            value.name = reader.readString(); if (count == 2) return value;
            value.arguments = reader.readString(); if (count == 3) return value;
            value.targetId = reader.readGuid(); if (count == 4) return value;
            value.targetName = reader.readString(); if (count == 5) return value;
            value.expectedSettingsVersion = reader.readInt64(); if (count == 6) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (WorldAdminIntent | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (WorldAdminIntent | null)[] | null {
        return reader.readArray(reader => WorldAdminIntent.deserializeCore(reader));
    }
}
