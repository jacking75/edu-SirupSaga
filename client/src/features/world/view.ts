import type { ContentPreview, MapContent } from "../../content";
import { InspectorScene } from "../inspector/scene";
import type { ActorProjection, MapBaseline } from "./projection";
import type { WorldDrop } from "./combatProjection";
import type { ItemRulePack } from "../inventory/rules";
import type { AbilityEventPart, AbilityBuff } from "../ability/types";
import type { DoorView } from "../ability/door";
import type { EventReactor, FieldEventState } from "../event/types";
import type { PetActor,CashEffect } from "../cashpet/controller";

export class WorldView {
  private readonly scene: InspectorScene;
  private readonly viewport: HTMLDivElement;
  private readonly names: HTMLDivElement;
  private readonly hud: HTMLParagraphElement;
  private readonly minimap: SVGSVGElement;
  private current: MapBaseline | undefined;
  private actors: ActorProjection[] = [];
  private map: MapContent | undefined;
  private readonly transitions = new Map<string, { x: number; y: number; toX: number; toY: number; at: number }>();
  private displayActors: ActorProjection[] = [];
  private pose: { x: number; y: number; action: string; direction: number } | undefined;
  private rendered = "";
  private drops: WorldDrop[] = [];
  private selfEquipment: { slot: number; itemId: number }[] | undefined;
  private selfVitals: { hp: number; maxHp: number } | undefined;
  private selfAppearance: ActorProjection["appearance"];
  private attackRange: { direction: number; pixels: number; vertical: number; until: number } | undefined;
  private damages: { x: number; y: number; amount: number; kind: number; at: number }[] = [];
  private abilityEvents: { value: AbilityEventPart; until: number }[] = [];
  private doors:DoorView[]=[];
  private pets:PetActor[]=[];
  private cashEffects:CashEffect[]=[];
  private reactors: EventReactor[] = [];
  private reactorsStamp = "";
  private abilityBuffs: AbilityBuff[] = [];

  constructor(private readonly host: HTMLElement, private readonly content: () => ContentPreview | undefined) {
    host.className = "panel catalog world-panel";
    host.innerHTML = `<h2>모험 화면</h2><p class="world-hud muted">월드에 입장하지 않았다.</p><p class="muted">화면을 눌러 이동한다. 방향키 또는 WASD로 걷고 사다리를 탄다. Space로 점프하고 아래 방향과 Space로 발판 아래로 내려간다.</p><div class="toolbar"><button id="use-portal" disabled>가까운 포탈 이용</button><span class="world-motion muted">이동 준비 중이다.</span></div><details><summary>형상 검사</summary><div class="overlay-options"><label><input type="checkbox" data-world-overlay="collision"> 충돌 경계</label><label><input type="checkbox" data-world-overlay="hitboxes"> 피격 경계</label><label><input type="checkbox" data-world-overlay="anchors"> anchor·장착점</label></div></details><div class="world-layout"><div class="world-viewport" role="img" aria-label="캐릭터·발판·포탈"><div class="world-names"></div></div><div class="world-minimap"><h3>미니맵</h3><svg aria-label="캐릭터 미니맵"></svg><p class="muted">노란 표시가 내 캐릭터다.</p></div></div>`;
    this.viewport = host.querySelector<HTMLDivElement>(".world-viewport")!;
    this.names = host.querySelector<HTMLDivElement>(".world-names")!;
    this.hud = host.querySelector<HTMLParagraphElement>(".world-hud")!;
    this.minimap = host.querySelector<SVGSVGElement>("svg")!;
    this.scene = new InspectorScene(this.viewport);
    this.scene.overlay("collision", false);
    this.scene.overlay("hitboxes", false);
    this.scene.overlay("anchors", false);
    for (const checkbox of host.querySelectorAll<HTMLInputElement>("[data-world-overlay]"))
      checkbox.addEventListener("change", () => this.scene.overlay(checkbox.dataset.worldOverlay as "collision" | "hitboxes" | "anchors", checkbox.checked));
    new ResizeObserver(() => { this.labelSizes.clear(); this.labels(); }).observe(this.viewport);
    host.hidden = true;
  }

