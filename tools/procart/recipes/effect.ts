// 이펙트 레시피(계획 6.7): 베기 궤적(호 모양 리본)·피격 불꽃·레벨업 빛기둥·포탈 빛기둥·입자 질감·화살.
// CL26: 직업 계열·효과 종류별 스킬 이펙트(effect.skill)와 안개 바닥(effect.mist).
//
// - frame 애니메이션은 `<set>/<n>` frame들이고 meta.frames에 순서·지연(ms)을 적는다.
// - 반투명 빛은 premultiplied alpha로 그려 PNG에는 straight alpha로 남는다. 엔진은 additive 또는 보통 혼합으로 그린다.
// - 베기·피격은 왼쪽(앞)을 향한다. 오른쪽은 엔진이 좌우 반전한다.
import { Color, Mesh, ShaderMaterial, type Object3D } from "three";
import { centerShot } from "../core/frame.ts";
import type { Rng } from "../core/rng.ts";
import { cone, cylinder, extrude, quad, ribbon, sphere, torus, type Pt } from "../core/shapes.ts";
import { glowMaterial, group, place, toonMesh } from "../core/toon.ts";
import type { Job, Recipe, Shot } from "../core/types.ts";

const materials = new Map<string, ShaderMaterial>();

/** 가운데가 진하고 가장자리로 사라지는 원형 빛(premultiplied 출력) */
function radialMaterial(hex: string, alpha: number, falloff = 2): ShaderMaterial {
  const key = `${hex}|${alpha}|${falloff}`;
  const cached = materials.get(key);
  if (cached) return cached;
  const c = new Color();
  c.setHex(Number.parseInt(hex.slice(1), 16), "srgb-linear");
  const material = new ShaderMaterial({
    uniforms: { color: { value: c }, alpha: { value: alpha }, falloff: { value: falloff } },
    vertexShader: "varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }",
    fragmentShader: [
      "uniform vec3 color; uniform float alpha; uniform float falloff; varying vec2 vUv;",
      "void main() {",
      "  float d = length( vUv - 0.5 ) * 2.0;",
      "  float a = alpha * pow( clamp( 1.0 - d, 0.0, 1.0 ), falloff );",
      "  gl_FragColor = vec4( color * a, a );",
      "}"
    ].join("\n"),
    transparent: true, premultipliedAlpha: true, depthWrite: false, depthTest: false
  });
  materials.set(key, material);
  return material;
}

/** 세로로 위가 사라지는 빛기둥(premultiplied) */
function beamMaterial(hex: string, alpha: number): ShaderMaterial {
  const key = `beam|${hex}|${alpha}`;
  const cached = materials.get(key);
  if (cached) return cached;
  const c = new Color();
  c.setHex(Number.parseInt(hex.slice(1), 16), "srgb-linear");
  const material = new ShaderMaterial({
    uniforms: { color: { value: c }, alpha: { value: alpha } },
    vertexShader: "varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }",
    fragmentShader: [
      "uniform vec3 color; uniform float alpha; varying vec2 vUv;",
      "void main() {",
      "  float side = 1.0 - abs( vUv.x - 0.5 ) * 2.0;",
      "  float a = alpha * pow( side, 1.6 ) * pow( 1.0 - vUv.y, 0.8 ) * smoothstep( 0.0, 0.08, vUv.y );",
      "  gl_FragColor = vec4( color * a, a );",
      "}"
    ].join("\n"),
    transparent: true, premultipliedAlpha: true, depthWrite: false, depthTest: false
  });
  materials.set(key, material);
  return material;
}

function glowDisc(hex: string, alpha: number, r: number, x = 0, y = 0, falloff = 2): Mesh {
  const m = new Mesh(quad(-r, -r, r, r), radialMaterial(hex, alpha, falloff));
  m.position.set(x, y, 0);
  return m;
}

