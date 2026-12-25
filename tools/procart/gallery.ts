// 개발 장면 `/procart/?gallery[&category=<분류>][&marks]`: 렌더 결과(.runtime/procart)를 분류별로
// 게임풍 배경(three.js, premultiplied texture, 1.5배 LinearFilter)·흰 배경·검은 배경에 나란히 보여 준다.
// 게임풍 칸은 CL04 AssetLoader와 같은 texture(createImageBitmap premultiply)를 premultiplied over 혼합으로 그려
// 가장자리 검은 테두리(premultiplied alpha 오류)와 반복 재료의 이음매를 눈으로 확인한다. 반복 재료는 3번 이어 그린다.
import {
  Color, CustomBlending, LinearFilter, OneFactor, OneMinusSrcAlphaFactor, Mesh, MeshBasicMaterial, OrthographicCamera, PlaneGeometry, SRGBColorSpace, Scene, ShaderMaterial,
  Texture, WebGLRenderer
} from "three";

interface Item {
  category: string;
  job: string;
  name: string;
  size: [number, number];
  origin: [number, number];
  image1x: string;
  image2x: string;
  tile: "x" | "y" | "xy" | null;
}

const CATEGORIES = ["mob", "humanoid", "equip", "terrain", "background", "object", "icon", "effect"];
const LABELS: Record<string, string> = {
  mob: "몹", humanoid: "캐릭터·NPC", equip: "장비·무기", terrain: "지형 재료", background: "배경 층",
  object: "오브젝트", icon: "아이콘", effect: "이펙트"
};
const GAME_SCALE = 1.5;
const PANEL_WIDTH = 1240;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, style: Partial<CSSStyleDeclaration> = {}, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  Object.assign(node.style, style);
  if (text !== undefined) node.textContent = text;
  return node;
}

const url = (path: string) => `/procart/out/${path}`;

/** 흰·검은 배경 칸: 2x PNG를 실제 픽셀 크기로 놓는다(브라우저 straight alpha 합성) */
function imagePanel(items: Item[], background: string, marks: boolean): HTMLElement {
  const panel = el("div", { display: "flex", flexWrap: "wrap", gap: "10px", alignItems: "flex-end", padding: "10px", background, width: `${PANEL_WIDTH}px`, boxSizing: "border-box" });
  for (const item of items) {
    const box = el("div", { position: "relative", lineHeight: "0" });
    const img = el("img", { display: "block" });
    // 넓은 배경 층은 칸 폭에 맞춰 1x 크기로 보인다
    const scale = item.size[0] * 2 > PANEL_WIDTH - 20 ? 1 : 2;
    img.src = url(item.image2x);
    img.width = item.size[0] * scale;
    img.height = item.size[1] * scale;
    img.title = item.name;
    box.append(img);
    if (marks) {
      box.append(el("div", { position: "absolute", left: `${item.origin[0] * scale - 2}px`, top: `${item.origin[1] * scale - 2}px`, width: "4px", height: "4px", background: "#ff2d55" }));
    }
    panel.append(box);
  }
  return panel;
}

interface Placement { item: Item; x: number; y: number; w: number; h: number; repeat: [number, number]; scale: number }

function layout(items: Item[]): { placements: Placement[]; height: number } {
  const placements: Placement[] = [];
  let x = 12, y = 12, row = 0;
  for (const item of items) {
    const repeat: [number, number] = item.tile === "x" ? [3, 1] : item.tile === "y" ? [1, 3] : item.tile === "xy" ? [2, 2] : [1, 1];
    if (item.size[0] > 400) repeat[0] = Math.min(repeat[0], 2);
    const scale = Math.min(GAME_SCALE, (PANEL_WIDTH - 24) / (item.size[0] * repeat[0]));
    const w = item.size[0] * repeat[0] * scale;
    const h = item.size[1] * repeat[1] * scale;
    if (x + w > PANEL_WIDTH - 12) { x = 12; y += row + 12; row = 0; }
    placements.push({ item, x, y, w, h, repeat, scale });
    x += w + 12;
    row = Math.max(row, h);
  }
  return { placements, height: Math.ceil(y + row + 12) };
}

