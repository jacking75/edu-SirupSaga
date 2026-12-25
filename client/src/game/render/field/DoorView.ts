// 미스틱 도어 표시(CL21 6번). DoorFull의 문을 포탈처럼 빛 기둥 frame 애니메이션으로 그리고 위에 "미스틱 도어"와 목적지 이름표를 단다.
// 그림은 정식 문 frame(fx/door/*)이다. 없으면 포탈 frame(fx/portal/*)에 푸른 색을 곱해 대신한다(tint). 쓸 수 없는 문(파티 전용)은 흐리게 그린다.
// 판정(↑ 사용 범위 |dx| ≤ 48, |dy| ≤ 96)은 DoorStore·서버가 정하며 그림 크기를 쓰지 않는다.
import type { AtlasFrame } from "../Atlas";
import { LayerGroup, mapZ, sortKey, ZKind } from "../Layers";
import type { Renderer } from "../Renderer";
import type { SpriteInstance } from "../SpriteBatch";
import type { TextStyle } from "../text/BitmapText";

export interface DoorLike { instanceId: string; x: number; y: number; canUse: boolean; label: string }

const DOOR_Z = mapZ(0, ZKind.OBJECT, 50_100);
const FRAME_MS = 100;
const DOOR_TINT = 0x9ec8ff;
const LABEL_STYLE: TextStyle = { size: 11, weight: "bold", color: "#dcecff", background: { color: "rgba(20, 40, 90, 0.7)", radius: 4, padX: 5, padY: 2 } };

export class DoorView {
  private readonly sprite: SpriteInstance = { frame: undefined as unknown as AtlasFrame, x: 0, y: 0, z: DOOR_Z };

  /** tint: 포탈 frame으로 대신할 때만 곱하는 색 */
  constructor(private readonly frames: readonly AtlasFrame[], private readonly tint: number | undefined = DOOR_TINT) {}

  draw(renderer: Renderer, doors: readonly DoorLike[], nowMs: number): void {
    if (this.frames.length === 0) return;
    const s = this.sprite;
    for (const door of doors) {
      s.frame = this.frames[Math.floor(nowMs / FRAME_MS) % this.frames.length];
      s.x = door.x; s.y = door.y; s.z = DOOR_Z;
      s.tint = this.tint; s.alpha = door.canUse ? 1 : 0.4; s.blend = "additive";
      renderer.sprites.push(s);
      const label = renderer.text.get(door.label, LABEL_STYLE);
      if (label) renderer.sprites.push({ frame: label, x: door.x, y: door.y - 110, z: sortKey(LayerGroup.WORLD_UI, 1) });
    }
  }
}
