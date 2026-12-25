export async function verifyMovementRecovery() {
  const { WorldMovement } = await import('/src/features/world/movement.ts');
  const { WorldProjection } = await import('/src/features/world/projection.ts');
  const { WorldView } = await import('/src/features/world/view.ts');
  const { PHYSICS_VERSION } = await import('/src/features/world/physics.ts');
  const actual = window.sirupSagaWorld, actualMovement = window.sirupSagaMovement, authority = actualMovement?.authoritativeState;
  const preview = window.sirupSagaInspector?.preview, serverTick = window.sirupSagaMovement?.serverTick;
  if (!actual?.baseline || !authority || !preview || serverTick === undefined) throw new Error('실제 Gateway baseline·ack가 필요하다.');
  const panel = document.createElement('div');
  Object.assign(panel.style, { position: 'fixed', top: '0', left: '0', width: '300px', zIndex: '9999' }); document.body.append(panel);
  const view = new WorldView(panel, () => preview), host = view.viewportElement();
  const frames = []; let tick = serverTick, generation = 1n;
  const movement = new WorldMovement(host, () => preview, input => frames.push(input), () => {}, () => {});
  const baseline = { ...actual.baseline, chunkCount: 1 };
  let rendering;
  const world = new WorldProjection({ worldId: baseline.worldId, channelId: baseline.channelId, ownerEpoch: baseline.ownerEpoch, contentHash: baseline.contentHash },
    (key, actors, loading) => { rendering = { key, actors, loading }; view.show(key, actors, loading); movement.project(key, actors, loading); }, () => {});
  const wait = () => new Promise(resolve => setTimeout(resolve, 170));
  const key = (code, type = 'keydown') => host.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
  const ack = binding => movement.acknowledge({ ...binding, sessionGeneration: generation, serverTick: tick += 5n,
    lastAcceptedInput: 0n, physicsVersion: PHYSICS_VERSION, contentHash: binding.contentHash, state: { ...authority } });
  const snapshot = binding => world.snapshot({ ...binding, chunkIndex: 0, actors: actual.actors });
  const setup = () => { movement.session(generation); world.enter({ ...baseline, baselineId: baseline.baselineId + 100n }); snapshot(worldKey()); ack(worldKey()); host.focus(); };
  const worldKey = () => rendering.key;
  const assert = (condition, label) => { if (!condition) throw new Error(label); };
  try {
    setup(); key('ArrowRight'); await wait();
    assert(frames.some(frame => frame.horizontal === 1), '초기 방향키가 입력되지 않았다.');
    // release된 Space의 이전 jump intent는 새 baseline에서 재실행하지 않는다.
    key('Space'); key('Space', 'keyup');
    const replacement = { ...worldKey(), baselineId: worldKey().baselineId + 1n, snapshotId: crypto.randomUUID() };
    world.enter(replacement); const partialAt = frames.length; await wait();
    assert(rendering.loading && rendering.actors.length === 0 && frames.length === partialAt, '새 loading baseline에서 입력 또는 old actor를 허용했다.');
    assert(document.activeElement === host, '같은 맵 로딩이 viewport focus를 해제했다.');
    assert([...host.children].every(child => getComputedStyle(child).visibility === 'hidden'), '반쪽 scene 또는 actor label을 표시했다.');
    snapshot(replacement); const beforeAck = frames.length; await wait();
    assert(frames.length === beforeAck, '새 baseline full ack 전에 입력했다.');
    ack(replacement); const resumedAt = frames.length; await wait();
    assert(frames.slice(resumedAt).some(frame => frame.horizontal === 1), '같은 맵 복구가 physical held를 지웠다.');
    assert(frames.slice(resumedAt).every(frame => !frame.jump && !frame.dropThrough), '이전 jump intent를 재실행했다.');
    view.loadingPortal('포탈 전환 보호 검증');
    assert([...host.children].every(child => getComputedStyle(child).visibility === 'hidden'), '자식 visible이 명시 포탈 부모 숨김을 무효화했다.');
    view.completePortal();
    key('ArrowRight', 'keyup');
    for (const [label, change] of [
      ['map', { mapId: preview.maps.find(map => map.mapId !== baseline.mapId).mapId }],
      ['owner', { ownerEpoch: baseline.ownerEpoch + 1n }], ['content', { contentHash: baseline.contentHash + '-changed' }],
      ['instance', { instanceId: crypto.randomUUID() }], ['channel', { channelId: baseline.channelId + 1 }],
    ]) {
      movement.session(generation); movement.project(baseline, actual.actors, false); ack(baseline); host.focus(); key('ArrowRight');
      const changed = { ...baseline, ...change, baselineId: baseline.baselineId + 1n };
      movement.project(changed, [], true); movement.project(changed, actual.actors, false); ack(changed);
      const start = frames.length; await wait();
      assert(frames.slice(start).length && frames.slice(start).every(frame => frame.horizontal === 0), label + ' 변경에서 입력을 유지했다.');
    }
    movement.session(generation); movement.project(baseline, actual.actors, false); ack(baseline); host.focus(); key('ArrowRight'); movement.pause();
    movement.project(replacement, actual.actors, false); ack(replacement); const pausedAt = frames.length; await wait();
    assert(frames.length === pausedAt, '복구가 명시 pause를 해제했다.');
    movement.resume(); const neutralAt = frames.length; await wait();
    assert(frames.slice(neutralAt).every(frame => frame.horizontal === 0), 'pause 이후 방향키를 복원했다.');
    movement.session(generation); movement.project(baseline, actual.actors, false); ack(baseline); host.focus(); key('ArrowRight');
    host.blur(); movement.project(replacement, actual.actors, false); ack(replacement);
    const blurAt = frames.length; await wait(); assert(frames.slice(blurAt).every(frame => frame.horizontal === 0), 'blur 이후 입력을 복원했다.');
    generation = 2n; movement.session(generation); movement.project(baseline, actual.actors, false); ack(baseline); host.focus();
    const sessionAt = frames.length; await wait(); assert(frames.slice(sessionAt).every(frame => frame.horizontal === 0), '새 세션에 이전 키를 전달했다.');
    movement.requireAbilities(); movement.abilities(1n, 0n);
    const futureAck = { ...baseline, sessionGeneration: generation, serverTick: tick += 5n, lastAcceptedInput: 0n, physicsVersion: PHYSICS_VERSION, contentHash: baseline.contentHash, state: { ...authority }, speedPercent: 140, jumpPercent: 123, skillRevision: 1n, effectRevision: 1n };
    host.focus(); key('ArrowRight'); assert(!movement.acknowledge(futureAck), '미래 능력 revision ACK를 먼저 적용했다.');
    const heldForAbility = frames.length; await wait(); assert(frames.length === heldForAbility, '능력 효과 설치 전 속도 예측 입력을 생성했다.');
    movement.abilities(1n, 1n); const abilityApplied = frames.length; await wait(); assert(frames.slice(abilityApplied).some(frame => frame.horizontal === 1), '일치하는 능력 설치 뒤 physical held를 재개하지 못했다.');
    movement.pause(); assert(!movement.acknowledge({ ...futureAck, serverTick: tick += 5n, effectRevision: 2n }), '미래 효과 ACK를 보류하지 않았다.'); movement.abilities(1n, 2n);
    const abilityPaused = frames.length; await wait(); assert(frames.length === abilityPaused, '능력 ACK 확정이 명시 pause를 해제했다.');
    return { actualBaselinePublicBoundary: true, nativeRecoveryFocusPreserved: true, partialSceneHidden: true, portalParentHiddenRespected: true, sameMapHeldPreserved: true, partialAndPreAckBlocked: true, oldActorsRemoved: true,
      oldJumpIntentDiscarded: true, changedMapOwnerContentInstanceChannelNeutral: true, pauseStillBlocked: true, blurAndNewSessionNeutral: true, futureAbilityAckDeferred: true, matchingAbilityHeldResumes: true, abilityDoesNotUnpause: true };
  } finally { world.clear(); movement.clear(); panel.remove(); window.sirupSagaWorld = actual; window.sirupSagaMovement = actualMovement; }
}
