import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class PickupResult {
    status: string | null;
    operationId: string;
    dropId: string;
    accepted: boolean;
    code: string | null;
    worldId: number;
    channelId: number;
    mapId: number;
    instanceId: string;
    baselineId: bigint;
    ownerEpoch: bigint;
    sessionGeneration: bigint;
    serverTick: bigint;
    isMesos: boolean;
    itemId: number;
    quantity: bigint;
    itemBalance: bigint;

    constructor() {
        this.status = null;
        this.operationId = "00000000-0000-0000-0000-000000000000";
        this.dropId = "00000000-0000-0000-0000-000000000000";
        this.accepted = false;
        this.code = null;
        this.worldId = 0;
        this.channelId = 0;
        this.mapId = 0;
        this.instanceId = "00000000-0000-0000-0000-000000000000";
        this.baselineId = 0n;
        this.ownerEpoch = 0n;
        this.sessionGeneration = 0n;
        this.serverTick = 0n;
        this.isMesos = false;
        this.itemId = 0;
        this.quantity = 0n;
        this.itemBalance = 0n;

    }

    static serialize(value: PickupResult | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: PickupResult | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(17);
        writer.writeString(value.status);
        writer.writeGuid(value.operationId);
        writer.writeGuid(value.dropId);
        writer.writeBoolean(value.accepted);
        writer.writeString(value.code);
        writer.writeInt32(value.worldId);
        writer.writeInt32(value.channelId);
        writer.writeInt32(value.mapId);
        writer.writeGuid(value.instanceId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.ownerEpoch);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt64(value.serverTick);
        writer.writeBoolean(value.isMesos);
        writer.writeInt32(value.itemId);
        writer.writeInt64(value.quantity);
        writer.writeInt64(value.itemBalance);

    }

    static serializeArray(value: (PickupResult | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (PickupResult | null)[] | null): void {
        writer.writeArray(value, (writer, x) => PickupResult.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): PickupResult | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): PickupResult | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new PickupResult();
        if (count == 17) {
            value.status = reader.readString();
            value.operationId = reader.readGuid();
            value.dropId = reader.readGuid();
            value.accepted = reader.readBoolean();
            value.code = reader.readString();
            value.worldId = reader.readInt32();
            value.channelId = reader.readInt32();
            value.mapId = reader.readInt32();
            value.instanceId = reader.readGuid();
            value.baselineId = reader.readInt64();
            value.ownerEpoch = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.serverTick = reader.readInt64();
            value.isMesos = reader.readBoolean();
            value.itemId = reader.readInt32();
            value.quantity = reader.readInt64();
            value.itemBalance = reader.readInt64();

        }
        else if (count > 17) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.status = reader.readString(); if (count == 1) return value;
            value.operationId = reader.readGuid(); if (count == 2) return value;
            value.dropId = reader.readGuid(); if (count == 3) return value;
            value.accepted = reader.readBoolean(); if (count == 4) return value;
            value.code = reader.readString(); if (count == 5) return value;
            value.worldId = reader.readInt32(); if (count == 6) return value;
            value.channelId = reader.readInt32(); if (count == 7) return value;
            value.mapId = reader.readInt32(); if (count == 8) return value;
            value.instanceId = reader.readGuid(); if (count == 9) return value;
            value.baselineId = reader.readInt64(); if (count == 10) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 11) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 12) return value;
            value.serverTick = reader.readInt64(); if (count == 13) return value;
            value.isMesos = reader.readBoolean(); if (count == 14) return value;
            value.itemId = reader.readInt32(); if (count == 15) return value;
            value.quantity = reader.readInt64(); if (count == 16) return value;
            value.itemBalance = reader.readInt64(); if (count == 17) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (PickupResult | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (PickupResult | null)[] | null {
        return reader.readArray(reader => PickupResult.deserializeCore(reader));
    }
}
