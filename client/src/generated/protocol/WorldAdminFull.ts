import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { WorldNoticeView } from "./WorldNoticeView.js";
import { SanctionView } from "./SanctionView.js";
import { WorldAdminMapView } from "./WorldAdminMapView.js";

export class WorldAdminFull {
    worldId: number;
    channelId: number;
    mapId: number;
    instanceId: string;
    characterId: string;
    baselineId: bigint;
    sessionGeneration: bigint;
    ownerEpoch: bigint;
    settingsVersion: bigint;
    expPermille: number;
    dropPermille: number;
    mesosPermille: number;
    message: string | null;
    ribbon: number;
    authorized: boolean;
    commands: (string | null)[] | null;
    notices: (WorldNoticeView | null)[] | null;
    sanctions: (SanctionView | null)[] | null;
    lastOperationId: string;
    map: WorldAdminMapView | null;

    constructor() {
        this.worldId = 0;
        this.channelId = 0;
        this.mapId = 0;
        this.instanceId = "00000000-0000-0000-0000-000000000000";
        this.characterId = "00000000-0000-0000-0000-000000000000";
        this.baselineId = 0n;
        this.sessionGeneration = 0n;
        this.ownerEpoch = 0n;
        this.settingsVersion = 0n;
        this.expPermille = 0;
        this.dropPermille = 0;
        this.mesosPermille = 0;
        this.message = null;
        this.ribbon = 0;
        this.authorized = false;
        this.commands = null;
        this.notices = null;
        this.sanctions = null;
        this.lastOperationId = "00000000-0000-0000-0000-000000000000";
        this.map = null;

    }

    static serialize(value: WorldAdminFull | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: WorldAdminFull | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(20);
        writer.writeInt32(value.worldId);
        writer.writeInt32(value.channelId);
        writer.writeInt32(value.mapId);
        writer.writeGuid(value.instanceId);
        writer.writeGuid(value.characterId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt64(value.ownerEpoch);
        writer.writeInt64(value.settingsVersion);
        writer.writeInt32(value.expPermille);
        writer.writeInt32(value.dropPermille);
        writer.writeInt32(value.mesosPermille);
        writer.writeString(value.message);
        writer.writeInt32(value.ribbon);
        writer.writeBoolean(value.authorized);
        writer.writeArray(value.commands, (writer, x) => writer.writeString(x));
        writer.writeArray(value.notices, (writer, x) => WorldNoticeView.serializeCore(writer, x));
        writer.writeArray(value.sanctions, (writer, x) => SanctionView.serializeCore(writer, x));
        writer.writeGuid(value.lastOperationId);
        WorldAdminMapView.serializeCore(writer, value.map);

    }

    static serializeArray(value: (WorldAdminFull | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (WorldAdminFull | null)[] | null): void {
        writer.writeArray(value, (writer, x) => WorldAdminFull.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): WorldAdminFull | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): WorldAdminFull | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new WorldAdminFull();
        if (count == 20) {
            value.worldId = reader.readInt32();
            value.channelId = reader.readInt32();
            value.mapId = reader.readInt32();
            value.instanceId = reader.readGuid();
            value.characterId = reader.readGuid();
            value.baselineId = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.ownerEpoch = reader.readInt64();
            value.settingsVersion = reader.readInt64();
            value.expPermille = reader.readInt32();
            value.dropPermille = reader.readInt32();
            value.mesosPermille = reader.readInt32();
            value.message = reader.readString();
            value.ribbon = reader.readInt32();
            value.authorized = reader.readBoolean();
            value.commands = reader.readArray(reader => reader.readString());
            value.notices = reader.readArray(reader => WorldNoticeView.deserializeCore(reader));
            value.sanctions = reader.readArray(reader => SanctionView.deserializeCore(reader));
            value.lastOperationId = reader.readGuid();
            value.map = WorldAdminMapView.deserializeCore(reader);

        }
        else if (count > 20) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.worldId = reader.readInt32(); if (count == 1) return value;
            value.channelId = reader.readInt32(); if (count == 2) return value;
            value.mapId = reader.readInt32(); if (count == 3) return value;
            value.instanceId = reader.readGuid(); if (count == 4) return value;
            value.characterId = reader.readGuid(); if (count == 5) return value;
            value.baselineId = reader.readInt64(); if (count == 6) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 7) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 8) return value;
            value.settingsVersion = reader.readInt64(); if (count == 9) return value;
            value.expPermille = reader.readInt32(); if (count == 10) return value;
            value.dropPermille = reader.readInt32(); if (count == 11) return value;
            value.mesosPermille = reader.readInt32(); if (count == 12) return value;
            value.message = reader.readString(); if (count == 13) return value;
            value.ribbon = reader.readInt32(); if (count == 14) return value;
            value.authorized = reader.readBoolean(); if (count == 15) return value;
            value.commands = reader.readArray(reader => reader.readString()); if (count == 16) return value;
            value.notices = reader.readArray(reader => WorldNoticeView.deserializeCore(reader)); if (count == 17) return value;
            value.sanctions = reader.readArray(reader => SanctionView.deserializeCore(reader)); if (count == 18) return value;
            value.lastOperationId = reader.readGuid(); if (count == 19) return value;
            value.map = WorldAdminMapView.deserializeCore(reader); if (count == 20) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (WorldAdminFull | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (WorldAdminFull | null)[] | null {
        return reader.readArray(reader => WorldAdminFull.deserializeCore(reader));
    }
}
