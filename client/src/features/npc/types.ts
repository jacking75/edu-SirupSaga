import type { InventoryItem, InventorySnapshot } from "../inventory/projection";

export enum NpcAction {
  Next, Back, Yes, No, Choose, Number, Text, Buy, Sell, Recharge, StoreItem, WithdrawItem,
  StoreMesos, WithdrawMesos, Style, QuestStart, QuestComplete, QuestForfeit, Cancel,
}
export interface NpcIntent {
  operationId: string; conversationId: string; expectedStepId: bigint; action: NpcAction;
  choice: number; number: bigint; text: string; itemInstanceId: string; quantity: number;
  mesosAmount: bigint; expectedInventoryRevision: bigint; expectedStorageRevision: bigint;
}
export interface NpcMarkupNode { kind: string; text: string; value: number }
export interface NpcChoice { id: number; label: string; value: number }
export interface NpcShopEntry { itemId: number; price: bigint; sellPrice?: bigint | null; unitPrice?: string | null }
export interface QuestState {
  questId: number; status: number; record: string; generation: bigint; completedAt: bigint;
  kills: { mobId: number; count: number }[];
}
export interface QuestSnapshot { revision: bigint; quests: QuestState[] }
export interface StorageSnapshot { revision: bigint; capacity: number; mesos: bigint; items: InventoryItem[] }
export interface NpcPage {
  conversationId: string; npcId: number; stepId: bigint; closed: boolean; title: string;
  markup: NpcMarkupNode[]; allowedActions: NpcAction[]; choices: NpcChoice[];
  minNumber: bigint; maxNumber: bigint; maxTextBytes: number; shopEntries: NpcShopEntry[];
  storage?: StorageSnapshot; quests: QuestSnapshot; canBack: boolean;
}
export interface NpcPresentation {
  page?: NpcPage; inventory?: InventorySnapshot; blocked: boolean; query: boolean; retry: boolean;
  appearance?: NpcAppearance;
  quests?: QuestSnapshot;
}
export interface NpcAppearance { skin: number; face: number; hair: number; gender: number; revision: bigint }
export interface NpcNames {
  item(id: number): string; itemIcon(id: number): string; map(id: number): string; npc(id: number): string;
}
