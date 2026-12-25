import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { NpcConversationView } from "./NpcConversationView.js";
import { NpcDialogView } from "./NpcDialogView.js";
import { NpcAppearanceView } from "./NpcAppearanceView.js";

export class NpcFull {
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
    conversation: NpcConversationView | null;
    view: NpcDialogView | null;
    appearance: NpcAppearanceView | null;
    inventoryRevision: bigint;
    statsRevision: bigint;
    questRevision: bigint;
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
        this.conversation = null;
        this.view = null;
        this.appearance = null;
        this.inventoryRevision = 0n;
        this.statsRevision = 0n;
        this.questRevision = 0n;
        this.storageRevision = 0n;

    }

    static serialize(value: NpcFull | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: NpcFull | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(18);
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
        NpcConversationView.serializeCore(writer, value.conversation);
        NpcDialogView.serializeCore(writer, value.view);
        NpcAppearanceView.serializeCore(writer, value.appearance);
        writer.writeInt64(value.inventoryRevision);
        writer.writeInt64(value.statsRevision);
        writer.writeInt64(value.questRevision);
        writer.writeInt64(value.storageRevision);

    }

    static serializeArray(value: (NpcFull | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (NpcFull | null)[] | null): void {
        writer.writeArray(value, (writer, x) => NpcFull.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): NpcFull | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): NpcFull | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new NpcFull();
        if (count == 18) {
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
            value.conversation = NpcConversationView.deserializeCore(reader);
            value.view = NpcDialogView.deserializeCore(reader);
            value.appearance = NpcAppearanceView.deserializeCore(reader);
            value.inventoryRevision = reader.readInt64();
            value.statsRevision = reader.readInt64();
            value.questRevision = reader.readInt64();
            value.storageRevision = reader.readInt64();

        }
        else if (count > 18) {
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
            value.conversation = NpcConversationView.deserializeCore(reader); if (count == 12) return value;
            value.view = NpcDialogView.deserializeCore(reader); if (count == 13) return value;
            value.appearance = NpcAppearanceView.deserializeCore(reader); if (count == 14) return value;
            value.inventoryRevision = reader.readInt64(); if (count == 15) return value;
            value.statsRevision = reader.readInt64(); if (count == 16) return value;
            value.questRevision = reader.readInt64(); if (count == 17) return value;
            value.storageRevision = reader.readInt64(); if (count == 18) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (NpcFull | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (NpcFull | null)[] | null {
        return reader.readArray(reader => NpcFull.deserializeCore(reader));
    }
}
