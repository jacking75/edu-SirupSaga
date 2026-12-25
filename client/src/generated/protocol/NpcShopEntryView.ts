import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class NpcShopEntryView {
    itemId: number;
    price: bigint;
    canSell: boolean;
    sellPrice: bigint;
    canRecharge: boolean;
    rechargeUnitPriceMillionths: bigint;

    constructor() {
        this.itemId = 0;
        this.price = 0n;
        this.canSell = false;
        this.sellPrice = 0n;
        this.canRecharge = false;
        this.rechargeUnitPriceMillionths = 0n;

    }

    static serialize(value: NpcShopEntryView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: NpcShopEntryView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(6);
        writer.writeInt32(value.itemId);
        writer.writeInt64(value.price);
        writer.writeBoolean(value.canSell);
        writer.writeInt64(value.sellPrice);
        writer.writeBoolean(value.canRecharge);
        writer.writeInt64(value.rechargeUnitPriceMillionths);

    }

    static serializeArray(value: (NpcShopEntryView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (NpcShopEntryView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => NpcShopEntryView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): NpcShopEntryView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): NpcShopEntryView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new NpcShopEntryView();
        if (count == 6) {
            value.itemId = reader.readInt32();
            value.price = reader.readInt64();
            value.canSell = reader.readBoolean();
            value.sellPrice = reader.readInt64();
            value.canRecharge = reader.readBoolean();
            value.rechargeUnitPriceMillionths = reader.readInt64();

        }
        else if (count > 6) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.itemId = reader.readInt32(); if (count == 1) return value;
            value.price = reader.readInt64(); if (count == 2) return value;
            value.canSell = reader.readBoolean(); if (count == 3) return value;
            value.sellPrice = reader.readInt64(); if (count == 4) return value;
            value.canRecharge = reader.readBoolean(); if (count == 5) return value;
            value.rechargeUnitPriceMillionths = reader.readInt64(); if (count == 6) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (NpcShopEntryView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (NpcShopEntryView | null)[] | null {
        return reader.readArray(reader => NpcShopEntryView.deserializeCore(reader));
    }
}
