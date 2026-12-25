import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class GrowthState {
    level: number;
    job: number;
    exp: bigint;
    expToNext: bigint;
    mesos: bigint;
    hp: number;
    mp: number;
    maxHp: number;
    maxMp: number;
    ap: number;
    sp: number;
    strength: number;
    dexterity: number;
    intelligence: number;
    luck: number;
    statsRevision: bigint;

    constructor() {
        this.level = 0;
        this.job = 0;
        this.exp = 0n;
        this.expToNext = 0n;
        this.mesos = 0n;
        this.hp = 0;
        this.mp = 0;
        this.maxHp = 0;
        this.maxMp = 0;
        this.ap = 0;
        this.sp = 0;
        this.strength = 0;
        this.dexterity = 0;
        this.intelligence = 0;
        this.luck = 0;
        this.statsRevision = 0n;

    }

    static serialize(value: GrowthState | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: GrowthState | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(16);
        writer.writeInt32(value.level);
        writer.writeInt32(value.job);
        writer.writeInt64(value.exp);
        writer.writeInt64(value.expToNext);
        writer.writeInt64(value.mesos);
        writer.writeInt32(value.hp);
        writer.writeInt32(value.mp);
        writer.writeInt32(value.maxHp);
        writer.writeInt32(value.maxMp);
        writer.writeInt32(value.ap);
        writer.writeInt32(value.sp);
        writer.writeInt32(value.strength);
        writer.writeInt32(value.dexterity);
        writer.writeInt32(value.intelligence);
        writer.writeInt32(value.luck);
        writer.writeInt64(value.statsRevision);

    }

    static serializeArray(value: (GrowthState | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (GrowthState | null)[] | null): void {
        writer.writeArray(value, (writer, x) => GrowthState.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): GrowthState | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): GrowthState | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new GrowthState();
        if (count == 16) {
            value.level = reader.readInt32();
            value.job = reader.readInt32();
            value.exp = reader.readInt64();
            value.expToNext = reader.readInt64();
            value.mesos = reader.readInt64();
            value.hp = reader.readInt32();
            value.mp = reader.readInt32();
            value.maxHp = reader.readInt32();
            value.maxMp = reader.readInt32();
            value.ap = reader.readInt32();
            value.sp = reader.readInt32();
            value.strength = reader.readInt32();
            value.dexterity = reader.readInt32();
            value.intelligence = reader.readInt32();
            value.luck = reader.readInt32();
            value.statsRevision = reader.readInt64();

        }
        else if (count > 16) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.level = reader.readInt32(); if (count == 1) return value;
            value.job = reader.readInt32(); if (count == 2) return value;
            value.exp = reader.readInt64(); if (count == 3) return value;
            value.expToNext = reader.readInt64(); if (count == 4) return value;
            value.mesos = reader.readInt64(); if (count == 5) return value;
            value.hp = reader.readInt32(); if (count == 6) return value;
            value.mp = reader.readInt32(); if (count == 7) return value;
            value.maxHp = reader.readInt32(); if (count == 8) return value;
            value.maxMp = reader.readInt32(); if (count == 9) return value;
            value.ap = reader.readInt32(); if (count == 10) return value;
            value.sp = reader.readInt32(); if (count == 11) return value;
            value.strength = reader.readInt32(); if (count == 12) return value;
            value.dexterity = reader.readInt32(); if (count == 13) return value;
            value.intelligence = reader.readInt32(); if (count == 14) return value;
            value.luck = reader.readInt32(); if (count == 15) return value;
            value.statsRevision = reader.readInt64(); if (count == 16) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (GrowthState | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (GrowthState | null)[] | null {
        return reader.readArray(reader => GrowthState.deserializeCore(reader));
    }
}
