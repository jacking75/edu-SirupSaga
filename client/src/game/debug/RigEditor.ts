// `/play/?rig`: cutout 리그 클립 편집기(CL09, 개발 빌드 전용).
// - 왼쪽: 확대한 아바타 미리보기와 뼈 원점 표시(선택 뼈는 빨강).
// - 오른쪽: 뼈 계층, 클립 선택·길이·loop, 선택 뼈의 회전·이동·크기 키프레임 타임라인, 키 편집, 이벤트, 내보내기.
// - 내보내기는 `<클립>.clip.json` 내려받기다. 편집기는 저장소 파일을 직접 쓰지 않는다(assets-src/anims/humanoid에 넣고 자산 빌드).
// query: clip=<이름> t=<ms>(고정 시각) look=poe|procart bone=<뼈> zoom=<배율>
import { AssetLoader } from "../assets/AssetLoader";
import { loadAssetMeta, resolveAssetUrl } from "../assets/AssetManifest";
import { VisualIndex } from "../assets/VisualIndex";
import { FrameCache } from "../render/Atlas";
import { LayerGroup, mapZ, sortKey, ZKind } from "../render/Layers";
import { bindClip, evaluatePose, MATRIX_STRIDE, parseRig, type BoundClip, type ClipDef, type Interpolation, type Rig } from "../render/Rig";
import { AvatarPartResolver, resolveEquips, slotFrameNames, type AvatarLook } from "../render/avatar/AvatarParts";
import { AVATAR_RIG_NAME, avatarRigFromJson } from "../render/avatar/AvatarRig";
import type { TextStyle } from "../render/text/BitmapText";
import type { DevSceneModule } from "./devScenes";

type Channel = "rotate" | "translate" | "scale";
const CHANNELS: Channel[] = ["rotate", "translate", "scale"];
const MARK: TextStyle = { size: 10, weight: "bold", color: "#1e63d6" };
const MARK_SELECTED: TextStyle = { size: 12, weight: "bold", color: "#e53935" };

const CSS = `
.rig-editor { position: absolute; top: 8px; right: 8px; width: 400px; max-height: calc(100% - 16px); overflow: auto; z-index: 20;
  background: rgba(255,255,255,.95); border: 1px solid #889; border-radius: 6px; padding: 8px; font: 12px 'Malgun Gothic', sans-serif; color: #223; }
.rig-editor h3 { margin: 8px 0 4px; font-size: 13px; } .rig-editor label { margin-right: 6px; }
.rig-editor input[type=number] { width: 58px; } .rig-editor select, .rig-editor button { font: inherit; }
.rig-editor .bones div { cursor: pointer; padding: 1px 4px; border-radius: 3px; } .rig-editor .bones div.sel { background: #e53935; color: #fff; }
.rig-editor .bones div.keyed::after { content: " ◆"; color: #1e63d6; } .rig-editor .bones div.sel.keyed::after { color: #fff; }
.rig-editor .track { position: relative; height: 18px; background: #eef; margin: 2px 0 2px 64px; border-radius: 3px; }
.rig-editor .track span.name { position: absolute; left: -64px; width: 60px; } .rig-editor .track i { position: absolute; top: 3px; width: 10px; height: 10px;
  margin-left: -5px; background: #1e63d6; transform: rotate(45deg); cursor: pointer; } .rig-editor .track i.at { background: #e53935; }
.rig-editor .track b { position: absolute; top: 0; bottom: 0; width: 2px; background: #e53935; }
.rig-editor textarea { width: 100%; height: 120px; font: 11px monospace; } .rig-editor .err { color: #c00; white-space: pre-wrap; }
`;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

async function loadJson(baseUrl: string, path: string): Promise<unknown> {
  const response = await fetch(resolveAssetUrl(baseUrl, path));
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
}

/** 뼈 깊이(계층 표시용) */
function depthOf(rig: Rig, index: number): number {
  let depth = 0;
  for (let b = rig.bones[index].parent; b >= 0; b = rig.bones[b].parent) depth += 1;
  return depth;
}

