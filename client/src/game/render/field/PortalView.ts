// 포탈 표시(CL08, 4.4절). content portal `kind`별 규칙:
//   normal              빛 기둥 frame 애니메이션을 항상 그린다.
//   spawn, hidden       그리지 않는다(시작 위치·숨은 포탈).
//   script, event, event-box 등 그 밖의 kind   setActive(id, true)일 때만 그린다(서버 상태·이벤트 상태가 정한다).
// frame 목록·지연·혼합은 map visual `portal` 절(지역 기본값)에서 온다. 위상은 포탈 x로 정해 여러 포탈이 같이 깜박이지 않는다.
// 판정(진입 범위)은 서버·portal 좌표가 정하며 그림 크기를 쓰지 않는다.
import type { AtlasFrame } from "../Atlas";
import type { Camera } from "../Camera";
import { mapZ, ZKind } from "../Layers";
import type { SpriteBatch, SpriteInstance } from "../SpriteBatch";
import type { PortalStyle } from "./mapVisualData";

export interface PortalLike { id: string; x: number; y: number; kind: string }

export const ALWAYS_VISIBLE_KINDS = new Set(["normal"]);
export const NEVER_VISIBLE_KINDS = new Set(["spawn", "hidden"]);

/** 포탈이 지금 그려지는지. 조건부 kind는 active 집합에 있을 때만 그린다. */
export function portalVisible(portal: PortalLike, active: ReadonlySet<string>): boolean {
  if (NEVER_VISIBLE_KINDS.has(portal.kind)) return false;
  if (ALWAYS_VISIBLE_KINDS.has(portal.kind)) return true;
  return active.has(portal.id);
}

/** 포탈 빛 기둥은 오브젝트 뒤·지형 앞(오브젝트 세부 z 앞쪽 칸)이다. actor보다 뒤에 그린다. */
const PORTAL_Z = mapZ(0, ZKind.OBJECT, 50_000);

export class PortalView {
  private readonly active = new Set<string>();
  private readonly sprite: SpriteInstance = { frame: undefined as unknown as AtlasFrame, x: 0, y: 0, z: PORTAL_Z };

  constructor(private readonly portals: readonly PortalLike[], private readonly style: PortalStyle | undefined, private readonly frames: readonly AtlasFrame[]) {}

  /** 스크립트·이벤트 포탈의 활성 상태를 정한다(서버 상태·이벤트 상태가 바뀔 때 부른다). */
  setActive(portalId: string, active: boolean): void {
    if (active) this.active.add(portalId);
    else this.active.delete(portalId);
  }

  /** 조건부 포탈 활성 집합을 한 번에 바꾼다. */
  setActiveSet(ids: Iterable<string>): void {
    this.active.clear();
    for (const id of ids) this.active.add(id);
  }

  /** 지금 그리는 포탈(미니맵 점에도 쓴다) */
  visiblePortals(): PortalLike[] {
    return this.portals.filter(portal => portalVisible(portal, this.active));
  }

  draw(batch: SpriteBatch, camera: Camera, nowMs: number): number {
    if (this.frames.length === 0 || !this.style) return 0;
    const delay = Math.max(16, this.style.delay);
    const s = this.sprite;
    s.blend = this.style.blend;
    let drawn = 0;
    for (const portal of this.portals) {
      if (!portalVisible(portal, this.active)) continue;
      if (portal.x < camera.viewLeft - 64 || portal.x > camera.viewLeft + camera.viewWidth + 64) continue;
      const phase = Math.abs(Math.round(portal.x / 37));
      s.frame = this.frames[(Math.floor(nowMs / delay) + phase) % this.frames.length];
      s.x = portal.x;
      s.y = portal.y;
      batch.push(s);
      drawn += 1;
    }
    return drawn;
  }
}
