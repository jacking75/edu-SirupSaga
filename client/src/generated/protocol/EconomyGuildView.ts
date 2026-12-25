import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { EconomyGuildMemberView } from "./EconomyGuildMemberView.js";

export class EconomyGuildView {
    guildId: string;
    name: string | null;
    revision: bigint;
    leaderId: string;
    members: (EconomyGuildMemberView | null)[] | null;
    notice: string | null;
    titles: (string | null)[] | null;
    emblemBackground: number;
    emblemSymbol: number;
    emblemColor: number;
    points: bigint;

    constructor() {
        this.guildId = "00000000-0000-0000-0000-000000000000";
        this.name = null;
        this.revision = 0n;
        this.leaderId = "00000000-0000-0000-0000-000000000000";
        this.members = null;
        this.notice = null;
        this.titles = null;
        this.emblemBackground = 0;
        this.emblemSymbol = 0;
        this.emblemColor = 0;
        this.points = 0n;

    }

    static serialize(value: EconomyGuildView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: EconomyGuildView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(11);
        writer.writeGuid(value.guildId);
        writer.writeString(value.name);
        writer.writeInt64(value.revision);
        writer.writeGuid(value.leaderId);
        writer.writeArray(value.members, (writer, x) => EconomyGuildMemberView.serializeCore(writer, x));
        writer.writeString(value.notice);
        writer.writeArray(value.titles, (writer, x) => writer.writeString(x));
        writer.writeInt32(value.emblemBackground);
        writer.writeInt32(value.emblemSymbol);
        writer.writeInt32(value.emblemColor);
        writer.writeInt64(value.points);

    }

    static serializeArray(value: (EconomyGuildView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (EconomyGuildView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => EconomyGuildView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): EconomyGuildView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): EconomyGuildView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new EconomyGuildView();
        if (count == 11) {
            value.guildId = reader.readGuid();
            value.name = reader.readString();
            value.revision = reader.readInt64();
            value.leaderId = reader.readGuid();
            value.members = reader.readArray(reader => EconomyGuildMemberView.deserializeCore(reader));
            value.notice = reader.readString();
            value.titles = reader.readArray(reader => reader.readString());
            value.emblemBackground = reader.readInt32();
            value.emblemSymbol = reader.readInt32();
            value.emblemColor = reader.readInt32();
            value.points = reader.readInt64();

        }
        else if (count > 11) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.guildId = reader.readGuid(); if (count == 1) return value;
            value.name = reader.readString(); if (count == 2) return value;
            value.revision = reader.readInt64(); if (count == 3) return value;
            value.leaderId = reader.readGuid(); if (count == 4) return value;
            value.members = reader.readArray(reader => EconomyGuildMemberView.deserializeCore(reader)); if (count == 5) return value;
            value.notice = reader.readString(); if (count == 6) return value;
            value.titles = reader.readArray(reader => reader.readString()); if (count == 7) return value;
            value.emblemBackground = reader.readInt32(); if (count == 8) return value;
            value.emblemSymbol = reader.readInt32(); if (count == 9) return value;
            value.emblemColor = reader.readInt32(); if (count == 10) return value;
            value.points = reader.readInt64(); if (count == 11) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (EconomyGuildView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (EconomyGuildView | null)[] | null {
        return reader.readArray(reader => EconomyGuildView.deserializeCore(reader));
    }
}
