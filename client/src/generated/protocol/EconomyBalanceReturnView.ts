import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class EconomyBalanceReturnView {
    returnId: string;
    mesos: bigint;

    constructor() {
        this.returnId = "00000000-0000-0000-0000-000000000000";
        this.mesos = 0n;

    }

    static serialize(value: EconomyBalanceReturnView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: EconomyBalanceReturnView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(2);
        writer.writeGuid(value.returnId);
        writer.writeInt64(value.mesos);

    }

    static serializeArray(value: (EconomyBalanceReturnView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (EconomyBalanceReturnView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => EconomyBalanceReturnView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): EconomyBalanceReturnView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): EconomyBalanceReturnView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new EconomyBalanceReturnView();
        if (count == 2) {
            value.returnId = reader.readGuid();
            value.mesos = reader.readInt64();

        }
        else if (count > 2) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.returnId = reader.readGuid(); if (count == 1) return value;
            value.mesos = reader.readInt64(); if (count == 2) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (EconomyBalanceReturnView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (EconomyBalanceReturnView | null)[] | null {
        return reader.readArray(reader => EconomyBalanceReturnView.deserializeCore(reader));
    }
}
