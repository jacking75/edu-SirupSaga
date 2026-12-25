import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class NpcResult {
    worldId: number;
    channelId: number;
    mapId: number;
    instanceId: string;
    baselineId: bigint;
    ownerEpoch: bigint;
    sessionGeneration: bigint;
    serverTick: bigint;
    characterId: string;
    contentHash: string | null;
    operationId: string;
    conversationId: string;
    stepId: bigint;
    accepted: boolean;
    code: string | null;
    status: string | null;
    inventoryRevision: bigint;
    statsRevision: bigint;
    questRevision: bigint;
    appearanceRevision: bigint;
    storageRevision: bigint;

    constructor() {
        this.worldId = 0;
        this.channelId = 0;
        this.mapId = 0;
        this.instanceId = "00000000-0000-0000-0000-000000000000";
        this.baselineId = 0n;
        this.ownerEpoch = 0n;
        this.sessionGeneration = 0n;
        this.serverTick = 0n;
        this.characterId = "00000000-0000-0000-0000-000000000000";
        this.contentHash = null;
        this.operationId = "00000000-0000-0000-0000-000000000000";
        this.conversationId = "00000000-0000-0000-0000-000000000000";
        this.stepId = 0n;
        this.accepted = false;
        this.code = null;
        this.status = null;
        this.inventoryRevision = 0n;
        this.statsRevision = 0n;
        this.questRevision = 0n;
        this.appearanceRevision = 0n;
        this.storageRevision = 0n;

    }

    static serialize(value: NpcResult | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: NpcResult | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(21);
        writer.writeInt32(value.worldId);
        writer.writeInt32(value.channelId);
        writer.writeInt32(value.mapId);
        writer.writeGuid(value.instanceId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.ownerEpoch);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt64(value.serverTick);
        writer.writeGuid(value.characterId);
        writer.writeString(value.contentHash);
        writer.writeGuid(value.operationId);
        writer.writeGuid(value.conversationId);
        writer.writeInt64(value.stepId);
        writer.writeBoolean(value.accepted);
        writer.writeString(value.code);
        writer.writeString(value.status);
        writer.writeInt64(value.inventoryRevision);
        writer.writeInt64(value.statsRevision);
        writer.writeInt64(value.questRevision);
        writer.writeInt64(value.appearanceRevision);
        writer.writeInt64(value.storageRevision);

    }

    static serializeArray(value: (NpcResult | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (NpcResult | null)[] | null): void {
        writer.writeArray(value, (writer, x) => NpcResult.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): NpcResult | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): NpcResult | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new NpcResult();
        if (count == 21) {
            value.worldId = reader.readInt32();
            value.channelId = reader.readInt32();
            value.mapId = reader.readInt32();
            value.instanceId = reader.readGuid();
            value.baselineId = reader.readInt64();
            value.ownerEpoch = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.serverTick = reader.readInt64();
            value.characterId = reader.readGuid();
            value.contentHash = reader.readString();
            value.operationId = reader.readGuid();
            value.conversationId = reader.readGuid();
            value.stepId = reader.readInt64();
            value.accepted = reader.readBoolean();
            value.code = reader.readString();
            value.status = reader.readString();
            value.inventoryRevision = reader.readInt64();
            value.statsRevision = reader.readInt64();
            value.questRevision = reader.readInt64();
            value.appearanceRevision = reader.readInt64();
            value.storageRevision = reader.readInt64();

        }
        else if (count > 21) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.worldId = reader.readInt32(); if (count == 1) return value;
            value.channelId = reader.readInt32(); if (count == 2) return value;
            value.mapId = reader.readInt32(); if (count == 3) return value;
            value.instanceId = reader.readGuid(); if (count == 4) return value;
            value.baselineId = reader.readInt64(); if (count == 5) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 6) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 7) return value;
            value.serverTick = reader.readInt64(); if (count == 8) return value;
            value.characterId = reader.readGuid(); if (count == 9) return value;
            value.contentHash = reader.readString(); if (count == 10) return value;
            value.operationId = reader.readGuid(); if (count == 11) return value;
            value.conversationId = reader.readGuid(); if (count == 12) return value;
            value.stepId = reader.readInt64(); if (count == 13) return value;
            value.accepted = reader.readBoolean(); if (count == 14) return value;
            value.code = reader.readString(); if (count == 15) return value;
            value.status = reader.readString(); if (count == 16) return value;
            value.inventoryRevision = reader.readInt64(); if (count == 17) return value;
            value.statsRevision = reader.readInt64(); if (count == 18) return value;
            value.questRevision = reader.readInt64(); if (count == 19) return value;
            value.appearanceRevision = reader.readInt64(); if (count == 20) return value;
            value.storageRevision = reader.readInt64(); if (count == 21) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (NpcResult | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (NpcResult | null)[] | null {
        return reader.readArray(reader => NpcResult.deserializeCore(reader));
    }
}
