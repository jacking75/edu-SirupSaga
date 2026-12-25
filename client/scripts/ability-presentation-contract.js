export async function verifyAbilityPresentation() {
  const { AbilityController } = await import('/src/features/ability/controller.ts');
  const actual = window.sirupSagaAbility, initial = actual?.snapshot, inventory = window.sirupSagaInventory?.snapshot, baseline = window.sirupSagaWorld?.baseline;
  if (!initial || !inventory || !baseline) throw new Error('실제 능력·자산 상태가 필요하다.');
  const host = document.createElement('div'), layout = document.createElement('div'); layout.className = 'world-layout'; host.append(layout); host.hidden = true; document.body.append(host);
  const packets = [], requests = [], characterId = crypto.randomUUID(), generation = 1n, empty = '00000000-0000-0000-0000-000000000000';
  const key = { ...baseline, sessionGeneration: generation, characterId, serverTick: 100n };
  const base = { ...initial, ...key, operationId: empty, snapshotId: crypto.randomUUID(), chunkCount: 1, chunkIndex: 0, totalSkills: initial.skills.length, totalCooldowns: initial.cooldowns.length, totalBuffs: initial.buffs.length };
  let displayed, pendingId;
  const assert = (value, text) => { if (!value) throw new Error(text); };
  const { ContentStore } = await import('/src/game/state/ContentStore.ts');
  // CL02 이후 생성자: (host, ContentStore, { use, query, full }, changed, effect)
  const controller = new AbilityController(host, new ContentStore(), { use: value => packets.push({ kind: 'use', value }), query: value => packets.push({ kind: 'query', value }), full: value => requests.push(value) }, (_raw, display, id) => { displayed = display; pendingId = id; }, () => {});
  try {
    controller.session(generation, characterId); controller.project(baseline, [], false); controller.assets(inventory, inventory, true); controller.full(base);
    const deadline = performance.now() + 5000;
    while (host.querySelector('#ability-ap').disabled && performance.now() < deadline) await new Promise(resolve => setTimeout(resolve, 25));
    assert(!host.querySelector('#ability-ap').disabled, '새 능력 공개 회귀 인스턴스의 규칙·자산 준비가 끝나지 않았다.');
    assert(displayed?.snapshotId === base.snapshotId, '초기 능력 상태가 설치되지 않았다.');
    host.querySelector('#ability-ap').click(); const intent = packets.at(-1)?.value.intent;
    assert(intent && packets.length === 1 && packets[0].kind === 'use', '원래 능력 명령 송신 경계가 잘못됐다: ' + packets.map(packet => packet.kind).join(',') + '/count=' + packets.length);
    const nextStats = { ...inventory.stats, strength: inventory.stats.strength + 1, ap: inventory.stats.ap - 1, statsRevision: inventory.stats.statsRevision + 1n };
    const nextAssets = { ...inventory, stats: nextStats, skillRevision: inventory.skillRevision + 1n, serverTick: 101n };
    const next = { ...base, operationId: intent.operationId, snapshotId: crypto.randomUUID(), serverTick: 101n, baseStats: { ...base.baseStats, strength: base.baseStats.strength + 1, ap: base.baseStats.ap - 1 }, effectiveStats: nextStats, statsRevision: nextStats.statsRevision, skillRevision: nextAssets.skillRevision };
    controller.full(next); controller.assets(nextAssets, inventory, true);
    assert(displayed.snapshotId === base.snapshotId && pendingId === intent.operationId, 'terminal 이전 능력 효과가 부분 표시됐다.');
    const reply = { ...next, action: 0, accepted: true, status: 'Committed', code: 'Applied' };
    controller.result(reply);
    assert(!controller.ownPending && displayed.snapshotId === base.snapshotId && requests.length === 0, 'terminal 뒤 기존 표시 자산보다 능력이 먼저 표시되거나 불필요 Request를 보냈다.');
    controller.assets(nextAssets, nextAssets, true);
    assert(displayed.snapshotId === next.snapshotId && !pendingId, '같은 4revision의 표시 자산 뒤 능력이 원자 설치되지 않았다.');
    host.querySelector('#ability-ap').click(); const missing = packets.at(-1).value.intent;
    controller.result({ ...reply, operationId: missing.operationId, accepted: false, status: 'NotFound', code: 'NotFound' });
    assert(controller.ownPending && !pendingId, 'NotFound가 의미를 지우거나 표시 잠금을 남겼다.');
    host.querySelector('#ability-retry').click(); assert(packets.at(-1).value.intent.operationId === missing.operationId, '원래 작업 재시도가 새 ID를 만들었다.');
    controller.session(generation + 1n, characterId); controller.project(baseline, [], false); controller.assets(nextAssets, nextAssets, true);
    controller.full({ ...next, sessionGeneration: generation + 1n, operationId: empty, snapshotId: crypto.randomUUID(), serverTick: 102n });
    assert(packets.at(-1).kind === 'query' && packets.at(-1).value.intent.operationId === missing.operationId && packets.at(-1).value.sessionGeneration === generation + 1n, '같은 캐릭터 복구가 원래 의미를 새 fence로 조회하지 않았다.');
    controller.session(generation + 2n, crypto.randomUUID()); assert(!controller.ownPending && !pendingId, '다른 캐릭터에 과거 cast 의미를 연결했다.');
    return { originalUseBeforeQuery: true, fourRevisionPresentationAtomic: true, terminalNoImmediateRequest: true, notFoundRetrySameId: true, sameCharacterQueryFreshFence: true, otherCharacterDropsOldIntent: true };
  } finally { controller.dispose(); host.remove(); window.sirupSagaAbility = actual; }
}
