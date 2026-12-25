import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { WorldAdminPortalView } from "./WorldAdminPortalView.js";
import { WorldAdminPropertyView } from "./WorldAdminPropertyView.js";

export class WorldAdminMapView {
    revision: bigint;
    bgm: string | null;
    timerVisible: boolean;
    screenEffect: string | null;
    portals: (WorldAdminPortalView | null)[] | null;
    properties: (WorldAdminPropertyView | null)[] | null;

    constructor() {
        this.revision = 0n;
        this.bgm = null;
        this.timerVisible = false;
        this.screenEffect = null;
        this.portals = null;
        this.properties = null;

    }

    static serialize(value: WorldAdminMapView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: WorldAdminMapView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(6);
        writer.writeInt64(value.revision);
        writer.writeString(value.bgm);
        writer.writeBoolean(value.timerVisible);
        writer.writeString(value.screenEffect);
        writer.writeArray(value.portals, (writer, x) => WorldAdminPortalView.serializeCore(writer, x));
        writer.writeArray(value.properties, (writer, x) => WorldAdminPropertyView.serializeCore(writer, x));

    }

    static serializeArray(value: (WorldAdminMapView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (WorldAdminMapView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => WorldAdminMapView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): WorldAdminMapView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): WorldAdminMapView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new WorldAdminMapView();
        if (count == 6) {
            value.revision = reader.readInt64();
            value.bgm = reader.readString();
            value.timerVisible = reader.readBoolean();
            value.screenEffect = reader.readString();
            value.portals = reader.readArray(reader => WorldAdminPortalView.deserializeCore(reader));
            value.properties = reader.readArray(reader => WorldAdminPropertyView.deserializeCore(reader));

        }
        else if (count > 6) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.revision = reader.readInt64(); if (count == 1) return value;
            value.bgm = reader.readString(); if (count == 2) return value;
            value.timerVisible = reader.readBoolean(); if (count == 3) return value;
            value.screenEffect = reader.readString(); if (count == 4) return value;
            value.portals = reader.readArray(reader => WorldAdminPortalView.deserializeCore(reader)); if (count == 5) return value;
            value.properties = reader.readArray(reader => WorldAdminPropertyView.deserializeCore(reader)); if (count == 6) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (WorldAdminMapView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (WorldAdminMapView | null)[] | null {
        return reader.readArray(reader => WorldAdminMapView.deserializeCore(reader));
    }
}
