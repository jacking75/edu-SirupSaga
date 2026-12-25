import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { SyrupSlot } from "./SyrupSlot.js";

export class SyrupView {
    mapId: number;
    baselineId: bigint;
    ownerEpoch: bigint;
    sessionGeneration: bigint;
    serverTick: bigint;
    slots: (SyrupSlot | null)[] | null;
    flowSlotId: number;
    activeSlotId: number;
    cartPhase: number;
    cartX: number;
    cartY: number;
    mode: string | null;
    tutorialCompleted: boolean;
    firstRouteId: number;
    visitStage: number;
    canRevisit: boolean;
    selectedRouteId: number;
    readyCount: number;
    memberCount: number;
    selfReady: boolean;
    memberNames: (string | null)[] | null;
    bugX: number;
    bugY: number;
    bugBlocking: boolean;
    bugMotion: number;
    saving: boolean;
    resultCode: string | null;

    constructor() {
        this.mapId = 0;
        this.baselineId = 0n;
        this.ownerEpoch = 0n;
        this.sessionGeneration = 0n;
        this.serverTick = 0n;
        this.slots = null;
        this.flowSlotId = 0;
        this.activeSlotId = 0;
        this.cartPhase = 0;
        this.cartX = 0;
        this.cartY = 0;
        this.mode = null;
        this.tutorialCompleted = false;
        this.firstRouteId = 0;
        this.visitStage = 0;
        this.canRevisit = false;
        this.selectedRouteId = 0;
        this.readyCount = 0;
        this.memberCount = 0;
        this.selfReady = false;
        this.memberNames = null;
        this.bugX = 0;
        this.bugY = 0;
        this.bugBlocking = false;
        this.bugMotion = 0;
        this.saving = false;
        this.resultCode = null;

    }

    static serialize(value: SyrupView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: SyrupView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(27);
        writer.writeInt32(value.mapId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.ownerEpoch);
        writer.writeInt64(value.sessionGeneration);
        writer.writeInt64(value.serverTick);
        writer.writeArray(value.slots, (writer, x) => SyrupSlot.serializeCore(writer, x));
        writer.writeInt32(value.flowSlotId);
        writer.writeInt32(value.activeSlotId);
        writer.writeInt32(value.cartPhase);
        writer.writeInt32(value.cartX);
        writer.writeInt32(value.cartY);
        writer.writeString(value.mode);
        writer.writeBoolean(value.tutorialCompleted);
        writer.writeInt32(value.firstRouteId);
        writer.writeInt32(value.visitStage);
        writer.writeBoolean(value.canRevisit);
        writer.writeInt32(value.selectedRouteId);
        writer.writeInt32(value.readyCount);
        writer.writeInt32(value.memberCount);
        writer.writeBoolean(value.selfReady);
        writer.writeArray(value.memberNames, (writer, x) => writer.writeString(x));
        writer.writeInt32(value.bugX);
        writer.writeInt32(value.bugY);
        writer.writeBoolean(value.bugBlocking);
        writer.writeInt32(value.bugMotion);
        writer.writeBoolean(value.saving);
        writer.writeString(value.resultCode);

    }

    static serializeArray(value: (SyrupView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (SyrupView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => SyrupView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): SyrupView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): SyrupView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new SyrupView();
        if (count == 27) {
            value.mapId = reader.readInt32();
            value.baselineId = reader.readInt64();
            value.ownerEpoch = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.serverTick = reader.readInt64();
            value.slots = reader.readArray(reader => SyrupSlot.deserializeCore(reader));
            value.flowSlotId = reader.readInt32();
            value.activeSlotId = reader.readInt32();
            value.cartPhase = reader.readInt32();
            value.cartX = reader.readInt32();
            value.cartY = reader.readInt32();
            value.mode = reader.readString();
            value.tutorialCompleted = reader.readBoolean();
            value.firstRouteId = reader.readInt32();
            value.visitStage = reader.readInt32();
            value.canRevisit = reader.readBoolean();
            value.selectedRouteId = reader.readInt32();
            value.readyCount = reader.readInt32();
            value.memberCount = reader.readInt32();
            value.selfReady = reader.readBoolean();
            value.memberNames = reader.readArray(reader => reader.readString());
            value.bugX = reader.readInt32();
            value.bugY = reader.readInt32();
            value.bugBlocking = reader.readBoolean();
            value.bugMotion = reader.readInt32();
            value.saving = reader.readBoolean();
            value.resultCode = reader.readString();

        }
        else if (count > 27) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.mapId = reader.readInt32(); if (count == 1) return value;
            value.baselineId = reader.readInt64(); if (count == 2) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 3) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 4) return value;
            value.serverTick = reader.readInt64(); if (count == 5) return value;
            value.slots = reader.readArray(reader => SyrupSlot.deserializeCore(reader)); if (count == 6) return value;
            value.flowSlotId = reader.readInt32(); if (count == 7) return value;
            value.activeSlotId = reader.readInt32(); if (count == 8) return value;
            value.cartPhase = reader.readInt32(); if (count == 9) return value;
            value.cartX = reader.readInt32(); if (count == 10) return value;
            value.cartY = reader.readInt32(); if (count == 11) return value;
            value.mode = reader.readString(); if (count == 12) return value;
            value.tutorialCompleted = reader.readBoolean(); if (count == 13) return value;
            value.firstRouteId = reader.readInt32(); if (count == 14) return value;
            value.visitStage = reader.readInt32(); if (count == 15) return value;
            value.canRevisit = reader.readBoolean(); if (count == 16) return value;
            value.selectedRouteId = reader.readInt32(); if (count == 17) return value;
            value.readyCount = reader.readInt32(); if (count == 18) return value;
            value.memberCount = reader.readInt32(); if (count == 19) return value;
            value.selfReady = reader.readBoolean(); if (count == 20) return value;
            value.memberNames = reader.readArray(reader => reader.readString()); if (count == 21) return value;
            value.bugX = reader.readInt32(); if (count == 22) return value;
            value.bugY = reader.readInt32(); if (count == 23) return value;
            value.bugBlocking = reader.readBoolean(); if (count == 24) return value;
            value.bugMotion = reader.readInt32(); if (count == 25) return value;
            value.saving = reader.readBoolean(); if (count == 26) return value;
            value.resultCode = reader.readString(); if (count == 27) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (SyrupView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (SyrupView | null)[] | null {
        return reader.readArray(reader => SyrupView.deserializeCore(reader));
    }
}
