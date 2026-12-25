import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { ItemStatsView } from "./ItemStatsView.js";

export class InventoryItemView {
    instanceId: string;
    itemId: number;
    category: number;
    slot: number;
    quantity: number;
    flags: number;
    expiresAt: bigint;
    upgradeSlots: number;
    scrollLevel: number;
    stats: ItemStatsView | null;

    constructor() {
        this.instanceId = "00000000-0000-0000-0000-000000000000";
        this.itemId = 0;
        this.category = 0;
        this.slot = 0;
        this.quantity = 0;
        this.flags = 0;
        this.expiresAt = 0n;
        this.upgradeSlots = 0;
        this.scrollLevel = 0;
        this.stats = null;

    }

    static serialize(value: InventoryItemView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: InventoryItemView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(10);
        writer.writeGuid(value.instanceId);
        writer.writeInt32(value.itemId);
        writer.writeInt32(value.category);
        writer.writeInt32(value.slot);
        writer.writeInt32(value.quantity);
        writer.writeInt32(value.flags);
        writer.writeInt64(value.expiresAt);
        writer.writeInt32(value.upgradeSlots);
        writer.writeInt32(value.scrollLevel);
        ItemStatsView.serializeCore(writer, value.stats);

    }

    static serializeArray(value: (InventoryItemView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (InventoryItemView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => InventoryItemView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): InventoryItemView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): InventoryItemView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new InventoryItemView();
        if (count == 10) {
            value.instanceId = reader.readGuid();
            value.itemId = reader.readInt32();
            value.category = reader.readInt32();
            value.slot = reader.readInt32();
            value.quantity = reader.readInt32();
            value.flags = reader.readInt32();
            value.expiresAt = reader.readInt64();
            value.upgradeSlots = reader.readInt32();
            value.scrollLevel = reader.readInt32();
            value.stats = ItemStatsView.deserializeCore(reader);

        }
        else if (count > 10) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.instanceId = reader.readGuid(); if (count == 1) return value;
            value.itemId = reader.readInt32(); if (count == 2) return value;
            value.category = reader.readInt32(); if (count == 3) return value;
            value.slot = reader.readInt32(); if (count == 4) return value;
            value.quantity = reader.readInt32(); if (count == 5) return value;
            value.flags = reader.readInt32(); if (count == 6) return value;
            value.expiresAt = reader.readInt64(); if (count == 7) return value;
            value.upgradeSlots = reader.readInt32(); if (count == 8) return value;
            value.scrollLevel = reader.readInt32(); if (count == 9) return value;
            value.stats = ItemStatsView.deserializeCore(reader); if (count == 10) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (InventoryItemView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (InventoryItemView | null)[] | null {
        return reader.readArray(reader => InventoryItemView.deserializeCore(reader));
    }
}
