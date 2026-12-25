import type { ItemStats } from "./projection";
export interface ItemDefinition {
  itemId: number; name: string; category: number; stackMax: number; equipSlots: number[]; stats: ItemStats;
  requirements: { level: number; jobFamily: number; strength: number; dexterity: number; intelligence: number; luck: number };
  upgradeSlots: number; hp: number; mp: number; hpPercent: number; mpPercent: number;
  spawnMobs?: { mobId: number; probability: number }[] | null;
  scrollSuccess: number; scrollCurse: number; canDrop: boolean;
  /** 상점 판매가(CL33 자체 산식, 어느 상점에서나). null이면 판매 불가. 표창·탄환은 묶음당 값이다. */
  sellPrice?: number | null;
}
export interface EquipmentAttachment { slot: number; anchor: string; shape: string; width: number; height: number; offsetY?: number; layer: number }
export interface ItemRulePack { ruleVersion: string; items: ItemDefinition[]; visuals: { attachments: EquipmentAttachment[] } }
export const categoryNames = ["", "장비", "소비", "설치", "기타", "캐시"];
export const slotNames: Record<number, string> = { [-1]: "머리", [-5]: "상의", [-6]: "하의", [-7]: "신발", [-9]: "망토", [-11]: "무기" };
export const statNames: Record<string, string> = { strength: "힘", dexterity: "민첩", intelligence: "지능", luck: "행운", maxHp: "최대 HP", maxMp: "최대 MP", weaponAttack: "공격력", magicAttack: "마력", physicalDefense: "물리 방어", magicDefense: "마법 방어", accuracy: "명중", avoidability: "회피", hands: "손재주", speed: "이동 속도", jump: "점프" };
export const itemGlyph = (definition: ItemDefinition | undefined): string => !definition ? "?" : definition.category === 1
  ? definition.equipSlots.includes(-11) ? Math.floor(definition.itemId / 10000) === 145 ? "⌁" : "†" : definition.equipSlots.includes(-1) ? "▰" : definition.equipSlots.includes(-7) ? "▱" : "▣"
  : definition.hp || definition.mp ? "♟" : definition.scrollSuccess ? "▤" : ["", "", "◆", "▥", "◈", "✦"][definition.category];
