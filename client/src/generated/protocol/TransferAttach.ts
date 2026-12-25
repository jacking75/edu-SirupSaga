import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class TransferAttach {
    transferId: string;

    constructor() {
        this.transferId = "00000000-0000-0000-0000-000000000000";

    }

    static serialize(value: TransferAttach | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: TransferAttach | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(1);
        writer.writeGuid(value.transferId);

    }

    static serializeArray(value: (TransferAttach | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (TransferAttach | null)[] | null): void {
        writer.writeArray(value, (writer, x) => TransferAttach.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): TransferAttach | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): TransferAttach | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new TransferAttach();
        if (count == 1) {
            value.transferId = reader.readGuid();

        }
        else if (count > 1) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.transferId = reader.readGuid(); if (count == 1) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (TransferAttach | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (TransferAttach | null)[] | null {
        return reader.readArray(reader => TransferAttach.deserializeCore(reader));
    }
}