const editor: DevSceneModule = {
  title: "rig editor",
  async setup({ renderer, overlay, params, viewport }) {
    overlay.element.style.display = params.get("overlay") === "1" ? "" : "none";
    const meta = await loadAssetMeta();
    const index = new VisualIndex(meta.index);
    const entry = meta.index.rigs?.[AVATAR_RIG_NAME];
    if (!entry) throw new Error("visual index에 humanoid-v1 리그가 없다");
    const rigJson = await loadJson(meta.baseUrl, entry.rig) as { bones: { name: string; scaleX?: number; scaleY?: number }[] };
    const clipDefs = new Map<string, ClipDef>();
    await Promise.all(Object.entries(entry.clips).map(async ([name, path]) => { clipDefs.set(name, await loadJson(meta.baseUrl, path) as ClipDef); }));
    const zoom = Number(params.get("zoom") ?? 5);
    const zoomed = { ...rigJson, bones: rigJson.bones.map(b => b.name === "root" ? { ...b, scaleX: (b.scaleX ?? 1) * zoom, scaleY: (b.scaleY ?? 1) * zoom } : b) };
    const assets = avatarRigFromJson(zoomed, {});
    const rig = assets.rig;
    const realRig = parseRig(rigJson, "humanoid-v1");

    const look: AvatarLook = params.get("look") === "procart"
      ? { gender: "male", skin: "1", face: "1", hair: "1", equips: [1040002, 1060002, 1072001, 1302000] }
      : { gender: "male", skin: "poe1", face: "poe1", hair: "poe1", equips: ["equip/coat/poe1", "equip/pants/poe1", "equip/shoes/poe1", "weapon/oneHandedSword/poe1"] };
    const loader = new AssetLoader({ meta, scale: viewport.fit.atlasScale });
    const parts = new AvatarPartResolver(index, new FrameCache(loader));
    const equips = resolveEquips(look.equips, meta.index.items);
    const names = slotFrameNames(look, equips, { eyes: "open", mouth: "default" }, assets.rules);
    await loader.acquire("rig-editor", parts.atlasesFor(names.values()));
    const attachments = parts.attachments(names);

    // ---- 편집 상태 ----
    let clipName = params.get("clip") && clipDefs.has(params.get("clip")!) ? params.get("clip")! : "stand1";
    let selectedBone = params.get("bone") && rig.boneIndex.has(params.get("bone")!) ? params.get("bone")! : "armFront";
    let time = params.has("t") ? Number(params.get("t")) : 0;
    let playing = !params.has("t");
    let bound: BoundClip | null = null;
    let error = "";
    let version = 0;
    const clip = () => clipDefs.get(clipName)!;
    const rebind = () => {
      try { bound = bindClip(rig, clip(), clipName); error = ""; } catch (e) { error = e instanceof Error ? e.message : String(e); }
      version += 1;
    };
    rebind();

    // ---- DOM ----
    document.head.append(el("style", { textContent: CSS }));
    const panel = el("div", { className: "rig-editor" });
    viewport.element.append(panel);
    const render = () => {
      const def = clip();
      const tracks = def.bones[selectedBone] ?? {};
      panel.replaceChildren(
        el("h3", {}, "클립"),
        (() => {
          const select = el("select");
          for (const name of [...clipDefs.keys()].sort()) select.append(el("option", { value: name, textContent: name, selected: name === clipName }));
          select.onchange = () => { clipName = select.value; time = 0; rebind(); render(); };
          return select;
        })(),
        el("label", {}, " 길이 ", numberInput(def.duration, v => { def.duration = Math.max(1, v); time = Math.min(time, def.duration); })),
        el("label", {}, checkbox(def.loop, v => { def.loop = v; }), "loop"),
        el("label", {}, " 보간 ", (() => {
          const s = el("select");
          for (const i of ["linear", "easeInOut", "step"]) s.append(el("option", { value: i, textContent: i, selected: (def.interp ?? "linear") === i }));
          s.onchange = () => { def.interp = s.value as Interpolation; rebind(); render(); };
          return s;
        })()),
        el("div", {},
          el("button", { textContent: playing ? "⏸ 정지" : "▶ 재생", onclick: () => { playing = !playing; render(); } }),
          " 시각 ", (() => {
            const r = el("input", { type: "range", min: "0", max: String(def.duration), step: "10", value: String(Math.round(time)) });
            r.oninput = () => { time = Number(r.value); playing = false; };
            r.onchange = () => render();
            return r;
          })(), ` ${Math.round(time)}ms`),
        el("h3", {}, "뼈 계층"),
        el("div", { className: "bones" }, ...rig.bones.map(bone => {
          const row = el("div", {
            className: `${bone.name === selectedBone ? "sel" : ""} ${def.bones[bone.name] ? "keyed" : ""}`, textContent: bone.name,
            onclick: () => { selectedBone = bone.name; render(); }
          });
          row.style.paddingLeft = `${4 + depthOf(rig, bone.index) * 14}px`;
          return row;
        })),
        el("h3", {}, `키프레임: ${selectedBone}`),
        ...CHANNELS.map(channel => {
          const track = el("div", { className: "track" }, el("span", { className: "name", textContent: channel }));
          for (const key of tracks[channel] ?? []) {
            const mark = el("i", { title: `${key.t}ms ${JSON.stringify(key.v)}`, className: Math.abs(key.t - time) < 1 ? "at" : "" });
            mark.style.left = `${(key.t / def.duration) * 100}%`;
            mark.onclick = () => { time = key.t; playing = false; render(); };
            track.append(mark);
          }
          const head = el("b");
          head.style.left = `${(time / def.duration) * 100}%`;
          track.append(head);
          return track;
        }),
        keyEditor(def, tracks),
        el("h3", {}, "이벤트"),
        el("div", {}, ...(def.events ?? []).map((ev, i) => el("span", {}, `${ev.name}@${ev.t} `, el("button", { textContent: "×", onclick: () => { def.events!.splice(i, 1); rebind(); render(); } }))),
          el("button", { textContent: "현재 시각에 hit 추가", onclick: () => { def.events = [...(def.events ?? []), { t: Math.round(time), name: "hit" }].sort((a, b) => a.t - b.t); rebind(); render(); } })),
        el("h3", {}, "내보내기"),
        el("button", { textContent: `${clipName}.clip.json 내려받기`, onclick: () => download(clipName, def) }),
        el("textarea", { value: `${JSON.stringify({ ...def, name: clipName }, null, 2)}\n`, readOnly: true }),
        el("div", { className: "err", textContent: error })
      );
    };

    function numberInput(value: number, set: (v: number) => void, step = "1"): HTMLInputElement {
      const input = el("input", { type: "number", value: String(value), step });
      input.onchange = () => { set(Number(input.value)); rebind(); render(); };
      return input;
    }
    function checkbox(value: boolean, set: (v: boolean) => void): HTMLInputElement {
      const input = el("input", { type: "checkbox", checked: value });
      input.onchange = () => { set(input.checked); rebind(); render(); };
      return input;
    }
    /** 현재 시각의 값(키가 있으면 그 키, 없으면 보간값)을 입력란에 채우고 채널별로 키를 넣거나 지운다. */
    function keyEditor(def: ClipDef, tracks: ClipDef["bones"][string]): HTMLElement {
      const sample = currentLocal();
      const fields = { rotate: [sample.rotate], translate: sample.translate, scale: sample.scale } as Record<Channel, number[]>;
      const inputs: Record<Channel, HTMLInputElement[]> = { rotate: [], translate: [], scale: [] };
      const row = (channel: Channel, labels: string[]) => el("div", {}, el("label", {}, channel),
        ...labels.map((label, i) => {
          const input = el("input", { type: "number", value: String(+fields[channel][i].toFixed(3)), step: channel === "scale" ? "0.05" : "1" });
          inputs[channel].push(input);
          return el("label", {}, `${label} `, input);
        }),
        el("button", { textContent: "키 설정", onclick: () => setKey(def, channel, inputs[channel].map(i => Number(i.value))) }),
        el("button", { textContent: "키 삭제", disabled: !(tracks[channel] ?? []).some(k => Math.abs(k.t - time) < 1), onclick: () => deleteKey(def, channel) }));
      return el("div", {}, row("rotate", ["도"]), row("translate", ["x", "y"]), row("scale", ["x", "y"]));
    }
    function setKey(def: ClipDef, channel: Channel, values: number[]): void {
      const t = Math.round(time);
      const bone = (def.bones[selectedBone] ??= {});
      const keys = (bone[channel] ??= []) as { t: number; v: number | [number, number] }[];
      const v = channel === "rotate" ? values[0] : [values[0], values[1]] as [number, number];
      const existing = keys.find(k => k.t === t);
      if (existing) existing.v = v; else { keys.push({ t, v }); keys.sort((a, b) => a.t - b.t); }
      rebind(); render();
    }
    function deleteKey(def: ClipDef, channel: Channel): void {
      const bone = def.bones[selectedBone];
      if (!bone?.[channel]) return;
      (bone as Record<Channel, { t: number }[]>)[channel] = bone[channel]!.filter(k => Math.abs(k.t - time) >= 1) as never;
      if (bone[channel]!.length === 0) delete bone[channel];
      if (Object.keys(bone).length === 0) delete def.bones[selectedBone];
      rebind(); render();
    }
    /** 선택 뼈의 현재 시각 클립 값(setup에 더해지는 값). 키가 없는 채널은 기본값 */
    function currentLocal(): { rotate: number; translate: number[]; scale: number[] } {
      const out = { rotate: 0, translate: [0, 0], scale: [1, 1] };
      const b = bound;
      const i = rig.boneIndex.get(selectedBone)!;
      const track = b?.tracks[i];
      if (!b || !track) return out;
      // evaluatePose 대신 setup 없는 1뼈 리그로 값을 얻기보다, 키 목록을 직접 보간한다(편집 표시용).
      const at = (keys: { t: number; v: number | number[] }[] | undefined): number[] | null => {
        if (!keys || keys.length === 0) return null;
        const tt = b.loop ? ((time % b.duration) + b.duration) % b.duration : Math.min(b.duration, Math.max(0, time));
        if (tt <= keys[0].t) return [keys[0].v].flat();
        const last = keys[keys.length - 1];
        if (tt >= last.t) return [last.v].flat();
        const k = keys.findIndex((key, j) => tt >= key.t && tt < keys[j + 1].t);
        const a = [keys[k].v].flat(), c = [keys[k + 1].v].flat(), u = (tt - keys[k].t) / (keys[k + 1].t - keys[k].t);
        return a.map((v, j) => v + (c[j] - v) * u);
      };
      const def = clip().bones[selectedBone] ?? {};
      out.rotate = at(def.rotate)?.[0] ?? 0;
      out.translate = at(def.translate) ?? [0, 0];
      out.scale = at(def.scale) ?? [1, 1];
      return out;
    }
    function download(name: string, def: ClipDef): void {
      const blob = new Blob([`${JSON.stringify({ ...def, name }, null, 2)}\n`], { type: "application/json" });
      const a = el("a", { href: URL.createObjectURL(blob), download: `${name}.clip.json` });
      document.body.append(a);
      a.click();
      a.remove();
    }
    render();

    const W = viewport.fit.width, H = viewport.fit.height;
    const origin = { x: (W - 410) / 2, y: H - 110 };
    renderer.camera.lookAt(W / 2, H / 2);
    let last = performance.now();
    let lastPanelTime = -1;
    const pose = new Float64Array(rig.bones.length * MATRIX_STRIDE);
    Object.assign(window, { __sirupRigEditor: { clips: () => [...clipDefs.keys()], error: () => error, realRig } });

    return {
      frame() {
        const now = performance.now();
        if (playing && bound) time = (time + (now - last)) % bound.duration;
        last = now;
        if (playing && Math.abs(time - lastPanelTime) > 120) { lastPanelTime = time; render(); }
        renderer.rigs.draw(renderer.sprites, { rig, clip: bound, timeMs: time, attachments, attachmentsKey: `editor-${version}`, x: origin.x, y: origin.y, z: mapZ(3, ZKind.ME, 0) });
        evaluatePose(rig, bound, time, false, pose);
        for (const bone of rig.bones) {
          const o = bone.index * MATRIX_STRIDE;
          const frame = renderer.text.get(bone.name === selectedBone ? `● ${bone.name}` : "●", bone.name === selectedBone ? MARK_SELECTED : MARK);
          if (frame) renderer.sprites.push({ frame, x: origin.x + pose[o + 4], y: origin.y + pose[o + 5] - 6, z: sortKey(LayerGroup.WORLD_UI, 2) });
        }
      }
    };
  }
};

export default editor;
