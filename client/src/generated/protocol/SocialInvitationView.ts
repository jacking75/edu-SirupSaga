import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class SocialInvitationView {
    invitationId: string;
    kind: number;
    fromCharacterId: string;
    fromName: string | null;
    toCharacterId: string;
    toName: string | null;
    partyId: string;

    constructor() {
        this.invitationId = "00000000-0000-0000-0000-000000000000";
        this.kind = 0;
        this.fromCharacterId = "00000000-0000-0000-0000-000000000000";
        this.fromName = null;
        this.toCharacterId = "00000000-0000-0000-0000-000000000000";
        this.toName = null;
        this.partyId = "00000000-0000-0000-0000-000000000000";

    }

    static serialize(value: SocialInvitationView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: SocialInvitationView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(7);
        writer.writeGuid(value.invitationId);
        writer.writeInt32(value.kind);
        writer.writeGuid(value.fromCharacterId);
        writer.writeString(value.fromName);
        writer.writeGuid(value.toCharacterId);
        writer.writeString(value.toName);
        writer.writeGuid(value.partyId);

    }

    static serializeArray(value: (SocialInvitationView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (SocialInvitationView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => SocialInvitationView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): SocialInvitationView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): SocialInvitationView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new SocialInvitationView();
        if (count == 7) {
            value.invitationId = reader.readGuid();
            value.kind = reader.readInt32();
            value.fromCharacterId = reader.readGuid();
            value.fromName = reader.readString();
            value.toCharacterId = reader.readGuid();
            value.toName = reader.readString();
            value.partyId = reader.readGuid();

        }
        else if (count > 7) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.invitationId = reader.readGuid(); if (count == 1) return value;
            value.kind = reader.readInt32(); if (count == 2) return value;
            value.fromCharacterId = reader.readGuid(); if (count == 3) return value;
            value.fromName = reader.readString(); if (count == 4) return value;
            value.toCharacterId = reader.readGuid(); if (count == 5) return value;
            value.toName = reader.readString(); if (count == 6) return value;
            value.partyId = reader.readGuid(); if (count == 7) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (SocialInvitationView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (SocialInvitationView | null)[] | null {
        return reader.readArray(reader => SocialInvitationView.deserializeCore(reader));
    }
}
