import type { ActorProjection, MapBaseline } from "../world/projection";
import type { InventorySnapshot } from "../inventory/projection";
import { AbilityAction, AbilityEffect, executable, remainingSeconds, type AbilityIntent, type AbilityRulePack, type AbilitySnapshot } from "./types";

export class AbilityView {
  private readonly panel: HTMLElement;
  private readonly statusText: HTMLElement;
  private readonly statRows = new Map<string, HTMLElement>();
  private readonly skills: HTMLSelectElement;
  private readonly targets: HTMLSelectElement;
  private readonly buffs: HTMLElement;
  private readonly ailments: HTMLElement;
  private readonly cooldowns: HTMLElement;
  private readonly hotkey: HTMLSelectElement;
  private readonly bindings = new Map<string, number>();
  private state: { snapshot?: AbilitySnapshot; inventory?: InventorySnapshot; rules?: AbilityRulePack; baseline?: MapBaseline; actors: ActorProjection[]; blocked: boolean; query: boolean; retry: boolean } = { actors: [], blocked: true, query: false, retry: false };
  private buffStamp = "";
  private clock: { serverNow: bigint; receivedAt: number } | undefined;
  private readonly clockTimer: ReturnType<typeof setInterval>;
  private readonly hotkeyHandler = (event: KeyboardEvent) => {
    const active = document.activeElement;
    if (event.repeat || event.ctrlKey || event.altKey || event.metaKey || !(active instanceof HTMLElement) || !active.classList.contains("world-viewport") || !this.panel.isConnected || document.hidden || !document.hasFocus()) return;
    const skill = this.bindings.get(event.code); if (skill === undefined) return; event.preventDefault(); this.cast(skill);
  };
  constructor(host: HTMLElement, private readonly submit: (action: AbilityAction, stat: number, skillId: number, amount: number, direction: number, targets: { slot: number; generation: number }[], buffInstanceId?: string) => void, query: () => void, retry: () => void) {
    this.panel = document.createElement("section"); this.panel.className = "ability-panel";
    this.panel.innerHTML = `<h3>능력치 · 스킬</h3><p id="ability-status" role="status">월드 입장 후 능력 상태를 확인한다.</p>
      <p id="ability-points"></p><details open><summary>기본치와 유효 능력치</summary><table class="ability-stat-table"><thead><tr><th>능력</th><th>기본</th><th>장비·스킬·버프 적용</th></tr></thead><tbody></tbody></table>
      <div class="toolbar"><label>AP 분배 <select id="ability-stat"><option value="0">힘</option><option value="1">민첩</option><option value="2">지능</option><option value="3">행운</option><option value="4">최대 HP</option><option value="5">최대 MP</option></select></label><label>포인트 <input id="ability-ap-amount" type="number" min="1" max="100" value="1"></label><button id="ability-ap">AP 분배</button></div></details>
      <div class="toolbar"><label>스킬 <select id="ability-skill"></select></label><label>SP <input id="ability-sp-amount" type="number" min="1" max="100" value="1"></label><button id="ability-sp">SP 분배</button></div>
      <p id="ability-description"></p><p id="ability-costs" class="muted"></p><p id="ability-support" class="muted"></p>
      <div class="toolbar"><label>방향 <select id="ability-direction"><option value="1">오른쪽</option><option value="-1">왼쪽</option></select></label><label>대상 <select id="ability-targets" multiple size="3" aria-label="스킬 대상"></select></label><button id="ability-cast">선택 스킬 사용</button><label>단축키 <select id="ability-hotkey"><option value="Digit1">1</option><option value="Digit2">2</option><option value="Digit3">3</option><option value="Digit4">4</option><option value="Digit5">5</option><option value="Digit6">6</option><option value="Digit7">7</option><option value="Digit8">8</option></select></label><button id="ability-bind">선택 스킬 등록</button></div>
      <p id="ability-hotkeys" class="muted">숫자 단축키는 모험 화면에 포커스가 있을 때 사용한다.</p><div id="ability-cooldowns"></div><h4>확정된 버프</h4><div id="ability-buffs"></div><h4>질병 상태</h4><div id="ability-ailments" role="status"></div><p id="ability-world-effects" class="muted"></p>
      <div class="toolbar"><button id="ability-query" hidden>같은 작업 결과 확인</button><button id="ability-retry" hidden>원래 작업 다시 보내기</button></div>`;
    host.append(this.panel);
    const element = <T extends HTMLElement>(id: string) => this.panel.querySelector<T>(`#${id}`)!;
    this.statusText = element("ability-status"); this.skills = element<HTMLSelectElement>("ability-skill"); this.targets = element<HTMLSelectElement>("ability-targets"); this.hotkey = element<HTMLSelectElement>("ability-hotkey"); this.buffs = element("ability-buffs"); this.cooldowns = element("ability-cooldowns");
    this.ailments = element("ability-ailments");
    for (const [field, label] of [["strength", "힘"], ["dexterity", "민첩"], ["intelligence", "지능"], ["luck", "행운"], ["maxHp", "최대 HP"], ["maxMp", "최대 MP"]]) { const row = document.createElement("tr"); row.innerHTML = `<th>${label}</th><td></td><td></td>`; row.dataset.stat = field; this.panel.querySelector("tbody")!.append(row); this.statRows.set(field, row); }
    element("ability-ap").addEventListener("click", () => this.allocate(AbilityAction.AllocateAp, Number(element<HTMLSelectElement>("ability-stat").value), element<HTMLInputElement>("ability-ap-amount").value));
    element("ability-sp").addEventListener("click", () => this.allocate(AbilityAction.AllocateSp, 0, element<HTMLInputElement>("ability-sp-amount").value));
    element("ability-cast").addEventListener("click", () => this.cast(Number(this.skills.value)));
    element("ability-bind").addEventListener("click", () => { if (this.skills.value) { this.bindings.set(this.hotkey.value, Number(this.skills.value)); this.updateHotkeys(); } });
    element("ability-query").addEventListener("click", query); element("ability-retry").addEventListener("click", retry);
    this.skills.addEventListener("change", () => this.describe());
    window.addEventListener("keydown", this.hotkeyHandler);
    this.clockTimer = setInterval(() => this.updateClock(), 250);
  }
  status(text: string): void { this.statusText.textContent = text; }
  update(state: typeof this.state): void {
    this.state = state;
    const snapshot = state.snapshot, basis = snapshot?.baseStats, stats = state.inventory?.stats ?? snapshot?.effectiveStats;
    this.panel.querySelector<HTMLElement>("#ability-points")!.textContent = basis && stats ? `레벨 ${stats.level} · 직업 ${stats.job} · AP ${stats.ap} · SP ${stats.sp} · HP ${stats.hp}/${stats.maxHp} · MP ${stats.mp}/${stats.maxMp}다.` : "능력 상태를 준비하는 중이다.";
    for (const [field, row] of this.statRows) { row.children[1].textContent = basis ? String(basis[field as keyof typeof basis]) : "—"; row.children[2].textContent = stats ? String(stats[field as keyof typeof stats]) : "—"; }
    const definitions = state.rules?.skills ?? [], lineage = state.rules?.jobLineage[String(stats?.job)] ?? [];
    this.options(this.skills, definitions.slice().sort((left, right) => Number(lineage.includes(right.jobId)) - Number(lineage.includes(left.jobId)) || left.skillId - right.skillId).map(skill => [String(skill.skillId), `${skill.name} · ${snapshot?.skills.find(learned => learned.skillId === skill.skillId)?.level ?? 0}/${skill.maximumLevel}${executable(skill) ? " · 임시 수치" : skill.runtimeSupported === false ? " · 실행 미지원" : " · 원본 수치 누락"}`]));
    this.options(this.targets, state.actors.filter(actor => actor.kind === 1 || actor.kind === 3).map(actor => [`${actor.slot}:${actor.generation}`, `${actor.name} · ${actor.kind === 1 ? "플레이어" : "몬스터"}`]));
    this.panel.querySelector<HTMLButtonElement>("#ability-ap")!.disabled = state.blocked || !stats || stats.ap < 1;
    for (const id of ["ability-stat", "ability-ap-amount", "ability-sp-amount", "ability-targets", "ability-direction"]) (this.panel.querySelector(`#${id}`) as HTMLInputElement).disabled = state.blocked;
    this.panel.querySelector<HTMLButtonElement>("#ability-query")!.hidden = !state.query;
    this.panel.querySelector<HTMLButtonElement>("#ability-retry")!.hidden = !state.retry;
    this.describe(); this.updateHotkeys();
    const stamp = snapshot?.buffs.map(buff => `${buff.instanceId}:${buff.skillId}:${buff.level}:${buff.expiresAt}:${buff.comboCount??0}`).join(";") ?? "";
    if (stamp !== this.buffStamp) {
      this.buffStamp = stamp; this.buffs.replaceChildren(...(snapshot?.buffs ?? []).map(buff => {
        const row = document.createElement("div"); row.className = "ability-buff"; row.dataset.buffInstance = buff.instanceId;
        const title = document.createElement("span");
        const bonuses = [buff.maxHpPercent && `최대 HP +${buff.maxHpPercent}%`, buff.maxMpPercent && `최대 MP +${buff.maxMpPercent}%`, buff.magicGuardPercent && `피해의 ${buff.magicGuardPercent}%를 현재 MP로 흡수`, buff.powerGuardPercent && `접촉 피해 ${buff.powerGuardPercent}% 반사`, buff.holySymbolPercent && `EXP +${buff.holySymbolPercent}%`, buff.bonuses?.speed && `이동 +${buff.bonuses.speed}%`, buff.bonuses?.jump && `점프 +${buff.bonuses.jump}%`, buff.darkSight && "다크 사이트", buff.soulArrow && "탄환 소비 면제", buff.recoveryHp && `${buff.recoveryPeriodMs! / 1000}초마다 HP ${buff.recoveryHp} 회복`].filter(Boolean).join(" · ");
        const special=buff.skillId===1111002?`콤보 ${buff.comboCount??0}/9 · 근접 피해 +${(buff.comboCount??0)*5}%`:
          buff.skillId===4111001?`처치 메소 드롭 +${Math.min(60,buff.level*2)}%`:
          buff.skillId===1311008?`무기 공격 +${buff.level*2} · 1초마다 HP ${buff.level} 소비 · HP1 하한`:
          buff.skillId>=1211003&&buff.skillId<=1211008?`${buff.skillId<=1211004?"불":buff.skillId<=1211006?"얼음":"번개"} 차지 · 근접 피해 +${20+buff.level}%`:"";
        title.textContent = `${definitions.find(skill => skill.skillId === buff.skillId)?.name ?? `스킬 ${buff.skillId}`} Lv.${buff.level}${bonuses ? ` · ${bonuses}` : ""}${special?` · ${special}`:""}`;
        const time = document.createElement("span"); time.dataset.abilityExpires = buff.expiresAt.toString();
        const button = document.createElement("button"); button.textContent = "버프 해제"; button.addEventListener("click", () => { if (!this.state.blocked) this.submit(AbilityAction.CancelBuff, 0, 0, 0, 0, [], buff.instanceId); }); row.append(title, time, button); return row;
      }));
    }
    for (const button of this.buffs.querySelectorAll<HTMLButtonElement>("button")) button.disabled = state.blocked;
    const effects = state.actors.filter(actor => actor.kind === 4 || actor.kind === 5);
    this.panel.querySelector<HTMLElement>("#ability-world-effects")!.textContent = effects.length ? `현재 소환 ${effects.filter(actor => actor.kind === 4).length} · 안개 ${effects.filter(actor => actor.kind === 5).length}개다. 임시 도형으로 표시한다.` : "현재 소환·안개가 없다.";
    if (snapshot && this.clock?.serverNow !== snapshot.serverNow) this.clock = { serverNow: snapshot.serverNow, receivedAt: performance.now() };
    this.updateClock();
  }
  clear(): void { this.clock = undefined; this.update({ actors: [], blocked: true, query: false, retry: false }); }
  dispose(): void { clearInterval(this.clockTimer); window.removeEventListener("keydown", this.hotkeyHandler); }
  private now(): bigint { return this.clock ? this.clock.serverNow + BigInt(Math.max(0, Math.floor(performance.now() - this.clock.receivedAt))) : 0n; }
  private updateClock(): void {
    const now = this.now(), snapshot = this.state.snapshot, rules = this.state.rules;
    for (const node of this.buffs.querySelectorAll<HTMLElement>("[data-ability-expires]")) { const expires = BigInt(node.dataset.abilityExpires!); node.textContent = expires === 0n ? "지속 효과" : ` · ${remainingSeconds(expires, now)}초 · 서버 확정 전까지 유지한다.`; }
    this.cooldowns.textContent = snapshot?.cooldowns.map(cooldown => `${rules?.skills.find(skill => skill.skillId === cooldown.skillId)?.name ?? cooldown.skillId}: ${remainingSeconds(cooldown.readyAt, now)}초`).join(" · ") ?? "";
    this.ailments.textContent = snapshot?.ailments.length ? snapshot.ailments.map(ailment => `${["", "독", "쇠약 · 점프 불가", "저주 · 경험치 감소", "암흑 · 명중 감소", "봉인 · Dispel 외 시전 불가"][ailment.kind]} · ${remainingSeconds(ailment.expiresAt, now)}초`).join(" / ") : "현재 질병이 없다.";
  }
  private describe(): void {
    const state = this.state, skill = state.rules?.skills.find(skill => skill.skillId === Number(this.skills.value)), level = state.snapshot?.skills.find(value => value.skillId === skill?.skillId)?.level ?? 0, data = skill?.levels[Math.max(0, level - 1)], lineage = state.rules?.jobLineage[String(state.inventory?.stats.job ?? state.snapshot?.baseStats.job)] ?? [];
    this.panel.querySelector<HTMLElement>("#ability-description")!.textContent = skill ? `${skill.name} · Lv.${level}/${skill.maximumLevel} · ${["지속 능력", "근접", "원거리", "마법", "버프", "회복", "해제", "소환", "안개", "순간이동", "몬스터 상태", "파티 부활", "미스틱 도어"][skill.effect] ?? "효과"}다.` : "스킬을 선택한다.";
    this.panel.querySelector<HTMLElement>("#ability-costs")!.textContent = data ? `비용 HP ${data.hpCost} · MP ${data.mpCost} · ${data.mesosCost}메소 · 탄환 ${data.bulletConsume || data.bulletCount}개 · ${data.itemCosts.map(cost => `${cost.itemId} ×${cost.quantity}`).join(", ") || "추가 아이템 없음"} · 범위 ${data.rangeX}×${data.rangeY}px · 최대 ${data.maximumTargets}대상 · 재사용 ${data.cooldownMs / 1000}초다.` : "원본 level 수치가 없어 학습·사용할 수 없다.";
    this.panel.querySelector<HTMLElement>("#ability-support")!.textContent = skill ? `${skill.evidenceStatus === "missing" ? "원본 수치 누락" : skill.evidenceStatus === "provisional" ? "임시 수치" : skill.evidenceStatus} · ${skill.missing.join(", ") || "현재 대표 실행 경로 지원"}다.` : "";
    this.panel.querySelector<HTMLButtonElement>("#ability-sp")!.disabled = state.blocked || !skill || !executable(skill) || !lineage.includes(skill.jobId) || level >= skill.maximumLevel || (state.inventory?.stats.sp ?? 0) < 1 || skill.prerequisites.some(prerequisite => (state.snapshot?.skills.find(value => value.skillId === prerequisite.skillId)?.level ?? 0) < prerequisite.level);
    this.panel.querySelector<HTMLButtonElement>("#ability-cast")!.disabled = state.blocked || !skill || !executable(skill) || !lineage.includes(skill.jobId) || level < 1 || skill.effect === AbilityEffect.Passive;
  }
  private allocate(action: AbilityAction, stat: number, text: string): void {
    if (this.state.blocked || !/^[1-9][0-9]*$/.test(text) || Number(text) > 100) { this.status("분배할 포인트는 1부터 100까지 입력한다."); return; }
    this.submit(action, stat, action === AbilityAction.AllocateSp ? Number(this.skills.value) : 0, Number(text), 0, []);
  }
  private cast(skillId: number): void {
    const skill = this.state.rules?.skills.find(value => value.skillId === skillId), learned = this.state.snapshot?.skills.find(value => value.skillId === skillId);
    const lineage = this.state.rules?.jobLineage[String(this.state.inventory?.stats.job ?? this.state.snapshot?.baseStats.job)] ?? [];
    if (this.state.blocked || !skill || !executable(skill) || !lineage.includes(skill.jobId) || !learned || skill.effect === AbilityEffect.Passive) return;
    const selected = [...this.targets.selectedOptions].map(option => { const [slot, generation] = option.value.split(":").map(Number); return { slot, generation }; });
    const limit = skill.levels[learned.level - 1]?.maximumTargets ?? 0;
    if (selected.length > limit) { this.status(`스킬 대상은 최대 ${limit}개까지 선택한다.`); return; }
    this.submit(AbilityAction.Cast, 0, skillId, 0, Number(this.panel.querySelector<HTMLSelectElement>("#ability-direction")!.value), selected);
  }
  private updateHotkeys(): void { this.panel.querySelector<HTMLElement>("#ability-hotkeys")!.textContent = this.bindings.size ? [...this.bindings].map(([key, id]) => `${key.slice(5)}: ${this.state.rules?.skills.find(skill => skill.skillId === id)?.name ?? id}`).join(" · ") + " · 모험 화면에 포커스가 있을 때 사용한다." : "숫자 단축키는 모험 화면에 포커스가 있을 때 사용한다."; }
  private options(select: HTMLSelectElement, values: string[][]): void {
    if (select.options.length === values.length && values.every(([value, label], index) => select.options[index].value === value && select.options[index].textContent === label)) return;
    const selected = new Set([...select.selectedOptions].map(option => option.value)); select.replaceChildren(...values.map(([value, label]) => new Option(label, value)));
    if (select.multiple) for (const option of select.options) option.selected = selected.has(option.value); else if (selected.size && values.some(([value]) => selected.has(value))) select.value = [...selected][0];
  }
}
