import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { SocialMemberView } from "./SocialMemberView.js";
import { SocialInvitationView } from "./SocialInvitationView.js";

export class SocialFull {
    worldId: number;
    channelId: number;
    mapId: number;
    instanceId: string;
    characterId: string;
    baselineId: bigint;
    sessionGeneration: bigint;
    ownerEpoch: bigint;
    revision: bigint;
    buddies: (SocialMemberView | null)[] | null;
    invitations: (SocialInvitationView | null)[] | null;
    partyId: string;
    leaderCharacterId: string;
    partyMembers: (SocialMemberView | null)[] | null;
    snapshotId: string;
    chunkIndex: number;
    chunkCount: number;
    buddyCapacity: number;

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
        this.buddies = null;
        this.invitations = null;
        this.partyId = "00000000-0000-0000-0000-000000000000";
        this.leaderCharacterId = "00000000-0000-0000-0000-000000000000";
        this.partyMembers = null;
        this.snapshotId = "00000000-0000-0000-0000-000000000000";
        this.chunkIndex = 0;
        this.chunkCount = 0;
        this.buddyCapacity = 0;

    }

    static serialize(value: SocialFull | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: SocialFull | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(18);
        writer.writeInt32(value.worldId);
        writer.writeInt32(value.channelId);
        writer.writeInt32(value.mapId);
        writer.writeGuid(value.instanceId);
        writer.writeGuid(value.characterId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt64(value.ownerEpoch);
        writer.writeInt64(value.revision);
        writer.writeArray(value.buddies, (writer, x) => SocialMemberView.serializeCore(writer, x));
        writer.writeArray(value.invitations, (writer, x) => SocialInvitationView.serializeCore(writer, x));
        writer.writeGuid(value.partyId);
        writer.writeGuid(value.leaderCharacterId);
        writer.writeArray(value.partyMembers, (writer, x) => SocialMemberView.serializeCore(writer, x));
        writer.writeGuid(value.snapshotId);
        writer.writeInt32(value.chunkIndex);
        writer.writeInt32(value.chunkCount);
        writer.writeInt32(value.buddyCapacity);

    }

    static serializeArray(value: (SocialFull | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (SocialFull | null)[] | null): void {
        writer.writeArray(value, (writer, x) => SocialFull.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): SocialFull | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): SocialFull | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new SocialFull();
        if (count == 18) {
            value.worldId = reader.readInt32();
            value.channelId = reader.readInt32();
            value.mapId = reader.readInt32();
            value.instanceId = reader.readGuid();
            value.characterId = reader.readGuid();
            value.baselineId = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.ownerEpoch = reader.readInt64();
            value.revision = reader.readInt64();
            value.buddies = reader.readArray(reader => SocialMemberView.deserializeCore(reader));
            value.invitations = reader.readArray(reader => SocialInvitationView.deserializeCore(reader));
            value.partyId = reader.readGuid();
            value.leaderCharacterId = reader.readGuid();
            value.partyMembers = reader.readArray(reader => SocialMemberView.deserializeCore(reader));
            value.snapshotId = reader.readGuid();
            value.chunkIndex = reader.readInt32();
            value.chunkCount = reader.readInt32();
            value.buddyCapacity = reader.readInt32();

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
            value.characterId = reader.readGuid(); if (count == 5) return value;
            value.baselineId = reader.readInt64(); if (count == 6) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 7) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 8) return value;
            value.revision = reader.readInt64(); if (count == 9) return value;
            value.buddies = reader.readArray(reader => SocialMemberView.deserializeCore(reader)); if (count == 10) return value;
            value.invitations = reader.readArray(reader => SocialInvitationView.deserializeCore(reader)); if (count == 11) return value;
            value.partyId = reader.readGuid(); if (count == 12) return value;
            value.leaderCharacterId = reader.readGuid(); if (count == 13) return value;
            value.partyMembers = reader.readArray(reader => SocialMemberView.deserializeCore(reader)); if (count == 14) return value;
            value.snapshotId = reader.readGuid(); if (count == 15) return value;
            value.chunkIndex = reader.readInt32(); if (count == 16) return value;
            value.chunkCount = reader.readInt32(); if (count == 17) return value;
            value.buddyCapacity = reader.readInt32(); if (count == 18) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (SocialFull | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (SocialFull | null)[] | null {
        return reader.readArray(reader => SocialFull.deserializeCore(reader));
    }
}
