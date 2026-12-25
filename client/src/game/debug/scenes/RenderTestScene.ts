// `/play/?scene=render-test`: CL04 대체 atlas sprite 10,000개, 시험 리그 캐릭터 100명, 이름표 200개를 움직이며
// draw call 수와 frame time을 개발 overlay에 표시한다(CL06 검증).
//
// query 옵션
//   sprites=10000  rigs=100  tags=200  seed=1
//   static=1        움직임을 멈추고 t=0 자세로 그린다(가장자리 스크린샷용)
//   zmode=grouped   sprite 세부 z를 종류별로 같게 둔다(기본). unique면 sprite마다 다른 z(최악의 atlas 교차)
//   textstress=0    프레임마다 이만큼 새 문자열을 글자 atlas에 요청한다(그리지 않음). LRU 재배치 경로 확인용
// 휘두르기 클립의 hit 이벤트마다 피해 숫자 대체 글자가 떠오른다(글자 atlas 부분 업로드 경로 확인).
import { AssetLoader } from "../../assets/AssetLoader";
import { loadAssetMeta } from "../../assets/AssetManifest";
import { VisualIndex } from "../../assets/VisualIndex";
import { FrameCache, type AtlasFrame } from "../../render/Atlas";
import { LayerGroup, mapZ, sortKey, ZKind, type ZKindValue } from "../../render/Layers";
import { bindClip, clipEventsBetween, parseRig, type BoundClip, type RigAttachments } from "../../render/Rig";
import type { SpriteInstance } from "../../render/SpriteBatch";
import { DAMAGE_TEXT_STYLE, NAME_TAG_STYLE, NPC_NAME_TAG_STYLE } from "../../render/text/BitmapText";
import type { DevSceneModule } from "../devScenes";
import { TEST_RIG, TEST_SWING_CLIP, TEST_WALK_CLIP, testAttachments } from "../testRig";

const WORLD = { left: 0, right: 2200, top: 0, bottom: 1300 };
const ATLASES = ["fallback-actor", "fallback-icon"] as const;
const SPRITE_KINDS: readonly ZKindValue[] = [ZKind.OBJECT, ZKind.MOB, ZKind.DROP, ZKind.EFFECT];

interface MovingSprite {
  frame: AtlasFrame;
  x: number; y: number; vx: number; vy: number;
  z: number; flipX: boolean; spin: number; additive: boolean; alpha: number;
  tag?: string;
}

