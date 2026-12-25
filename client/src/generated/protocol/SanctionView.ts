import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class SanctionView {
    sanctionId: string;
    characterId: string;
    name: string | null;
    reason: string | null;
    startedAt: bigint;
    expiresAt: bigint;
    revokedAt: bigint;

    constructor() {
        this.sanctionId = "00000000-0000-0000-0000-000000000000";
        this.characterId = "00000000-0000-0000-0000-000000000000";
        this.name = null;
        this.reason = null;
        this.startedAt = 0n;
        this.expiresAt = 0n;
        this.revokedAt = 0n;

    }

    static serialize(value: SanctionView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: SanctionView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(7);
        writer.writeGuid(value.sanctionId);
        writer.writeGuid(value.characterId);
        writer.writeString(value.name);
        writer.writeString(value.reason);
        writer.writeInt64(value.startedAt);
        writer.writeInt64(value.expiresAt);
        writer.writeInt64(value.revokedAt);

    }

    static serializeArray(value: (SanctionView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (SanctionView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => SanctionView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): SanctionView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): SanctionView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new SanctionView();
        if (count == 7) {
            value.sanctionId = reader.readGuid();
            value.characterId = reader.readGuid();
            value.name = reader.readString();
            value.reason = reader.readString();
            value.startedAt = reader.readInt64();
            value.expiresAt = reader.readInt64();
            value.revokedAt = reader.readInt64();

        }
        else if (count > 7) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.sanctionId = reader.readGuid(); if (count == 1) return value;
            value.characterId = reader.readGuid(); if (count == 2) return value;
            value.name = reader.readString(); if (count == 3) return value;
            value.reason = reader.readString(); if (count == 4) return value;
            value.startedAt = reader.readInt64(); if (count == 5) return value;
            value.expiresAt = reader.readInt64(); if (count == 6) return value;
            value.revokedAt = reader.readInt64(); if (count == 7) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (SanctionView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (SanctionView | null)[] | null {
        return reader.readArray(reader => SanctionView.deserializeCore(reader));
    }
}