/** 네 갈래 별(입자·반짝임) */
function star(hex: string, alpha: number, r: number, thin = 0.22): Mesh {
  const pts: Pt[] = [];
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 2;
    const rr = i % 2 === 0 ? r : r * thin;
    pts.push([Math.cos(a) * rr, Math.sin(a) * rr]);
  }
  return new Mesh(extrude(pts, 0.1, 0), glowMaterial(hex, alpha));
}

// ---------- 베기 ----------

function slashFrames(job: Job): Shot[] {
  const frames = 5;
  const shots: Shot[] = [];
  const R = 30;
  for (let f = 0; f < frames; f += 1) {
    // 오른쪽 위(뒤)에서 왼쪽 아래(앞)로 휘두르는 호. 진행할수록 길어지고 마지막 두 장은 사라진다.
    const start = Math.PI * 0.35;
    const sweep = Math.PI * (0.35 + 0.25 * Math.min(f, 2));
    const fade = f < 3 ? 1 : f === 3 ? 0.55 : 0.2;
    const tail = f >= 3 ? Math.PI * 0.25 * (f - 2) : 0;
    const pts: Pt[] = [];
    const n = 28;
    for (let i = 0; i <= n; i += 1) {
      const a = start + tail + (sweep - tail) * (i / n);
      pts.push([Math.cos(a) * R * 1.15, Math.sin(a) * R * 0.8 - 2]);
    }
    const widths = pts.map((_, i) => 0.5 + 9 * Math.sin(Math.PI * Math.pow(i / n, 0.7)) * (i / n > 0.9 ? 0.6 : 1));
    const objects: Object3D[] = [
      new Mesh(ribbon(pts, widths.map(w => w * 1.5), 0.1), glowMaterial("#BFE6FF", 0.45 * fade)),
      new Mesh(ribbon(pts, widths, 0.1), glowMaterial("#FFFFFF", 0.92 * fade))
    ];
    objects.forEach(o => { o.scale.x = -1; });
    shots.push(centerShot(`${job.name}/${f}`, [96, 72], [group(...objects)]));
  }
  shots[0].meta = { part: "fx", frames: shots.map((_, i) => ({ frame: `${job.name}/${i}`, delay: 50 })), hitFrame: 2, loop: false, blend: "add", anchor: "swing center" };
  return shots;
}

// ---------- 피격 ----------

function hitFrames(job: Job, rng: Rng): Shot[] {
  const shots: Shot[] = [];
  const spikes = Array.from({ length: 8 }, (_, i) => ({ a: (i / 8) * Math.PI * 2 + rng.range(-0.2, 0.2), l: rng.range(0.7, 1) }));
  for (let f = 0; f < 4; f += 1) {
    const t = (f + 1) / 4;
    const fade = 1 - f * 0.25;
    const objects: Object3D[] = [glowDisc("#FFE7A8", 0.75 * fade, 10 + t * 10)];
    for (const s of spikes) {
      const len = 6 + t * 14 * s.l;
      const m = new Mesh(extrude([[-1.6, 0], [1.6, 0], [0, len]], 0.1, 0), glowMaterial(f < 2 ? "#FFFFFF" : "#FFE08A", 0.95 * fade));
      m.position.set(Math.cos(s.a) * t * 4, Math.sin(s.a) * t * 4, 1);
      m.rotation.z = s.a - Math.PI / 2;
      objects.push(m);
    }
    if (f > 0) objects.push(new Mesh(torus(6 + t * 12, 0.9 * fade + 0.3), glowMaterial("#FFF4D0", 0.6 * fade)));
    shots.push(centerShot(`${job.name}/${f}`, [48, 48], [group(...objects)]));
  }
  shots[0].meta = { part: "fx", frames: shots.map((_, i) => ({ frame: `${job.name}/${i}`, delay: 60 })), loop: false, blend: "add" };
  return shots;
}

// ---------- 레벨업 빛기둥 ----------