  show(baseline: MapBaseline | undefined, actors: ActorProjection[], loading: boolean): void {
    const previous = this.current;
    this.current = baseline;
    this.actors = actors;
    if (!baseline) {
      this.host.hidden = true;
      this.names.replaceChildren();
      this.minimap.replaceChildren();
      this.map = undefined;
      this.transitions.clear(); this.pose = undefined; this.rendered = "";
      this.drops = []; this.damages = []; this.attackRange = undefined;
      this.reactors = []; this.reactorsStamp = ""; this.scene.showReactors(undefined, []);
      this.abilityEvents = []; this.abilityBuffs = [];
      this.selfEquipment = undefined;
      this.selfVitals = undefined;
      this.selfAppearance = undefined;
      Object.assign(window, { sirupSagaAppearance: { self: undefined, actors: [] } });
      Object.assign(window, { sirupSagaWorld: { baseline: undefined, actors: [], loading: false } });
      return;
    }
    this.host.hidden = false;
    const sameWorld = previous && previous.worldId === baseline.worldId && previous.channelId === baseline.channelId &&
      previous.mapId === baseline.mapId && previous.instanceId === baseline.instanceId && previous.ownerEpoch === baseline.ownerEpoch &&
      previous.contentHash === baseline.contentHash;
    if (!sameWorld) this.selfAppearance = undefined;
    // 같은 월드의 복구에서 focusable viewport를 숨기면 네이티브 blur가 held 입력을 지운다.
    this.viewport.style.visibility = loading && !sameWorld ? "hidden" : "visible";
    for (const child of this.viewport.children) (child as HTMLElement).style.visibility = loading ? "hidden" : "";
    this.minimap.style.visibility = loading ? "hidden" : "visible";
    const content = this.content();
    if (!content || content.contentHash !== baseline.contentHash) throw new Error("월드 렌더링 콘텐츠 hash가 다르다.");
    const map = content.maps.find(value => value.mapId === baseline.mapId);
    if (!map) throw new Error("맵 콘텐츠가 없다.");
    this.map = map;
    if (!previous || previous.baselineId !== baseline.baselineId || previous.mapId !== baseline.mapId) {
      this.transitions.clear(); this.pose = undefined; this.rendered = "";
      this.drops = []; this.damages = []; this.attackRange = undefined;
      this.abilityEvents = [];
      this.scene.show(content, map, false);
    }
    const now = performance.now(), alive = new Set<string>();
    for (const actor of actors) {
      const key = `${actor.slot}:${actor.generation}`; alive.add(key);
      const previous = this.transitions.get(key);
      if (!previous) this.transitions.set(key, { x: actor.x, y: actor.y, toX: actor.x, toY: actor.y, at: now });
      else if (previous.toX !== actor.x || previous.toY !== actor.y) {
        const t = Math.min(1, (now - previous.at) / 100);
        this.transitions.set(key, { x: previous.x + (previous.toX - previous.x) * t, y: previous.y + (previous.toY - previous.y) * t, toX: actor.x, toY: actor.y, at: now });
      }
    }
    for (const key of this.transitions.keys()) if (!alive.has(key)) this.transitions.delete(key);
    const self = actors.find(actor => actor.slot === baseline.selfSlot && actor.generation === baseline.selfGeneration);
    this.hud.textContent = `월드 ${baseline.worldId} · 채널 ${baseline.channelId} · ${map.name} · ${loading ? "맵을 준비하는 중이다." : `${self?.name ?? "내 캐릭터"} · 현재 인원 ${actors.filter(actor => actor.kind === 1).length}명이다.`}`;
    this.renderMotion(this.pose);
    Object.assign(window, { sirupSagaWorld: { baseline: { ...baseline }, actors: actors.map(actor => ({ ...actor })), loading } });
  }

