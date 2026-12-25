import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class SocialChat {
    eventId: string;
    messageId: string;
    senderCharacterId: string;
    senderName: string | null;
    channel: number;
    text: string | null;
    membershipRevision: bigint;
    baselineId: bigint;
    sessionGeneration: bigint;
    ownerEpoch: bigint;
    senderSlot: number;
    senderGeneration: number;

    constructor() {
        this.eventId = "00000000-0000-0000-0000-000000000000";
        this.messageId = "00000000-0000-0000-0000-000000000000";
        this.senderCharacterId = "00000000-0000-0000-0000-000000000000";
        this.senderName = null;
        this.channel = 0;
        this.text = null;
        this.membershipRevision = 0n;
        this.baselineId = 0n;
        this.sessionGeneration = 0n;
        this.ownerEpoch = 0n;
        this.senderSlot = 0;
        this.senderGeneration = 0;

    }

    static serialize(value: SocialChat | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: SocialChat | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(12);
        writer.writeGuid(value.eventId);
        writer.writeGuid(value.messageId);
        writer.writeGuid(value.senderCharacterId);
        writer.writeString(value.senderName);
        writer.writeInt32(value.channel);
        writer.writeString(value.text);
        writer.writeInt64(value.membershipRevision);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt64(value.ownerEpoch);
        writer.writeInt32(value.senderSlot);
        writer.writeInt32(value.senderGeneration);

    }

    static serializeArray(value: (SocialChat | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (SocialChat | null)[] | null): void {
        writer.writeArray(value, (writer, x) => SocialChat.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): SocialChat | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): SocialChat | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new SocialChat();
        if (count == 12) {
            value.eventId = reader.readGuid();
            value.messageId = reader.readGuid();
            value.senderCharacterId = reader.readGuid();
            value.senderName = reader.readString();
            value.channel = reader.readInt32();
            value.text = reader.readString();
            value.membershipRevision = reader.readInt64();
            value.baselineId = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.ownerEpoch = reader.readInt64();
            value.senderSlot = reader.readInt32();
            value.senderGeneration = reader.readInt32();

        }
        else if (count > 12) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.eventId = reader.readGuid(); if (count == 1) return value;
            value.messageId = reader.readGuid(); if (count == 2) return value;
            value.senderCharacterId = reader.readGuid(); if (count == 3) return value;
            value.senderName = reader.readString(); if (count == 4) return value;
            value.channel = reader.readInt32(); if (count == 5) return value;
            value.text = reader.readString(); if (count == 6) return value;
            value.membershipRevision = reader.readInt64(); if (count == 7) return value;
            value.baselineId = reader.readInt64(); if (count == 8) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 9) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 10) return value;
            value.senderSlot = reader.readInt32(); if (count == 11) return value;
            value.senderGeneration = reader.readInt32(); if (count == 12) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (SocialChat | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (SocialChat | null)[] | null {
        return reader.readArray(reader => SocialChat.deserializeCore(reader));
    }
}
