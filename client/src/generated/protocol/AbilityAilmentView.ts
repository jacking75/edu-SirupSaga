import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class AbilityAilmentView {
    instanceId: string;
    mobSkillId: number;
    level: number;
    kind: number;
    amount: number;
    startedAt: bigint;
    expiresAt: bigint;
    operationId: string;

    constructor() {
        this.instanceId = "00000000-0000-0000-0000-000000000000";
        this.mobSkillId = 0;
        this.level = 0;
        this.kind = 0;
        this.amount = 0;
        this.startedAt = 0n;
        this.expiresAt = 0n;
        this.operationId = "00000000-0000-0000-0000-000000000000";

    }

    static serialize(value: AbilityAilmentView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: AbilityAilmentView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(8);
        writer.writeGuid(value.instanceId);
        writer.writeInt32(value.mobSkillId);
        writer.writeInt32(value.level);
        writer.writeInt32(value.kind);
        writer.writeInt32(value.amount);
        writer.writeInt64(value.startedAt);
        writer.writeInt64(value.expiresAt);
        writer.writeGuid(value.operationId);

    }

    static serializeArray(value: (AbilityAilmentView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (AbilityAilmentView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => AbilityAilmentView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): AbilityAilmentView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): AbilityAilmentView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new AbilityAilmentView();
        if (count == 8) {
            value.instanceId = reader.readGuid();
            value.mobSkillId = reader.readInt32();
            value.level = reader.readInt32();
            value.kind = reader.readInt32();
            value.amount = reader.readInt32();
            value.startedAt = reader.readInt64();
            value.expiresAt = reader.readInt64();
            value.operationId = reader.readGuid();

        }
        else if (count > 8) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.instanceId = reader.readGuid(); if (count == 1) return value;
            value.mobSkillId = reader.readInt32(); if (count == 2) return value;
            value.level = reader.readInt32(); if (count == 3) return value;
            value.kind = reader.readInt32(); if (count == 4) return value;
            value.amount = reader.readInt32(); if (count == 5) return value;
            value.startedAt = reader.readInt64(); if (count == 6) return value;
            value.expiresAt = reader.readInt64(); if (count == 7) return value;
            value.operationId = reader.readGuid(); if (count == 8) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (AbilityAilmentView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (AbilityAilmentView | null)[] | null {
        return reader.readArray(reader => AbilityAilmentView.deserializeCore(reader));
    }
}
