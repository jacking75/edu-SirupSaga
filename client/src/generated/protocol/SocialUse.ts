import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { SocialIntent } from "./SocialIntent.js";

export class SocialUse {
    intent: SocialIntent | null;
    mapId: number;
    baselineId: bigint;
    sessionGeneration: bigint;
    ownerEpoch: bigint;

    constructor() {
        this.intent = null;
        this.mapId = 0;
        this.baselineId = 0n;
        this.sessionGeneration = 0n;
        this.ownerEpoch = 0n;

    }

    static serialize(value: SocialUse | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: SocialUse | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(5);
        SocialIntent.serializeCore(writer, value.intent);
        writer.writeInt32(value.mapId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt64(value.ownerEpoch);

    }

    static serializeArray(value: (SocialUse | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (SocialUse | null)[] | null): void {
        writer.writeArray(value, (writer, x) => SocialUse.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): SocialUse | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): SocialUse | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new SocialUse();
        if (count == 5) {
            value.intent = SocialIntent.deserializeCore(reader);
            value.mapId = reader.readInt32();
            value.baselineId = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.ownerEpoch = reader.readInt64();

        }
        else if (count > 5) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.intent = SocialIntent.deserializeCore(reader); if (count == 1) return value;
            value.mapId = reader.readInt32(); if (count == 2) return value;
            value.baselineId = reader.readInt64(); if (count == 3) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 4) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 5) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (SocialUse | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (SocialUse | null)[] | null {
        return reader.readArray(reader => SocialUse.deserializeCore(reader));
    }
}