  viewportElement(): HTMLElement { return this.viewport; }
  events(state: FieldEventState | undefined): void {
    const reactors = state?.baselineId === this.current?.baselineId && state?.ownerEpoch === this.current?.ownerEpoch ? state?.reactors ?? [] : [];
    const stamp = JSON.stringify(reactors, (_, value) => typeof value === "bigint" ? String(value) : value); if (stamp === this.reactorsStamp) return;
    this.reactorsStamp = stamp; this.reactors = reactors; this.scene.showReactors(this.content(), reactors); this.labels();
  }
  appearance(value: ActorProjection["appearance"]): void {
    const previous = this.selfAppearance;
    if (previous && value && previous.revision === value.revision && previous.skin === value.skin && previous.face === value.face && previous.hair === value.hair && previous.gender === value.gender) return;
    this.selfAppearance = value; this.rendered = ""; this.renderMotion(this.pose);
  }
  equipment(items: { slot: number; itemId: number }[] | undefined, rules: ItemRulePack | undefined, vitals?: { hp: number; maxHp: number }): void {
    this.selfEquipment = items; this.selfVitals = vitals && { ...vitals }; this.scene.setItemRules(rules); this.rendered = ""; this.renderMotion(this.pose);
  }

  combat(drops: WorldDrop[], range?: { direction: number; pixels: number; vertical: number }): void {
    this.drops = drops;
    if (range) this.attackRange = { ...range, until: performance.now() + 800 };
    this.labels();
  }
  abilityEffect(value: AbilityEventPart): void { this.abilityEvents.push({ value, until: performance.now() + 900 }); this.abilityEvents = this.abilityEvents.slice(-32); this.rendered = ""; this.renderMotion(this.pose); }
  abilityState(buffs: AbilityBuff[]): void { this.abilityBuffs = buffs; this.labels(); }
  doorState(doors:DoorView[]):void{this.doors=doors;this.labels();}
  cashPetState(pets:PetActor[],effects:CashEffect[]):void{this.pets=pets;this.cashEffects=effects;this.scene.showPets(pets);this.labels();}

  damage(slot: number, generation: number, amount: number, kind: number): void {
    const actor = this.displayActors.find(actor => actor.slot === slot && actor.generation === generation);
    const visual = this.content()?.actors.find(value => value.contentId === actor?.contentId);
    if (actor) this.damages.push({ x: actor.x, y: actor.y + (visual?.visualBounds.y ?? -50) - 42, amount, kind, at: performance.now() });
    this.damages = this.damages.slice(-32); this.labels();
  }