interface Character {
  x: number; y: number; vx: number; phase: number; z: number;
  clip: BoundClip; attachments: RigAttachments; attachmentsKey: string; tint: number; name: string;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function intParam(params: URLSearchParams, name: string, fallback: number, max: number): number {
  const value = Number(params.get(name));
  return params.has(name) && Number.isInteger(value) && value >= 0 ? Math.min(value, max) : fallback;
}

const scene: DevSceneModule = {
  title: "render-test",
  async setup({ renderer, overlay, params, viewport }) {
    const spriteCount = intParam(params, "sprites", 10_000, 200_000);
    const rigCount = intParam(params, "rigs", 100, 5_000);
    const tagCount = intParam(params, "tags", 200, 5_000);
    const random = mulberry32(intParam(params, "seed", 1, 2 ** 31));
    const frozen = params.get("static") === "1";
    const zmode = params.get("zmode") === "unique" ? "unique" : "grouped";
    const textStress = intParam(params, "textstress", 0, 2_000);

    const meta = await loadAssetMeta();
    const index = new VisualIndex(meta.index);
    const loader = new AssetLoader({ meta, scale: viewport.fit.atlasScale });
    await loader.acquire("render-test", ATLASES);
    overlay.attach({ loader, index });
    const frames = new FrameCache(loader);
    const pool = ATLASES.map(atlas => frames.frameNames(atlas).map(name => frames.get(atlas, name)!));
    // overlay 누락 수 확인용: index에 없는 ID 하나를 조회한다(대체 set으로 그린다).
    const missing = index.actor("mob:does-not-exist");
    const missingFrame = loader.resolveSet(missing.set)!;

    // sprite 10,000개: 맵 layer 0~7 × 종류 4 × atlas 2, 이펙트 절반은 additive
    const sprites: MovingSprite[] = [];
    for (let i = 0; i < spriteCount; i += 1) {
      const atlas = pool[random() < 0.5 ? 0 : 1];
      const kind = SPRITE_KINDS[Math.floor(random() * SPRITE_KINDS.length)];
      const layer = Math.floor(random() * 8);
      const speed = 20 + random() * 60;
      const angle = random() * Math.PI * 2;
      sprites.push({
        frame: i === 0 ? missingFrame : atlas[Math.floor(random() * atlas.length)],
        x: WORLD.left + random() * (WORLD.right - WORLD.left), y: WORLD.top + 60 + random() * (WORLD.bottom - WORLD.top - 60),
        vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
        z: mapZ(layer, kind, zmode === "unique" ? i % 99_000 : 0),
        flipX: random() < 0.5, spin: random() < 0.1 ? (random() - 0.5) * 4 : 0,
        additive: kind === ZKind.EFFECT && random() < 0.5, alpha: kind === ZKind.EFFECT ? 0.85 : 1
      });
    }

    // 리그 캐릭터 100명: 같은 icon atlas 부위, 걷기/휘두르기 클립, 위상 4종(캐시 재사용 확인)
    const rig = parseRig(TEST_RIG, "debug-mannequin");
    const walk = bindClip(rig, TEST_WALK_CLIP, "walk");
    const swing = bindClip(rig, TEST_SWING_CLIP, "swing");
    const icon = (name: string) => frames.get("fallback-icon", name)!;
    const attachmentSets = [
      testAttachments({ body: icon("fallback/icon/equip/G"), head: icon("fallback/icon/use/P"), limb: icon("fallback/placeholder/item"), weapon: icon("fallback/icon/etc/N") }),
      testAttachments({ body: icon("fallback/icon/cash/N"), head: icon("fallback/icon/setup/N"), limb: icon("fallback/placeholder/skill"), weapon: icon("fallback/icon/use/구") })
    ];
    const characters: Character[] = [];
    for (let i = 0; i < rigCount; i += 1) {
      const set = i % 2;
      characters.push({
        x: 100 + random() * (WORLD.right - 200), y: 200 + Math.floor(random() * 5) * 240,
        vx: (random() < 0.5 ? -1 : 1) * (40 + random() * 40), phase: (i % 4) * 90,
        z: mapZ(3, ZKind.OTHER_PLAYER, i * rig.zSpan),
        clip: i % 5 === 0 ? swing : walk, attachments: attachmentSets[set], attachmentsKey: `set${set}`,
        tint: [0xffffff, 0xffe0c0, 0xd0e8ff][i % 3], name: `테스트용사${String(i + 1).padStart(3, "0")}`
      });
    }
    // 이름표: 캐릭터 아래 + 나머지는 NPC 이름표(노란 글자)를 sprite 위에
    const npcTagged = sprites.slice(1, 1 + Math.max(0, tagCount - characters.length));
    npcTagged.forEach((sprite, i) => { sprite.tag = `상점 NPC ${i + 1}`; });
    const characterTags = Math.min(tagCount, characters.length);

    renderer.camera.setBounds(WORLD);
    const target = { x: WORLD.right / 2, y: WORLD.bottom / 2 };
    renderer.camera.snap(target.x, target.y);
    let elapsed = 0;
    let hits = 0;
    let stressSerial = 0;
    /** 떠오르는 피해 숫자(4.4절 시간값: 약 0.6초) */
    const damages: { text: string; x: number; y: number; born: number }[] = [];
    if (frozen) {
      characters.filter(c => c.clip === swing).slice(0, 12).forEach((c, i) => damages.push({ text: String(1234 * (i + 1)), x: c.x, y: c.y - 70, born: 0 }));
    }
    const s: SpriteInstance = { frame: missingFrame, x: 0, y: 0, z: 0 };
    overlay.attach({
      extra: () => ({
        scene: `sprites ${spriteCount} · rigs ${rigCount} · tags ${characterTags + npcTagged.length} · zmode ${zmode}${frozen ? " · static" : ""}`,
        text: (() => { const t = renderer.text.stats(); return `strings ${t.strings} uploads ${t.uploads} repacks ${t.repacks} dropped ${t.dropped}`; })(),
        "hit events": hits
      })
    });

    return {
      frame(info) {
        const dt = frozen ? 0 : info.dtMs / 1000;
        const previous = elapsed;
        elapsed += frozen ? 0 : info.dtMs;
        // 카메라 목표가 맵을 천천히 돈다.
        target.x = WORLD.right / 2 + Math.cos(elapsed / 5000) * 700;
        target.y = WORLD.bottom / 2 + Math.sin(elapsed / 3700) * 400;
        if (frozen) renderer.camera.snap(target.x, target.y);
        else renderer.camera.follow(target.x, target.y, info.dtMs);

        const batch = renderer.sprites;
        for (const sprite of sprites) {
          sprite.x += sprite.vx * dt;
          sprite.y += sprite.vy * dt;
          if (sprite.x < WORLD.left || sprite.x > WORLD.right) sprite.vx = -sprite.vx;
          if (sprite.y < WORLD.top + 40 || sprite.y > WORLD.bottom) sprite.vy = -sprite.vy;
          s.frame = sprite.frame;
          s.x = sprite.x;
          s.y = sprite.y;
          s.z = sprite.z;
          s.flipX = sprite.flipX;
          s.rotation = sprite.spin * elapsed / 1000;
          s.alpha = sprite.alpha;
          s.blend = sprite.additive ? "additive" : "normal";
          batch.push(s);
        }
        s.rotation = 0;
        s.blend = "normal";
        s.alpha = 1;
        s.flipX = false;

        for (const [i, c] of characters.entries()) {
          c.x += c.vx * dt;
          if (c.x < 60 || c.x > WORLD.right - 60) c.vx = -c.vx;
          const t = elapsed + c.phase;
          if (c.clip === swing && clipEventsBetween(swing, previous + c.phase, t).length > 0) {
            hits += 1;
            damages.push({ text: String(1 + Math.floor(random() * 99_999)), x: c.x, y: c.y - 70, born: elapsed });
          }
          renderer.rigs.draw(batch, {
            rig, clip: c.clip, timeMs: t, attachments: c.attachments, attachmentsKey: c.attachmentsKey,
            x: c.x, y: c.y, z: c.z, flipX: c.vx > 0, tint: c.tint
          });
          if (i < characterTags) {
            const tag = renderer.text.get(c.name, NAME_TAG_STYLE);
            if (tag) {
              s.frame = tag;
              s.x = c.x;
              s.y = c.y + 4;
              s.z = sortKey(LayerGroup.WORLD_UI, 0);
              s.tint = undefined;
              batch.push(s);
            }
          }
        }
        for (let i = damages.length - 1; i >= 0; i -= 1) {
          const damage = damages[i];
          const age = elapsed - damage.born;
          if (!frozen && age > 600) { damages.splice(i, 1); continue; }
          const tag = renderer.text.get(damage.text, DAMAGE_TEXT_STYLE);
          if (!tag) continue;
          s.frame = tag;
          s.x = damage.x;
          s.y = damage.y - age * 0.05;
          s.z = sortKey(LayerGroup.WORLD_UI, 10);
          s.alpha = Math.min(1, 1.5 - age / 400);
          batch.push(s);
        }
        s.alpha = 1;
        for (let i = 0; i < textStress; i += 1) renderer.text.get(`부하 문자열 ${stressSerial++}`, NAME_TAG_STYLE);
        for (const sprite of npcTagged) {
          const tag = renderer.text.get(sprite.tag!, NPC_NAME_TAG_STYLE);
          if (!tag) continue;
          s.frame = tag;
          s.x = sprite.x;
          s.y = sprite.y + 4;
          s.z = sortKey(LayerGroup.WORLD_UI, 0);
          batch.push(s);
        }
      }
    };
  }
};

export default scene;
