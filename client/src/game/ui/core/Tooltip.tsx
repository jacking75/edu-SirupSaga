// 툴팁(CL13 5번). 마우스 위치 기준으로 띄우고 화면 밖이면 반대쪽에 띄운다.
// 아이템 툴팁: 아이콘(2x 크기)·이름(강화 수에 따라 색)·분류·요구 레벨/능력치(부족하면 빨강)·능력치 줄·업그레이드 가능 횟수·설명.
import type { ComponentChildren } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import type { ItemStats } from "../../../features/inventory/projection";
import { StoreBase } from "../../state/Store";
import { useStore } from "../useStore";
import type { IconSource } from "./IconSource";

export interface TooltipState { content: ComponentChildren; x: number; y: number }

export class TooltipService extends StoreBase<TooltipState | undefined> {
  constructor(private readonly toLogical: (clientX: number, clientY: number) => { x: number; y: number } | undefined) { super(undefined); }
  show(content: ComponentChildren, clientX: number, clientY: number): void {
    const at = this.toLogical(clientX, clientY);
    if (at) this.publish({ content, ...at });
  }
  move(clientX: number, clientY: number): void {
    const at = this.toLogical(clientX, clientY);
    if (this.state && at) this.publish({ ...this.state, ...at });
  }
  hide(): void { if (this.state) this.publish(undefined); }

  /** 요소에 붙일 마우스 핸들러. content는 함수로 넘겨 띄울 때 만든다. */
  handlers(content: () => ComponentChildren) {
    return {
      onPointerEnter: (event: PointerEvent) => this.show(content(), event.clientX, event.clientY),
      onPointerMove: (event: PointerEvent) => this.move(event.clientX, event.clientY),
      onPointerLeave: () => this.hide(),
      onPointerDown: () => this.hide()
    };
  }
}

const OFFSET = 14;

export function TooltipLayer({ service, bounds }: { service: TooltipService; bounds: { width: number; height: number } }) {
  const tip = useStore(service);
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    if (ref.current) setSize({ width: ref.current.offsetWidth, height: ref.current.offsetHeight });
  }, [tip?.content]);
  if (!tip) return null;
  const left = tip.x + OFFSET + size.width > bounds.width ? tip.x - OFFSET - size.width : tip.x + OFFSET;
  const top = tip.y + OFFSET + size.height > bounds.height ? tip.y - OFFSET - size.height : tip.y + OFFSET;
  return (
    <div class="ui-layer tooltips">
      <div ref={ref} class="tooltip" role="tooltip" style={{ left: `${Math.max(0, left)}px`, top: `${Math.max(0, top)}px` }}>{tip.content}</div>
    </div>
  );
}

// ---- 아이템 툴팁 ----

export interface ItemTooltipData {
  itemId: number;
  name: string;
  category: number;
  quantity?: number;
  /** 강화 횟수(scrollLevel) */
  enhancement?: number;
  upgradeSlots?: number;
  stats?: Partial<ItemStats>;
  requirements?: { level?: number; strength?: number; dexterity?: number; intelligence?: number; luck?: number };
  description?: string;
}
export interface CharacterBasics { level: number; strength: number; dexterity: number; intelligence: number; luck: number }

const CATEGORY = ["", "장비", "소비", "설치", "기타", "캐시"];
const STAT_LABEL: [keyof ItemStats, string][] = [
  ["strength", "STR"], ["dexterity", "DEX"], ["intelligence", "INT"], ["luck", "LUK"], ["maxHp", "최대 HP"], ["maxMp", "최대 MP"],
  ["weaponAttack", "공격력"], ["magicAttack", "마력"], ["physicalDefense", "물리 방어력"], ["magicDefense", "마법 방어력"],
  ["accuracy", "명중률"], ["avoidability", "회피율"], ["hands", "손재주"], ["speed", "이동 속도"], ["jump", "점프력"]
];

export function ItemTooltip({ item, icons, character }: { item: ItemTooltipData; icons?: IconSource; character?: CharacterBasics }) {
  const icon = icons?.style(icons.itemSet(item.itemId), 64);
  const enhancement = Math.min(3, item.enhancement ?? 0);
  const requirement = (label: string, need: number | undefined, have: number | undefined) =>
    need ? <div class={have !== undefined && have < need ? "bad" : "dim"}>{label} {need}</div> : null;
  const req = item.requirements;
  return (
    <div data-testid="item-tooltip">
      <div class={`tooltip-title enhanced-${enhancement}`}>{item.name}{item.enhancement ? ` (+${item.enhancement})` : ""}</div>
      <div class="tooltip-head">
        <div class="tooltip-icon" style={icon ?? undefined} />
        <div>
          <div class="dim">{CATEGORY[item.category] ?? "아이템"}{item.quantity && item.quantity > 1 ? ` · ${item.quantity.toLocaleString("ko-KR")}개` : ""}</div>
          {requirement("요구 레벨", req?.level && req.level > 1 ? req.level : undefined, character?.level)}
          {requirement("요구 STR", req?.strength, character?.strength)}
          {requirement("요구 DEX", req?.dexterity, character?.dexterity)}
          {requirement("요구 INT", req?.intelligence, character?.intelligence)}
          {requirement("요구 LUK", req?.luck, character?.luck)}
        </div>
      </div>
      {item.stats && STAT_LABEL.some(([key]) => item.stats?.[key]) && <hr />}
      {STAT_LABEL.filter(([key]) => item.stats?.[key]).map(([key, label]) => <div key={key}>{label} {item.stats![key]! > 0 ? "+" : ""}{item.stats![key]}</div>)}
      {item.upgradeSlots !== undefined && item.category === 1 && <div class="dim">업그레이드 가능 횟수 {item.upgradeSlots}</div>}
      {item.description && <><hr /><div>{item.description}</div></>}
    </div>
  );
}
