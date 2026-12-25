// 사망 묘비(4.4절, CL12 6번): 내 HP가 0이 되면 묘비가 위에서 떨어져 착지하고, 부활(HP > 0)하면 사라진다.
// 그림은 정식 묘비 frame `fx/tombstone`(Codex, 발 기준점 아래 가운데)을 쓴다. atlas가 아직 없으면 실행 중 canvas로 그린 대체 그림(40×52)을 쓴다.
// 부활 확인 창은 UI(ui/combat/DeathPrompt)가 띄운다.
import { CanvasTexture, LinearFilter, SRGBColorSpace } from "three";
import { frameFromRect, type AtlasFrame } from "../Atlas";
import { pushSprite, type ActorDrawContext } from "../actors/viewCommon";
import { mapZ, ZKind } from "../Layers";

export const TOMBSTONE_FALL_MS = 450;
const FALL_HEIGHT = 260;
const WIDTH = 40;
const HEIGHT = 52;

let frame: AtlasFrame | undefined;

/** 둥근 윗면 비석 + 십자 무늬 + 이끼. 2배 크기로 그려 1x로 쓴다. */
function tombstoneFrame(): AtlasFrame {
  if (frame) return frame;
  const s = 2;
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH * s;
  canvas.height = HEIGHT * s;
  const g = canvas.getContext("2d")!;
  g.scale(s, s);
  const body = new Path2D();
  body.moveTo(5, 50); body.lineTo(5, 18); body.arc(20, 18, 15, Math.PI, 0); body.lineTo(35, 50); body.closePath();
  const fill = g.createLinearGradient(0, 3, 0, 50);
  fill.addColorStop(0, "#b8c0c8"); fill.addColorStop(1, "#7a8590");
  g.fillStyle = fill; g.fill(body);
  g.lineWidth = 2.2; g.strokeStyle = "#3a4048"; g.stroke(body);
  g.fillStyle = "#5c6670";
  g.fillRect(18, 13, 4, 20); g.fillRect(12, 19, 16, 4);
  g.fillStyle = "#5f9a46";
  g.beginPath(); g.ellipse(9, 49, 7, 3, 0, 0, Math.PI * 2); g.ellipse(31, 49, 6, 2.6, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = "rgba(255,255,255,0.35)";
  g.beginPath(); g.ellipse(14, 12, 4, 6, -0.5, 0, Math.PI * 2); g.fill();
  const texture = new CanvasTexture(canvas);
  texture.premultiplyAlpha = true;
  texture.flipY = false;
  texture.generateMipmaps = false;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.colorSpace = SRGBColorSpace;
  frame = frameFromRect(texture, WIDTH * s, HEIGHT * s, { x: 0, y: 0, w: WIDTH * s, h: HEIGHT * s }, s, [WIDTH / 2, HEIGHT]);
  return frame;
}

export class Tombstone {
  private droppedAt: number | undefined;

  /** art: 정식 묘비 frame 조회(없으면 canvas 대체 그림) */
  constructor(private readonly art: () => AtlasFrame | undefined = () => undefined) {}

  get visible(): boolean { return this.droppedAt !== undefined; }
  /** 착지했는지(부활 확인 창을 띄울 시점 계산용) */
  landedAt(): number | undefined { return this.droppedAt === undefined ? undefined : this.droppedAt + TOMBSTONE_FALL_MS; }

  /** 내 생사. 죽는 순간 떨어지기 시작하고 살아나면 사라진다. */
  setDead(dead: boolean, nowMs: number): void {
    if (dead && this.droppedAt === undefined) this.droppedAt = nowMs;
    else if (!dead) this.droppedAt = undefined;
  }

  draw(ctx: ActorDrawContext, x: number, y: number): void {
    if (this.droppedAt === undefined) return;
    const age = ctx.nowMs - this.droppedAt;
    let offset = 0;
    let squash = 1;
    if (age < TOMBSTONE_FALL_MS) {
      const u = age / TOMBSTONE_FALL_MS;
      offset = -FALL_HEIGHT * (1 - u * u);
    } else if (age < TOMBSTONE_FALL_MS + 160) {
      // 착지 때 살짝 눌렸다 돌아온다
      squash = 1 - 0.12 * Math.sin(((age - TOMBSTONE_FALL_MS) / 160) * Math.PI);
    }
    pushSprite(ctx, this.art() ?? tombstoneFrame(), x, y + offset, mapZ(7, ZKind.ME, 90_000), { scaleX: 2 - squash, scaleY: squash });
  }

  clear(): void { this.droppedAt = undefined; }
}
