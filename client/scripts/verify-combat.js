async page => {
  // P05의 실제 UI와 typed wire가 편입된 뒤 실행한다. 서버 debug 쓰기는 사용하지 않는다.
  const assert = (value, message) => { if (!value) throw new Error(message); };
  const prepared = await page.evaluate(() => window.__sirupCombatPlayers);
  assert(prepared?.length === 2, '격리 DB 전투 fixture 준비 후 실행해야 한다.');
  await page.goto('http://127.0.0.1:25041/dev/');
  const ids = await page.evaluate(async () => (await import('/src/generated/protocol/PacketContract.ts')).PacketId);
  const players = [], contexts = [], proxyStates = [], errors = [], observedPages = [];
  let stage = 'combat-open';
  const checkpoint = async name => { stage = name; await page.evaluate(value => { window.sirupSagaVerificationStage = value; }, name); };
  const state = player => player.evaluate(() => window.sirupSagaCombat);
  const moveTo = async (player, x) => {
    await player.waitForFunction(() => window.sirupSagaMovement?.authoritativeState && window.sirupSagaWorld?.baseline && !window.sirupSagaWorld.loading && !window.sirupSagaInventory.loading);
    await player.bringToFront(); await player.locator('.world-viewport').focus();
    const current = await player.evaluate(() => window.sirupSagaMovement.authoritativeState.x / 256);
    const key = current > x ? 'ArrowLeft' : 'ArrowRight';
    await player.keyboard.down(key);
    try { await player.waitForFunction(({ x, left }) => window.sirupSagaMovement?.authoritativeState && (left ? window.sirupSagaMovement.authoritativeState.x / 256 <= x : window.sirupSagaMovement.authoritativeState.x / 256 >= x), { x, left: key === 'ArrowLeft' }, { timeout: 15000 }); }
    finally { await player.keyboard.up(key); }
    await player.locator('#attack-ranged').focus();
    await player.waitForFunction(() => window.sirupSagaMovement.authoritativeState.vx === 0);
  };
  const climbPlatform = async player => {
    if (!(await player.evaluate(() => window.sirupSagaMovement.authoritativeState.footholdId === 3))) {
      // sirupsaga-fixed-6(CL29)은 걷기 감속 미끄러짐이 커서 moveTo(450) 뒤 사다리 잡기 범위(±12px)를 지나칠 수 있다.
      // verify-npc.js처럼 사다리 옆(400/500)에서 ↑를 누른 채 사다리 쪽으로 걸어 지나가며 잡는다.
      const start = await player.evaluate(() => window.sirupSagaMovement.authoritativeState.x);
      await moveTo(player, start < 450 * 256 ? 400 : 500); await player.locator('.world-viewport').focus();
      const horizontal = (await player.evaluate(() => window.sirupSagaMovement.authoritativeState.x)) > 450 * 256 ? 'ArrowLeft' : 'ArrowRight';
      await player.keyboard.down('ArrowUp'); await player.keyboard.down(horizontal);
      try {
        try { await player.waitForFunction(() => window.sirupSagaMovement.authoritativeState.climbingId === 'ladder-1' || window.sirupSagaMovement.authoritativeState.footholdId === 3, undefined, { timeout: 8000 }); }
        finally { await player.keyboard.up(horizontal); }
        await player.waitForFunction(() => window.sirupSagaMovement.authoritativeState.footholdId === 3 && window.sirupSagaMovement.authoritativeState.y <= 100 * 256, undefined, { timeout: 8000 });
      } finally { await player.keyboard.up('ArrowUp'); await player.keyboard.up(horizontal); }
    }
    await player.locator('#attack-ranged').focus();
    await player.waitForFunction(() => window.sirupSagaMovement.authoritativeState.vx === 0 && window.sirupSagaMovement.authoritativeState.climbingId === null);
  };
  const descendPlatform = async player => {
    if (!(await player.evaluate(() => window.sirupSagaMovement.authoritativeState.footholdId === 3))) return;
    // 사다리와 겹치지 않는 발판에서 정상 drop-through 입력을 한다.
    await player.evaluate(() => { window.__sirupCombatMovementPhase = 'platform-move-to-600'; });
    await moveTo(player, 600); await player.locator('.world-viewport').focus();
    await player.evaluate(() => { window.__sirupCombatMovementPhase = 'platform-drop-start'; });
    await player.keyboard.down('ArrowDown'); await player.keyboard.down('Space');
    try { await player.waitForFunction(() => window.sirupSagaMovement.authoritativeState.dropRemaining > 0, undefined, { timeout: 5000 }); }
    finally { await player.keyboard.up('Space'); await player.keyboard.up('ArrowDown'); }
    await player.evaluate(() => { window.__sirupCombatMovementPhase = 'platform-drop-landing'; });
    await player.waitForFunction(() => window.sirupSagaMovement.authoritativeState.footholdId === 1 && window.sirupSagaMovement.authoritativeState.y >= 300 * 256);
    await player.evaluate(() => { window.__sirupCombatMovementPhase = 'platform-drop-complete'; });
  };
  const approachForRanged = async player => {
    await descendPlatform(player);
    const mob = await aliveMob(player);
    const x = await player.evaluate(() => window.sirupSagaMovement.authoritativeState.x / 256);
    let side = x <= mob.x ? -1 : 1;
    // 원거리 공격마다 추격으로 줄어든 실제 거리를 다시 벌린다.
    if (mob.x + side * 140 < -460 || mob.x + side * 140 > 820) side *= -1;
    const target = Math.max(-460, Math.min(820, mob.x + side * 140));
    await moveTo(player, target);
  };
  const aliveMob = async player => {
    await player.waitForFunction(() => window.sirupSagaWorld.actors.some(actor => actor.kind === 3 && actor.hp > 0), undefined, { timeout: 12000 });
    return player.evaluate(() => window.sirupSagaWorld.actors.find(actor => actor.kind === 3 && actor.hp > 0));
  };
  const attack = async (player, kind) => {
    await player.bringToFront();
    const mob = await aliveMob(player);
    await player.selectOption('#combat-target', `${mob.slot}:${mob.generation}`);
    const x = await player.evaluate(() => window.sirupSagaMovement.state.x / 256);
    await player.selectOption('#attack-direction', mob.x >= x ? '1' : '-1');
    const previous = (await state(player)).lastAttack?.attackId;
    await player.evaluate(() => { window.__sirupAttackTrace = { before: { baseline: window.sirupSagaWorld.baseline, loading: window.sirupSagaCombat.loading, inventoryLoading: window.sirupSagaInventory.loading, inventoryPending: Boolean(window.sirupSagaInventory.pending), meleeDisabled: document.querySelector('#attack-melee').disabled, rangedDisabled: document.querySelector('#attack-ranged').disabled, target: document.querySelector('#combat-target').value, status: document.querySelector('#combat-status').textContent } }; });
    await player.click(kind === 0 ? '#attack-melee' : '#attack-ranged');
    await player.evaluate(() => { window.__sirupAttackTrace.after = { baseline: window.sirupSagaWorld.baseline, loading: window.sirupSagaCombat.loading, status: document.querySelector('#combat-status').textContent }; });
    await player.waitForFunction(previous => window.sirupSagaCombat.lastAttack?.attackId && window.sirupSagaCombat.lastAttack.attackId !== previous, previous, { timeout: 5000 });
    return (await state(player)).lastAttack;
  };
  const equipBow = async player => {
    await player.bringToFront(); await player.click('[data-inventory-category="1"]');
    const bow = await player.evaluate(() => window.sirupSagaInventory.snapshot.items.find(item => item.itemId === 1452000 && item.slot > 0));
    assert(bow, '격리 DB가 준비한 실제 활이 가방에 없다.');
    await player.click(`.inventory-slot[data-instance="${bow.instanceId}"]`); await player.click('#inventory-equip');
    await player.waitForFunction(() => !window.sirupSagaInventory.pending && !window.sirupSagaInventory.loading && window.sirupSagaInventory.snapshot.items.some(item => item.itemId === 1452000 && item.slot === -11));
  };
  const waitPickup = (player, previous, dropId) => player.waitForFunction(({ previous, dropId }) => {
    const reply = window.sirupSagaCombat.lastPickup, inventory = window.sirupSagaInventory;
    return reply && reply.operationId !== previous && reply.dropId === dropId && ['Committed', 'Rejected'].includes(reply.status) &&
      inventory.snapshot && !inventory.loading && inventory.snapshot.serverTick >= reply.serverTick;
  }, { previous, dropId }, { timeout: 15000 });
  const create = async number => {
    await checkpoint(`combat-player-${number}-fixture-bind`);
    const credentials = prepared[number - 1]; let player;
    for (const context of page.context().browser().contexts()) for (const candidate of context.pages())
      if (await candidate.evaluate(role => window.__sirupCombatRole === role, credentials.role).catch(() => false)) player = candidate;
    assert(player, '준비된 전투 브라우저를 찾지 못했다.');
    const context = player.context();
    contexts.push(context);
    const proxy = { offset: 0, lastHeader: 0, attack: undefined, replay: undefined, sentAttacks: [], receivedAttacks: [], receivedHeaders: [] };
    proxyStates.push(proxy);
    await player.routeWebSocket('**/ws', route => {
      const server = route.connectToServer();
      server.onMessage(message => {
        if (typeof message !== 'string') {
          const view = new DataView(message.buffer, message.byteOffset, message.byteLength);
          proxy.receivedHeaders.push({ packetId: view.getUint16(4, true), sequence: view.getUint32(8, true) });
          proxy.receivedHeaders = proxy.receivedHeaders.slice(-24);
          if (view.getUint16(4, true) === ids.AttackResult) { proxy.receivedAttacks.push(Array.from(message)); proxy.receivedAttacks = proxy.receivedAttacks.slice(-12); }
        }
        route.send(message);
      });
      route.onMessage(message => {
        if (typeof message === 'string') { server.send(message); return; }
        const view = new DataView(message.buffer, message.byteOffset, message.byteLength);
        view.setUint32(8, view.getUint32(8, true) + proxy.offset, true);
        proxy.lastHeader = view.getUint32(8, true);
        if (view.getUint16(4, true) === ids.AttackUse) { proxy.attack = message.constructor.from(message); proxy.sentAttacks.push(Array.from(message)); proxy.sentAttacks = proxy.sentAttacks.slice(-12); }
        server.send(message);
      });
      proxy.replay = () => {
        assert(proxy.attack, '재전송할 실제 공격 패킷이 없다.');
        const replay = proxy.attack.constructor.from(proxy.attack);
        proxy.offset++;
        new DataView(replay.buffer, replay.byteOffset, replay.byteLength).setUint32(8, ++proxy.lastHeader, true);
        server.send(replay);
      };
    });
    player.on('pageerror', error => errors.push(error.message));
    observedPages.push(player);
    await player.reload(); await player.bringToFront();
    await player.waitForFunction(() => Boolean(window.sirupSagaInspector));
    await player.fill('#account-name', credentials.username); await player.fill('#account-password', credentials.password);
    await checkpoint(`combat-player-${number}-login`);
    await player.locator('#account-form button[type="submit"]').click();
    await player.waitForFunction(() => !document.querySelector('#world-controls').hidden);
    await player.selectOption('#world-select', '1');
    await player.waitForFunction(() => document.querySelector('#character-select').options.length > 1);
    await player.selectOption('#character-select', credentials.characterId);
    await checkpoint(`combat-player-${number}-enter`);
    await player.check('input[name="channel"][value="1"]'); await player.click('#enter-world');
    await player.waitForFunction(() => window.sirupSagaMovement?.state && window.sirupSagaCombat?.stats && !window.sirupSagaWorld.loading);
    await player.waitForFunction(() => window.sirupSagaInventory?.snapshot && !window.sirupSagaInventory.loading);
    const sword = await player.evaluate(() => window.sirupSagaInventory.snapshot.items.find(item => item.slot === -11));
    assert(sword?.itemId === 1302000, '원본 시작 검이 장착되어 있지 않다.');
    await player.click(`.inventory-slot[data-instance="${sword.instanceId}"]`); await player.click('#inventory-unequip');
    await player.waitForFunction(() => !window.sirupSagaInventory.pending && !window.sirupSagaInventory.loading && !window.sirupSagaInventory.snapshot.items.some(item => item.slot === -11));
    if (number === 2) await equipBow(player);
    await climbPlatform(player);
    players.push({ page: player, credentials }); return player;
  };
  try {
    const first = await create(1), second = await create(2);
    await checkpoint('combat-shared-contribution');
    await descendPlatform(first);
    await moveTo(first, 350);
    const mob = await aliveMob(first);
    await moveTo(first, mob.x - 80);
    let contribution;
    for (let attempt = 0; attempt < 8; attempt++) {
      contribution = await attack(first, 0);
      if (contribution.accepted && contribution.damage > 0) break;
      await first.waitForTimeout(550);
    }
    assert(contribution?.accepted && contribution.damage > 0 && !contribution.killed, '첫 플레이어의 근접 피해 기여가 없다.');
    await first.locator('.world-panel').screenshot({ path: '.runtime/P05-combat-melee.png' });
    await climbPlatform(first);
    await approachForRanged(second);
    let killed;
    for (let attempt = 0; attempt < 10; attempt++) {
      await approachForRanged(second);
      const result = await attack(second, 1);
      if (result.killed) { killed = result; break; }
      await second.waitForTimeout(550);
    }
    assert(killed?.accepted && killed.damage > 0, '두 번째 플레이어의 원거리 처치가 없다.');
    await first.waitForFunction(() => window.sirupSagaCombat.rewardIds.length === 1);
    await second.waitForFunction(() => window.sirupSagaCombat.rewardIds.length === 1);
    const firstReward = await state(first), secondReward = await state(second);
    assert(firstReward.stats.exp > 0n && secondReward.stats.exp > 0n, '같은 몹의 두 피해 기여자에게 경험치가 확정되지 않았다.');
    await second.locator('.world-panel').screenshot({ path: '.runtime/P05-combat-reward.png' });
    await checkpoint('combat-kill-replay');
    const beforeReplay = { exp: secondReward.stats.exp.toString(), level: secondReward.stats.level, revision: secondReward.stats.statsRevision.toString() };
    proxyStates[1].replay();
    await second.waitForTimeout(600);
    const replayed = await state(second);
    assert(replayed.stats.exp.toString() === beforeReplay.exp && replayed.stats.level === beforeReplay.level && replayed.stats.statsRevision.toString() === beforeReplay.revision && replayed.rewardIds.length === 1, '같은 kill 공격 재실행으로 보상이 중복됐다.');
    await climbPlatform(second);
    await equipBow(first);
    let currency = firstReward.drops.find(drop => drop.isMesos && drop.quantity > 0n);
    let additionalCurrencyKills = 0;
    if (!currency) {
      await checkpoint('combat-positive-currency-hunt');
      // 원본 메소 범위의 0은 정상 결과다. owner 검증용 드롭만 정상 사냥으로 확보한다.
      await climbPlatform(second);
      const huntDeadline = Date.now() + 120000;
      const checkHuntDeadline = () => assert(Date.now() < huntDeadline, '양수 메소 확보의 2분 제한을 넘겼다.');
      for (let hunt = 0; hunt < 10 && !currency; hunt++) {
        checkHuntDeadline();
        await approachForRanged(first);
        checkHuntDeadline();
        const previousRewards = (await state(first)).rewardIds.length;
        let extraKill;
        for (let hit = 0; hit < 12; hit++) {
          checkHuntDeadline();
          await approachForRanged(first);
          const outcome = await attack(first, 1);
          checkHuntDeadline();
          if (outcome.killed) { extraKill = outcome; break; }
          await first.waitForTimeout(550);
          checkHuntDeadline();
        }
        assert(extraKill?.accepted, '추가 정상 사냥에서 처치를 확정하지 못했다.');
        additionalCurrencyKills++;
        await first.waitForFunction(previous => window.sirupSagaCombat.rewardIds.length > previous, previousRewards, { timeout: Math.min(5000, Math.max(1, huntDeadline - Date.now())) });
        checkHuntDeadline();
        currency = (await state(first)).drops.find(drop => drop.isMesos && drop.quantity > 0n && drop.ownerUntil > BigInt(Date.now()));
      }
      assert(currency, '최대 10회 추가 처치 안에 양수 메소 드롭을 얻지 못했다.');
    }
    await checkpoint('combat-owner-protection');
    assert(currency, '확정된 메소 드롭이 없다.');
    assert(players.some(player => player.credentials.characterId === currency.ownerCharacterId), '드롭 owner가 해당 전투 참가자와 다르다.');
    const nonOwner = players.find(player => player.credentials.characterId !== currency.ownerCharacterId).page;
    await descendPlatform(nonOwner);
    await moveTo(nonOwner, currency.x);
    await nonOwner.selectOption('#drop-select', currency.dropId);
    const previousOwnerPickup = (await state(nonOwner)).lastPickup?.operationId;
    await nonOwner.click('#pickup-drop');
    await waitPickup(nonOwner, previousOwnerPickup, currency.dropId);
    assert(!(await state(nonOwner)).lastPickup.accepted, 'owner 보호 기간에 다른 캐릭터가 드롭을 주웠다.');
    await climbPlatform(second);
    await checkpoint('combat-level-up');
    for (let hunt = 0; hunt < 10 && (await state(first)).stats.level < 2; hunt++) {
      await approachForRanged(first);
      for (let hit = 0; hit < 12; hit++) {
        await approachForRanged(first);
        const outcome = await attack(first, 1);
        if (outcome.killed) break;
        await first.waitForTimeout(550);
      }
      await first.waitForTimeout(300);
    }
    assert((await state(first)).stats.level >= 2, '실제 반복 사냥으로 레벨이 증가하지 않았다.');
    await checkpoint('combat-pickup-race');
    await climbPlatform(first); await climbPlatform(second);
    await first.waitForFunction(deadline => Date.now() >= Number(deadline) + 100, currency.ownerUntil.toString(), { timeout: 35000, polling: 100 });
    await descendPlatform(first); await descendPlatform(second);
    await moveTo(first, currency.x); await moveTo(second, currency.x);
    await first.selectOption('#drop-select', currency.dropId); await second.selectOption('#drop-select', currency.dropId);
    const previousFirstPickup = (await state(first)).lastPickup?.operationId;
    const previousSecondPickup = (await state(second)).lastPickup?.operationId;
    await Promise.all([first.click('#pickup-drop'), second.click('#pickup-drop')]);
    await waitPickup(first, previousFirstPickup, currency.dropId);
    await waitPickup(second, previousSecondPickup, currency.dropId);
    assert(Number((await state(first)).lastPickup.accepted) + Number((await state(second)).lastPickup.accepted) === 1, '동일 드롭 경합의 확정 성공이 정확히 한 번이 아니다.');
    await climbPlatform(second);
    await checkpoint('combat-contact-death');
    // 몹 쪽으로 걷다가 접촉으로 쓰러지면 목표 x에 닿지 못한다. 이 단계의 목적이 접촉 사망이므로 그때는 이동 시간 초과를 무시한다.
    const threatening = await aliveMob(first); await moveTo(first, threatening.x).catch(async error => { if ((await first.evaluate(() => window.sirupSagaCombat.stats.hp)) !== 0) throw error; });
    await first.waitForFunction(() => window.sirupSagaCombat.stats.hp === 0, undefined, { timeout: 20000 });
    assert(await first.locator('#attack-melee').isDisabled(), '사망 상태에서 공격할 수 있다.');
    await first.locator('.world-panel').screenshot({ path: '.runtime/P05-combat-death.png' });
    await checkpoint('combat-explicit-revive');
    await first.click('#revive-character');
    await first.waitForFunction(() => window.sirupSagaCombat?.stats?.hp > 0 && !window.sirupSagaCombat.loading &&
      window.sirupSagaMovement?.authoritativeState && !window.sirupSagaWorld.loading &&
      window.sirupSagaInventory?.snapshot && !window.sirupSagaInventory.loading);
    assert((await first.locator('#combat-hud').textContent()).includes('Lv.'), '경험치·레벨 HUD가 없다.');
    await first.locator('.world-panel').screenshot({ path: '.runtime/P05-combat-revive.png' });
    const persisted = await state(first);
    await checkpoint('combat-saved-leave');
    let savedStats;
    for (const player of players) {
      await player.page.click('#leave-world');
      await player.page.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다'));
      if (player.page === first) {
        const saved = await first.evaluate(async characterId => (await (await fetch('/api/characters')).json()).find(character => character.characterId === characterId).state, player.credentials.characterId);
        assert(typeof saved.exp === 'string' && typeof saved.mesos === 'string' && typeof saved.statsRevision === 'string', 'API 성장 int64가 문자열 계약과 다르다.');
        assert(saved.level === persisted.stats.level && saved.exp === persisted.stats.exp.toString() && saved.mesos === persisted.stats.mesos.toString(), '퇴장 저장이 확정된 성장·메소를 덮었다.');
        savedStats = { ...persisted.stats };
        for (const field of ['level', 'job', 'exp', 'mesos', 'hp', 'mp', 'maxHp', 'maxMp', 'ap', 'sp', 'strength', 'dexterity', 'intelligence', 'luck', 'statsRevision']) savedStats[field] = saved[field];
      }
      await player.page.waitForFunction(() => !document.querySelector('#logout-account').disabled);
      await player.page.click('#logout-account');
      await player.page.waitForFunction(() => document.querySelector('#world-controls').hidden);
    }
    await page.evaluate(value => { window.__sirupCombatCredentials = value; }, { ...players[0].credentials, savedStats });
    assert(errors.length === 0, '브라우저 예외가 있다.');
    return { actualMeleeAndRanged: true, sharedMobContributors: 2, killAttackReplayNoDuplicateReward: true, additionalCurrencyKills, dropOwnerProtection: true, contendedPickupExactlyOne: true, levelUpHud: true, contactDeath: true, explicitRevive: true, savedLeave: true, restartCredentialsInEphemeralMemory: true, pageErrors: 0 };
  } catch (error) {
    const diagnostics = [];
    for (let index = 0; index < observedPages.length; index++) {
      const player = observedPages[index], proxy = proxyStates[index];
      if (!player.isClosed()) diagnostics.push(await player.evaluate(async packets => {
        const { decodePacket } = await import('/src/generated/protocol/PacketContract.ts');
        const { AttackUse } = await import('/src/generated/protocol/AttackUse.ts');
        const { AttackResult } = await import('/src/generated/protocol/AttackResult.ts');
        const sent = packets.sent.map(bytes => { const packet = decodePacket(new Uint8Array(bytes).buffer), value = AttackUse.deserialize(packet.body); return { sequence: packet.sequence, mapId: value.mapId, baselineId: value.baselineId, ownerEpoch: value.ownerEpoch, sessionGeneration: value.sessionGeneration, attackSequence: value.attackSequence, targetSlot: value.targetSlot, targetGeneration: value.targetGeneration, kind: value.kind, direction: value.direction }; });
        const received = packets.received.map(bytes => { const packet = decodePacket(new Uint8Array(bytes).buffer), value = AttackResult.deserialize(packet.body); return { sequence: packet.sequence, mapId: value.mapId, baselineId: value.baselineId, ownerEpoch: value.ownerEpoch, sessionGeneration: value.sessionGeneration, sourceSlot: value.sourceSlot, sourceGeneration: value.sourceGeneration, kind: value.kind, accepted: value.accepted, code: value.code, tick: value.serverTick, damage: value.damage }; });
        return {
      entryStatus: document.querySelector('#entry-status')?.textContent,
      pathname: location.pathname, readyState: document.readyState, appPresent: Boolean(document.querySelector('#app')),
      hasFocus: document.hasFocus(), hidden: document.hidden,
      loading: window.sirupSagaWorld?.loading,
      mapId: window.sirupSagaMovement?.mapId,
      position: window.sirupSagaMovement?.authoritativeState,
      currentBaseline: window.sirupSagaWorld?.baseline,
      attackTrace: window.__sirupAttackTrace,
      movementPhase: window.__sirupCombatMovementPhase,
      combatStatus: document.querySelector('#combat-status')?.textContent,
      attackWire: { sent, received, receivedHeaders: packets.headers },
      combat: window.sirupSagaCombat && { stats: window.sirupSagaCombat.stats, dropCount: window.sirupSagaCombat.drops?.length, rewardCount: window.sirupSagaCombat.rewardIds?.length, lastAttack: window.sirupSagaCombat.lastAttack, lastPickup: window.sirupSagaCombat.lastPickup }
        };
      }, { sent: proxy.sentAttacks, received: proxy.receivedAttacks, headers: proxy.receivedHeaders }).catch(() => ({ unavailable: true })));
    }
    throw new Error('P05_BROWSER_DIAGNOSTIC:' + JSON.stringify({ stage, errorName: error.name, error: error.message.split('\n')[0], pageErrors: errors.map(message => message.split('\n')[0]), pages: diagnostics }, (_, value) => typeof value === 'bigint' ? value.toString() : value));
  } finally { for (const context of contexts) await context.close(); }
}
