import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";

export class PhysicsFrame {
    x: number;
    y: number;
    vx: number;
    vy: number;
    footholdId: number;
    climbingId: string | null;
    dropRemaining: number;
    droppedFootholdId: number;
    jumpHeld: boolean;
    dropHeld: boolean;
    action: string | null;
    coyoteRemaining: number;

    constructor() {
        this.x = 0;
        this.y = 0;
        this.vx = 0;
        this.vy = 0;
        this.footholdId = 0;
        this.climbingId = null;
        this.dropRemaining = 0;
        this.droppedFootholdId = 0;
        this.jumpHeld = false;
        this.dropHeld = false;
        this.action = null;
        this.coyoteRemaining = 0;

    }

    static serialize(value: PhysicsFrame | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: PhysicsFrame | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(12);
        writer.writeInt32(value.x);
        writer.writeInt32(value.y);
        writer.writeInt32(value.vx);
        writer.writeInt32(value.vy);
        writer.writeInt32(value.footholdId);
        writer.writeString(value.climbingId);
        writer.writeInt32(value.dropRemaining);
        writer.writeInt32(value.droppedFootholdId);
        writer.writeBoolean(value.jumpHeld);
        writer.writeBoolean(value.dropHeld);
        writer.writeString(value.action);
        writer.writeInt32(value.coyoteRemaining);

    }

    static serializeArray(value: (PhysicsFrame | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (PhysicsFrame | null)[] | null): void {
        writer.writeArray(value, (writer, x) => PhysicsFrame.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): PhysicsFrame | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): PhysicsFrame | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new PhysicsFrame();
        if (count == 12) {
            value.x = reader.readInt32();
            value.y = reader.readInt32();
            value.vx = reader.readInt32();
            value.vy = reader.readInt32();
            value.footholdId = reader.readInt32();
            value.climbingId = reader.readString();
            value.dropRemaining = reader.readInt32();
            value.droppedFootholdId = reader.readInt32();
            value.jumpHeld = reader.readBoolean();
            value.dropHeld = reader.readBoolean();
            value.action = reader.readString();
            value.coyoteRemaining = reader.readInt32();

        }
        else if (count > 12) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.x = reader.readInt32(); if (count == 1) return value;
            value.y = reader.readInt32(); if (count == 2) return value;
            value.vx = reader.readInt32(); if (count == 3) return value;
            value.vy = reader.readInt32(); if (count == 4) return value;
            value.footholdId = reader.readInt32(); if (count == 5) return value;
            value.climbingId = reader.readString(); if (count == 6) return value;
            value.dropRemaining = reader.readInt32(); if (count == 7) return value;
            value.droppedFootholdId = reader.readInt32(); if (count == 8) return value;
            value.jumpHeld = reader.readBoolean(); if (count == 9) return value;
            value.dropHeld = reader.readBoolean(); if (count == 10) return value;
            value.action = reader.readString(); if (count == 11) return value;
            value.coyoteRemaining = reader.readInt32(); if (count == 12) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (PhysicsFrame | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (PhysicsFrame | null)[] | null {
        return reader.readArray(reader => PhysicsFrame.deserializeCore(reader));
    }
}
