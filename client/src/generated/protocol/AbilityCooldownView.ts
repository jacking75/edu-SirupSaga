import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class AbilityCooldownView {
    skillId: number;
    readyAt: bigint;
    operationId: string;

    constructor() {
        this.skillId = 0;
        this.readyAt = 0n;
        this.operationId = "00000000-0000-0000-0000-000000000000";

    }

    static serialize(value: AbilityCooldownView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: AbilityCooldownView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(3);
        writer.writeInt32(value.skillId);
        writer.writeInt64(value.readyAt);
        writer.writeGuid(value.operationId);

    }

    static serializeArray(value: (AbilityCooldownView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (AbilityCooldownView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => AbilityCooldownView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): AbilityCooldownView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): AbilityCooldownView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new AbilityCooldownView();
        if (count == 3) {
            value.skillId = reader.readInt32();
            value.readyAt = reader.readInt64();
            value.operationId = reader.readGuid();

        }
        else if (count > 3) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.skillId = reader.readInt32(); if (count == 1) return value;
            value.readyAt = reader.readInt64(); if (count == 2) return value;
            value.operationId = reader.readGuid(); if (count == 3) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (AbilityCooldownView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (AbilityCooldownView | null)[] | null {
        return reader.readArray(reader => AbilityCooldownView.deserializeCore(reader));
    }
}
