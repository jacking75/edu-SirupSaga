import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class NpcAppearanceView {
    skin: number;
    face: number;
    hair: number;
    gender: number;
    revision: bigint;

    constructor() {
        this.skin = 0;
        this.face = 0;
        this.hair = 0;
        this.gender = 0;
        this.revision = 0n;

    }

    static serialize(value: NpcAppearanceView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: NpcAppearanceView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(5);
        writer.writeInt32(value.skin);
        writer.writeInt32(value.face);
        writer.writeInt32(value.hair);
        writer.writeInt32(value.gender);
        writer.writeInt64(value.revision);

    }

    static serializeArray(value: (NpcAppearanceView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (NpcAppearanceView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => NpcAppearanceView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): NpcAppearanceView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): NpcAppearanceView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new NpcAppearanceView();
        if (count == 5) {
            value.skin = reader.readInt32();
            value.face = reader.readInt32();
            value.hair = reader.readInt32();
            value.gender = reader.readInt32();
            value.revision = reader.readInt64();

        }
        else if (count > 5) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.skin = reader.readInt32(); if (count == 1) return value;
            value.face = reader.readInt32(); if (count == 2) return value;
            value.hair = reader.readInt32(); if (count == 3) return value;
            value.gender = reader.readInt32(); if (count == 4) return value;
            value.revision = reader.readInt64(); if (count == 5) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (NpcAppearanceView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (NpcAppearanceView | null)[] | null {
        return reader.readArray(reader => NpcAppearanceView.deserializeCore(reader));
    }
}
