export async function verifyMovementPause() {
    const { WorldMovement } = await import('/src/features/world/movement.ts');
    const { PHYSICS_VERSION } = await import('/src/features/world/physics.ts');
    const baseline = window.sirupSagaWorld?.baseline;
    const actors = window.sirupSagaWorld?.actors;
    const authority = window.sirupSagaMovement?.authoritativeState;
    const tick = window.sirupSagaMovement?.serverTick;
    const preview = window.sirupSagaInspector?.preview;
    if (!baseline || !actors || !authority || tick === undefined || !preview) throw new Error('실제 Gateway baseline과 이동 ack가 필요하다.');
    const host = document.createElement('div');
    host.hidden = true; document.body.append(host);
    let sends = 0, recoveries = 0;
    const movement = new WorldMovement(host, () => preview, () => sends++, () => {}, () => recoveries++);
    const wait = () => new Promise(resolve => setTimeout(resolve, 220));
    const ack = key => ({ ...key, sessionGeneration: 1n, serverTick: tick + BigInt(sends + 1), lastAcceptedInput: 0n, physicsVersion: PHYSICS_VERSION, contentHash: key.contentHash, state: { ...authority } });
    try {
      movement.session(1n); movement.project(baseline, actors, false); movement.acknowledge(ack(baseline));
      await wait();
      const runningInputs = sends;
      movement.pause(); const pausedAt = sends;
      movement.project(baseline, actors, false);
      await wait();
      const afterSameBaseline = sends - pausedAt;
      movement.project(undefined, [], true);
      const next = { ...baseline, baselineId: baseline.baselineId + 1n };
      movement.project(next, actors, true); movement.acknowledge(ack(next));
      movement.project(next, actors, false);
      const installedAt = sends; await wait();
      const afterNewBaseline = sends - installedAt;
      movement.resume(); const resumedAt = sends; await wait();
      const resumedInputs = sends - resumedAt;
      movement.pause(); movement.project(next, actors, true); movement.resume();
      const partialAt = sends; await wait();
      const whilePartial = sends - partialAt;
      movement.session(1n); movement.project(baseline, actors, false); movement.acknowledge(ack(baseline));
      const deadline = performance.now() + 9000;
      while (!recoveries && performance.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50));
      const recoveryAt = sends;
      movement.project(baseline, actors, false); await wait();
      const duringRecovery = sends - recoveryAt;
      movement.project(undefined, [], true); movement.project(next, actors, true); movement.acknowledge(ack(next));
      movement.project(next, actors, false); const recoveredAt = sends; await wait();
      return { actualBaseline: true, runningInputs, afterSameBaseline, afterNewBaseline, resumedInputs, whilePartial,
        recoveries, duringRecovery, recoveredInputs: sends - recoveredAt };
    } finally { movement.clear(); host.remove(); }
}
