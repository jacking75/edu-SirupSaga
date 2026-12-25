// 펫의 표현이다(계획 CL10 7번). 입력은 `CashPetFull.Pets`(PetActorView)이며 CashPetStore(CL22)가 넘긴다.
// - 서버 위치는 actor와 같은 Interpolator(key `pet:<instanceId>`)로 보간한다.
// - 주인 actor가 보이면 주인 뒤(바라보는 반대쪽 28px)를 따라간다: 최대 260px/s로 다가가고, 160px 넘게 벌어지면
//   (포탈·순간 이동) 바로 옮긴다. 주인이 안 보이면 보간한 서버 위치에 선다.
// - 움직이면 move(톡톡 뛰기), 서 있으면 stand(숨쉬기)다. 그림은 visual index `pet:<itemId>`의 정식 전신을 0.7배로 그린다.
//   이름표는 발 아래 흰 글자다.
// - 펫 장비(주인 장비 slot −18 메소 자석·−19 아이템 주머니, 아이템 181xxxx)는 펫 전신 위 덧그림 frame
//   `pet/<펫 아이템 ID>/equip/<장비 아이템 ID>`(전신과 같은 기준점)을 같은 변환으로 겹쳐 그린다.
import type { AtlasFrame } from "../Atlas";
import { NAME_TAG_STYLE } from "../text/BitmapText";
import { drawNameTag, phaseOf, pushSprite, type ActorDrawContext } from "./viewCommon";

/** PetActorView에서 표현에 쓰는 값 */
export interface PetInput {
  /** 펫 인스턴스 ID(PetActorView.instanceId) */
  petId: string;
  itemId: number;
  name: string;
  ownerSlot: number;
  ownerGeneration: number;
  x: number;
  y: number;
}

export const PET_FOLLOW_OFFSET = 28;
const MAX_SPEED = 260;
const SNAP_DISTANCE = 160;
const PET_SCALE = 0.7;

export class PetView {
  readonly kind = "pet";
  name: string;
  x = 0;
  y = 0;
  facing: -1 | 1 = -1;
  private placed = false;
  private moving = false;
  private readonly phase: number;
  private lastNow = 0;

  constructor(readonly key: string, readonly input: PetInput, private readonly frame: () => AtlasFrame | undefined) {
    this.name = input.name;
    this.phase = phaseOf(key);
  }

  /**
   * 이번 프레임 위치를 정한다. owner가 있으면 주인 뒤를 따라가고, 없으면 server(보간한 서버 위치)에 선다.
   */
  step(nowMs: number, owner: { x: number; y: number; facing: -1 | 1 } | undefined, server: { x: number; y: number } | undefined): void {
    const dt = this.lastNow === 0 ? 0 : Math.min(0.1, (nowMs - this.lastNow) / 1000);
    this.lastNow = nowMs;
    const target = owner ? { x: owner.x - owner.facing * PET_FOLLOW_OFFSET, y: owner.y } : server;
    if (!target) return;
    if (!this.placed || Math.abs(target.x - this.x) > SNAP_DISTANCE || Math.abs(target.y - this.y) > SNAP_DISTANCE) {
      this.x = target.x;
      this.y = target.y;
      this.placed = true;
      this.moving = false;
      if (owner) this.facing = owner.facing;
      return;
    }
    const dx = target.x - this.x;
    const vx = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, dx * 6));
    this.x += vx * dt;
    this.y += (target.y - this.y) * Math.min(1, dt * 12);
    this.moving = Math.abs(vx) > 15;
    if (this.moving) this.facing = vx > 0 ? 1 : -1;
    else if (owner) this.facing = owner.facing;
  }

  /** equips: 펫 장비 덧그림 frame(전신과 같은 기준점). 전신 바로 위에 겹친다 */
  draw(ctx: ActorDrawContext, z: number, equips: readonly AtlasFrame[] = []): void {
    if (!this.placed) return;
    const frame = this.frame();
    if (!frame) return;
    const t = ctx.nowMs / 1000 + this.phase * 3;
    let dy = 0;
    let sx = PET_SCALE;
    let sy = PET_SCALE;
    if (this.moving) {
      dy = -4 * Math.abs(Math.sin(Math.PI * t / 0.25));
    } else {
      const s = Math.sin(2 * Math.PI * t / 1.5);
      sx *= 1 + 0.02 * s;
      sy *= 1 - 0.03 * s;
    }
    pushSprite(ctx, frame, this.x, this.y + dy, z, { flipX: this.facing === 1, scaleX: sx, scaleY: sy });
    for (const equip of equips) pushSprite(ctx, equip, this.x, this.y + dy, z + 1, { flipX: this.facing === 1, scaleX: sx, scaleY: sy });
    drawNameTag(ctx, this.name, NAME_TAG_STYLE, this.x, this.y);
  }
}
