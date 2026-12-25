import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class SocialMemberView {
    characterId: string;
    name: string | null;
    online: boolean;
    channelId: number;
    mapId: number;
    instanceId: string;
    hp: number;
    maxHp: number;
    level: number;
    job: number;

    constructor() {
        this.characterId = "00000000-0000-0000-0000-000000000000";
        this.name = null;
        this.online = false;
        this.channelId = 0;
        this.mapId = 0;
        this.instanceId = "00000000-0000-0000-0000-000000000000";
        this.hp = 0;
        this.maxHp = 0;
        this.level = 0;
        this.job = 0;

    }

    static serialize(value: SocialMemberView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: SocialMemberView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(10);
        writer.writeGuid(value.characterId);
        writer.writeString(value.name);
        writer.writeBoolean(value.online);
        writer.writeInt32(value.channelId);
        writer.writeInt32(value.mapId);
        writer.writeGuid(value.instanceId);
        writer.writeInt32(value.hp);
        writer.writeInt32(value.maxHp);
        writer.writeInt32(value.level);
        writer.writeInt32(value.job);

    }

    static serializeArray(value: (SocialMemberView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (SocialMemberView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => SocialMemberView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): SocialMemberView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): SocialMemberView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new SocialMemberView();
        if (count == 10) {
            value.characterId = reader.readGuid();
            value.name = reader.readString();
            value.online = reader.readBoolean();
            value.channelId = reader.readInt32();
            value.mapId = reader.readInt32();
            value.instanceId = reader.readGuid();
            value.hp = reader.readInt32();
            value.maxHp = reader.readInt32();
            value.level = reader.readInt32();
            value.job = reader.readInt32();

        }
        else if (count > 10) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.characterId = reader.readGuid(); if (count == 1) return value;
            value.name = reader.readString(); if (count == 2) return value;
            value.online = reader.readBoolean(); if (count == 3) return value;
            value.channelId = reader.readInt32(); if (count == 4) return value;
            value.mapId = reader.readInt32(); if (count == 5) return value;
            value.instanceId = reader.readGuid(); if (count == 6) return value;
            value.hp = reader.readInt32(); if (count == 7) return value;
            value.maxHp = reader.readInt32(); if (count == 8) return value;
            value.level = reader.readInt32(); if (count == 9) return value;
            value.job = reader.readInt32(); if (count == 10) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (SocialMemberView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (SocialMemberView | null)[] | null {
        return reader.readArray(reader => SocialMemberView.deserializeCore(reader));
    }
}