  renderMotion(pose: { x: number; y: number; action: string; direction: number } | undefined): void {
    this.pose = pose;
    const states: Record<string, string> = { idle: "대기", walk: "걷기", jump: "점프", fall: "낙하", climb: "사다리·로프", swim: "수영", dead: "사망", hit: "피격", attack: "공격" };
    const self = this.actors.find(actor => actor.slot === this.current?.selfSlot && actor.generation === this.current.selfGeneration);
    const selfHp = this.selfVitals?.hp ?? self?.hp, selfMaxHp = this.selfVitals?.maxHp ?? self?.maxHp;
    const action = selfMaxHp && selfHp === 0 ? "dead" : self?.action === "hit" || self?.action === "attack" || self?.action === "gm-hide" ? self.action : pose?.action;
    this.host.querySelector<HTMLElement>(".world-motion")!.textContent = action ? `${states[action] ?? action} 상태다.` : "이동 준비 중이다.";
    const content = this.content(), baseline = this.current;
    if (!content || !baseline) return;
    const now = performance.now();
    const actors = this.actors.map(actor => {
      if (actor.slot === baseline.selfSlot && actor.generation === baseline.selfGeneration) {
        const equipment = this.selfEquipment ?? actor.equipment;
        const vitals = this.selfVitals ?? { hp: actor.hp, maxHp: actor.maxHp };
        const appearance = this.selfAppearance ?? actor.appearance;
        if (pose) return { ...actor, ...pose, equipment, appearance, ...vitals, action: vitals.maxHp && vitals.hp === 0 ? "dead" : actor.action==="gm-hide"?actor.action:pose.action };
        return { ...actor, equipment, appearance, ...vitals };
      }
      const value = this.transitions.get(`${actor.slot}:${actor.generation}`);
      const t = value ? Math.min(1, (now - value.at) / 100) : 1;
      if (!value) return actor;
      const dx = value.toX - value.x, dy = value.toY - value.y;
      const recent = now - value.at < 150 && (dx !== 0 || dy !== 0);
      const climbing = recent && dy !== 0 && dx === 0 && this.map?.ladders.some(ladder => Math.abs(ladder.x - actor.x) <= 12 && actor.y >= ladder.y1 && actor.y <= ladder.y2);
      const action = actor.maxHp && actor.hp === 0 ? "dead" : actor.action === "hit" || actor.action === "attack" || actor.action === "doom" ? actor.action : !recent ? actor.action ?? "idle" : this.map?.rules?.swim ? "swim" : climbing ? "climb" : dy < 0 ? "jump" : dy > 0 ? "fall" : "walk";
      return { ...actor, x: value.x + dx * t, y: value.y + dy * t, action, direction: Math.sign(dx) };
    });
    this.damages = this.damages.filter(damage => now - damage.at < 1000);
    this.abilityEvents = this.abilityEvents.filter(effect => effect.until > now);
    if (this.attackRange && this.attackRange.until <= now) this.attackRange = undefined;
    const animated = this.damages.length || this.attackRange || this.abilityEvents.length ? Math.floor(now / 32) : 0;
    const stamp = `${Boolean(pose)}:${animated}:` + JSON.stringify(actors.map(actor => [actor.slot, actor.generation, actor.name, actor.hp, actor.maxHp, actor.equipment, actor.appearance && { ...actor.appearance, revision: actor.appearance.revision.toString() }, Math.round(actor.x * 100), Math.round(actor.y * 100), "action" in actor ? actor.action : "", "direction" in actor ? actor.direction : 0]));
    if (stamp === this.rendered) return;
    this.rendered = stamp; this.displayActors = actors;
    Object.assign(window, { sirupSagaAppearance: { self: actors.find(actor => actor.slot === baseline.selfSlot && actor.generation === baseline.selfGeneration)?.appearance,
      actors: actors.filter(actor => actor.kind === 1).map(actor => ({ slot: actor.slot, generation: actor.generation, x: actor.x, y: actor.y, appearance: actor.appearance })) } });
    if (pose) this.scene.follow(pose.x, pose.y);
    this.scene.showActors(content, actors);
    this.labels(); this.drawMinimap();
  }

  loadingPortal(message: string): void { this.viewport.style.visibility = "hidden"; this.minimap.style.visibility = "hidden"; this.hud.textContent = message; }
  completePortal(): void { this.viewport.style.visibility = "visible"; this.minimap.style.visibility = "visible"; }

  private readonly labelSizes = new Map<string, { width: number; height: number }>();

