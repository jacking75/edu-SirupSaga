import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class AuthResult {
    accepted: boolean;
    code: string | null;
    characterId: string;
    worldId: number;
    channelId: number;
    admissionId: string;
    ownerEpoch: bigint;
    sessionGeneration: bigint;

    constructor() {
        this.accepted = false;
        this.code = null;
        this.characterId = "00000000-0000-0000-0000-000000000000";
        this.worldId = 0;
        this.channelId = 0;
        this.admissionId = "00000000-0000-0000-0000-000000000000";
        this.ownerEpoch = 0n;
        this.sessionGeneration = 0n;

    }

    static serialize(value: AuthResult | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: AuthResult | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(8);
        writer.writeBoolean(value.accepted);
        writer.writeString(value.code);
        writer.writeGuid(value.characterId);
        writer.writeInt32(value.worldId);
        writer.writeInt32(value.channelId);
        writer.writeGuid(value.admissionId);
        writer.writeInt64(value.ownerEpoch);
        writer.writeInt64(value.sessionGeneration);

    }

    static serializeArray(value: (AuthResult | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (AuthResult | null)[] | null): void {
        writer.writeArray(value, (writer, x) => AuthResult.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): AuthResult | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): AuthResult | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new AuthResult();
        if (count == 8) {
            value.accepted = reader.readBoolean();
            value.code = reader.readString();
            value.characterId = reader.readGuid();
            value.worldId = reader.readInt32();
            value.channelId = reader.readInt32();
            value.admissionId = reader.readGuid();
            value.ownerEpoch = reader.readInt64();
            value.sessionGeneration = reader.readInt64();

        }
        else if (count > 8) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.accepted = reader.readBoolean(); if (count == 1) return value;
            value.code = reader.readString(); if (count == 2) return value;
            value.characterId = reader.readGuid(); if (count == 3) return value;
            value.worldId = reader.readInt32(); if (count == 4) return value;
            value.channelId = reader.readInt32(); if (count == 5) return value;
            value.admissionId = reader.readGuid(); if (count == 6) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 7) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 8) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (AuthResult | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (AuthResult | null)[] | null {
        return reader.readArray(reader => AuthResult.deserializeCore(reader));
    }
}
