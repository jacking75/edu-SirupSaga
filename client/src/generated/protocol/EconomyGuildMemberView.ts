import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class EconomyGuildMemberView {
    characterId: string;
    role: number;

    constructor() {
        this.characterId = "00000000-0000-0000-0000-000000000000";
        this.role = 0;

    }

    static serialize(value: EconomyGuildMemberView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: EconomyGuildMemberView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(2);
        writer.writeGuid(value.characterId);
        writer.writeInt32(value.role);

    }

    static serializeArray(value: (EconomyGuildMemberView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (EconomyGuildMemberView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => EconomyGuildMemberView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): EconomyGuildMemberView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): EconomyGuildMemberView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new EconomyGuildMemberView();
        if (count == 2) {
            value.characterId = reader.readGuid();
            value.role = reader.readInt32();

        }
        else if (count > 2) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.characterId = reader.readGuid(); if (count == 1) return value;
            value.role = reader.readInt32(); if (count == 2) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (EconomyGuildMemberView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (EconomyGuildMemberView | null)[] | null {
        return reader.readArray(reader => EconomyGuildMemberView.deserializeCore(reader));
    }
}