  private labels(): void {
    this.names.replaceChildren();
    const content = this.content();
    const occupied: { left: number; top: number; right: number; bottom: number }[] = [];
    const place = (label: HTMLSpanElement, x: number, preferredY: number) => {
      label.style.left = `${x}px`; label.style.top = `${preferredY}px`; this.names.append(label);
      const sizeKey = `${label.className}:${label.childElementCount}:${label.textContent}`;
      let size = this.labelSizes.get(sizeKey);
      if (!size) {
        size = { width: label.offsetWidth, height: label.offsetHeight };
        if (this.labelSizes.size >= 512) this.labelSizes.clear();
        this.labelSizes.set(sizeKey, size);
      }
      const { width, height } = size;
      let top = preferredY;
      const left = x - width / 2, right = x + width / 2;
      // 서로 다른 anchor에서도 실제 이름 폭이 겹치면 위쪽 빈 행을 사용한다.
      for (let attempt = 0; attempt < 64 && occupied.some(rect => left < rect.right + 4 && right > rect.left - 4 && top < rect.bottom + 4 && top + height > rect.top - 4); attempt++) top -= height + 4;
      label.style.top = `${top}px`; occupied.push({ left, right, top, bottom: top + height });
    };
    const actors = [...this.displayActors].sort((left, right) => Number(right.slot === this.current?.selfSlot && right.generation === this.current.selfGeneration) - Number(left.slot === this.current?.selfSlot && left.generation === this.current.selfGeneration));
    for (const actor of actors) {
      const visual = content?.actors.find(value => value.contentId === actor.contentId);
      const point = this.scene.screenPoint(actor.x, actor.y + (visual?.visualBounds.y ?? -50));
      const label = document.createElement("span");
      label.className = "world-actor-name";
      label.textContent = actor.name;
      if ((actor.maxHp ?? 0) > 0) {
        const hp = document.createElement("span"); hp.className = "world-hp";
        const fill = document.createElement("span"); fill.style.width = `${100 * (actor.hp ?? 0) / actor.maxHp!}%`; hp.append(fill);
        hp.title = `HP ${actor.hp}/${actor.maxHp}`; label.append(hp);
      }
      if (actor.slot === this.current?.selfSlot && actor.generation === this.current.selfGeneration) label.classList.add("self");
      place(label, point.x, point.y - 19);
    }
    for (const reactor of this.reactors) {
      const actor = content?.actors.find(actor => actor.contentId === `reactor:${reactor.templateId}`);
      if (!actor) continue;
      const point = this.scene.screenPoint(reactor.x, reactor.y + actor.visualBounds.y - 12);
      const label = document.createElement("span"); label.className = "world-label world-reactor"; label.dataset.reactorSlot = String(reactor.slot); label.dataset.reactorGeneration = String(reactor.actorGeneration);
      label.textContent = `${actor.name} · 상태 ${reactor.state}${reactor.retired ? " · 종료" : ""}`; place(label, point.x, point.y);
    }
    for (const drop of this.drops) {
      const point = this.scene.screenPoint(drop.x, drop.y - 8);
      const label = document.createElement("span"); label.className = `world-drop ${drop.isMesos ? "mesos" : "item"}`;
      label.style.left = `${point.x}px`; label.style.top = `${point.y}px`;
      label.textContent = drop.isMesos ? "●" : "◆"; label.title = `${drop.isMesos ? "메소" : `아이템 ${drop.itemId}`} ×${drop.quantity}`;
      this.names.append(label);
    }
    for (const portal of this.map?.portals.filter(portal => portal.kind === "event" || portal.kind === "event-box") ?? []) {
      const point = this.scene.screenPoint(portal.x, portal.y - 65), label = document.createElement("span"); label.className = "world-event-gate";
      label.dataset.portalId = portal.id; label.textContent = portal.kind === "event-box" ? `번호 ${portal.id.split(":")[2]}` : "단계 포탈"; label.title = "현재 단계의 통과 조건은 서버가 확인한다."; place(label, point.x, point.y);
    }
    const self = this.displayActors.find(actor => actor.slot === this.current?.selfSlot && actor.generation === this.current.selfGeneration);
    for(const pet of this.pets){
      const point=this.scene.screenPoint(pet.x,pet.y-30),label=document.createElement("span");label.className="world-name";label.dataset.petInstance=pet.instanceId;label.textContent=pet.name??"펫";label.title=`레벨 ${pet.level} · 친밀도 ${pet.closeness} · 포만감 ${pet.fullness}`;place(label,point.x,point.y);
    }
    for(const effect of this.cashEffects){
      const label=document.createElement("span");label.className="world-event-gate";label.dataset.cashEffect=effect.operationId;label.textContent=`✦ ${effect.sourceName??""} · ${effect.text??""}`;label.style.background="#7261b5";place(label,this.viewport.clientWidth/2,60);
    }
    for(const door of this.doors.filter(door=>door.mapId===this.current?.mapId)){
      const point=this.scene.screenPoint(door.x,door.y-55),label=document.createElement("span");label.className="world-event-gate";
      label.dataset.doorInstance=door.instanceId;label.textContent="◉ 미스틱 도어";label.title=`${door.targetMapId}행 임시 문이다. 문 이용은 서버가 현재 파티·거리·만료를 확인한다.`;
      label.style.border="3px solid #b393ff";label.style.borderRadius="45% 45% 8% 8%";label.style.padding="12px 5px";place(label,point.x,point.y);
    }
    if (self && this.abilityBuffs.length) {
      const point = this.scene.screenPoint(self.x, self.y - 26), aura = document.createElement("span"); aura.className = "world-ability-aura"; aura.style.left = `${point.x}px`; aura.style.top = `${point.y}px`; aura.title = "확정된 스킬 버프가 적용 중이다."; this.names.append(aura);
    }
    for (const event of this.abilityEvents) {
      for (const handle of [{ slot: event.value.sourceSlot, generation: event.value.sourceGeneration }, ...event.value.targets]) {
        const actor = this.displayActors.find(actor => actor.slot === handle.slot && actor.generation === handle.generation); if (!actor) continue;
        const point = this.scene.screenPoint(actor.x, actor.y - 25), flash = document.createElement("span"); flash.className = `world-ability-flash effect-${event.value.effect}`; flash.style.left = `${point.x}px`; flash.style.top = `${point.y}px`; flash.textContent = "✧"; flash.title = "확정된 스킬 효과의 임시 표현이다."; this.names.append(flash);
      }
    }
    if (this.attackRange && self) {
      const range = this.attackRange, first = this.scene.screenPoint(self.x, self.y - range.vertical), last = this.scene.screenPoint(self.x + range.direction * range.pixels, self.y + range.vertical);
      const area = document.createElement("span"); area.className = "world-attack-range";
      Object.assign(area.style, { left: `${Math.min(first.x, last.x)}px`, top: `${Math.min(first.y, last.y)}px`, width: `${Math.abs(last.x - first.x)}px`, height: `${Math.abs(last.y - first.y)}px` });
      this.names.append(area);
    }
    for (const damage of this.damages) {
      const point = this.scene.screenPoint(damage.x, damage.y - (performance.now() - damage.at) / 28);
      const label = document.createElement("span"); label.className = `world-damage ${damage.kind === 2 ? "contact" : ""}`;
      label.textContent = damage.amount.toString(); place(label, point.x, point.y);
    }
  }

