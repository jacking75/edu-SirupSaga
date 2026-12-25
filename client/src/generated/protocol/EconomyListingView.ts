import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { InventoryItemView } from "./InventoryItemView.js";

export class EconomyListingView {
    listingId: string;
    sellerId: string;
    item: InventoryItemView | null;
    price: bigint;
    revision: bigint;
    state: string | null;

    constructor() {
        this.listingId = "00000000-0000-0000-0000-000000000000";
        this.sellerId = "00000000-0000-0000-0000-000000000000";
        this.item = null;
        this.price = 0n;
        this.revision = 0n;
        this.state = null;

    }

    static serialize(value: EconomyListingView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: EconomyListingView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(6);
        writer.writeGuid(value.listingId);
        writer.writeGuid(value.sellerId);
        InventoryItemView.serializeCore(writer, value.item);
        writer.writeInt64(value.price);
        writer.writeInt64(value.revision);
        writer.writeString(value.state);

    }

    static serializeArray(value: (EconomyListingView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (EconomyListingView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => EconomyListingView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): EconomyListingView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): EconomyListingView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new EconomyListingView();
        if (count == 6) {
            value.listingId = reader.readGuid();
            value.sellerId = reader.readGuid();
            value.item = InventoryItemView.deserializeCore(reader);
            value.price = reader.readInt64();
            value.revision = reader.readInt64();
            value.state = reader.readString();

        }
        else if (count > 6) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.listingId = reader.readGuid(); if (count == 1) return value;
            value.sellerId = reader.readGuid(); if (count == 2) return value;
            value.item = InventoryItemView.deserializeCore(reader); if (count == 3) return value;
            value.price = reader.readInt64(); if (count == 4) return value;
            value.revision = reader.readInt64(); if (count == 5) return value;
            value.state = reader.readString(); if (count == 6) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (EconomyListingView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (EconomyListingView | null)[] | null {
        return reader.readArray(reader => EconomyListingView.deserializeCore(reader));
    }
}
