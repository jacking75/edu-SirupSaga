import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { CommunicationWindowView } from "./CommunicationWindowView.js";
import { RoomInvitationView } from "./RoomInvitationView.js";
import { FameView } from "./FameView.js";

export class CommunityFull {
    worldId: number;
    channelId: number;
    mapId: number;
    instanceId: string;
    characterId: string;
    baselineId: bigint;
    sessionGeneration: bigint;
    ownerEpoch: bigint;
    revision: bigint;
    lastOperationId: string;
    windows: (CommunicationWindowView | null)[] | null;
    invitations: (RoomInvitationView | null)[] | null;
    fame: (FameView | null)[] | null;

    constructor() {
        this.worldId = 0;
        this.channelId = 0;
        this.mapId = 0;
        this.instanceId = "00000000-0000-0000-0000-000000000000";
        this.characterId = "00000000-0000-0000-0000-000000000000";
        this.baselineId = 0n;
        this.sessionGeneration = 0n;
        this.ownerEpoch = 0n;
        this.revision = 0n;
        this.lastOperationId = "00000000-0000-0000-0000-000000000000";
        this.windows = null;
        this.invitations = null;
        this.fame = null;

    }

    static serialize(value: CommunityFull | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: CommunityFull | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(13);
        writer.writeInt32(value.worldId);
        writer.writeInt32(value.channelId);
        writer.writeInt32(value.mapId);
        writer.writeGuid(value.instanceId);
        writer.writeGuid(value.characterId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt64(value.ownerEpoch);
        writer.writeInt64(value.revision);
        writer.writeGuid(value.lastOperationId);
        writer.writeArray(value.windows, (writer, x) => CommunicationWindowView.serializeCore(writer, x));
        writer.writeArray(value.invitations, (writer, x) => RoomInvitationView.serializeCore(writer, x));
        writer.writeArray(value.fame, (writer, x) => FameView.serializeCore(writer, x));

    }

    static serializeArray(value: (CommunityFull | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (CommunityFull | null)[] | null): void {
        writer.writeArray(value, (writer, x) => CommunityFull.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): CommunityFull | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): CommunityFull | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new CommunityFull();
        if (count == 13) {
            value.worldId = reader.readInt32();
            value.channelId = reader.readInt32();
            value.mapId = reader.readInt32();
            value.instanceId = reader.readGuid();
            value.characterId = reader.readGuid();
            value.baselineId = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.ownerEpoch = reader.readInt64();
            value.revision = reader.readInt64();
            value.lastOperationId = reader.readGuid();
            value.windows = reader.readArray(reader => CommunicationWindowView.deserializeCore(reader));
            value.invitations = reader.readArray(reader => RoomInvitationView.deserializeCore(reader));
            value.fame = reader.readArray(reader => FameView.deserializeCore(reader));

        }
        else if (count > 13) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.worldId = reader.readInt32(); if (count == 1) return value;
            value.channelId = reader.readInt32(); if (count == 2) return value;
            value.mapId = reader.readInt32(); if (count == 3) return value;
            value.instanceId = reader.readGuid(); if (count == 4) return value;
            value.characterId = reader.readGuid(); if (count == 5) return value;
            value.baselineId = reader.readInt64(); if (count == 6) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 7) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 8) return value;
            value.revision = reader.readInt64(); if (count == 9) return value;
            value.lastOperationId = reader.readGuid(); if (count == 10) return value;
            value.windows = reader.readArray(reader => CommunicationWindowView.deserializeCore(reader)); if (count == 11) return value;
            value.invitations = reader.readArray(reader => RoomInvitationView.deserializeCore(reader)); if (count == 12) return value;
            value.fame = reader.readArray(reader => FameView.deserializeCore(reader)); if (count == 13) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (CommunityFull | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (CommunityFull | null)[] | null {
        return reader.readArray(reader => CommunityFull.deserializeCore(reader));
    }
}
