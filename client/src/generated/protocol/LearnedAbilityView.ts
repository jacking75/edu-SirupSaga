import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class LearnedAbilityView {
    skillId: number;
    level: number;

    constructor() {
        this.skillId = 0;
        this.level = 0;

    }

    static serialize(value: LearnedAbilityView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: LearnedAbilityView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(2);
        writer.writeInt32(value.skillId);
        writer.writeInt32(value.level);

    }

    static serializeArray(value: (LearnedAbilityView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (LearnedAbilityView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => LearnedAbilityView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): LearnedAbilityView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): LearnedAbilityView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new LearnedAbilityView();
        if (count == 2) {
            value.skillId = reader.readInt32();
            value.level = reader.readInt32();

        }
        else if (count > 2) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.skillId = reader.readInt32(); if (count == 1) return value;
            value.level = reader.readInt32(); if (count == 2) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (LearnedAbilityView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (LearnedAbilityView | null)[] | null {
        return reader.readArray(reader => LearnedAbilityView.deserializeCore(reader));
    }
}
