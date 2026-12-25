import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { EconomyTradeView } from "./EconomyTradeView.js";
import { EconomyListingView } from "./EconomyListingView.js";
import { EconomyGuildView } from "./EconomyGuildView.js";
import { EconomyGuildInvitationView } from "./EconomyGuildInvitationView.js";
import { SocialMemberView } from "./SocialMemberView.js";
import { EconomyReturnView } from "./EconomyReturnView.js";
import { EconomyBalanceReturnView } from "./EconomyBalanceReturnView.js";

export class EconomyFull {
    worldId: number;
    channelId: number;
    mapId: number;
    instanceId: string;
    characterId: string;
    baselineId: bigint;
    sessionGeneration: bigint;
    ownerEpoch: bigint;
    revision: bigint;
    snapshotId: string;
    chunkIndex: number;
    chunkCount: number;
    totalTrades: number;
    totalListings: number;
    totalReturns: number;
    trades: (EconomyTradeView | null)[] | null;
    listings: (EconomyListingView | null)[] | null;
    guild: EconomyGuildView | null;
    invitations: (EconomyGuildInvitationView | null)[] | null;
    players: (SocialMemberView | null)[] | null;
    returns: (EconomyReturnView | null)[] | null;
    balanceReturns: (EconomyBalanceReturnView | null)[] | null;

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
        this.snapshotId = "00000000-0000-0000-0000-000000000000";
        this.chunkIndex = 0;
        this.chunkCount = 0;
        this.totalTrades = 0;
        this.totalListings = 0;
        this.totalReturns = 0;
        this.trades = null;
        this.listings = null;
        this.guild = null;
        this.invitations = null;
        this.players = null;
        this.returns = null;
        this.balanceReturns = null;

    }

    static serialize(value: EconomyFull | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: EconomyFull | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(22);
        writer.writeInt32(value.worldId);
        writer.writeInt32(value.channelId);
        writer.writeInt32(value.mapId);
        writer.writeGuid(value.instanceId);
        writer.writeGuid(value.characterId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt64(value.ownerEpoch);
        writer.writeInt64(value.revision);
        writer.writeGuid(value.snapshotId);
        writer.writeInt32(value.chunkIndex);
        writer.writeInt32(value.chunkCount);
        writer.writeInt32(value.totalTrades);
        writer.writeInt32(value.totalListings);
        writer.writeInt32(value.totalReturns);
        writer.writeArray(value.trades, (writer, x) => EconomyTradeView.serializeCore(writer, x));
        writer.writeArray(value.listings, (writer, x) => EconomyListingView.serializeCore(writer, x));
        EconomyGuildView.serializeCore(writer, value.guild);
        writer.writeArray(value.invitations, (writer, x) => EconomyGuildInvitationView.serializeCore(writer, x));
        writer.writeArray(value.players, (writer, x) => SocialMemberView.serializeCore(writer, x));
        writer.writeArray(value.returns, (writer, x) => EconomyReturnView.serializeCore(writer, x));
        writer.writeArray(value.balanceReturns, (writer, x) => EconomyBalanceReturnView.serializeCore(writer, x));

    }

    static serializeArray(value: (EconomyFull | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (EconomyFull | null)[] | null): void {
        writer.writeArray(value, (writer, x) => EconomyFull.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): EconomyFull | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): EconomyFull | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new EconomyFull();
        if (count == 22) {
            value.worldId = reader.readInt32();
            value.channelId = reader.readInt32();
            value.mapId = reader.readInt32();
            value.instanceId = reader.readGuid();
            value.characterId = reader.readGuid();
            value.baselineId = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.ownerEpoch = reader.readInt64();
            value.revision = reader.readInt64();
            value.snapshotId = reader.readGuid();
            value.chunkIndex = reader.readInt32();
            value.chunkCount = reader.readInt32();
            value.totalTrades = reader.readInt32();
            value.totalListings = reader.readInt32();
            value.totalReturns = reader.readInt32();
            value.trades = reader.readArray(reader => EconomyTradeView.deserializeCore(reader));
            value.listings = reader.readArray(reader => EconomyListingView.deserializeCore(reader));
            value.guild = EconomyGuildView.deserializeCore(reader);
            value.invitations = reader.readArray(reader => EconomyGuildInvitationView.deserializeCore(reader));
            value.players = reader.readArray(reader => SocialMemberView.deserializeCore(reader));
            value.returns = reader.readArray(reader => EconomyReturnView.deserializeCore(reader));
            value.balanceReturns = reader.readArray(reader => EconomyBalanceReturnView.deserializeCore(reader));

        }
        else if (count > 22) {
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
            value.snapshotId = reader.readGuid(); if (count == 10) return value;
            value.chunkIndex = reader.readInt32(); if (count == 11) return value;
            value.chunkCount = reader.readInt32(); if (count == 12) return value;
            value.totalTrades = reader.readInt32(); if (count == 13) return value;
            value.totalListings = reader.readInt32(); if (count == 14) return value;
            value.totalReturns = reader.readInt32(); if (count == 15) return value;
            value.trades = reader.readArray(reader => EconomyTradeView.deserializeCore(reader)); if (count == 16) return value;
            value.listings = reader.readArray(reader => EconomyListingView.deserializeCore(reader)); if (count == 17) return value;
            value.guild = EconomyGuildView.deserializeCore(reader); if (count == 18) return value;
            value.invitations = reader.readArray(reader => EconomyGuildInvitationView.deserializeCore(reader)); if (count == 19) return value;
            value.players = reader.readArray(reader => SocialMemberView.deserializeCore(reader)); if (count == 20) return value;
            value.returns = reader.readArray(reader => EconomyReturnView.deserializeCore(reader)); if (count == 21) return value;
            value.balanceReturns = reader.readArray(reader => EconomyBalanceReturnView.deserializeCore(reader)); if (count == 22) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (EconomyFull | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (EconomyFull | null)[] | null {
        return reader.readArray(reader => EconomyFull.deserializeCore(reader));
    }
}
