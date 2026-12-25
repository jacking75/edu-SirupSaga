import { MemoryPackWriter } from "./MemoryPackWriter.js";
import { MemoryPackReader } from "./MemoryPackReader.js";
import { NpcMarkupView } from "./NpcMarkupView.js";
import { NpcChoiceView } from "./NpcChoiceView.js";
import { NpcShopEntryView } from "./NpcShopEntryView.js";

export class NpcDialogView {
    title: string | null;
    markup: (NpcMarkupView | null)[] | null;
    allowedActions: number[] | null;
    choices: (NpcChoiceView | null)[] | null;
    minNumber: bigint;
    maxNumber: bigint;
    maxTextBytes: number;
    shopEntries: (NpcShopEntryView | null)[] | null;
    canBack: boolean;

    constructor() {
        this.title = null;
        this.markup = null;
        this.allowedActions = null;
        this.choices = null;
        this.minNumber = 0n;
        this.maxNumber = 0n;
        this.maxTextBytes = 0;
        this.shopEntries = null;
        this.canBack = false;

    }

    static serialize(value: NpcDialogView | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeCore(writer, value);
        return writer.toArray();
    }

    static serializeCore(writer: MemoryPackWriter, value: NpcDialogView | null): void {
        if (value == null) {
            writer.writeNullObjectHeader();
            return;
        }

        writer.writeObjectHeader(9);
        writer.writeString(value.title);
        writer.writeArray(value.markup, (writer, x) => NpcMarkupView.serializeCore(writer, x));
        writer.writeArray(value.allowedActions, (writer, x) => writer.writeInt32(x));
        writer.writeArray(value.choices, (writer, x) => NpcChoiceView.serializeCore(writer, x));
        writer.writeInt64(value.minNumber);
        writer.writeInt64(value.maxNumber);
        writer.writeInt32(value.maxTextBytes);
        writer.writeArray(value.shopEntries, (writer, x) => NpcShopEntryView.serializeCore(writer, x));
        writer.writeBoolean(value.canBack);

    }

    static serializeArray(value: (NpcDialogView | null)[] | null): Uint8Array {
        const writer = MemoryPackWriter.getSharedInstance();
        this.serializeArrayCore(writer, value);
        return writer.toArray();
    }

    static serializeArrayCore(writer: MemoryPackWriter, value: (NpcDialogView | null)[] | null): void {
        writer.writeArray(value, (writer, x) => NpcDialogView.serializeCore(writer, x));
    }

    static deserialize(buffer: ArrayBuffer): NpcDialogView | null {
        return this.deserializeCore(new MemoryPackReader(buffer));
    }

    static deserializeCore(reader: MemoryPackReader): NpcDialogView | null {
        const [ok, count] = reader.tryReadObjectHeader();
        if (!ok) {
            return null;
        }

        const value = new NpcDialogView();
        if (count == 9) {
            value.title = reader.readString();
            value.markup = reader.readArray(reader => NpcMarkupView.deserializeCore(reader));
            value.allowedActions = reader.readArray(reader => reader.readInt32());
            value.choices = reader.readArray(reader => NpcChoiceView.deserializeCore(reader));
            value.minNumber = reader.readInt64();
            value.maxNumber = reader.readInt64();
            value.maxTextBytes = reader.readInt32();
            value.shopEntries = reader.readArray(reader => NpcShopEntryView.deserializeCore(reader));
            value.canBack = reader.readBoolean();

        }
        else if (count > 9) {
            throw new Error("Current object's property count is larger than type schema, can't deserialize about versioning.");
        }
        else {
            if (count == 0) return value;
            value.title = reader.readString(); if (count == 1) return value;
            value.markup = reader.readArray(reader => NpcMarkupView.deserializeCore(reader)); if (count == 2) return value;
            value.allowedActions = reader.readArray(reader => reader.readInt32()); if (count == 3) return value;
            value.choices = reader.readArray(reader => NpcChoiceView.deserializeCore(reader)); if (count == 4) return value;
            value.minNumber = reader.readInt64(); if (count == 5) return value;
            value.maxNumber = reader.readInt64(); if (count == 6) return value;
            value.maxTextBytes = reader.readInt32(); if (count == 7) return value;
            value.shopEntries = reader.readArray(reader => NpcShopEntryView.deserializeCore(reader)); if (count == 8) return value;
            value.canBack = reader.readBoolean(); if (count == 9) return value;

        }
        return value;
    }

    static deserializeArray(buffer: ArrayBuffer): (NpcDialogView | null)[] | null {
        return this.deserializeArrayCore(new MemoryPackReader(buffer));
    }

    static deserializeArrayCore(reader: MemoryPackReader): (NpcDialogView | null)[] | null {
        return reader.readArray(reader => NpcDialogView.deserializeCore(reader));
    }
}
