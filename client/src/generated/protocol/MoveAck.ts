import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { PhysicsFrame } from "./PhysicsFrame.js";
import { MovementClockOrigin } from "./MovementClockOrigin.js";

export class MoveAck {
    speedPercent: number;
    jumpPercent: number;
    skillRevision: bigint;
    effectRevision: bigint;
    worldId: number;
    channelId: number;
    mapId: number;
    instanceId: string;
    baselineId: bigint;
    ownerEpoch: bigint;
    sessionGeneration: bigint;
    serverTick: bigint;
    lastAcceptedInput: bigint;
    physicsVersion: string | null;
    contentHash: string | null;
    state: PhysicsFrame | null;
    inputOrigin: MovementClockOrigin | null;

    constructor() {
        this.speedPercent = 0;
        this.jumpPercent = 0;
        this.skillRevision = 0n;
        this.effectRevision = 0n;
        this.worldId = 0;
        this.channelId = 0;
        this.mapId = 0;
        this.instanceId = "00000000-0000-0000-0000-000000000000";
        this.baselineId = 0n;
        this.ownerEpoch = 0n;
        this.sessionGeneration = 0n;
        this.serverTick = 0n;
        this.lastAcceptedInput = 0n;
        this.physicsVersion = null;
        this.contentHash = null;
        this.state = null;
        this.inputOrigin = null;

    }

    static serialize(value: MoveAck | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: MoveAck | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(17);
        writer.writeInt32(value.speedPercent);
        writer.writeInt32(value.jumpPercent);
        writer.writeInt64(value.skillRevision);
        writer.writeInt64(value.effectRevision);
        writer.writeInt32(value.worldId);
        writer.writeInt32(value.channelId);
        writer.writeInt32(value.mapId);
        writer.writeGuid(value.instanceId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.ownerEpoch);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt64(value.serverTick);
        writer.writeInt64(value.lastAcceptedInput);
        writer.writeString(value.physicsVersion);
        writer.writeString(value.contentHash);
        PhysicsFrame.serializeCore(writer, value.state);
        MovementClockOrigin.serializeCore(writer, value.inputOrigin);

    }

    static serializeArray(value: (MoveAck | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (MoveAck | null)[] | null): void {
        writer.writeArray(value, (writer, x) => MoveAck.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): MoveAck | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): MoveAck | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new MoveAck();
        if (count == 17) {
            value.speedPercent = reader.readInt32();
            value.jumpPercent = reader.readInt32();
            value.skillRevision = reader.readInt64();
            value.effectRevision = reader.readInt64();
            value.worldId = reader.readInt32();
            value.channelId = reader.readInt32();
            value.mapId = reader.readInt32();
            value.instanceId = reader.readGuid();
            value.baselineId = reader.readInt64();
            value.ownerEpoch = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.serverTick = reader.readInt64();
            value.lastAcceptedInput = reader.readInt64();
            value.physicsVersion = reader.readString();
            value.contentHash = reader.readString();
            value.state = PhysicsFrame.deserializeCore(reader);
            value.inputOrigin = MovementClockOrigin.deserializeCore(reader);

        }
        else if (count > 17) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.speedPercent = reader.readInt32(); if (count == 1) return value;
            value.jumpPercent = reader.readInt32(); if (count == 2) return value;
            value.skillRevision = reader.readInt64(); if (count == 3) return value;
            value.effectRevision = reader.readInt64(); if (count == 4) return value;
            value.worldId = reader.readInt32(); if (count == 5) return value;
            value.channelId = reader.readInt32(); if (count == 6) return value;
            value.mapId = reader.readInt32(); if (count == 7) return value;
            value.instanceId = reader.readGuid(); if (count == 8) return value;
            value.baselineId = reader.readInt64(); if (count == 9) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 10) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 11) return value;
            value.serverTick = reader.readInt64(); if (count == 12) return value;
            value.lastAcceptedInput = reader.readInt64(); if (count == 13) return value;
            value.physicsVersion = reader.readString(); if (count == 14) return value;
            value.contentHash = reader.readString(); if (count == 15) return value;
            value.state = PhysicsFrame.deserializeCore(reader); if (count == 16) return value;
            value.inputOrigin = MovementClockOrigin.deserializeCore(reader); if (count == 17) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (MoveAck | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (MoveAck | null)[] | null {
        return reader.readArray(reader => MoveAck.deserializeCore(reader));
    }
}
