export async function verifyNpcPresentation() {
  const { InventoryController } = await import('/src/features/inventory/controller.ts');
  const { NpcController } = await import('/src/features/npc/controller.ts');
  const { NpcView } = await import('/src/features/npc/view.ts');
  const { ContentStore } = await import('/src/game/state/ContentStore.ts');
  const content = new ContentStore();
  const actual = { inventory: window.sirupSagaInventory, npc: window.sirupSagaNpc };
  const baseline = window.sirupSagaWorld?.baseline, initial = actual.inventory?.snapshot;
  const preview = window.sirupSagaInspector?.preview, appearance = actual.npc?.snapshot?.full.appearance;
  if (!baseline || !initial || !preview || !appearance) throw new Error('실제 NPC·자산 baseline이 필요하다.');
  const host = document.createElement('div'), layout = document.createElement('div'); layout.className = 'world-layout'; host.append(layout); host.hidden = true; document.body.append(host);
  const characterId = crypto.randomUUID(), generation = 1n, empty = '00000000-0000-0000-0000-000000000000';
  const key = { ...baseline, skillRevision: initial.skillRevision, effectRevision: initial.effectRevision, sessionGeneration: generation, characterId, serverTick: 100n };
  let inventory, npc, display, presentationId, rulesReady = false, latest; const opens = [], packets = [], requests = [];
  const assert = (value, text) => { if (!value) throw new Error(text); };
  inventory = new InventoryController(host, content, { use: () => {}, query: () => {}, full: () => {} }, (snapshot, rules, _busy, displayed) => {
    rulesReady = Boolean(rules); display = displayed; npc?.assets(snapshot, rules, inventory?.ready ?? false, inventory?.ownBusy ?? false);
  });
  npc = new NpcController(host, () => preview, { open: value => { packets.push('open'); opens.push(value); }, use: () => { packets.push('use'); }, query: value => { packets.push('query'); packets.lastQuery = value; }, request: value => { requests.push(value); } }, (snapshot, _pending, id) => {
    latest = snapshot;
    if (id && id !== presentationId) { presentationId = id; inventory.beginNpcPresentation(id); }
    else if (!id && presentationId) { const done = presentationId; presentationId = undefined; inventory.endNpcPresentation(done); }
    inventory.setConflict(npc?.ownPending ?? false); npc?.setConflict(inventory.ownBusy);
  });
  const full = (op, revision, stats, tick, hair = appearance.hair) => ({ ...key, serverTick: tick, operationId: op, conversation: null, view: null,
    appearance: { ...appearance, hair, revision: appearance.revision + (hair === appearance.hair ? 0n : 1n) }, inventoryRevision: revision, statsRevision: stats.statsRevision, questRevision: 0n, storageRevision: 0n });
  const installNpc = value => { npc.full(value); npc.quest({ ...value, snapshotId: crypto.randomUUID(), chunkIndex: 0, chunkCount: 1, totalQuests: 0, revision: 0n, quests: [] }); };
  const open = () => { host.querySelector('#npc-target').value = '99:1'; host.querySelector('#npc-open').click(); assert(npc.ownPending, 'NPC 작업 잠금을 만들지 못했다.'); return opens.at(-1).intent.operationId; };
  const reply = (id, status, revision, stats, tick) => ({ ...key, serverTick: tick, operationId: id, conversationId: empty, stepId: 0n, accepted: status === 'Committed', code: status === 'Rejected' ? 'npc_step_conflict' : status,
    status, inventoryRevision: revision, statsRevision: stats.statsRevision, questRevision: 0n, storageRevision: 0n, appearanceRevision: appearance.revision + 1n });
  try {
    const deadline = performance.now() + 5000;
    while (!rulesReady && performance.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50));
    assert(rulesReady, '공개 계약의 규칙 fetch를 완료하지 못했다.');
    const uiHost = document.createElement('div'); host.append(uiHost); let clicks = 0;
    const view = new NpcView(uiHost, { item: id => `아이템 ${id}`, itemIcon: () => '◇', map: id => String(id), npc: id => String(id) }, () => { clicks++; }, () => {}, () => {}, () => {});
    const ui = { page: { conversationId: empty, npcId: 1001000, stepId: 1n, closed: false, title: '상점', markup: [{ kind: 'text', text: '상점', value: 0 }], allowedActions: [7], choices: [], minNumber: 0n, maxNumber: 0n, maxTextBytes: 0, shopEntries: [{ itemId: 1302000, price: 50n }], canBack: false, quests: { revision: 0n, quests: [] } }, inventory: initial, blocked: false, query: false, retry: false };
    view.update(ui);
    const button = uiHost.querySelector('[data-npc-action="7"]'), option = uiHost.querySelector('#npc-shop-item option'), markup = uiHost.querySelector('#npc-markup span');
    button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    for (let frame = 0; frame < 20; frame++) view.update({ ...ui, inventory: { ...initial, stats: { ...initial.stats } } });
    assert(uiHost.querySelector('[data-npc-action="7"]') === button && uiHost.querySelector('#npc-shop-item option') === option && uiHost.querySelector('#npc-markup span') === markup, '같은 대화 단계의 frame 갱신이 pointer 대상 DOM을 교체했다.');
    button.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); button.click(); assert(clicks === 1, '안정된 같은 단계 버튼의 클릭이 한 작업을 만들지 않았다.'); uiHost.remove();
    inventory.session(generation, characterId); inventory.project(baseline, false);
    inventory.full({ ...key, operationId: empty, snapshotId: crypto.randomUUID(), chunkIndex: 0, chunkCount: 1, totalItems: initial.items.length, revision: initial.revision, capacity: initial.capacity, stats: initial.stats, items: initial.items });
    npc.session(generation, characterId); npc.project(baseline, [{ slot: 99, generation: 1, kind: 2, name: 'NPC', contentId: 'npc:1001000', x: 0, y: 0, revision: 1n }], false);
    npc.assets(initial, undefined, true, false); installNpc(full(empty, initial.revision, initial.stats, 100n));
    const op = open(), old = display;
    assert(packets.join(',') === 'open', '원래 Open보다 Query가 먼저 전송됐다.');
    const contact = { ...initial.stats, hp: Math.max(1, initial.stats.hp - 1) };
    inventory.combatStats({ ...key, inventoryRevision: initial.revision, serverTick: 101n }, contact);
    assert(display.stats.hp === contact.hp && display.revision === old.revision, '읽기 작업 대기 중 같은 revision의 피해 표시가 묶였다.');
    const effect = { ...contact, mesos: contact.mesos + 1n, statsRevision: contact.statsRevision + 1n };
    inventory.delta({ ...key, serverTick: 102n, operationId: op, fromRevision: initial.revision, toRevision: initial.revision + 1n, capacity: initial.capacity, stats: effect, upserts: [], removes: [] });
    assert(display.revision === initial.revision && display.stats.mesos === contact.mesos, 'NPC terminal 이전 새 자산 효과가 부분 게시됐다.');
    installNpc(full(op, initial.revision + 1n, effect, 102n, appearance.hair + 10));
    assert(latest.full.appearance.hair === appearance.hair && npc.ownPending, 'terminal 결과 이전 외형이 부분 게시됐다.');
    assert(!packets.includes('query'), '정상 효과 Full이 불필요한 선행 Query를 생성했다.');
    npc.result(reply(op, 'Committed', initial.revision + 1n, effect, 102n));
    assert(!npc.ownPending && !inventory.busy && display.revision === initial.revision + 1n && latest.full.appearance.hair === appearance.hair + 10, '원자 효과 확정 뒤 자체·외부 잠금이 풀리지 않았다.');
    const rejected = open(); installNpc(full(rejected, display.revision, effect, 103n, appearance.hair + 10)); npc.result(reply(rejected, 'Rejected', display.revision, effect, 103n));
    assert(!npc.ownPending && !inventory.busy && !presentationId, '확정 거절이 표시 잠금을 남겼다.');
    assert(host.querySelector('#npc-status').textContent.includes('대화 단계가 바뀌었다'), '알려진 단계 거절을 한글로 설명하지 않았다.');
    const beforeFull = open(), beforeRequests = requests.length, beforeQueries = packets.filter(value => value === 'query').length;
    npc.result(reply(beforeFull, 'Committed', display.revision, effect, 104n));
    assert(npc.ownPending && requests.length === beforeRequests && packets.filter(value => value === 'query').length === beforeQueries, '정상 terminal 다음 같은 tick Full 전에 복구 Request를 선행했다.');
    installNpc(full(beforeFull, display.revision, effect, 104n, appearance.hair + 10));
    assert(!npc.ownPending && requests.length === beforeRequests, '같은 tick Full이 정상 작업을 끝내지 못하거나 불필요 Request를 보냈다.');
    const lostFull = open(); npc.result(reply(lostFull, 'Committed', display.revision, effect, 105n));
    await new Promise(resolve => setTimeout(resolve, 5250));
    assert(npc.ownPending && requests.length === beforeRequests && packets.filter(value => value === 'query').length === beforeQueries + 1 && packets.lastQuery?.openIntent?.operationId === lostFull, '실제 누락 Full을 제한 타이머에서 원래 ID Query 한 번으로 복구하지 않았다.');
    installNpc(full(lostFull, display.revision, effect, 106n, appearance.hair + 10));
    assert(!npc.ownPending && !inventory.busy, '조회 뒤 fresh Full이 작업과 자산 잠금을 해제하지 못했다.');
    await new Promise(resolve => setTimeout(resolve, 5250));
    assert(packets.filter(value => value === 'query').length === beforeQueries + 1 && requests.length === beforeRequests, 'fresh Full 완료 뒤 복구 타이머가 새 명령을 계속 보냈다.');
    const missing = open(); npc.result(reply(missing, 'NotFound', display.revision, effect, 107n));
    assert(npc.ownPending && !presentationId, 'NotFound가 원래 의미를 버리거나 표시 gate를 남겼다.');
    host.querySelector('#npc-retry').click(); assert(opens.at(-1).intent.operationId === missing && presentationId === missing, '명시 재시도가 새 작업 ID를 만들었다.');
    npc.session(generation + 1n, characterId); assert(npc.ownPending && presentationId === missing, '같은 캐릭터 재접속이 미확정 작업을 버렸다.');
    npc.project(baseline, [], false); npc.assets({ ...initial, revision: initial.revision + 1n, stats: effect }, undefined, true, false);
    installNpc({ ...full(empty, initial.revision + 1n, effect, 108n, appearance.hair + 10), sessionGeneration: generation + 1n });
    assert(packets.lastQuery?.openIntent?.operationId === missing && packets.lastQuery.sessionGeneration === generation + 1n, '재접속 복구가 원래 ID를 새 session fence로 조회하지 않았다.');
    npc.session(generation + 2n, crypto.randomUUID()); assert(!npc.ownPending && !presentationId, '다른 캐릭터에 과거 작업을 적용했다.');
    npc.clear(); inventory.clear(); assert(!presentationId, '퇴장이 표시 잠금을 남겼다.');
    return { actualPublicControllers: true, sameRevisionContactImmediate: true, terminalAndFullAtomic: true, noImmediateRequestRace: true, lostFullBoundedQueryAndTimerStop: true, noBusyCycle: true, rejectedAndNotFoundReleasePresentation: true, immutableRetry: true, sameCharacterPendingRestored: true, otherCharacterAndLeaveClear: true };
  } finally { npc.clear(); inventory.clear(); host.remove(); window.sirupSagaInventory = actual.inventory; window.sirupSagaNpc = actual.npc; }
}
