import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { AbilityBonusView } from "./AbilityBonusView.js";

export class AbilityBuffView {
    instanceId: string;
    sourceCharacterId: string;
    skillId: number;
    level: number;
    stackGroup: string | null;
    startedAt: bigint;
    expiresAt: bigint;
    operationId: string;
    rulesVersion: string | null;
    bonuses: AbilityBonusView | null;
    maxHpPercent: number;
    maxMpPercent: number;
    magicGuardPercent: number;
    invinciblePercent: number;
    powerGuardPercent: number;
    darkSight: boolean;
    soulArrow: boolean;
    booster: number;
    mesoGuardPercent: number;
    mesosPerAbsorbedHp: number;
    holySymbolPercent: number;
    recoveryHp: number;
    recoveryPeriodMs: number;
    nextRecoveryAt: bigint;
    lastRecoveryTick: bigint;
    shadowDamagePercent: number;
    shadowExtraHits: number;
    comboCount: number;

    constructor() {
        this.instanceId = "00000000-0000-0000-0000-000000000000";
        this.sourceCharacterId = "00000000-0000-0000-0000-000000000000";
        this.skillId = 0;
        this.level = 0;
        this.stackGroup = null;
        this.startedAt = 0n;
        this.expiresAt = 0n;
        this.operationId = "00000000-0000-0000-0000-000000000000";
        this.rulesVersion = null;
        this.bonuses = null;
        this.maxHpPercent = 0;
        this.maxMpPercent = 0;
        this.magicGuardPercent = 0;
        this.invinciblePercent = 0;
        this.powerGuardPercent = 0;
        this.darkSight = false;
        this.soulArrow = false;
        this.booster = 0;
        this.mesoGuardPercent = 0;
        this.mesosPerAbsorbedHp = 0;
        this.holySymbolPercent = 0;
        this.recoveryHp = 0;
        this.recoveryPeriodMs = 0;
        this.nextRecoveryAt = 0n;
        this.lastRecoveryTick = 0n;
        this.shadowDamagePercent = 0;
        this.shadowExtraHits = 0;
        this.comboCount = 0;

    }

    static serialize(value: AbilityBuffView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: AbilityBuffView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(28);
        writer.writeGuid(value.instanceId);
        writer.writeGuid(value.sourceCharacterId);
        writer.writeInt32(value.skillId);
        writer.writeInt32(value.level);
        writer.writeString(value.stackGroup);
        writer.writeInt64(value.startedAt);
        writer.writeInt64(value.expiresAt);
        writer.writeGuid(value.operationId);
        writer.writeString(value.rulesVersion);
        AbilityBonusView.serializeCore(writer, value.bonuses);
        writer.writeInt32(value.maxHpPercent);
        writer.writeInt32(value.maxMpPercent);
        writer.writeInt32(value.magicGuardPercent);
        writer.writeInt32(value.invinciblePercent);
        writer.writeInt32(value.powerGuardPercent);
        writer.writeBoolean(value.darkSight);
        writer.writeBoolean(value.soulArrow);
        writer.writeInt32(value.booster);
        writer.writeInt32(value.mesoGuardPercent);
        writer.writeInt32(value.mesosPerAbsorbedHp);
        writer.writeInt32(value.holySymbolPercent);
        writer.writeInt32(value.recoveryHp);
        writer.writeInt32(value.recoveryPeriodMs);
        writer.writeInt64(value.nextRecoveryAt);
        writer.writeInt64(value.lastRecoveryTick);
        writer.writeInt32(value.shadowDamagePercent);
        writer.writeInt32(value.shadowExtraHits);
        writer.writeInt32(value.comboCount);

    }

    static serializeArray(value: (AbilityBuffView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (AbilityBuffView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => AbilityBuffView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): AbilityBuffView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): AbilityBuffView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new AbilityBuffView();
        if (count == 28) {
            value.instanceId = reader.readGuid();
            value.sourceCharacterId = reader.readGuid();
            value.skillId = reader.readInt32();
            value.level = reader.readInt32();
            value.stackGroup = reader.readString();
            value.startedAt = reader.readInt64();
            value.expiresAt = reader.readInt64();
            value.operationId = reader.readGuid();
            value.rulesVersion = reader.readString();
            value.bonuses = AbilityBonusView.deserializeCore(reader);
            value.maxHpPercent = reader.readInt32();
            value.maxMpPercent = reader.readInt32();
            value.magicGuardPercent = reader.readInt32();
            value.invinciblePercent = reader.readInt32();
            value.powerGuardPercent = reader.readInt32();
            value.darkSight = reader.readBoolean();
            value.soulArrow = reader.readBoolean();
            value.booster = reader.readInt32();
            value.mesoGuardPercent = reader.readInt32();
            value.mesosPerAbsorbedHp = reader.readInt32();
            value.holySymbolPercent = reader.readInt32();
            value.recoveryHp = reader.readInt32();
            value.recoveryPeriodMs = reader.readInt32();
            value.nextRecoveryAt = reader.readInt64();
            value.lastRecoveryTick = reader.readInt64();
            value.shadowDamagePercent = reader.readInt32();
            value.shadowExtraHits = reader.readInt32();
            value.comboCount = reader.readInt32();

        }
        else if (count > 28) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.instanceId = reader.readGuid(); if (count == 1) return value;
            value.sourceCharacterId = reader.readGuid(); if (count == 2) return value;
            value.skillId = reader.readInt32(); if (count == 3) return value;
            value.level = reader.readInt32(); if (count == 4) return value;
            value.stackGroup = reader.readString(); if (count == 5) return value;
            value.startedAt = reader.readInt64(); if (count == 6) return value;
            value.expiresAt = reader.readInt64(); if (count == 7) return value;
            value.operationId = reader.readGuid(); if (count == 8) return value;
            value.rulesVersion = reader.readString(); if (count == 9) return value;
            value.bonuses = AbilityBonusView.deserializeCore(reader); if (count == 10) return value;
            value.maxHpPercent = reader.readInt32(); if (count == 11) return value;
            value.maxMpPercent = reader.readInt32(); if (count == 12) return value;
            value.magicGuardPercent = reader.readInt32(); if (count == 13) return value;
            value.invinciblePercent = reader.readInt32(); if (count == 14) return value;
            value.powerGuardPercent = reader.readInt32(); if (count == 15) return value;
            value.darkSight = reader.readBoolean(); if (count == 16) return value;
            value.soulArrow = reader.readBoolean(); if (count == 17) return value;
            value.booster = reader.readInt32(); if (count == 18) return value;
            value.mesoGuardPercent = reader.readInt32(); if (count == 19) return value;
            value.mesosPerAbsorbedHp = reader.readInt32(); if (count == 20) return value;
            value.holySymbolPercent = reader.readInt32(); if (count == 21) return value;
            value.recoveryHp = reader.readInt32(); if (count == 22) return value;
            value.recoveryPeriodMs = reader.readInt32(); if (count == 23) return value;
            value.nextRecoveryAt = reader.readInt64(); if (count == 24) return value;
            value.lastRecoveryTick = reader.readInt64(); if (count == 25) return value;
            value.shadowDamagePercent = reader.readInt32(); if (count == 26) return value;
            value.shadowExtraHits = reader.readInt32(); if (count == 27) return value;
            value.comboCount = reader.readInt32(); if (count == 28) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (AbilityBuffView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (AbilityBuffView | null)[] | null {
        return reader.readArray(reader => AbilityBuffView.deserializeCore(reader));
    }
}
