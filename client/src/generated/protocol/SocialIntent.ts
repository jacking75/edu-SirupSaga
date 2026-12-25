import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class SocialIntent {
    operationId: string;
    action: number;
    targetName: string | null;
    targetCharacterId: string;
    invitationId: string;
    chatChannel: number;
    text: string | null;
    expectedRevision: bigint;

    constructor() {
        this.operationId = "00000000-0000-0000-0000-000000000000";
        this.action = 0;
        this.targetName = null;
        this.targetCharacterId = "00000000-0000-0000-0000-000000000000";
        this.invitationId = "00000000-0000-0000-0000-000000000000";
        this.chatChannel = 0;
        this.text = null;
        this.expectedRevision = 0n;

    }

    static serialize(value: SocialIntent | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: SocialIntent | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(8);
        writer.writeGuid(value.operationId);
        writer.writeInt32(value.action);
        writer.writeString(value.targetName);
        writer.writeGuid(value.targetCharacterId);
        writer.writeGuid(value.invitationId);
        writer.writeInt32(value.chatChannel);
        writer.writeString(value.text);
        writer.writeInt64(value.expectedRevision);

    }

    static serializeArray(value: (SocialIntent | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (SocialIntent | null)[] | null): void {
        writer.writeArray(value, (writer, x) => SocialIntent.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): SocialIntent | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): SocialIntent | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new SocialIntent();
        if (count == 8) {
            value.operationId = reader.readGuid();
            value.action = reader.readInt32();
            value.targetName = reader.readString();
            value.targetCharacterId = reader.readGuid();
            value.invitationId = reader.readGuid();
            value.chatChannel = reader.readInt32();
            value.text = reader.readString();
            value.expectedRevision = reader.readInt64();

        }
        else if (count > 8) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.operationId = reader.readGuid(); if (count == 1) return value;
            value.action = reader.readInt32(); if (count == 2) return value;
            value.targetName = reader.readString(); if (count == 3) return value;
            value.targetCharacterId = reader.readGuid(); if (count == 4) return value;
            value.invitationId = reader.readGuid(); if (count == 5) return value;
            value.chatChannel = reader.readInt32(); if (count == 6) return value;
            value.text = reader.readString(); if (count == 7) return value;
            value.expectedRevision = reader.readInt64(); if (count == 8) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (SocialIntent | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (SocialIntent | null)[] | null {
        return reader.readArray(reader => SocialIntent.deserializeCore(reader));
    }
}