function levelUpFrames(job: Job, rng: Rng): Shot[] {
  const shots: Shot[] = [];
  const sparks = Array.from({ length: 10 }, () => ({ x: rng.range(-22, 22), y: rng.range(10, 120), s: rng.range(2.5, 5) }));
  for (let f = 0; f < 6; f += 1) {
    const grow = Math.min(1, (f + 1) / 3);
    const fade = f < 4 ? 1 : f === 4 ? 0.6 : 0.3;
    const h = 150 * grow;
    const objects: Object3D[] = [
      new Mesh(quad(-26, 0, 26, h), beamMaterial("#FFE9A0", 0.7 * fade)),
      new Mesh(quad(-11, 0, 11, h), beamMaterial("#FFFFFF", 0.9 * fade)),
      place(new Mesh(torus(24, 1.4), glowMaterial("#FFE08A", 0.8 * fade)), 0, 4 + f * 3, 0, { scale: [1, 0.28, 1] })
    ];
    for (const s of sparks) {
      const y = s.y + f * 10;
      if (y > h) continue;
      objects.push(place(star("#FFFFFF", 0.95 * fade, s.s), s.x, y, 1));
    }
    shots.push(centerShot(`${job.name}/${f}`, [96, 160], [group(...objects)], {}, [48, 160]));
  }
  shots[0].meta = { part: "fx", frames: shots.map((_, i) => ({ frame: `${job.name}/${i}`, delay: 90 })), loop: false, blend: "add", anchor: "feet" };
  return shots;
}

// ---------- 포탈 ----------

function portalFrames(job: Job, rng: Rng): Shot[] {
  const shots: Shot[] = [];
  const dots = Array.from({ length: 12 }, (_, i) => ({ a: (i / 12) * Math.PI * 2, y: rng.range(8, 90), r: rng.range(12, 20) }));
  const frames = 6;
  for (let f = 0; f < frames; f += 1) {
    const phase = (f / frames) * Math.PI * 2;
    const objects: Object3D[] = [
      new Mesh(quad(-24, 0, 24, 104), beamMaterial("#8FD8FF", 0.55)),
      new Mesh(quad(-10, 0, 10, 96), beamMaterial("#E6F8FF", 0.75)),
      place(new Mesh(torus(20, 1.6), glowMaterial("#7CCBFF", 0.85)), 0, 5, 0, { scale: [1, 0.3, 1] }),
      place(new Mesh(torus(14, 1.2), glowMaterial("#D9F3FF", 0.7)), 0, 5, 0, { scale: [1, 0.3, 1] })
    ];
    for (const d of dots) {
      const a = d.a + phase;
      const y = (d.y + f * (96 / frames)) % 96 + 6;
      objects.push(place(star("#FFFFFF", 0.5 + 0.45 * Math.max(0, Math.sin(a)), 2.4), Math.cos(a) * d.r, y, 1));
    }
    shots.push(centerShot(`${job.name}/${f}`, [64, 112], [group(...objects)], {}, [32, 112]));
  }
  shots[0].meta = { part: "fx", frames: shots.map((_, i) => ({ frame: `${job.name}/${i}`, delay: 100 })), loop: true, blend: "add", anchor: "feet" };
  return shots;
}

// ---------- 입자·화살 ----------

function particles(job: Job): Shot[] {
  return [
    centerShot(`${job.name}/soft`, [16, 16], [glowDisc("#FFFFFF", 1, 8, 0, 0, 1.6)], { part: "particle", blend: "add" }),
    centerShot(`${job.name}/star`, [16, 16], [group(glowDisc("#FFFFFF", 0.6, 7), star("#FFFFFF", 1, 7.5, 0.18))], { part: "particle", blend: "add" }),
    centerShot(`${job.name}/sparkle`, [16, 16], [group(star("#FFFFFF", 1, 7.5, 0.12), place(star("#FFFFFF", 0.8, 5, 0.12), 0, 0, 0.5, { rotZ: Math.PI / 4 }))], { part: "particle", blend: "add" }),
    centerShot(`${job.name}/leaf`, [16, 16], [place(toonMesh(sphere(1, 14), "leaf", { outline: 0.5 }), 0, 0, 0, { scale: [5.5, 3, 1], rotZ: 0.5 })], { part: "particle", blend: "normal" })
  ];
}

