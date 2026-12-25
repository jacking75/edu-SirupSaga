import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { RoomSeatView } from "./RoomSeatView.js";
import { MiniGameRow } from "./MiniGameRow.js";
import { RoomChatView } from "./RoomChatView.js";

export class MiniGameRoomView {
    roomId: string;
    generation: bigint;
    revision: bigint;
    kind: number;
    boardType: number;
    title: string | null;
    hasPassword: boolean;
    players: (RoomSeatView | null)[] | null;
    observers: string[] | null;
    active: boolean;
    turn: number;
    winner: number;
    draw: boolean;
    tieRequester: number;
    undoRequester: number;
    board: (MiniGameRow | null)[] | null;
    cards: number[] | null;
    matched: number[] | null;
    firstCard: number;
    scores: number[] | null;
    chats: (RoomChatView | null)[] | null;

    constructor() {
        this.roomId = "00000000-0000-0000-0000-000000000000";
        this.generation = 0n;
        this.revision = 0n;
        this.kind = 0;
        this.boardType = 0;
        this.title = null;
        this.hasPassword = false;
        this.players = null;
        this.observers = null;
        this.active = false;
        this.turn = 0;
        this.winner = 0;
        this.draw = false;
        this.tieRequester = 0;
        this.undoRequester = 0;
        this.board = null;
        this.cards = null;
        this.matched = null;
        this.firstCard = 0;
        this.scores = null;
        this.chats = null;

    }

    static serialize(value: MiniGameRoomView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: MiniGameRoomView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(21);
        writer.writeGuid(value.roomId);
        writer.writeInt64(value.generation);
        writer.writeInt64(value.revision);
        writer.writeInt32(value.kind);
        writer.writeInt32(value.boardType);
        writer.writeString(value.title);
        writer.writeBoolean(value.hasPassword);
        writer.writeArray(value.players, (writer, x) => RoomSeatView.serializeCore(writer, x));
        writer.writeArray(value.observers, (writer, x) => writer.writeGuid(x));
        writer.writeBoolean(value.active);
        writer.writeInt32(value.turn);
        writer.writeInt32(value.winner);
        writer.writeBoolean(value.draw);
        writer.writeInt32(value.tieRequester);
        writer.writeInt32(value.undoRequester);
        writer.writeArray(value.board, (writer, x) => MiniGameRow.serializeCore(writer, x));
        writer.writeArray(value.cards, (writer, x) => writer.writeInt32(x));
        writer.writeArray(value.matched, (writer, x) => writer.writeInt32(x));
        writer.writeInt32(value.firstCard);
        writer.writeArray(value.scores, (writer, x) => writer.writeInt32(x));
        writer.writeArray(value.chats, (writer, x) => RoomChatView.serializeCore(writer, x));

    }

    static serializeArray(value: (MiniGameRoomView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (MiniGameRoomView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => MiniGameRoomView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): MiniGameRoomView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): MiniGameRoomView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new MiniGameRoomView();
        if (count == 21) {
            value.roomId = reader.readGuid();
            value.generation = reader.readInt64();
            value.revision = reader.readInt64();
            value.kind = reader.readInt32();
            value.boardType = reader.readInt32();
            value.title = reader.readString();
            value.hasPassword = reader.readBoolean();
            value.players = reader.readArray(reader => RoomSeatView.deserializeCore(reader));
            value.observers = reader.readArray(reader => reader.readGuid());
            value.active = reader.readBoolean();
            value.turn = reader.readInt32();
            value.winner = reader.readInt32();
            value.draw = reader.readBoolean();
            value.tieRequester = reader.readInt32();
            value.undoRequester = reader.readInt32();
            value.board = reader.readArray(reader => MiniGameRow.deserializeCore(reader));
            value.cards = reader.readArray(reader => reader.readInt32());
            value.matched = reader.readArray(reader => reader.readInt32());
            value.firstCard = reader.readInt32();
            value.scores = reader.readArray(reader => reader.readInt32());
            value.chats = reader.readArray(reader => RoomChatView.deserializeCore(reader));

        }
        else if (count > 21) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.roomId = reader.readGuid(); if (count == 1) return value;
            value.generation = reader.readInt64(); if (count == 2) return value;
            value.revision = reader.readInt64(); if (count == 3) return value;
            value.kind = reader.readInt32(); if (count == 4) return value;
            value.boardType = reader.readInt32(); if (count == 5) return value;
            value.title = reader.readString(); if (count == 6) return value;
            value.hasPassword = reader.readBoolean(); if (count == 7) return value;
            value.players = reader.readArray(reader => RoomSeatView.deserializeCore(reader)); if (count == 8) return value;
            value.observers = reader.readArray(reader => reader.readGuid()); if (count == 9) return value;
            value.active = reader.readBoolean(); if (count == 10) return value;
            value.turn = reader.readInt32(); if (count == 11) return value;
            value.winner = reader.readInt32(); if (count == 12) return value;
            value.draw = reader.readBoolean(); if (count == 13) return value;
            value.tieRequester = reader.readInt32(); if (count == 14) return value;
            value.undoRequester = reader.readInt32(); if (count == 15) return value;
            value.board = reader.readArray(reader => MiniGameRow.deserializeCore(reader)); if (count == 16) return value;
            value.cards = reader.readArray(reader => reader.readInt32()); if (count == 17) return value;
            value.matched = reader.readArray(reader => reader.readInt32()); if (count == 18) return value;
            value.firstCard = reader.readInt32(); if (count == 19) return value;
            value.scores = reader.readArray(reader => reader.readInt32()); if (count == 20) return value;
            value.chats = reader.readArray(reader => RoomChatView.deserializeCore(reader)); if (count == 21) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (MiniGameRoomView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (MiniGameRoomView | null)[] | null {
        return reader.readArray(reader => MiniGameRoomView.deserializeCore(reader));
    }
}
