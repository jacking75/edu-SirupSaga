import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class EconomyGuildInvitationView {
    invitationId: string;
    guildId: string;
    fromId: string;
    toId: string;
    expiresAt: bigint;
    name: string | null;
    creationContract: boolean;
    signedCount: number;
    requiredSignatures: number;

    constructor() {
        this.invitationId = "00000000-0000-0000-0000-000000000000";
        this.guildId = "00000000-0000-0000-0000-000000000000";
        this.fromId = "00000000-0000-0000-0000-000000000000";
        this.toId = "00000000-0000-0000-0000-000000000000";
        this.expiresAt = 0n;
        this.name = null;
        this.creationContract = false;
        this.signedCount = 0;
        this.requiredSignatures = 0;

    }

    static serialize(value: EconomyGuildInvitationView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: EconomyGuildInvitationView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(9);
        writer.writeGuid(value.invitationId);
        writer.writeGuid(value.guildId);
        writer.writeGuid(value.fromId);
        writer.writeGuid(value.toId);
        writer.writeInt64(value.expiresAt);
        writer.writeString(value.name);
        writer.writeBoolean(value.creationContract);
        writer.writeInt32(value.signedCount);
        writer.writeInt32(value.requiredSignatures);

    }

    static serializeArray(value: (EconomyGuildInvitationView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (EconomyGuildInvitationView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => EconomyGuildInvitationView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): EconomyGuildInvitationView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): EconomyGuildInvitationView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new EconomyGuildInvitationView();
        if (count == 9) {
            value.invitationId = reader.readGuid();
            value.guildId = reader.readGuid();
            value.fromId = reader.readGuid();
            value.toId = reader.readGuid();
            value.expiresAt = reader.readInt64();
            value.name = reader.readString();
            value.creationContract = reader.readBoolean();
            value.signedCount = reader.readInt32();
            value.requiredSignatures = reader.readInt32();

        }
        else if (count > 9) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.invitationId = reader.readGuid(); if (count == 1) return value;
            value.guildId = reader.readGuid(); if (count == 2) return value;
            value.fromId = reader.readGuid(); if (count == 3) return value;
            value.toId = reader.readGuid(); if (count == 4) return value;
            value.expiresAt = reader.readInt64(); if (count == 5) return value;
            value.name = reader.readString(); if (count == 6) return value;
            value.creationContract = reader.readBoolean(); if (count == 7) return value;
            value.signedCount = reader.readInt32(); if (count == 8) return value;
            value.requiredSignatures = reader.readInt32(); if (count == 9) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (EconomyGuildInvitationView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (EconomyGuildInvitationView | null)[] | null {
        return reader.readArray(reader => EconomyGuildInvitationView.deserializeCore(reader));
    }
}