  private drawMinimap(): void {
    this.minimap.replaceChildren();
    const map = this.map;
    if (!map) return;
    const b = map.bounds;
    this.minimap.setAttribute("viewBox", `${b.x} ${b.y} ${b.width} ${b.height}`);
    const svg = "http://www.w3.org/2000/svg";
    for (const foothold of map.footholds) {
      const line = document.createElementNS(svg, "line");
      for (const [name, value] of Object.entries({ x1: foothold.x1, y1: foothold.y1, x2: foothold.x2, y2: foothold.y2 })) line.setAttribute(name, value.toString());
      line.setAttribute("stroke", "#83bea9"); line.setAttribute("stroke-width", "8"); this.minimap.append(line);
    }
    const ordered = [...this.displayActors].sort((left, right) => Number(left.slot === this.current?.selfSlot) - Number(right.slot === this.current?.selfSlot));
    for (const actor of ordered) {
      const circle = document.createElementNS(svg, "circle");
      circle.setAttribute("cx", actor.x.toString()); circle.setAttribute("cy", actor.y.toString()); circle.setAttribute("r", "12");
      circle.setAttribute("fill", actor.slot === this.current?.selfSlot ? "#ffd16a" : actor.kind === 1 ? "#85cbed" : "#f2b883");
      this.minimap.append(circle);
    }
  }
}