function arrow(job: Job): Shot[] {
  // 왼쪽을 향해 날아가는 화살. origin은 가운데다.
  const shaft = place(toonMesh(cylinder(0.65, 0.65, 22, 8), "wood", { outline: 0.6 }), 1, 0, 0, { rotZ: Math.PI / 2 });
  const head = place(toonMesh(cone(2.2, 5, 4), "metal", { outline: 0.6 }), -12, 0, 0, { rotZ: Math.PI / 2 });
  const fletch = group(
    place(toonMesh(extrude([[0, 0], [5, 2.8], [8, 2.8], [5, 0]], 0.5, 0.2), "clothRed", { outline: 0.5 }), 6, 0.3, 0),
    place(toonMesh(extrude([[0, 0], [5, -2.8], [8, -2.8], [5, 0]], 0.5, 0.2), "clothRed", { outline: 0.5 }), 6, -0.3, 0)
  );
  return [centerShot(`${job.name}`, [32, 10], [shaft, head, fletch], { part: "projectile", facing: "left" })];
}


// ---------- 스킬 이펙트(CL26) ----------
// 직업 계열 색(params.color: 밝은·기본·진한 3색 hex)과 효과 종류(params.kind)로 6장 frame을 만든다. 대상(맞은 자리) 가운데에 그린다.
// burst: 공격(근접·마법·디버프) 맞은 자리 폭발 · streak: 원거리 꼬리 · aura: 버프·회복 몸을 감싸는 고리 · swirl: 소환 · cloud: 안개

