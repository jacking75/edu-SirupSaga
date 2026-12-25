import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class CharacterInfoQuery {
    queryId: string;
    targetSlot: number;
    targetGeneration: number;
    mapId: number;
    baselineId: bigint;
    sessionGeneration: bigint;
    ownerEpoch: bigint;

    constructor() {
        this.queryId = "00000000-0000-0000-0000-000000000000";
        this.targetSlot = 0;
        this.targetGeneration = 0;
        this.mapId = 0;
        this.baselineId = 0n;
        this.sessionGeneration = 0n;
        this.ownerEpoch = 0n;

    }

    static serialize(value: CharacterInfoQuery | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: CharacterInfoQuery | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(7);
        writer.writeGuid(value.queryId);
        writer.writeInt32(value.targetSlot);
        writer.writeInt32(value.targetGeneration);
        writer.writeInt32(value.mapId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt64(value.ownerEpoch);

    }

    static serializeArray(value: (CharacterInfoQuery | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (CharacterInfoQuery | null)[] | null): void {
        writer.writeArray(value, (writer, x) => CharacterInfoQuery.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): CharacterInfoQuery | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): CharacterInfoQuery | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new CharacterInfoQuery();
        if (count == 7) {
            value.queryId = reader.readGuid();
            value.targetSlot = reader.readInt32();
            value.targetGeneration = reader.readInt32();
            value.mapId = reader.readInt32();
            value.baselineId = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.ownerEpoch = reader.readInt64();

        }
        else if (count > 7) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.queryId = reader.readGuid(); if (count == 1) return value;
            value.targetSlot = reader.readInt32(); if (count == 2) return value;
            value.targetGeneration = reader.readInt32(); if (count == 3) return value;
            value.mapId = reader.readInt32(); if (count == 4) return value;
            value.baselineId = reader.readInt64(); if (count == 5) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 6) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 7) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (CharacterInfoQuery | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (CharacterInfoQuery | null)[] | null {
        return reader.readArray(reader => CharacterInfoQuery.deserializeCore(reader));
    }
}
