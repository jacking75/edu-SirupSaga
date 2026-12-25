import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { ActorEquipment } from "./ActorEquipment.js";

export class CharacterInfoView {
    queryId: string;
    accepted: boolean;
    code: string | null;
    worldId: number;
    channelId: number;
    mapId: number;
    instanceId: string;
    baselineId: bigint;
    ownerEpoch: bigint;
    targetSlot: number;
    targetGeneration: number;
    name: string | null;
    level: number;
    job: number;
    fame: number;
    guildName: string | null;
    equipment: (ActorEquipment | null)[] | null;

    constructor() {
        this.queryId = "00000000-0000-0000-0000-000000000000";
        this.accepted = false;
        this.code = null;
        this.worldId = 0;
        this.channelId = 0;
        this.mapId = 0;
        this.instanceId = "00000000-0000-0000-0000-000000000000";
        this.baselineId = 0n;
        this.ownerEpoch = 0n;
        this.targetSlot = 0;
        this.targetGeneration = 0;
        this.name = null;
        this.level = 0;
        this.job = 0;
        this.fame = 0;
        this.guildName = null;
        this.equipment = null;

    }

    static serialize(value: CharacterInfoView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: CharacterInfoView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(17);
        writer.writeGuid(value.queryId);
        writer.writeBoolean(value.accepted);
        writer.writeString(value.code);
        writer.writeInt32(value.worldId);
        writer.writeInt32(value.channelId);
        writer.writeInt32(value.mapId);
        writer.writeGuid(value.instanceId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.ownerEpoch);
        writer.writeInt32(value.targetSlot);
        writer.writeInt32(value.targetGeneration);
        writer.writeString(value.name);
        writer.writeInt32(value.level);
        writer.writeInt32(value.job);
        writer.writeInt32(value.fame);
        writer.writeString(value.guildName);
        writer.writeArray(value.equipment, (writer, x) => ActorEquipment.serializeCore(writer, x));

    }

    static serializeArray(value: (CharacterInfoView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (CharacterInfoView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => CharacterInfoView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): CharacterInfoView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): CharacterInfoView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new CharacterInfoView();
        if (count == 17) {
            value.queryId = reader.readGuid();
            value.accepted = reader.readBoolean();
            value.code = reader.readString();
            value.worldId = reader.readInt32();
            value.channelId = reader.readInt32();
            value.mapId = reader.readInt32();
            value.instanceId = reader.readGuid();
            value.baselineId = reader.readInt64();
            value.ownerEpoch = reader.readInt64();
            value.targetSlot = reader.readInt32();
            value.targetGeneration = reader.readInt32();
            value.name = reader.readString();
            value.level = reader.readInt32();
            value.job = reader.readInt32();
            value.fame = reader.readInt32();
            value.guildName = reader.readString();
            value.equipment = reader.readArray(reader => ActorEquipment.deserializeCore(reader));

        }
        else if (count > 17) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.queryId = reader.readGuid(); if (count == 1) return value;
            value.accepted = reader.readBoolean(); if (count == 2) return value;
            value.code = reader.readString(); if (count == 3) return value;
            value.worldId = reader.readInt32(); if (count == 4) return value;
            value.channelId = reader.readInt32(); if (count == 5) return value;
            value.mapId = reader.readInt32(); if (count == 6) return value;
            value.instanceId = reader.readGuid(); if (count == 7) return value;
            value.baselineId = reader.readInt64(); if (count == 8) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 9) return value;
            value.targetSlot = reader.readInt32(); if (count == 10) return value;
            value.targetGeneration = reader.readInt32(); if (count == 11) return value;
            value.name = reader.readString(); if (count == 12) return value;
            value.level = reader.readInt32(); if (count == 13) return value;
            value.job = reader.readInt32(); if (count == 14) return value;
            value.fame = reader.readInt32(); if (count == 15) return value;
            value.guildName = reader.readString(); if (count == 16) return value;
            value.equipment = reader.readArray(reader => ActorEquipment.deserializeCore(reader)); if (count == 17) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (CharacterInfoView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (CharacterInfoView | null)[] | null {
        return reader.readArray(reader => CharacterInfoView.deserializeCore(reader));
    }
}
