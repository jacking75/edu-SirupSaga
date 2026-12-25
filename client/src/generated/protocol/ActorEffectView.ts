import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { ActorEffectTarget } from "./ActorEffectTarget.js";

export class ActorEffectView {
    attackId: string;
    sourceSlot: number;
    sourceGeneration: number;
    kind: number;
    stance: number;
    direction: number;
    skillId: number;
    value: number;
    targets: (ActorEffectTarget | null)[] | null;
    serverTick: bigint;

    constructor() {
        this.attackId = "00000000-0000-0000-0000-000000000000";
        this.sourceSlot = 0;
        this.sourceGeneration = 0;
        this.kind = 0;
        this.stance = 0;
        this.direction = 0;
        this.skillId = 0;
        this.value = 0;
        this.targets = null;
        this.serverTick = 0n;

    }

    static serialize(value: ActorEffectView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: ActorEffectView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(10);
        writer.writeGuid(value.attackId);
        writer.writeInt32(value.sourceSlot);
        writer.writeInt32(value.sourceGeneration);
        writer.writeInt32(value.kind);
        writer.writeInt32(value.stance);
        writer.writeInt32(value.direction);
        writer.writeInt32(value.skillId);
        writer.writeInt32(value.value);
        writer.writeArray(value.targets, (writer, x) => ActorEffectTarget.serializeCore(writer, x));
        writer.writeInt64(value.serverTick);

    }

    static serializeArray(value: (ActorEffectView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (ActorEffectView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => ActorEffectView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): ActorEffectView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): ActorEffectView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new ActorEffectView();
        if (count == 10) {
            value.attackId = reader.readGuid();
            value.sourceSlot = reader.readInt32();
            value.sourceGeneration = reader.readInt32();
            value.kind = reader.readInt32();
            value.stance = reader.readInt32();
            value.direction = reader.readInt32();
            value.skillId = reader.readInt32();
            value.value = reader.readInt32();
            value.targets = reader.readArray(reader => ActorEffectTarget.deserializeCore(reader));
            value.serverTick = reader.readInt64();

        }
        else if (count > 10) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.attackId = reader.readGuid(); if (count == 1) return value;
            value.sourceSlot = reader.readInt32(); if (count == 2) return value;
            value.sourceGeneration = reader.readInt32(); if (count == 3) return value;
            value.kind = reader.readInt32(); if (count == 4) return value;
            value.stance = reader.readInt32(); if (count == 5) return value;
            value.direction = reader.readInt32(); if (count == 6) return value;
            value.skillId = reader.readInt32(); if (count == 7) return value;
            value.value = reader.readInt32(); if (count == 8) return value;
            value.targets = reader.readArray(reader => ActorEffectTarget.deserializeCore(reader)); if (count == 9) return value;
            value.serverTick = reader.readInt64(); if (count == 10) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (ActorEffectView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (ActorEffectView | null)[] | null {
        return reader.readArray(reader => ActorEffectView.deserializeCore(reader));
    }
}
