// 배 항해 표현(CL21 5번). 항해(갑판·선실) 맵에 있으면 배경 층을 가로로 흘려 배가 움직이는 것처럼 보이게 하고,
// 정식 배 그림(`boat/ship`, 옆모습·뱃머리 왼쪽, 발 기준점 아래 가운데)을 갑판 발판 아래에 둔다. 노선·맵은 이벤트 rule pack의 boat.routes에서 찾는다.
// 판정(발판)은 맵 content이며 배 그림 크기를 쓰지 않는다.
import type { AtlasFrame } from "../Atlas";
import type { EventRules } from "../../state/event/eventRules";

/** 항해 중 배경 흐름 속도(px/s, 왼쪽으로 흐른다 = 배가 오른쪽으로 간다). 자체 결정값이다. */
export const SAILING_DRIFT = -70;

/** 이 맵에서 쓸 배경 흐름 속도. 항해 맵이 아니면 0 */
export function boatDrift(rules: EventRules, mapId: number | undefined): number {
  return mapId !== undefined && rules.routeSailingAt(mapId) ? SAILING_DRIFT : 0;
}

/** 배 그림에서 갑판 선(난간 아래)의 위치: 그림 위에서부터 높이 비율. 승인 그림 실측값이다. */
const SHIP_DECK = 0.62;
/** 갑판 발판보다 배를 양쪽으로 더 길게 그리는 여백(px) */
const SHIP_MARGIN = 60;

export interface ShipPlacement { x: number; y: number; scale: number }

/** 가장 긴 수평 발판(갑판)을 덮도록 배 그림 배율·위치를 정한다. 배는 오른쪽으로 가므로 그릴 때 좌우를 뒤집는다. */
export function shipPlacement(footholds: readonly { x1: number; y1: number; x2: number; y2: number }[], frame: AtlasFrame): ShipPlacement | undefined {
  const deck = [...footholds].filter(f => Math.abs(f.y2 - f.y1) < 4).sort((a, b) => Math.abs(b.x2 - b.x1) - Math.abs(a.x2 - a.x1))[0];
  if (!deck) return undefined;
  const scale = (Math.abs(deck.x2 - deck.x1) + SHIP_MARGIN * 2) / frame.width;
  const deckY = Math.min(deck.y1, deck.y2);
  return { x: (deck.x1 + deck.x2) / 2, y: deckY + frame.height * (1 - SHIP_DECK) * scale, scale };
}
