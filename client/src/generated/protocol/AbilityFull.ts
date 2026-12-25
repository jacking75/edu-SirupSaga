import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { AbilityBaseStatsView } from "./AbilityBaseStatsView.js";
import { GrowthState } from "./GrowthState.js";
import { LearnedAbilityView } from "./LearnedAbilityView.js";
import { AbilityCooldownView } from "./AbilityCooldownView.js";
import { AbilityBuffView } from "./AbilityBuffView.js";
import { AbilityAilmentView } from "./AbilityAilmentView.js";

export class AbilityFull {
    operationId: string;
    worldId: number;
    channelId: number;
    mapId: number;
    instanceId: string;
    baselineId: bigint;
    ownerEpoch: bigint;
    sessionGeneration: bigint;
    serverTick: bigint;
    serverNow: bigint;
    characterId: string;
    contentHash: string | null;
    rulesVersion: string | null;
    snapshotId: string;
    chunkIndex: number;
    chunkCount: number;
    totalSkills: number;
    totalCooldowns: number;
    totalBuffs: number;
    statsRevision: bigint;
    inventoryRevision: bigint;
    skillRevision: bigint;
    effectRevision: bigint;
    lastCastSequence: bigint;
    baseStats: AbilityBaseStatsView | null;
    effectiveStats: GrowthState | null;
    skills: (LearnedAbilityView | null)[] | null;
    cooldowns: (AbilityCooldownView | null)[] | null;
    buffs: (AbilityBuffView | null)[] | null;
    ailments: (AbilityAilmentView | null)[] | null;

    constructor() {
        this.operationId = "00000000-0000-0000-0000-000000000000";
        this.worldId = 0;
        this.channelId = 0;
        this.mapId = 0;
        this.instanceId = "00000000-0000-0000-0000-000000000000";
        this.baselineId = 0n;
        this.ownerEpoch = 0n;
        this.sessionGeneration = 0n;
        this.serverTick = 0n;
        this.serverNow = 0n;
        this.characterId = "00000000-0000-0000-0000-000000000000";
        this.contentHash = null;
        this.rulesVersion = null;
        this.snapshotId = "00000000-0000-0000-0000-000000000000";
        this.chunkIndex = 0;
        this.chunkCount = 0;
        this.totalSkills = 0;
        this.totalCooldowns = 0;
        this.totalBuffs = 0;
        this.statsRevision = 0n;
        this.inventoryRevision = 0n;
        this.skillRevision = 0n;
        this.effectRevision = 0n;
        this.lastCastSequence = 0n;
        this.baseStats = null;
        this.effectiveStats = null;
        this.skills = null;
        this.cooldowns = null;
        this.buffs = null;
        this.ailments = null;

    }

    static serialize(value: AbilityFull | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: AbilityFull | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(30);
        writer.writeGuid(value.operationId);
        writer.writeInt32(value.worldId);
        writer.writeInt32(value.channelId);
        writer.writeInt32(value.mapId);
        writer.writeGuid(value.instanceId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.ownerEpoch);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt64(value.serverTick);
        writer.writeInt64(value.serverNow);
        writer.writeGuid(value.characterId);
        writer.writeString(value.contentHash);
        writer.writeString(value.rulesVersion);
        writer.writeGuid(value.snapshotId);
        writer.writeInt32(value.chunkIndex);
        writer.writeInt32(value.chunkCount);
        writer.writeInt32(value.totalSkills);
        writer.writeInt32(value.totalCooldowns);
        writer.writeInt32(value.totalBuffs);
        writer.writeInt64(value.statsRevision);
        writer.writeInt64(value.inventoryRevision);
        writer.writeInt64(value.skillRevision);
        writer.writeInt64(value.effectRevision);
        writer.writeInt64(value.lastCastSequence);
        AbilityBaseStatsView.serializeCore(writer, value.baseStats);
        GrowthState.serializeCore(writer, value.effectiveStats);
        writer.writeArray(value.skills, (writer, x) => LearnedAbilityView.serializeCore(writer, x));
        writer.writeArray(value.cooldowns, (writer, x) => AbilityCooldownView.serializeCore(writer, x));
        writer.writeArray(value.buffs, (writer, x) => AbilityBuffView.serializeCore(writer, x));
        writer.writeArray(value.ailments, (writer, x) => AbilityAilmentView.serializeCore(writer, x));

    }

