import * as THREE from "three";
import type { ActorContent, Bounds, ContentPreview, MapContent } from "../../content";
import type { ItemRulePack } from "../inventory/rules";
import type { NpcAppearance } from "../npc/types";
import type { EventReactor } from "../event/types";
import type { PetActor } from "../cashpet/controller";

type ActorGroups = { visuals: THREE.Group; collision: THREE.Group; anchors: THREE.Group; hitboxes: THREE.Group };
type ActorPlacement = { contentId: string; slot?: number; generation?: number; x: number; y: number; action?: string; direction?: number; equipment?: { slot: number; itemId: number }[]; appearance?: NpcAppearance | null };

export class InspectorScene {
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true });
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera();
  private readonly content = new THREE.Group();
  private readonly actorVisuals = new THREE.Group();
  private readonly reactorVisuals = new THREE.Group();
  private readonly petVisuals = new THREE.Group();
  private readonly collision = new THREE.Group();
  private readonly anchors = new THREE.Group();
  private readonly hitboxes = new THREE.Group();
  private readonly actorCache = new Map<string, { style: string; groups: ActorGroups }>();
  private bounds: Bounds | undefined;
  private viewportSize = { width: 0, height: 0 };
  private tracked: { x: number; y: number } | undefined;
  private itemRules: ItemRulePack | undefined;

  constructor(private readonly host: HTMLElement) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(0x16253b);
    host.append(this.renderer.domElement);
    this.scene.add(this.content, this.actorVisuals, this.reactorVisuals, this.petVisuals, this.collision, this.anchors, this.hitboxes);
    new ResizeObserver(() => this.resize()).observe(host);
  }

  private clear(groups: THREE.Group[]): void {
    for (const group of groups) {
      group.traverse(object => {
        if (object instanceof THREE.Mesh || object instanceof THREE.Line) {
          object.geometry.dispose();
          if (Array.isArray(object.material)) object.material.forEach(material => material.dispose());
          else object.material.dispose();
        }
      });
      group.clear();
    }
  }

  show(preview: ContentPreview, map: MapContent, showSpawns = true): void {
    this.clear([this.content, this.actorVisuals, this.reactorVisuals, this.petVisuals, this.collision, this.anchors, this.hitboxes]);
    this.actorCache.clear();
    this.bounds = map.bounds;
    this.tracked = undefined;
    this.rect(this.content, map.bounds, 0x71829b, 0, false);
    for (const foothold of map.footholds) {
      this.line(this.content, foothold.x1, foothold.y1, foothold.x2, foothold.y2, 0x83bea9, 1);
      this.line(this.content, foothold.x1, foothold.y1 + 4, foothold.x2, foothold.y2 + 4, 0x456a62, 0);
    }
    for (const portal of map.portals) {
      if (portal.kind === "spawn") continue;
      const color = portal.kind === "event" || portal.kind === "event-box" ? 0xe5c488 : 0x87aef3;
      this.rect(this.content, { x: portal.x - 15, y: portal.y - 60, width: 30, height: 60 }, color, 1, true, .3);
      this.rect(this.content, { x: portal.x - 15, y: portal.y - 60, width: 30, height: 60 }, color, 2, false);
    }
    for (const ladder of map.ladders) {
      const half = ladder.kind === "rope" ? 0 : 7;
      this.line(this.content, ladder.x - half, ladder.y1, ladder.x - half, ladder.y2, 0xe5c488, 2);
      if (half) {
        this.line(this.content, ladder.x + half, ladder.y1, ladder.x + half, ladder.y2, 0xe5c488, 2);
        for (let y = ladder.y1; y < ladder.y2; y += 13) this.line(this.content, ladder.x - half, y, ladder.x + half, y, 0xe5c488, 2);
      }
    }
    for (const spawn of showSpawns ? map.spawns : []) {
      const actor = preview.actors.find(item => item.contentId === spawn.contentId);
      if (actor) this.actor(actor, spawn.x, spawn.y);
    }
    this.resize();
  }

  setItemRules(value: ItemRulePack | undefined): void {
    if (this.itemRules !== value) { this.clear([this.actorVisuals, this.collision, this.anchors, this.hitboxes]); this.actorCache.clear(); }
    this.itemRules = value;
  }
  showActors(preview: ContentPreview, actors: ActorPlacement[]): void {
    const live = new Set<string>();
    for (const [index, placement] of actors.entries()) {
      const key = `${placement.slot ?? index}:${placement.generation ?? 0}`; live.add(key);
      const style = JSON.stringify([placement.contentId, placement.action, placement.direction, placement.equipment, placement.appearance], (_, value) => typeof value === "bigint" ? value.toString() : value);
      let cached = this.actorCache.get(key);
      if (!cached || cached.style !== style) {
        const actor = preview.actors.find(value => value.contentId === placement.contentId);
        if (!actor) throw new Error(`actor visual 계약이 없다: ${placement.contentId}`);
        if (cached) this.removeActor(cached.groups);
        const groups: ActorGroups = { visuals: new THREE.Group(), collision: new THREE.Group(), anchors: new THREE.Group(), hitboxes: new THREE.Group() };
        this.actorVisuals.add(groups.visuals); this.collision.add(groups.collision); this.anchors.add(groups.anchors); this.hitboxes.add(groups.hitboxes);
        // 위치 변화는 기존 도형의 transform만 바꾼다. 형상/장비 변화에서만 자원을 재생성한다.
        this.actor(actor, 0, 0, placement.action, placement.direction, placement.equipment, placement.appearance, groups);
        cached = { style, groups }; this.actorCache.set(key, cached);
      }
      for (const group of Object.values(cached.groups)) group.position.set(placement.x, -placement.y, 0);
    }
    for (const [key, cached] of this.actorCache) if (!live.has(key)) { this.removeActor(cached.groups); this.actorCache.delete(key); }
    this.render();
  }
  private removeActor(groups: ActorGroups): void {
    const values = Object.values(groups); this.clear(values);
    for (const group of values) group.removeFromParent();
  }

  follow(x: number, y: number): void { this.tracked = { x, y }; this.resize(); }
  showPets(pets:PetActor[]):void {
    this.clear([this.petVisuals]);
    for(const pet of pets){
      this.rect(this.petVisuals,{x:pet.x-12,y:pet.y-14,width:24,height:12},0xcaa375,5,true);
      this.rect(this.petVisuals,{x:pet.x+4,y:pet.y-21,width:12,height:12},0xe9c89a,6,true);
      this.rect(this.petVisuals,{x:pet.x+6,y:pet.y-25,width:4,height:7},0x806044,7,true);
      this.rect(this.petVisuals,{x:pet.x+13,y:pet.y-18,width:2,height:2},0x17191e,8,true);
    }
    this.render();
  }
  showReactors(preview: ContentPreview | undefined, reactors: EventReactor[]): void {
    this.clear([this.reactorVisuals]);
    for (const reactor of reactors) {
      const actor = preview?.actors.find(actor => actor.contentId === `reactor:${reactor.templateId}` && actor.category === "reactor");
      if (!actor) continue;
      const bounds = actor.visualBounds;
      this.rect(this.reactorVisuals, { ...bounds, x: bounds.x + reactor.x, y: bounds.y + reactor.y }, reactor.retired ? 0x79828f : reactor.state ? 0x8be4bb : 0xc9a3ed, actor.layer + 3, true, reactor.retired ? .25 : .8);
      this.line(this.reactorVisuals, reactor.x - 4, reactor.y, reactor.x + 4, reactor.y, 0xffffff, actor.layer + 7);
    }
    this.render();
  }

  screenPoint(x: number, y: number): { x: number; y: number } {
    const point = new THREE.Vector3(x, -y, 0).project(this.camera);
    return { x: (point.x + 1) * this.host.clientWidth / 2, y: (1 - point.y) * this.host.clientHeight / 2 };
  }

  overlay(name: "collision" | "anchors" | "hitboxes", visible: boolean): void {
    this[name].visible = visible;
    this.render();
  }

  private actor(actor: ActorContent, x: number, y: number, action?: string, direction = 0, equipment: { slot: number; itemId: number }[] = [], appearance?: NpcAppearance | null, groups?: ActorGroups): void {
    const visuals = groups?.visuals ?? this.actorVisuals, collision = groups?.collision ?? this.collision, anchors = groups?.anchors ?? this.anchors, hitboxes = groups?.hitboxes ?? this.hitboxes;
    const offset = (bounds: Bounds): Bounds => ({ ...bounds, x: bounds.x + x, y: bounds.y + y });
    const stateColors: Record<string, number> = { idle: 0x85cbed, walk: 0x70aeea, jump: 0x8be4bb, fall: 0xf491a2, climb: 0xffd16a, swim: 0x65ded9, dead: 0x79828f, attack: 0xffd16a, hit: 0xf491a2 };
    const color = action === "dead" ? stateColors.dead : actor.category === "character" ? stateColors[action ?? "idle"] ?? 0x85cbed : actor.category === "npc" ? 0xd5bcf5 : 0xf2b883;
    if(action==="doom"&&actor.category==="monster"){
      // P17 이전 변신 임시형상이다. 서버 충돌·hitbox는 원래 계약을 유지한다.
      this.rect(visuals,{x:x-12,y:y-14,width:24,height:14},0x8be4bb,actor.layer+3,true,.9);
      for(const eye of [-6,6])this.rect(visuals,{x:x+eye-2,y:y-19,width:4,height:5},0xd9ffd8,actor.layer+3.1,true);
    }else this.rect(visuals, offset(actor.visualBounds), color, actor.layer + 3, true, action==="gm-hide"?.2:.65);
    if(actor.category==="character"&&action?.startsWith("chair:")) {
      // P17 이전 임시 의자다. 캐릭터의 충돌·피격·anchor는 그대로 사용한다.
      this.rect(visuals,{x:x-15,y:y-14,width:30,height:5},0xc79d68,actor.layer+2.5,true);
      for(const leg of [-12,10])this.rect(visuals,{x:x+leg,y:y-9,width:3,height:9},0x987349,actor.layer+2.5,true);
    }
    if (actor.category === "character" && appearance) {
      const head = actor.attachmentPoints.head ?? { x: 0, y: -50 };
      const skin = [0xf4cca9, 0xd9a67c, 0xb47750, 0xf7dfc5, 0x8a593f][appearance.skin % 5];
      const hair = [0x283348, 0x825234, 0xe3c66b, 0x955ca6, 0x477ca4, 0xb45d62, 0x69a482, 0xd7dbe3][appearance.hair % 8];
      const variant = Math.floor(appearance.hair / 10) % 5;
      this.rect(visuals, { x: x + head.x - 9, y: y + head.y - 9, width: 18, height: 18 }, skin, actor.layer + 3.5, true);
      this.rect(visuals, { x: x + head.x - 10 - variant, y: y + head.y - 12, width: 20 + variant * 2, height: 5 + variant }, hair, actor.layer + 3.6, true);
      this.rect(visuals, { x: x + head.x + 5, y: y + head.y - 7, width: 3 + variant, height: 10 + variant * 2 }, hair, actor.layer + 3.6, true);
      for (const eye of [-4, 4]) this.rect(visuals, { x: x + head.x + eye - 1, y: y + head.y, width: 2, height: 2 + appearance.face % 2 }, 0x263246, actor.layer + 3.7, true);
    }
    for (const item of equipment) {
      const visual = this.itemRules?.visuals.attachments.find(value => value.slot === item.slot);
      const point = visual ? actor.attachmentPoints[visual.anchor] : undefined;
      if (!visual || !point) continue;
      const sign = direction < 0 ? -1 : 1;
      const px = x + point.x * sign, py = y + point.y + (visual.offsetY ?? 0);
      const itemColor = item.slot === -11 ? Math.floor(item.itemId / 10000) === 145 ? 0xd4a7ff : 0xf3da8e : item.slot === -9 ? 0xcb8ddc : item.slot === -7 ? 0xf2ae80 : 0x85e0b9;
      const z = actor.layer + 3 + visual.layer;
      if (visual.shape === "weapon" && Math.floor(item.itemId / 10000) === 145) {
        this.line(visuals, px, py - visual.height / 2, px + 12 * sign, py, itemColor, z);
        this.line(visuals, px + 12 * sign, py, px, py + visual.height / 2, itemColor, z);
        this.line(visuals, px, py - visual.height / 2, px, py + visual.height / 2, itemColor, z);
      } else this.rect(visuals, { x: px - visual.width / 2, y: py - visual.height / 2, width: visual.width, height: visual.height }, itemColor, z, true, .9);
    }
    this.rect(collision, offset(actor.collisionBounds), 0xffd16a, actor.layer + 5, false);
    this.rect(hitboxes, offset(actor.hitbox), 0xf491a2, actor.layer + 6, false);
    this.line(anchors, x - 7, y, x + 7, y, 0xffffff, actor.layer + 7);
    this.line(anchors, x, y - 7, x, y + 7, 0xffffff, actor.layer + 7);
    for (const point of Object.values(actor.attachmentPoints)) {
      this.rect(anchors, { x: x + point.x - 2, y: y + point.y - 2, width: 4, height: 4 }, 0x8be4bb, actor.layer + 8, true);
    }
    if (direction) this.line(visuals, x, y - 30, x + direction * 13, y - 30, 0xffffff, actor.layer + 9);
  }

  private rect(group: THREE.Group, bounds: Bounds, color: number, z: number, fill: boolean, opacity = 1): void {
    if (fill) {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(bounds.width, bounds.height), new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity }));
      mesh.position.set(bounds.x + bounds.width / 2, -(bounds.y + bounds.height / 2), z);
      group.add(mesh);
    } else {
      const points = [
        new THREE.Vector3(bounds.x, -bounds.y, z), new THREE.Vector3(bounds.x + bounds.width, -bounds.y, z),
        new THREE.Vector3(bounds.x + bounds.width, -(bounds.y + bounds.height), z), new THREE.Vector3(bounds.x, -(bounds.y + bounds.height), z),
        new THREE.Vector3(bounds.x, -bounds.y, z)
      ];
      group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color })));
    }
  }

  private line(group: THREE.Group, x1: number, y1: number, x2: number, y2: number, color: number, z: number): void {
    group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x1, -y1, z), new THREE.Vector3(x2, -y2, z)]), new THREE.LineBasicMaterial({ color })));
  }

  private resize(): void {
    const { width, height } = this.host.getBoundingClientRect();
    if (!width || !height || !this.bounds) return;
    if (this.viewportSize.width !== width || this.viewportSize.height !== height) {
      this.renderer.setSize(width, height, false);
      this.viewportSize = { width, height };
    }
    const b = this.bounds;
    const aspect = width / height;
    const viewHeight = this.tracked ? Math.min(b.height, Math.max(420, 800 / aspect)) : Math.max(b.height + 90, (b.width + 90) / aspect);
    const viewWidth = viewHeight * aspect;
    const clampCenter = (value: number, minimum: number, length: number, visible: number) => visible >= length ? minimum + length / 2 : Math.max(minimum + visible / 2, Math.min(minimum + length - visible / 2, value));
    const centerX = this.tracked ? clampCenter(this.tracked.x, b.x, b.width, viewWidth) : b.x + b.width / 2;
    const centerY = -(this.tracked ? clampCenter(this.tracked.y - 90, b.y, b.height, viewHeight) : b.y + b.height / 2);
    this.camera.left = centerX - viewHeight * aspect / 2;
    this.camera.right = centerX + viewHeight * aspect / 2;
    this.camera.top = centerY + viewHeight / 2;
    this.camera.bottom = centerY - viewHeight / 2;
    this.camera.near = .1;
    this.camera.far = 1000;
    this.camera.position.z = 100;
    this.camera.updateProjectionMatrix();
    this.render();
  }

  private render(): void { this.renderer.render(this.scene, this.camera); }
}
