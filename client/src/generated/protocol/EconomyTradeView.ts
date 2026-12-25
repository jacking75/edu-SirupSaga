import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { EconomyOfferView } from "./EconomyOfferView.js";

export class EconomyTradeView {
    tradeId: string;
    a: string;
    b: string;
    state: string | null;
    revision: bigint;
    offerRevision: bigint;
    offers: (EconomyOfferView | null)[] | null;

    constructor() {
        this.tradeId = "00000000-0000-0000-0000-000000000000";
        this.a = "00000000-0000-0000-0000-000000000000";
        this.b = "00000000-0000-0000-0000-000000000000";
        this.state = null;
        this.revision = 0n;
        this.offerRevision = 0n;
        this.offers = null;

    }

    static serialize(value: EconomyTradeView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: EconomyTradeView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(7);
        writer.writeGuid(value.tradeId);
        writer.writeGuid(value.a);
        writer.writeGuid(value.b);
        writer.writeString(value.state);
        writer.writeInt64(value.revision);
        writer.writeInt64(value.offerRevision);
        writer.writeArray(value.offers, (writer, x) => EconomyOfferView.serializeCore(writer, x));

    }

    static serializeArray(value: (EconomyTradeView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (EconomyTradeView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => EconomyTradeView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): EconomyTradeView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): EconomyTradeView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new EconomyTradeView();
        if (count == 7) {
            value.tradeId = reader.readGuid();
            value.a = reader.readGuid();
            value.b = reader.readGuid();
            value.state = reader.readString();
            value.revision = reader.readInt64();
            value.offerRevision = reader.readInt64();
            value.offers = reader.readArray(reader => EconomyOfferView.deserializeCore(reader));

        }
        else if (count > 7) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.tradeId = reader.readGuid(); if (count == 1) return value;
            value.a = reader.readGuid(); if (count == 2) return value;
            value.b = reader.readGuid(); if (count == 3) return value;
            value.state = reader.readString(); if (count == 4) return value;
            value.revision = reader.readInt64(); if (count == 5) return value;
            value.offerRevision = reader.readInt64(); if (count == 6) return value;
            value.offers = reader.readArray(reader => EconomyOfferView.deserializeCore(reader)); if (count == 7) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (EconomyTradeView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (EconomyTradeView | null)[] | null {
        return reader.readArray(reader => EconomyTradeView.deserializeCore(reader));
    }
}