    static serializeArray(value: (AbilityFull | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (AbilityFull | null)[] | null): void {
        writer.writeArray(value, (writer, x) => AbilityFull.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): AbilityFull | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): AbilityFull | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new AbilityFull();
        if (count == 30) {
            value.operationId = reader.readGuid();
            value.worldId = reader.readInt32();
            value.channelId = reader.readInt32();
            value.mapId = reader.readInt32();
            value.instanceId = reader.readGuid();
            value.baselineId = reader.readInt64();
            value.ownerEpoch = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.serverTick = reader.readInt64();
            value.serverNow = reader.readInt64();
            value.characterId = reader.readGuid();
            value.contentHash = reader.readString();
            value.rulesVersion = reader.readString();
            value.snapshotId = reader.readGuid();
            value.chunkIndex = reader.readInt32();
            value.chunkCount = reader.readInt32();
            value.totalSkills = reader.readInt32();
            value.totalCooldowns = reader.readInt32();
            value.totalBuffs = reader.readInt32();
            value.statsRevision = reader.readInt64();
            value.inventoryRevision = reader.readInt64();
            value.skillRevision = reader.readInt64();
            value.effectRevision = reader.readInt64();
            value.lastCastSequence = reader.readInt64();
            value.baseStats = AbilityBaseStatsView.deserializeCore(reader);
            value.effectiveStats = GrowthState.deserializeCore(reader);
            value.skills = reader.readArray(reader => LearnedAbilityView.deserializeCore(reader));
            value.cooldowns = reader.readArray(reader => AbilityCooldownView.deserializeCore(reader));
            value.buffs = reader.readArray(reader => AbilityBuffView.deserializeCore(reader));
            value.ailments = reader.readArray(reader => AbilityAilmentView.deserializeCore(reader));

        }
        else if (count > 30) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.operationId = reader.readGuid(); if (count == 1) return value;
            value.worldId = reader.readInt32(); if (count == 2) return value;
            value.channelId = reader.readInt32(); if (count == 3) return value;
            value.mapId = reader.readInt32(); if (count == 4) return value;
            value.instanceId = reader.readGuid(); if (count == 5) return value;
            value.baselineId = reader.readInt64(); if (count == 6) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 7) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 8) return value;
            value.serverTick = reader.readInt64(); if (count == 9) return value;
            value.serverNow = reader.readInt64(); if (count == 10) return value;
            value.characterId = reader.readGuid(); if (count == 11) return value;
            value.contentHash = reader.readString(); if (count == 12) return value;
            value.rulesVersion = reader.readString(); if (count == 13) return value;
            value.snapshotId = reader.readGuid(); if (count == 14) return value;
            value.chunkIndex = reader.readInt32(); if (count == 15) return value;
            value.chunkCount = reader.readInt32(); if (count == 16) return value;
            value.totalSkills = reader.readInt32(); if (count == 17) return value;
            value.totalCooldowns = reader.readInt32(); if (count == 18) return value;
            value.totalBuffs = reader.readInt32(); if (count == 19) return value;
            value.statsRevision = reader.readInt64(); if (count == 20) return value;
            value.inventoryRevision = reader.readInt64(); if (count == 21) return value;
            value.skillRevision = reader.readInt64(); if (count == 22) return value;
            value.effectRevision = reader.readInt64(); if (count == 23) return value;
            value.lastCastSequence = reader.readInt64(); if (count == 24) return value;
            value.baseStats = AbilityBaseStatsView.deserializeCore(reader); if (count == 25) return value;
            value.effectiveStats = GrowthState.deserializeCore(reader); if (count == 26) return value;
            value.skills = reader.readArray(reader => LearnedAbilityView.deserializeCore(reader)); if (count == 27) return value;
            value.cooldowns = reader.readArray(reader => AbilityCooldownView.deserializeCore(reader)); if (count == 28) return value;
            value.buffs = reader.readArray(reader => AbilityBuffView.deserializeCore(reader)); if (count == 29) return value;
            value.ailments = reader.readArray(reader => AbilityAilmentView.deserializeCore(reader)); if (count == 30) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (AbilityFull | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (AbilityFull | null)[] | null {
        return reader.readArray(reader => AbilityFull.deserializeCore(reader));
    }
}
