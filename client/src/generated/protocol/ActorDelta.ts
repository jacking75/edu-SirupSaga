import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { NpcAppearanceView } from "./NpcAppearanceView.js";
import { ActorEquipment } from "./ActorEquipment.js";

export class ActorDelta {
    appearance: NpcAppearanceView | null;
    equipment: (ActorEquipment | null)[] | null;
    worldId: number;
    channelId: number;
    mapId: number;
    instanceId: string;
    baselineId: bigint;
    ownerEpoch: bigint;
    slot: number;
    generation: number;
    x: number;
    y: number;
    fromRevision: bigint;
    toRevision: bigint;
    hp: number;
    maxHp: number;
    action: string | null;
    facing: number;

    constructor() {
        this.appearance = null;
        this.equipment = null;
        this.worldId = 0;
        this.channelId = 0;
        this.mapId = 0;
        this.instanceId = "00000000-0000-0000-0000-000000000000";
        this.baselineId = 0n;
        this.ownerEpoch = 0n;
        this.slot = 0;
        this.generation = 0;
        this.x = 0;
        this.y = 0;
        this.fromRevision = 0n;
        this.toRevision = 0n;
        this.hp = 0;
        this.maxHp = 0;
        this.action = null;
        this.facing = 0;

    }

    static serialize(value: ActorDelta | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: ActorDelta | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(18);
        NpcAppearanceView.serializeCore(writer, value.appearance);
        writer.writeArray(value.equipment, (writer, x) => ActorEquipment.serializeCore(writer, x));
        writer.writeInt32(value.worldId);
        writer.writeInt32(value.channelId);
        writer.writeInt32(value.mapId);
        writer.writeGuid(value.instanceId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.ownerEpoch);
        writer.writeInt32(value.slot);
        writer.writeInt32(value.generation);
        writer.writeInt32(value.x);
        writer.writeInt32(value.y);
        writer.writeInt64(value.fromRevision);
        writer.writeInt64(value.toRevision);
        writer.writeInt32(value.hp);
        writer.writeInt32(value.maxHp);
        writer.writeString(value.action);
        writer.writeInt32(value.facing);

    }

    static serializeArray(value: (ActorDelta | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (ActorDelta | null)[] | null): void {
        writer.writeArray(value, (writer, x) => ActorDelta.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): ActorDelta | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): ActorDelta | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new ActorDelta();
        if (count == 18) {
            value.appearance = NpcAppearanceView.deserializeCore(reader);
            value.equipment = reader.readArray(reader => ActorEquipment.deserializeCore(reader));
            value.worldId = reader.readInt32();
            value.channelId = reader.readInt32();
            value.mapId = reader.readInt32();
            value.instanceId = reader.readGuid();
            value.baselineId = reader.readInt64();
            value.ownerEpoch = reader.readInt64();
            value.slot = reader.readInt32();
            value.generation = reader.readInt32();
            value.x = reader.readInt32();
            value.y = reader.readInt32();
            value.fromRevision = reader.readInt64();
            value.toRevision = reader.readInt64();
            value.hp = reader.readInt32();
            value.maxHp = reader.readInt32();
            value.action = reader.readString();
            value.facing = reader.readInt32();

        }
        else if (count > 18) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.appearance = NpcAppearanceView.deserializeCore(reader); if (count == 1) return value;
            value.equipment = reader.readArray(reader => ActorEquipment.deserializeCore(reader)); if (count == 2) return value;
            value.worldId = reader.readInt32(); if (count == 3) return value;
            value.channelId = reader.readInt32(); if (count == 4) return value;
            value.mapId = reader.readInt32(); if (count == 5) return value;
            value.instanceId = reader.readGuid(); if (count == 6) return value;
            value.baselineId = reader.readInt64(); if (count == 7) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 8) return value;
            value.slot = reader.readInt32(); if (count == 9) return value;
            value.generation = reader.readInt32(); if (count == 10) return value;
            value.x = reader.readInt32(); if (count == 11) return value;
            value.y = reader.readInt32(); if (count == 12) return value;
            value.fromRevision = reader.readInt64(); if (count == 13) return value;
            value.toRevision = reader.readInt64(); if (count == 14) return value;
            value.hp = reader.readInt32(); if (count == 15) return value;
            value.maxHp = reader.readInt32(); if (count == 16) return value;
            value.action = reader.readString(); if (count == 17) return value;
            value.facing = reader.readInt32(); if (count == 18) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (ActorDelta | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (ActorDelta | null)[] | null {
        return reader.readArray(reader => ActorDelta.deserializeCore(reader));
    }
}
