import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class AbilityBonusView {
    strength: number;
    dexterity: number;
    intelligence: number;
    luck: number;
    maxHp: number;
    maxMp: number;
    weaponAttack: number;
    magicAttack: number;
    physicalDefense: number;
    magicDefense: number;
    accuracy: number;
    avoidability: number;
    hands: number;
    speed: number;
    jump: number;

    constructor() {
        this.strength = 0;
        this.dexterity = 0;
        this.intelligence = 0;
        this.luck = 0;
        this.maxHp = 0;
        this.maxMp = 0;
        this.weaponAttack = 0;
        this.magicAttack = 0;
        this.physicalDefense = 0;
        this.magicDefense = 0;
        this.accuracy = 0;
        this.avoidability = 0;
        this.hands = 0;
        this.speed = 0;
        this.jump = 0;

    }

    static serialize(value: AbilityBonusView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: AbilityBonusView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(15);
        writer.writeInt32(value.strength);
        writer.writeInt32(value.dexterity);
        writer.writeInt32(value.intelligence);
        writer.writeInt32(value.luck);
        writer.writeInt32(value.maxHp);
        writer.writeInt32(value.maxMp);
        writer.writeInt32(value.weaponAttack);
        writer.writeInt32(value.magicAttack);
        writer.writeInt32(value.physicalDefense);
        writer.writeInt32(value.magicDefense);
        writer.writeInt32(value.accuracy);
        writer.writeInt32(value.avoidability);
        writer.writeInt32(value.hands);
        writer.writeInt32(value.speed);
        writer.writeInt32(value.jump);

    }

    static serializeArray(value: (AbilityBonusView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (AbilityBonusView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => AbilityBonusView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): AbilityBonusView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): AbilityBonusView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new AbilityBonusView();
        if (count == 15) {
            value.strength = reader.readInt32();
            value.dexterity = reader.readInt32();
            value.intelligence = reader.readInt32();
            value.luck = reader.readInt32();
            value.maxHp = reader.readInt32();
            value.maxMp = reader.readInt32();
            value.weaponAttack = reader.readInt32();
            value.magicAttack = reader.readInt32();
            value.physicalDefense = reader.readInt32();
            value.magicDefense = reader.readInt32();
            value.accuracy = reader.readInt32();
            value.avoidability = reader.readInt32();
            value.hands = reader.readInt32();
            value.speed = reader.readInt32();
            value.jump = reader.readInt32();

        }
        else if (count > 15) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.strength = reader.readInt32(); if (count == 1) return value;
            value.dexterity = reader.readInt32(); if (count == 2) return value;
            value.intelligence = reader.readInt32(); if (count == 3) return value;
            value.luck = reader.readInt32(); if (count == 4) return value;
            value.maxHp = reader.readInt32(); if (count == 5) return value;
            value.maxMp = reader.readInt32(); if (count == 6) return value;
            value.weaponAttack = reader.readInt32(); if (count == 7) return value;
            value.magicAttack = reader.readInt32(); if (count == 8) return value;
            value.physicalDefense = reader.readInt32(); if (count == 9) return value;
            value.magicDefense = reader.readInt32(); if (count == 10) return value;
            value.accuracy = reader.readInt32(); if (count == 11) return value;
            value.avoidability = reader.readInt32(); if (count == 12) return value;
            value.hands = reader.readInt32(); if (count == 13) return value;
            value.speed = reader.readInt32(); if (count == 14) return value;
            value.jump = reader.readInt32(); if (count == 15) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (AbilityBonusView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (AbilityBonusView | null)[] | null {
        return reader.readArray(reader => AbilityBonusView.deserializeCore(reader));
    }
}
