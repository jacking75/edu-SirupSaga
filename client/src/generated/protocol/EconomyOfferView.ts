import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { InventoryItemView } from "./InventoryItemView.js";

export class EconomyOfferView {
    characterId: string;
    mesos: bigint;
    items: (InventoryItemView | null)[] | null;
    locked: boolean;
    confirmed: boolean;

    constructor() {
        this.characterId = "00000000-0000-0000-0000-000000000000";
        this.mesos = 0n;
        this.items = null;
        this.locked = false;
        this.confirmed = false;

    }

    static serialize(value: EconomyOfferView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: EconomyOfferView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(5);
        writer.writeGuid(value.characterId);
        writer.writeInt64(value.mesos);
        writer.writeArray(value.items, (writer, x) => InventoryItemView.serializeCore(writer, x));
        writer.writeBoolean(value.locked);
        writer.writeBoolean(value.confirmed);

    }

    static serializeArray(value: (EconomyOfferView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (EconomyOfferView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => EconomyOfferView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): EconomyOfferView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): EconomyOfferView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new EconomyOfferView();
        if (count == 5) {
            value.characterId = reader.readGuid();
            value.mesos = reader.readInt64();
            value.items = reader.readArray(reader => InventoryItemView.deserializeCore(reader));
            value.locked = reader.readBoolean();
            value.confirmed = reader.readBoolean();

        }
        else if (count > 5) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.characterId = reader.readGuid(); if (count == 1) return value;
            value.mesos = reader.readInt64(); if (count == 2) return value;
            value.items = reader.readArray(reader => InventoryItemView.deserializeCore(reader)); if (count == 3) return value;
            value.locked = reader.readBoolean(); if (count == 4) return value;
            value.confirmed = reader.readBoolean(); if (count == 5) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (EconomyOfferView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (EconomyOfferView | null)[] | null {
        return reader.readArray(reader => EconomyOfferView.deserializeCore(reader));
    }
}
