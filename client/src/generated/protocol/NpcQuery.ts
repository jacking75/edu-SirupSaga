import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { NpcOpenIntent } from "./NpcOpenIntent.js";
import { NpcInputIntent } from "./NpcInputIntent.js";

export class NpcQuery {
    openIntent: NpcOpenIntent | null;
    intent: NpcInputIntent | null;
    mapId: number;
    baselineId: bigint;
    sessionGeneration: bigint;
    ownerEpoch: bigint;

    constructor() {
        this.openIntent = null;
        this.intent = null;
        this.mapId = 0;
        this.baselineId = 0n;
        this.sessionGeneration = 0n;
        this.ownerEpoch = 0n;

    }

    static serialize(value: NpcQuery | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: NpcQuery | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(6);
        NpcOpenIntent.serializeCore(writer, value.openIntent);
        NpcInputIntent.serializeCore(writer, value.intent);
        writer.writeInt32(value.mapId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt64(value.ownerEpoch);

    }

    static serializeArray(value: (NpcQuery | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (NpcQuery | null)[] | null): void {
        writer.writeArray(value, (writer, x) => NpcQuery.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): NpcQuery | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): NpcQuery | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new NpcQuery();
        if (count == 6) {
            value.openIntent = NpcOpenIntent.deserializeCore(reader);
            value.intent = NpcInputIntent.deserializeCore(reader);
            value.mapId = reader.readInt32();
            value.baselineId = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.ownerEpoch = reader.readInt64();

        }
        else if (count > 6) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.openIntent = NpcOpenIntent.deserializeCore(reader); if (count == 1) return value;
            value.intent = NpcInputIntent.deserializeCore(reader); if (count == 2) return value;
            value.mapId = reader.readInt32(); if (count == 3) return value;
            value.baselineId = reader.readInt64(); if (count == 4) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 5) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 6) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (NpcQuery | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (NpcQuery | null)[] | null {
        return reader.readArray(reader => NpcQuery.deserializeCore(reader));
    }
}
