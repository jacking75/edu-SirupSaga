import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class WorldAdminResult {
    operationId: string;
    accepted: boolean;
    code: string | null;
    settingsVersion: bigint;
    lines: (string | null)[] | null;
    replayed: boolean;
    baselineId: bigint;
    sessionGeneration: bigint;
    ownerEpoch: bigint;

    constructor() {
        this.operationId = "00000000-0000-0000-0000-000000000000";
        this.accepted = false;
        this.code = null;
        this.settingsVersion = 0n;
        this.lines = null;
        this.replayed = false;
        this.baselineId = 0n;
        this.sessionGeneration = 0n;
        this.ownerEpoch = 0n;

    }

    static serialize(value: WorldAdminResult | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: WorldAdminResult | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(9);
        writer.writeGuid(value.operationId);
        writer.writeBoolean(value.accepted);
        writer.writeString(value.code);
        writer.writeInt64(value.settingsVersion);
        writer.writeArray(value.lines, (writer, x) => writer.writeString(x));
        writer.writeBoolean(value.replayed);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt64(value.ownerEpoch);

    }

    static serializeArray(value: (WorldAdminResult | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (WorldAdminResult | null)[] | null): void {
        writer.writeArray(value, (writer, x) => WorldAdminResult.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): WorldAdminResult | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): WorldAdminResult | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new WorldAdminResult();
        if (count == 9) {
            value.operationId = reader.readGuid();
            value.accepted = reader.readBoolean();
            value.code = reader.readString();
            value.settingsVersion = reader.readInt64();
            value.lines = reader.readArray(reader => reader.readString());
            value.replayed = reader.readBoolean();
            value.baselineId = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.ownerEpoch = reader.readInt64();

        }
        else if (count > 9) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.operationId = reader.readGuid(); if (count == 1) return value;
            value.accepted = reader.readBoolean(); if (count == 2) return value;
            value.code = reader.readString(); if (count == 3) return value;
            value.settingsVersion = reader.readInt64(); if (count == 4) return value;
            value.lines = reader.readArray(reader => reader.readString()); if (count == 5) return value;
            value.replayed = reader.readBoolean(); if (count == 6) return value;
            value.baselineId = reader.readInt64(); if (count == 7) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 8) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 9) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (WorldAdminResult | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (WorldAdminResult | null)[] | null {
        return reader.readArray(reader => WorldAdminResult.deserializeCore(reader));
    }
}
