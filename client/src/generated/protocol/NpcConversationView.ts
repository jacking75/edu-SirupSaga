import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class NpcConversationView {
    conversationId: string;
    npcId: number;
    scriptSha: string | null;
    scriptVersion: string | null;
    nodeKey: string | null;
    stepId: bigint;
    state: number;
    expiresAt: bigint;

    constructor() {
        this.conversationId = "00000000-0000-0000-0000-000000000000";
        this.npcId = 0;
        this.scriptSha = null;
        this.scriptVersion = null;
        this.nodeKey = null;
        this.stepId = 0n;
        this.state = 0;
        this.expiresAt = 0n;

    }

    static serialize(value: NpcConversationView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: NpcConversationView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(8);
        writer.writeGuid(value.conversationId);
        writer.writeInt32(value.npcId);
        writer.writeString(value.scriptSha);
        writer.writeString(value.scriptVersion);
        writer.writeString(value.nodeKey);
        writer.writeInt64(value.stepId);
        writer.writeInt32(value.state);
        writer.writeInt64(value.expiresAt);

    }

    static serializeArray(value: (NpcConversationView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (NpcConversationView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => NpcConversationView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): NpcConversationView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): NpcConversationView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new NpcConversationView();
        if (count == 8) {
            value.conversationId = reader.readGuid();
            value.npcId = reader.readInt32();
            value.scriptSha = reader.readString();
            value.scriptVersion = reader.readString();
            value.nodeKey = reader.readString();
            value.stepId = reader.readInt64();
            value.state = reader.readInt32();
            value.expiresAt = reader.readInt64();

        }
        else if (count > 8) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.conversationId = reader.readGuid(); if (count == 1) return value;
            value.npcId = reader.readInt32(); if (count == 2) return value;
            value.scriptSha = reader.readString(); if (count == 3) return value;
            value.scriptVersion = reader.readString(); if (count == 4) return value;
            value.nodeKey = reader.readString(); if (count == 5) return value;
            value.stepId = reader.readInt64(); if (count == 6) return value;
            value.state = reader.readInt32(); if (count == 7) return value;
            value.expiresAt = reader.readInt64(); if (count == 8) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (NpcConversationView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (NpcConversationView | null)[] | null {
        return reader.readArray(reader => NpcConversationView.deserializeCore(reader));
    }
}
