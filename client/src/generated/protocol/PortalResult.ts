import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { PhysicsFrame } from "./PhysicsFrame.js";

export class PortalResult {
    speedPercent: number;
    jumpPercent: number;
    skillRevision: bigint;
    effectRevision: bigint;
    intentId: string;
    accepted: boolean;
    code: string | null;
    worldId: number;
    channelId: number;
    mapId: number;
    instanceId: string;
    baselineId: bigint;
    ownerEpoch: bigint;
    serverTick: bigint;
    state: PhysicsFrame | null;

    constructor() {
        this.speedPercent = 0;
        this.jumpPercent = 0;
        this.skillRevision = 0n;
        this.effectRevision = 0n;
        this.intentId = "00000000-0000-0000-0000-000000000000";
        this.accepted = false;
        this.code = null;
        this.worldId = 0;
        this.channelId = 0;
        this.mapId = 0;
        this.instanceId = "00000000-0000-0000-0000-000000000000";
        this.baselineId = 0n;
        this.ownerEpoch = 0n;
        this.serverTick = 0n;
        this.state = null;

    }

    static serialize(value: PortalResult | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: PortalResult | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(15);
        writer.writeInt32(value.speedPercent);
        writer.writeInt32(value.jumpPercent);
        writer.writeInt64(value.skillRevision);
        writer.writeInt64(value.effectRevision);
        writer.writeGuid(value.intentId);
        writer.writeBoolean(value.accepted);
        writer.writeString(value.code);
        writer.writeInt32(value.worldId);
        writer.writeInt32(value.channelId);
        writer.writeInt32(value.mapId);
        writer.writeGuid(value.instanceId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.ownerEpoch);
        writer.writeInt64(value.serverTick);
        PhysicsFrame.serializeCore(writer, value.state);

    }

    static serializeArray(value: (PortalResult | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (PortalResult | null)[] | null): void {
        writer.writeArray(value, (writer, x) => PortalResult.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): PortalResult | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): PortalResult | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new PortalResult();
        if (count == 15) {
            value.speedPercent = reader.readInt32();
            value.jumpPercent = reader.readInt32();
            value.skillRevision = reader.readInt64();
            value.effectRevision = reader.readInt64();
            value.intentId = reader.readGuid();
            value.accepted = reader.readBoolean();
            value.code = reader.readString();
            value.worldId = reader.readInt32();
            value.channelId = reader.readInt32();
            value.mapId = reader.readInt32();
            value.instanceId = reader.readGuid();
            value.baselineId = reader.readInt64();
            value.ownerEpoch = reader.readInt64();
            value.serverTick = reader.readInt64();
            value.state = PhysicsFrame.deserializeCore(reader);

        }
        else if (count > 15) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.speedPercent = reader.readInt32(); if (count == 1) return value;
            value.jumpPercent = reader.readInt32(); if (count == 2) return value;
            value.skillRevision = reader.readInt64(); if (count == 3) return value;
            value.effectRevision = reader.readInt64(); if (count == 4) return value;
            value.intentId = reader.readGuid(); if (count == 5) return value;
            value.accepted = reader.readBoolean(); if (count == 6) return value;
            value.code = reader.readString(); if (count == 7) return value;
            value.worldId = reader.readInt32(); if (count == 8) return value;
            value.channelId = reader.readInt32(); if (count == 9) return value;
            value.mapId = reader.readInt32(); if (count == 10) return value;
            value.instanceId = reader.readGuid(); if (count == 11) return value;
            value.baselineId = reader.readInt64(); if (count == 12) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 13) return value;
            value.serverTick = reader.readInt64(); if (count == 14) return value;
            value.state = PhysicsFrame.deserializeCore(reader); if (count == 15) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (PortalResult | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (PortalResult | null)[] | null {
        return reader.readArray(reader => PortalResult.deserializeCore(reader));
    }
}
