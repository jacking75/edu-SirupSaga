import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class WorldAdminPortalView {
    id: string | null;
    enabled: boolean;

    constructor() {
        this.id = null;
        this.enabled = false;

    }

    static serialize(value: WorldAdminPortalView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: WorldAdminPortalView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(2);
        writer.writeString(value.id);
        writer.writeBoolean(value.enabled);

    }

    static serializeArray(value: (WorldAdminPortalView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (WorldAdminPortalView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => WorldAdminPortalView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): WorldAdminPortalView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): WorldAdminPortalView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new WorldAdminPortalView();
        if (count == 2) {
            value.id = reader.readString();
            value.enabled = reader.readBoolean();

        }
        else if (count > 2) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.id = reader.readString(); if (count == 1) return value;
            value.enabled = reader.readBoolean(); if (count == 2) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (WorldAdminPortalView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (WorldAdminPortalView | null)[] | null {
        return reader.readArray(reader => WorldAdminPortalView.deserializeCore(reader));
    }
}
