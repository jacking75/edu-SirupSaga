import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class FameView {
    characterId: string;
    name: string | null;
    fame: number;
    revision: bigint;

    constructor() {
        this.characterId = "00000000-0000-0000-0000-000000000000";
        this.name = null;
        this.fame = 0;
        this.revision = 0n;

    }

    static serialize(value: FameView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: FameView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(4);
        writer.writeGuid(value.characterId);
        writer.writeString(value.name);
        writer.writeInt32(value.fame);
        writer.writeInt64(value.revision);

    }

    static serializeArray(value: (FameView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (FameView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => FameView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): FameView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): FameView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new FameView();
        if (count == 4) {
            value.characterId = reader.readGuid();
            value.name = reader.readString();
            value.fame = reader.readInt32();
            value.revision = reader.readInt64();

        }
        else if (count > 4) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.characterId = reader.readGuid(); if (count == 1) return value;
            value.name = reader.readString(); if (count == 2) return value;
            value.fame = reader.readInt32(); if (count == 3) return value;
            value.revision = reader.readInt64(); if (count == 4) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (FameView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (FameView | null)[] | null {
        return reader.readArray(reader => FameView.deserializeCore(reader));
    }
}
