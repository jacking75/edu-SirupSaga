// 퀵슬롯(CL15 3번, 4.1절 하단 오른쪽 2행×8열, 접으면 1행): 칸마다 키 이름과 배치된 스킬·아이템 아이콘,
// 쿨타임 원형 덮개(AbilityFull cooldown readyAt), 아이템 수량(가방의 같은 아이템 합계).
// - 칸 = 퀵슬롯 키(QUICKSLOT_CODES). 배치는 그 키의 키 설정이다(saveBindings, 캐릭터별 저장). 배치를 바꾸면 조작(InputMapper)도 바로 바뀐다.
// - 놓기: 스킬·아이템(스킬·아이템 창, CL17)이나 다른 퀵슬롯 칸을 놓으면 배치한다(칸끼리는 교환). 퀵슬롯 칸을 필드에 놓으면 비운다.
import { useEffect } from "preact/hooks";
import type { AbilityDefinition, AbilitySnapshot } from "../../../features/ability/types";
import type { InventorySnapshot } from "../../../features/inventory/projection";
import { keyLabel, QUICKSLOT_CODES, sameBinding, withBinding, type KeyBinding, type KeyBindingMap } from "../../sim/KeyBindings";
import { useUi } from "../core/GameRoot";
import { IconSlot } from "../core/IconSlot";
import type { DragPayload } from "../core/DragDrop";

export interface QuickSlotData {
  bindings: KeyBindingMap;
  ability: AbilitySnapshot | undefined;
  inventory: InventorySnapshot | undefined;
  skills: readonly AbilityDefinition[];
  itemName(itemId: number): string | undefined;
  /** 서버 시각(ms, AbilityFull serverNow 기준으로 맞춘 값) */
  serverNow: number;
}

/** 놓은 것을 칸 배치로 바꾼다. 퀵슬롯 칸끼리는 교환이다. 배치할 수 없는 것이면 undefined */
export function dropBinding(map: KeyBindingMap, code: string, payload: Pick<DragPayload, "kind" | "data">): KeyBindingMap | undefined {
  const data = payload.data as { skillId?: number; itemId?: number; code?: string } | undefined;
  if (payload.kind === "skill" && typeof data?.skillId === "number") return withBinding(map, code, { kind: "skill", id: data.skillId });
  if (payload.kind === "item" && typeof data?.itemId === "number") return withBinding(map, code, { kind: "item", id: data.itemId });
  if (payload.kind === "quickslot" && typeof data?.code === "string" && data.code !== code) {
    const moved = map[data.code];
    return withBinding(withBinding(map, code, moved), data.code, map[code]);
  }
  return undefined;
}

/** 아이템 합계(장착 칸 slot < 0 제외) */
export function itemCount(inventory: InventorySnapshot | undefined, itemId: number): number {
  let total = 0;
  for (const item of inventory?.items ?? []) if (item.itemId === itemId && item.slot > 0) total += item.quantity;
  return total;
}

/** 남은 쿨타임 비율 0~1 */
export function cooldownRatio(data: QuickSlotData, skillId: number): number {
  const cooldown = data.ability?.cooldowns.find(value => value.skillId === skillId);
  if (!cooldown) return 0;
  const remaining = Number(cooldown.readyAt) - data.serverNow;
  if (remaining <= 0) return 0;
  const learned = data.ability?.skills.find(value => value.skillId === skillId)?.level ?? 1;
  const total = data.skills.find(value => value.skillId === skillId)?.levels[learned - 1]?.cooldownMs ?? 0;
  return total > 0 ? Math.min(1, remaining / total) : 1;
}

export function QuickSlots({ data, collapsed, onToggle, onChange }: { data: QuickSlotData; collapsed: boolean; onToggle(): void; onChange(next: KeyBindingMap): void }) {
  const ui = useUi();
  const codes = collapsed ? QUICKSLOT_CODES.slice(0, 8) : QUICKSLOT_CODES;
  // 최신 배치를 놓기 처리기에서 읽는다(등록은 한 번).
  const latest = { map: data.bindings };
  useEffect(() => {
    const offSlot = ui.drag.onDrop("quickslot", (payload, target) => {
      const next = dropBinding(latest.map, target.id, payload);
      if (next) onChange(next);
    });
    const offField = ui.drag.onDrop("field", payload => {
      const code = (payload.data as { code?: string } | undefined)?.code;
      if (payload.kind === "quickslot" && code) onChange(withBinding(latest.map, code, undefined));
    });
    return () => { offSlot(); offField(); };
  }, [data.bindings]);
  return (
    <div class={`hud-quickslots${collapsed ? " collapsed" : ""}`} data-testid="hud-quickslots">
      <button type="button" class="hud-fold" aria-label={collapsed ? "퀵슬롯 펼치기" : "퀵슬롯 접기"} onClick={onToggle}>{collapsed ? "▲" : "▼"}</button>
      <div class="hud-quickslot-grid">
        {codes.map(code => <QuickSlot key={code} code={code} binding={data.bindings[code]} data={data} />)}
      </div>
    </div>
  );
}

function QuickSlot({ code, binding, data }: { code: string; binding: KeyBinding | undefined; data: QuickSlotData }) {
  const ui = useUi();
  const label = keyLabel(code);
  let icon: string | undefined, quantity: number | undefined, cooldown: number | undefined, name = "";
  if (binding?.kind === "skill") {
    icon = ui.icons?.skillSet(binding.id);
    cooldown = cooldownRatio(data, binding.id);
    name = data.skills.find(skill => skill.skillId === binding.id)?.name ?? `스킬 ${binding.id}`;
  } else if (binding?.kind === "item") {
    icon = ui.icons?.itemSet(binding.id);
    quantity = itemCount(data.inventory, binding.id);
    name = data.itemName(binding.id) ?? `아이템 ${binding.id}`;
  }
  const empty = binding?.kind === "item" && quantity === 0;
  const other = binding && binding.kind !== "skill" && binding.kind !== "item" ? bindingName(binding) : undefined;
  return (
    <div class={`hud-quickslot${empty ? " empty" : ""}`} title={other}>
      <IconSlot icon={icon} keyLabel={label} quantity={quantity} cooldown={cooldown} size={32} drop={{ kind: "quickslot", id: code }}
        drag={icon ? { kind: "quickslot", data: { code } } : undefined} testId={`quickslot-${code}`}
        tooltip={name ? () => <div class="tooltip-simple">{name}{quantity !== undefined ? ` · ${quantity}개` : ""}<br /><span class="dim">{label} 키</span></div> : undefined} />
      {other && <span class="hud-quickslot-text">{other}</span>}
    </div>
  );
}

function bindingName(binding: KeyBinding): string {
  if (sameBinding(binding, { kind: "attack" })) return "공격";
  if (binding.kind === "jump") return "점프";
  if (binding.kind === "pickup") return "줍기";
  if (binding.kind === "emotion") return `표정${binding.id}`;
  if (binding.kind === "window") return "창";
  return "";
}
