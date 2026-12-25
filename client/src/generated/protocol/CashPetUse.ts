import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class CashPetUse {
    operationId: string;
    query: boolean;
    action: number;
    accountRevision: bigint;
    petRevision: bigint;
    inventoryRevision: bigint;
    teleportRevision: bigint;
    productVersion: string | null;
    sn: number;
    currency: number;
    instanceId: string;
    text: string | null;
    value: number;
    targetValue: number;
    mapId: number;
    baselineId: bigint;
    sessionGeneration: bigint;
    ownerEpoch: bigint;

    constructor() {
        this.operationId = "00000000-0000-0000-0000-000000000000";
        this.query = false;
        this.action = 0;
        this.accountRevision = 0n;
        this.petRevision = 0n;
        this.inventoryRevision = 0n;
        this.teleportRevision = 0n;
        this.productVersion = null;
        this.sn = 0;
        this.currency = 0;
        this.instanceId = "00000000-0000-0000-0000-000000000000";
        this.text = null;
        this.value = 0;
        this.targetValue = 0;
        this.mapId = 0;
        this.baselineId = 0n;
        this.sessionGeneration = 0n;
        this.ownerEpoch = 0n;

    }

    static serialize(value: CashPetUse | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: CashPetUse | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(18);
        writer.writeGuid(value.operationId);
        writer.writeBoolean(value.query);
        writer.writeInt32(value.action);
        writer.writeInt64(value.accountRevision);
        writer.writeInt64(value.petRevision);
        writer.writeInt64(value.inventoryRevision);
        writer.writeInt64(value.teleportRevision);
        writer.writeString(value.productVersion);
        writer.writeInt32(value.sn);
        writer.writeInt32(value.currency);
        writer.writeGuid(value.instanceId);
        writer.writeString(value.text);
        writer.writeInt32(value.value);
        writer.writeInt32(value.targetValue);
        writer.writeInt32(value.mapId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt64(value.ownerEpoch);

    }

    static serializeArray(value: (CashPetUse | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (CashPetUse | null)[] | null): void {
        writer.writeArray(value, (writer, x) => CashPetUse.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): CashPetUse | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): CashPetUse | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new CashPetUse();
        if (count == 18) {
            value.operationId = reader.readGuid();
            value.query = reader.readBoolean();
            value.action = reader.readInt32();
            value.accountRevision = reader.readInt64();
            value.petRevision = reader.readInt64();
            value.inventoryRevision = reader.readInt64();
            value.teleportRevision = reader.readInt64();
            value.productVersion = reader.readString();
            value.sn = reader.readInt32();
            value.currency = reader.readInt32();
            value.instanceId = reader.readGuid();
            value.text = reader.readString();
            value.value = reader.readInt32();
            value.targetValue = reader.readInt32();
            value.mapId = reader.readInt32();
            value.baselineId = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.ownerEpoch = reader.readInt64();

        }
        else if (count > 18) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.operationId = reader.readGuid(); if (count == 1) return value;
            value.query = reader.readBoolean(); if (count == 2) return value;
            value.action = reader.readInt32(); if (count == 3) return value;
            value.accountRevision = reader.readInt64(); if (count == 4) return value;
            value.petRevision = reader.readInt64(); if (count == 5) return value;
            value.inventoryRevision = reader.readInt64(); if (count == 6) return value;
            value.teleportRevision = reader.readInt64(); if (count == 7) return value;
            value.productVersion = reader.readString(); if (count == 8) return value;
            value.sn = reader.readInt32(); if (count == 9) return value;
            value.currency = reader.readInt32(); if (count == 10) return value;
            value.instanceId = reader.readGuid(); if (count == 11) return value;
            value.text = reader.readString(); if (count == 12) return value;
            value.value = reader.readInt32(); if (count == 13) return value;
            value.targetValue = reader.readInt32(); if (count == 14) return value;
            value.mapId = reader.readInt32(); if (count == 15) return value;
            value.baselineId = reader.readInt64(); if (count == 16) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 17) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 18) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (CashPetUse | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (CashPetUse | null)[] | null {
        return reader.readArray(reader => CashPetUse.deserializeCore(reader));
    }
}
