import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { EventParticipantView } from "./EventParticipantView.js";
import { EventReactorView } from "./EventReactorView.js";
import { EventBoatView } from "./EventBoatView.js";

export class EventFull {
    lastOperationId: string;
    worldId: number;
    channelId: number;
    mapId: number;
    instanceId: string;
    baselineId: bigint;
    ownerEpoch: bigint;
    sessionGeneration: bigint;
    eventId: string;
    instanceGeneration: bigint;
    stageRevision: bigint;
    kind: number;
    status: string | null;
    deadline: bigint;
    timerToken: bigint;
    leaderCharacterId: string;
    clearedMaps: number[] | null;
    question: string | null;
    questionCompleted: boolean;
    participants: (EventParticipantView | null)[] | null;
    reactors: (EventReactorView | null)[] | null;
    boats: (EventBoatView | null)[] | null;

    constructor() {
        this.lastOperationId = "00000000-0000-0000-0000-000000000000";
        this.worldId = 0;
        this.channelId = 0;
        this.mapId = 0;
        this.instanceId = "00000000-0000-0000-0000-000000000000";
        this.baselineId = 0n;
        this.ownerEpoch = 0n;
        this.sessionGeneration = 0n;
        this.eventId = "00000000-0000-0000-0000-000000000000";
        this.instanceGeneration = 0n;
        this.stageRevision = 0n;
        this.kind = 0;
        this.status = null;
        this.deadline = 0n;
        this.timerToken = 0n;
        this.leaderCharacterId = "00000000-0000-0000-0000-000000000000";
        this.clearedMaps = null;
        this.question = null;
        this.questionCompleted = false;
        this.participants = null;
        this.reactors = null;
        this.boats = null;

    }

    static serialize(value: EventFull | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: EventFull | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(22);
        writer.writeGuid(value.lastOperationId);
        writer.writeInt32(value.worldId);
        writer.writeInt32(value.channelId);
        writer.writeInt32(value.mapId);
        writer.writeGuid(value.instanceId);
        writer.writeInt64(value.baselineId);
        writer.writeInt64(value.ownerEpoch);
        writer.writeInt64(value.sessionGeneration);
        writer.writeGuid(value.eventId);
        writer.writeInt64(value.instanceGeneration);
        writer.writeInt64(value.stageRevision);
        writer.writeInt32(value.kind);
        writer.writeString(value.status);
        writer.writeInt64(value.deadline);
        writer.writeInt64(value.timerToken);
        writer.writeGuid(value.leaderCharacterId);
        writer.writeArray(value.clearedMaps, (writer, x) => writer.writeInt32(x));
        writer.writeString(value.question);
        writer.writeBoolean(value.questionCompleted);
        writer.writeArray(value.participants, (writer, x) => EventParticipantView.serializeCore(writer, x));
        writer.writeArray(value.reactors, (writer, x) => EventReactorView.serializeCore(writer, x));
        writer.writeArray(value.boats, (writer, x) => EventBoatView.serializeCore(writer, x));

    }

    static serializeArray(value: (EventFull | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (EventFull | null)[] | null): void {
        writer.writeArray(value, (writer, x) => EventFull.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): EventFull | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): EventFull | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new EventFull();
        if (count == 22) {
            value.lastOperationId = reader.readGuid();
            value.worldId = reader.readInt32();
            value.channelId = reader.readInt32();
            value.mapId = reader.readInt32();
            value.instanceId = reader.readGuid();
            value.baselineId = reader.readInt64();
            value.ownerEpoch = reader.readInt64();
            value.sessionGeneration = reader.readInt64();
            value.eventId = reader.readGuid();
            value.instanceGeneration = reader.readInt64();
            value.stageRevision = reader.readInt64();
            value.kind = reader.readInt32();
            value.status = reader.readString();
            value.deadline = reader.readInt64();
            value.timerToken = reader.readInt64();
            value.leaderCharacterId = reader.readGuid();
            value.clearedMaps = reader.readArray(reader => reader.readInt32());
            value.question = reader.readString();
            value.questionCompleted = reader.readBoolean();
            value.participants = reader.readArray(reader => EventParticipantView.deserializeCore(reader));
            value.reactors = reader.readArray(reader => EventReactorView.deserializeCore(reader));
            value.boats = reader.readArray(reader => EventBoatView.deserializeCore(reader));

        }
        else if (count > 22) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.lastOperationId = reader.readGuid(); if (count == 1) return value;
            value.worldId = reader.readInt32(); if (count == 2) return value;
            value.channelId = reader.readInt32(); if (count == 3) return value;
            value.mapId = reader.readInt32(); if (count == 4) return value;
            value.instanceId = reader.readGuid(); if (count == 5) return value;
            value.baselineId = reader.readInt64(); if (count == 6) return value;
            value.ownerEpoch = reader.readInt64(); if (count == 7) return value;
            value.sessionGeneration = reader.readInt64(); if (count == 8) return value;
            value.eventId = reader.readGuid(); if (count == 9) return value;
            value.instanceGeneration = reader.readInt64(); if (count == 10) return value;
            value.stageRevision = reader.readInt64(); if (count == 11) return value;
            value.kind = reader.readInt32(); if (count == 12) return value;
            value.status = reader.readString(); if (count == 13) return value;
            value.deadline = reader.readInt64(); if (count == 14) return value;
            value.timerToken = reader.readInt64(); if (count == 15) return value;
            value.leaderCharacterId = reader.readGuid(); if (count == 16) return value;
            value.clearedMaps = reader.readArray(reader => reader.readInt32()); if (count == 17) return value;
            value.question = reader.readString(); if (count == 18) return value;
            value.questionCompleted = reader.readBoolean(); if (count == 19) return value;
            value.participants = reader.readArray(reader => EventParticipantView.deserializeCore(reader)); if (count == 20) return value;
            value.reactors = reader.readArray(reader => EventReactorView.deserializeCore(reader)); if (count == 21) return value;
            value.boats = reader.readArray(reader => EventBoatView.deserializeCore(reader)); if (count == 22) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (EventFull | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (EventFull | null)[] | null {
        return reader.readArray(reader => EventFull.deserializeCore(reader));
    }
}
