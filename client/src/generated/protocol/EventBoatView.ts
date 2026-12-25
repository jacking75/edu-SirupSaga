import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class EventBoatView {
    routeId: string | null;
    state: string | null;
    cycleId: bigint;
    nextDeparture: bigint;
    boardingAllowed: boolean;
    invasion: boolean;
    ticketId: number;
    ticketPrice: bigint;
    boardingNpcSlot: number;
    boardingNpcGeneration: number;
    ticketNpcSlot: number;
    ticketNpcGeneration: number;

    constructor() {
        this.routeId = null;
        this.state = null;
        this.cycleId = 0n;
        this.nextDeparture = 0n;
        this.boardingAllowed = false;
        this.invasion = false;
        this.ticketId = 0;
        this.ticketPrice = 0n;
        this.boardingNpcSlot = 0;
        this.boardingNpcGeneration = 0;
        this.ticketNpcSlot = 0;
        this.ticketNpcGeneration = 0;

    }

    static serialize(value: EventBoatView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: EventBoatView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(12);
        writer.writeString(value.routeId);
        writer.writeString(value.state);
        writer.writeInt64(value.cycleId);
        writer.writeInt64(value.nextDeparture);
        writer.writeBoolean(value.boardingAllowed);
        writer.writeBoolean(value.invasion);
        writer.writeInt32(value.ticketId);
        writer.writeInt64(value.ticketPrice);
        writer.writeInt32(value.boardingNpcSlot);
        writer.writeInt32(value.boardingNpcGeneration);
        writer.writeInt32(value.ticketNpcSlot);
        writer.writeInt32(value.ticketNpcGeneration);

    }

    static serializeArray(value: (EventBoatView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (EventBoatView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => EventBoatView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): EventBoatView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): EventBoatView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new EventBoatView();
        if (count == 12) {
            value.routeId = reader.readString();
            value.state = reader.readString();
            value.cycleId = reader.readInt64();
            value.nextDeparture = reader.readInt64();
            value.boardingAllowed = reader.readBoolean();
            value.invasion = reader.readBoolean();
            value.ticketId = reader.readInt32();
            value.ticketPrice = reader.readInt64();
            value.boardingNpcSlot = reader.readInt32();
            value.boardingNpcGeneration = reader.readInt32();
            value.ticketNpcSlot = reader.readInt32();
            value.ticketNpcGeneration = reader.readInt32();

        }
        else if (count > 12) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.routeId = reader.readString(); if (count == 1) return value;
            value.state = reader.readString(); if (count == 2) return value;
            value.cycleId = reader.readInt64(); if (count == 3) return value;
            value.nextDeparture = reader.readInt64(); if (count == 4) return value;
            value.boardingAllowed = reader.readBoolean(); if (count == 5) return value;
            value.invasion = reader.readBoolean(); if (count == 6) return value;
            value.ticketId = reader.readInt32(); if (count == 7) return value;
            value.ticketPrice = reader.readInt64(); if (count == 8) return value;
            value.boardingNpcSlot = reader.readInt32(); if (count == 9) return value;
            value.boardingNpcGeneration = reader.readInt32(); if (count == 10) return value;
            value.ticketNpcSlot = reader.readInt32(); if (count == 11) return value;
            value.ticketNpcGeneration = reader.readInt32(); if (count == 12) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (EventBoatView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (EventBoatView | null)[] | null {
        return reader.readArray(reader => EventBoatView.deserializeCore(reader));
    }
}
