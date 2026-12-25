import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class SyrupEpisodeUse {
    mapId: number;
    baselineId: bigint;
    ownerEpoch: bigint;
    sessionGeneration: bigint;
    action: string | null;
    routeId: number;

    constructor() {
        this.mapId = 0;
        this.baselineId = 0n;
        this.ownerEpoch = 0n;
        this.sessionGeneration = 0n;
        this.action = null;
        this.routeId = 0;

    }

    static serialize(value: SyrupEpisodeUse | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: SyrupEpisodeUse | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(6);
        writer.writeInt32(value.mapId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.ownerEpoch);
        writer.writeInt64(value.sessionGeneration);
        writer.writeString(value.action);
        writer.writeInt32(value.routeId);

    }

    static serializeArray(value: (SyrupEpisodeUse | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (SyrupEpisodeUse | null)[] | null): void {
        writer.writeArray(value, (writer, x) => SyrupEpisodeUse.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): SyrupEpisodeUse | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): SyrupEpisodeUse | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new SyrupEpisodeUse();
        if (count == 6) {
            value.mapId = reader.readInt32();
            value.baselineId = reader.readInt64();
            value.ownerEpoch = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.action = reader.readString();
            value.routeId = reader.readInt32();

        }
        else if (count > 6) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.mapId = reader.readInt32(); if (count == 1) return value;
            value.baselineId = reader.readInt64(); if (count == 2) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 3) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 4) return value;
            value.action = reader.readString(); if (count == 5) return value;
            value.routeId = reader.readInt32(); if (count == 6) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (SyrupEpisodeUse | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (SyrupEpisodeUse | null)[] | null {
        return reader.readArray(reader => SyrupEpisodeUse.deserializeCore(reader));
    }
}
