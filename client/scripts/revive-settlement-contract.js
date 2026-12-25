export async function verifyReviveSettlement() {
  const { WorldCombat } = await import('/src/features/world/combat.ts');
  const { WorldMovement } = await import('/src/features/world/movement.ts');
  const { InventoryController } = await import('/src/features/inventory/controller.ts');
  const { PHYSICS_VERSION } = await import('/src/features/world/physics.ts');
  const { ContentStore } = await import('/src/game/state/ContentStore.ts');
  const content = new ContentStore();
  const actual = { world: window.sirupSagaWorld, combat: window.sirupSagaCombat, inventory: window.sirupSagaInventory, movement: window.sirupSagaMovement };
  const baseline = actual.world?.baseline, snapshot = actual.inventory?.snapshot, authority = actual.movement?.authoritativeState;
  const preview = window.sirupSagaInspector?.preview;
  if (!baseline || !snapshot || !authority || !preview) throw new Error('실제 baseline·inventory·ack가 필요하다.');
  const host = document.createElement('div'), layout = document.createElement('div'); layout.className = 'world-layout'; host.append(layout); document.body.append(host);
  const viewport = document.createElement('div'); layout.append(viewport);
  const characterId = crypto.randomUUID(), generation = 1n, tick = actual.movement.serverTick;
  let inputs = 0, resumes = 0, intent, rulesReady = false;
  const movement = new WorldMovement(viewport, () => preview, () => inputs++, () => {}, () => {});
  let inventory;
  // CL02 이후 생성자: (host, ContentStore, 보내기 묶음, view hook)
  const combat = new WorldCombat(host, content, { attack: () => {}, pickup: () => {}, revive: value => { intent = value; }, pickupQuery: () => {} }, {
    recover: () => {}, world: { combat: () => {} }, alive: alive => movement.setAlive(alive), pauseMovement: () => { movement.pause(); inventory.pause(); },
    settleRevive: () => { resumes++; movement.resume(); inventory.resume(); } });
  inventory = new InventoryController(host, content, { use: () => {}, query: () => {}, full: () => {} }, (_snapshot, rules) => { rulesReady = Boolean(rules); });
  const identity = { ...baseline, characterId, sessionGeneration: generation, serverTick: tick, contentHash: baseline.contentHash };
  const stats = { ...snapshot.stats, hp: 0 };
  const emptyId = '00000000-0000-0000-0000-000000000000';
  const wait = () => new Promise(resolve => setTimeout(resolve, 160));
  const setup = () => {
    movement.session(generation); movement.project(baseline, actual.world.actors, false);
    movement.acknowledge({ ...identity, lastAcceptedInput: 0n, physicsVersion: PHYSICS_VERSION, state: { ...authority } });
    combat.session(generation, characterId); combat.project(baseline, actual.world.actors, false);
    inventory.session(generation, characterId); inventory.project(baseline, false);
    inventory.full({ ...identity, operationId: emptyId, snapshotId: crypto.randomUUID(), chunkIndex: 0, chunkCount: 1,
      totalItems: snapshot.items.length, revision: snapshot.revision, skillRevision: snapshot.skillRevision, effectRevision: snapshot.effectRevision, capacity: snapshot.capacity, stats, items: snapshot.items });
    combat.inventory({ ...snapshot, stats }, false);
    combat.full({ ...identity, operationId: emptyId, reason: 'baseline', inventoryRevision: snapshot.revision, skillRevision: snapshot.skillRevision, effectRevision: snapshot.effectRevision, stats,
      dropSnapshotId: crypto.randomUUID(), dropChunkIndex: 0, dropChunkCount: 1, drops: [] });
    host.querySelector('#revive-character').click();
    if (!intent || !inventory.busy) throw new Error('명시 부활이 이동·인벤토리를 pause하지 않았다.');
  };
  const reply = accepted => ({ ...identity, intentId: intent.intentId, accepted, code: accepted ? 'Revived' : 'ReviveUnavailable' });
  const assert = (value, text) => { if (!value) throw new Error(text); };
  try {
    await combat.whenRulesLoaded();
    // 늦은 규칙 fetch의 refresh가 정리 후 실제 페이지 diagnostics를 덮지 않도록 완료를 기다린다.
    const rulesDeadline = performance.now() + 3000;
    while (!rulesReady && performance.now() < rulesDeadline) await new Promise(resolve => setTimeout(resolve, 50));
    assert(rulesReady, 'public controller 규칙 로드를 완료하지 못했다.');
    setup();
    for (const changed of [{ intentId: crypto.randomUUID() }, { mapId: baseline.mapId + 1 }, { sessionGeneration: generation + 1n }, { ownerEpoch: baseline.ownerEpoch + 1n }]) {
      const result = combat.reviveResult({ ...reply(false), ...changed });
      assert(!result.handled && !result.accepted && resumes === 0 && inventory.busy, 'stale/unmatched 복귀가 pause를 해제했다.');
    }
    const rejected = combat.reviveResult(reply(false));
    assert(rejected.handled && !rejected.accepted && resumes === 1 && !inventory.busy, '현재 intent의 확정 거절이 pause를 남겼다.');
    const deadAt = inputs; await wait(); assert(inputs === deadAt, '거절 후 죽은 캐릭터가 이동했다.');
    host.querySelector('#revive-character').click();
    const accepted = combat.reviveResult(reply(true));
    assert(accepted.handled && accepted.accepted && resumes === 2 && !inventory.busy, '확정 부활 결과의 재개 경계가 다르다.');
    setup(); const beforeLeave = resumes;
    const whileLeaving = combat.reviveResult(reply(false), true);
    assert(whileLeaving.handled && !whileLeaving.accepted && resumes === beforeLeave && inventory.busy, '퇴장 중 확정 거절이 pause를 해제했다.');
    setup();
    const acceptedWhileLeaving = combat.reviveResult(reply(true), true);
    assert(acceptedWhileLeaving.handled && acceptedWhileLeaving.accepted && resumes === beforeLeave && inventory.busy, '퇴장 중 부활 승인이 pause를 해제했다.');
    return { publicControllerBoundary: true, matchedRejectedSettles: true, acceptedSettles: true, deadStillBlocked: true,
      wrongIntentMapSessionEpochIgnored: true, leaveRejectAndAcceptKeepPause: true };
  } finally {
    combat.clear(); inventory.clear(); movement.clear(); host.remove();
    window.sirupSagaWorld = actual.world; window.sirupSagaCombat = actual.combat; window.sirupSagaInventory = actual.inventory; window.sirupSagaMovement = actual.movement;
  }
}