function skillFrames(job: Job, rng: Rng): Shot[] {
  const kind = String(job.params.kind ?? "burst");
  const [light, base, deep] = (job.params.color as [string, string, string] | undefined) ?? ["#FFFFFF", "#FFE08A", "#F2B43E"];
  const shots: Shot[] = [];
  const rays = Array.from({ length: 10 }, (_, i) => ({ a: (i / 10) * Math.PI * 2 + rng.range(-0.2, 0.2), l: rng.range(0.6, 1) }));
  const sparks = Array.from({ length: 10 }, () => ({ x: rng.range(-28, 28), y: rng.range(-28, 28), s: rng.range(2, 4) }));
  const frames = 6;
  for (let f = 0; f < frames; f += 1) {
    const t = (f + 1) / frames;
    const fade = f < 3 ? 1 : 1 - (f - 2) * 0.28;
    const objects: Object3D[] = [];
    switch (kind) {
      case "streak": {
        objects.push(place(glowDisc(base, 0.7 * fade, 10 + t * 8), -18 + t * 30, 0));
        for (let k = 0; k < 4; k += 1) objects.push(place(star(light, 0.9 * fade, 4 - k * 0.6), -18 + t * 30 + 6 + k * 8, (k % 2 ? 2 : -2), 1));
        objects.push(new Mesh(ribbon([[-30 + t * 20, 0], [-6 + t * 30, 0]], [0.5, 4], 0.1), glowMaterial(light, 0.8 * fade)));
        break;
      }
      case "aura": {
        objects.push(place(new Mesh(torus(26, 1.6), glowMaterial(base, 0.8 * fade)), 0, -30 + t * 40, 0, { scale: [1, 0.3, 1] }));
        objects.push(place(new Mesh(torus(18, 1.1), glowMaterial(light, 0.7 * fade)), 0, -30 + t * 52, 0, { scale: [1, 0.3, 1] }));
        objects.push(new Mesh(quad(-22, -36, 22, -36 + 70 * Math.min(1, t * 1.5)), beamMaterial(base, 0.35 * fade)));
        for (const s of sparks) objects.push(place(star(light, 0.9 * fade, s.s), s.x * 0.8, s.y + t * 20, 1));
        break;
      }
      case "swirl": {
        for (let k = 0; k < 8; k += 1) {
          const a = (k / 8) * Math.PI * 2 + t * Math.PI * 1.5;
          const r = 30 * (1 - t * 0.7);
          objects.push(place(star(k % 2 ? light : base, 0.9 * fade, 3.5), Math.cos(a) * r, Math.sin(a) * r * 0.6, 1));
        }
        objects.push(glowDisc(base, 0.6 * fade, 8 + t * 16));
        break;
      }
      case "cloud": {
        for (let k = 0; k < 6; k += 1) {
          const a = (k / 6) * Math.PI * 2;
          objects.push(place(glowDisc(k % 2 ? base : deep, 0.45 * fade, 14 + t * 6, 0, 0, 1.4), Math.cos(a) * 16 * t, Math.sin(a) * 8 * t));
        }
        break;
      }
      case "burst":
      default: {
        objects.push(glowDisc(base, 0.75 * fade, 12 + t * 18));
        for (const r of rays) {
          const len = 8 + t * 22 * r.l;
          const m = new Mesh(extrude([[-2, 0], [2, 0], [0, len]], 0.1, 0), glowMaterial(f < 2 ? light : base, 0.95 * fade));
          m.position.set(Math.cos(r.a) * t * 5, Math.sin(r.a) * t * 5, 1);
          m.rotation.z = r.a - Math.PI / 2;
          objects.push(m);
        }
        if (f > 0) objects.push(new Mesh(torus(8 + t * 22, 1.1 * fade + 0.3), glowMaterial(deep, 0.6 * fade)));
        break;
      }
    }
    shots.push(centerShot(`${job.name}/${f}`, [96, 96], [group(...objects)]));
  }
  shots[0].meta = { part: "fx", frames: shots.map((_, i) => ({ frame: `${job.name}/${i}`, delay: 70 })), loop: false, blend: "add", kind };
  return shots;
}

/** 안개(ability:mist) 바닥 그림: 넓고 납작한 반투명 구름. origin은 아래 가운데다. */
function mistGround(job: Job, rng: Rng): Shot[] {
  const [light, base] = (job.params.color as [string, string, string] | undefined) ?? ["#E6F2E0", "#B8D8A8", "#88B078"];
  const puffs: Object3D[] = [];
  for (let k = 0; k < 9; k += 1) puffs.push(place(glowDisc(k % 2 ? light : base, 0.5, rng.range(16, 24), 0, 0, 1.3), (k - 4) * 14, 14 + rng.range(-4, 4)));
  return [centerShot(job.name, [160, 48], [group(...puffs)], { part: "mist", blend: "normal" }, [80, 48])];
}

export const effectRecipes: Recipe[] = [
  { id: "effect.slash", version: 1, category: "effect", plan: job => slashFrames(job) },
  { id: "effect.hit", version: 1, category: "effect", plan: (job, { rng }) => hitFrames(job, rng) },
  { id: "effect.levelup", version: 1, category: "effect", plan: (job, { rng }) => levelUpFrames(job, rng) },
  { id: "effect.portal", version: 1, category: "effect", plan: (job, { rng }) => portalFrames(job, rng) },
  { id: "effect.particle", version: 1, category: "effect", plan: job => particles(job) },
  { id: "effect.arrow", version: 1, category: "effect", plan: job => arrow(job) },
  { id: "effect.skill", version: 1, category: "effect", plan: (job, { rng }) => skillFrames(job, rng) },
  { id: "effect.mist", version: 1, category: "effect", plan: (job, { rng }) => mistGround(job, rng) }
];