async function loadTexture(path: string): Promise<Texture> {
  const blob = await (await fetch(url(path))).blob();
  const bitmap = await createImageBitmap(blob, { premultiplyAlpha: "premultiply", colorSpaceConversion: "none" });
  const texture = new Texture(bitmap);
  texture.flipY = false;
  texture.premultiplyAlpha = true;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/** 게임풍 칸: 하늘 그라데이션 + 풀 바닥 위에 2x texture를 1.5배로 그린다 */
async function gamePanel(items: Item[]): Promise<HTMLElement> {
  const { placements, height } = layout(items);
  const canvas = el("canvas", { display: "block" });
  canvas.width = PANEL_WIDTH;
  canvas.height = height;
  const renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, preserveDrawingBuffer: true });
  renderer.outputColorSpace = SRGBColorSpace;
  const camera = new OrthographicCamera(0, PANEL_WIDTH, 0, -height, -10, 10);
  const scene = new Scene();
  const sky = new Mesh(new PlaneGeometry(PANEL_WIDTH, height), new ShaderMaterial({
    uniforms: { top: { value: new Color(0xa9dcf7) }, bottom: { value: new Color(0xe9f6d8) } },
    vertexShader: "varying float vY; void main(){ vY = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: "uniform vec3 top; uniform vec3 bottom; varying float vY;\nvoid main(){\n  gl_FragColor = vec4(mix(bottom, top, vY), 1.0);\n  #include <colorspace_fragment>\n}"
  }));
  sky.position.set(PANEL_WIDTH / 2, -height / 2, -5);
  scene.add(sky);
  for (const p of placements) {
    const texture = await loadTexture(p.item.image2x);
    // texture가 이미 premultiplied이므로 셰이더에서 alpha를 다시 곱하지 않고(premultipliedAlpha: false)
    // 혼합만 premultiplied over(ONE, ONE_MINUS_SRC_ALPHA)로 한다. premultipliedAlpha: true 재질은
    // gl_FragColor.rgb *= a를 한 번 더 해 반투명 가장자리가 어두워진다(CL31.md 참고).
    const material = new MeshBasicMaterial({
      map: texture, transparent: true, premultipliedAlpha: false, depthWrite: false, blending: CustomBlending,
      blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: OneFactor, blendDstAlpha: OneMinusSrcAlphaFactor
    });
    const w = p.item.size[0] * p.scale;
    const h = p.item.size[1] * p.scale;
    for (let ty = 0; ty < p.repeat[1]; ty += 1) {
      for (let tx = 0; tx < p.repeat[0]; tx += 1) {
        const quad = new Mesh(new PlaneGeometry(w, h), material);
        // ImageBitmap은 flipY가 없으므로 v를 뒤집는다
        const uv = quad.geometry.getAttribute("uv");
        for (let i = 0; i < uv.count; i += 1) uv.setY(i, 1 - uv.getY(i));
        quad.position.set(p.x + w * tx + w / 2, -(p.y + h * ty + h / 2), 0);
        scene.add(quad);
      }
    }
  }
  renderer.render(scene, camera);
  return canvas;
}

export async function showGallery(root: HTMLElement): Promise<void> {
  const query = new URLSearchParams(location.search);
  const marks = query.has("marks");
  const only = query.get("category");
  const response = await fetch(url("gallery.json"));
  if (!response.ok) {
    root.append(el("p", { padding: "16px" }, "렌더 결과가 없다. node tools/procart/render.mjs를 먼저 실행한다."));
    return;
  }
  const items = (await response.json()) as Item[];
  root.append(el("h1", { font: "bold 18px system-ui", margin: "12px" }, "procart 임시 그림 갤러리 (status: temporary — 정식 그림 아님)"));
  const nav = el("p", { margin: "0 12px 12px" });
  for (const category of CATEGORIES) {
    const a = el("a", { marginRight: "12px" }, `${LABELS[category]}(${items.filter(i => i.category === category).length})`);
    a.href = `?gallery&category=${category}${marks ? "&marks" : ""}`;
    nav.append(a);
  }
  root.append(nav);
  for (const category of CATEGORIES) {
    if (only && only !== category) continue;
    const list = items.filter(i => i.category === category);
    if (list.length === 0) continue;
    const section = el("section", { margin: "0 12px 24px" });
    section.append(el("h2", { font: "bold 15px system-ui", margin: "8px 0" }, `${LABELS[category]} — ${list.length}개`));
    section.append(el("div", { font: "12px system-ui", margin: "4px 0" }, `게임풍 배경(×${GAME_SCALE}, premultiplied texture, 반복 재료는 이어 그림)`));
    section.append(await gamePanel(list));
    section.append(el("div", { font: "12px system-ui", margin: "8px 0 4px" }, "흰 배경(2x 원본 크기)"));
    section.append(imagePanel(list, "#ffffff", marks));
    section.append(el("div", { font: "12px system-ui", margin: "8px 0 4px" }, "검은 배경(2x 원본 크기)"));
    section.append(imagePanel(list, "#000000", marks));
    root.append(section);
  }
  // 스크린샷이 그림을 빠뜨리지 않게 모든 이미지 디코드를 기다린다.
  await Promise.all([...root.querySelectorAll("img")].map(img => img.decode().catch(() => undefined)));
  document.title = "procart gallery ready";
}
