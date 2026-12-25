import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class EconomyInputIntent {
    operationId: string;
    action: number;
    groupId: string;
    targetCharacterId: string;
    targetName: string | null;
    itemInstanceId: string;
    quantity: number;
    mesos: bigint;
    invitationId: string;
    role: number;
    text: string | null;
    emblemBackground: number;
    emblemSymbol: number;
    emblemColor: number;
    expectedRevision: bigint;

    constructor() {
        this.operationId = "00000000-0000-0000-0000-000000000000";
        this.action = 0;
        this.groupId = "00000000-0000-0000-0000-000000000000";
        this.targetCharacterId = "00000000-0000-0000-0000-000000000000";
        this.targetName = null;
        this.itemInstanceId = "00000000-0000-0000-0000-000000000000";
        this.quantity = 0;
        this.mesos = 0n;
        this.invitationId = "00000000-0000-0000-0000-000000000000";
        this.role = 0;
        this.text = null;
        this.emblemBackground = 0;
        this.emblemSymbol = 0;
        this.emblemColor = 0;
        this.expectedRevision = 0n;

    }

    static serialize(value: EconomyInputIntent | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: EconomyInputIntent | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(15);
        writer.writeGuid(value.operationId);
        writer.writeInt32(value.action);
        writer.writeGuid(value.groupId);
        writer.writeGuid(value.targetCharacterId);
        writer.writeString(value.targetName);
        writer.writeGuid(value.itemInstanceId);
        writer.writeInt32(value.quantity);
        writer.writeInt64(value.mesos);
        writer.writeGuid(value.invitationId);
        writer.writeInt32(value.role);
        writer.writeString(value.text);
        writer.writeInt32(value.emblemBackground);
        writer.writeInt32(value.emblemSymbol);
        writer.writeInt32(value.emblemColor);
        writer.writeInt64(value.expectedRevision);

    }

    static serializeArray(value: (EconomyInputIntent | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (EconomyInputIntent | null)[] | null): void {
        writer.writeArray(value, (writer, x) => EconomyInputIntent.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): EconomyInputIntent | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): EconomyInputIntent | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new EconomyInputIntent();
        if (count == 15) {
            value.operationId = reader.readGuid();
            value.action = reader.readInt32();
            value.groupId = reader.readGuid();
            value.targetCharacterId = reader.readGuid();
            value.targetName = reader.readString();
            value.itemInstanceId = reader.readGuid();
            value.quantity = reader.readInt32();
            value.mesos = reader.readInt64();
            value.invitationId = reader.readGuid();
            value.role = reader.readInt32();
            value.text = reader.readString();
            value.emblemBackground = reader.readInt32();
            value.emblemSymbol = reader.readInt32();
            value.emblemColor = reader.readInt32();
            value.expectedRevision = reader.readInt64();

        }
        else if (count > 15) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.operationId = reader.readGuid(); if (count == 1) return value;
            value.action = reader.readInt32(); if (count == 2) return value;
            value.groupId = reader.readGuid(); if (count == 3) return value;
            value.targetCharacterId = reader.readGuid(); if (count == 4) return value;
            value.targetName = reader.readString(); if (count == 5) return value;
            value.itemInstanceId = reader.readGuid(); if (count == 6) return value;
            value.quantity = reader.readInt32(); if (count == 7) return value;
            value.mesos = reader.readInt64(); if (count == 8) return value;
            value.invitationId = reader.readGuid(); if (count == 9) return value;
            value.role = reader.readInt32(); if (count == 10) return value;
            value.text = reader.readString(); if (count == 11) return value;
            value.emblemBackground = reader.readInt32(); if (count == 12) return value;
            value.emblemSymbol = reader.readInt32(); if (count == 13) return value;
            value.emblemColor = reader.readInt32(); if (count == 14) return value;
            value.expectedRevision = reader.readInt64(); if (count == 15) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (EconomyInputIntent | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (EconomyInputIntent | null)[] | null {
        return reader.readArray(reader => EconomyInputIntent.deserializeCore(reader));
    }
}
