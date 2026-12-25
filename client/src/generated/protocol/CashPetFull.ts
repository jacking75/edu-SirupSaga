import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { CashProductView } from "./CashProductView.js";
import { CashLockerView } from "./CashLockerView.js";
import { PetActorView } from "./PetActorView.js";
import { CashEffectView } from "./CashEffectView.js";

export class CashPetFull {
    teleportRevision: bigint;
    regularTeleportMaps: number[] | null;
    vipTeleportMaps: number[] | null;
    productVersion: string | null;
    products: (CashProductView | null)[] | null;
    locker: (CashLockerView | null)[] | null;
    pets: (PetActorView | null)[] | null;
    effects: (CashEffectView | null)[] | null;
    equippedPetId: string;
    accountRevision: bigint;
    petRevision: bigint;
    inventoryRevision: bigint;
    nx: bigint;
    syrupPoints: bigint;
    mapId: number;
    instanceId: string;
    baselineId: bigint;
    sessionGeneration: bigint;
    ownerEpoch: bigint;
    serverTick: bigint;

    constructor() {
        this.teleportRevision = 0n;
        this.regularTeleportMaps = null;
        this.vipTeleportMaps = null;
        this.productVersion = null;
        this.products = null;
        this.locker = null;
        this.pets = null;
        this.effects = null;
        this.equippedPetId = "00000000-0000-0000-0000-000000000000";
        this.accountRevision = 0n;
        this.petRevision = 0n;
        this.inventoryRevision = 0n;
        this.nx = 0n;
        this.syrupPoints = 0n;
        this.mapId = 0;
        this.instanceId = "00000000-0000-0000-0000-000000000000";
        this.baselineId = 0n;
        this.sessionGeneration = 0n;
        this.ownerEpoch = 0n;
        this.serverTick = 0n;

    }

    static serialize(value: CashPetFull | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: CashPetFull | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(20);
        writer.writeInt64(value.teleportRevision);
        writer.writeArray(value.regularTeleportMaps, (writer, x) => writer.writeInt32(x));
        writer.writeArray(value.vipTeleportMaps, (writer, x) => writer.writeInt32(x));
        writer.writeString(value.productVersion);
        writer.writeArray(value.products, (writer, x) => CashProductView.serializeCore(writer, x));
        writer.writeArray(value.locker, (writer, x) => CashLockerView.serializeCore(writer, x));
        writer.writeArray(value.pets, (writer, x) => PetActorView.serializeCore(writer, x));
        writer.writeArray(value.effects, (writer, x) => CashEffectView.serializeCore(writer, x));
        writer.writeGuid(value.equippedPetId);
        writer.writeInt64(value.accountRevision);
        writer.writeInt64(value.petRevision);
        writer.writeInt64(value.inventoryRevision);
        writer.writeInt64(value.nx);
        writer.writeInt64(value.syrupPoints);
        writer.writeInt32(value.mapId);
        writer.writeGuid(value.instanceId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt64(value.ownerEpoch);
        writer.writeInt64(value.serverTick);

    }

    static serializeArray(value: (CashPetFull | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (CashPetFull | null)[] | null): void {
        writer.writeArray(value, (writer, x) => CashPetFull.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): CashPetFull | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): CashPetFull | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new CashPetFull();
        if (count == 20) {
            value.teleportRevision = reader.readInt64();
            value.regularTeleportMaps = reader.readArray(reader => reader.readInt32());
            value.vipTeleportMaps = reader.readArray(reader => reader.readInt32());
            value.productVersion = reader.readString();
            value.products = reader.readArray(reader => CashProductView.deserializeCore(reader));
            value.locker = reader.readArray(reader => CashLockerView.deserializeCore(reader));
            value.pets = reader.readArray(reader => PetActorView.deserializeCore(reader));
            value.effects = reader.readArray(reader => CashEffectView.deserializeCore(reader));
            value.equippedPetId = reader.readGuid();
            value.accountRevision = reader.readInt64();
            value.petRevision = reader.readInt64();
            value.inventoryRevision = reader.readInt64();
            value.nx = reader.readInt64();
            value.syrupPoints = reader.readInt64();
            value.mapId = reader.readInt32();
            value.instanceId = reader.readGuid();
            value.baselineId = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.ownerEpoch = reader.readInt64();
            value.serverTick = reader.readInt64();

        }
        else if (count > 20) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.teleportRevision = reader.readInt64(); if (count == 1) return value;
            value.regularTeleportMaps = reader.readArray(reader => reader.readInt32()); if (count == 2) return value;
            value.vipTeleportMaps = reader.readArray(reader => reader.readInt32()); if (count == 3) return value;
            value.productVersion = reader.readString(); if (count == 4) return value;
            value.products = reader.readArray(reader => CashProductView.deserializeCore(reader)); if (count == 5) return value;
            value.locker = reader.readArray(reader => CashLockerView.deserializeCore(reader)); if (count == 6) return value;
            value.pets = reader.readArray(reader => PetActorView.deserializeCore(reader)); if (count == 7) return value;
            value.effects = reader.readArray(reader => CashEffectView.deserializeCore(reader)); if (count == 8) return value;
            value.equippedPetId = reader.readGuid(); if (count == 9) return value;
            value.accountRevision = reader.readInt64(); if (count == 10) return value;
            value.petRevision = reader.readInt64(); if (count == 11) return value;
            value.inventoryRevision = reader.readInt64(); if (count == 12) return value;
            value.nx = reader.readInt64(); if (count == 13) return value;
            value.syrupPoints = reader.readInt64(); if (count == 14) return value;
            value.mapId = reader.readInt32(); if (count == 15) return value;
            value.instanceId = reader.readGuid(); if (count == 16) return value;
            value.baselineId = reader.readInt64(); if (count == 17) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 18) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 19) return value;
            value.serverTick = reader.readInt64(); if (count == 20) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (CashPetFull | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (CashPetFull | null)[] | null {
        return reader.readArray(reader => CashPetFull.deserializeCore(reader));
    }
}
