async page => {
  const assert = (value, message) => { if (!value) throw new Error(message); };
  const context = await page.context().browser().newContext({ viewport: { width: 1440, height: 1100 } });
  const wireHeaders = [];
  let leaving = false, postLeaveInputs = 0, postLeaveCommands = 0;
  await context.routeWebSocket('**/ws', route => {
    const server = route.connectToServer(); server.onMessage(message => route.send(message));
    route.onMessage(message => {
      if (typeof message !== 'string') {
        const header = new DataView(message.buffer, message.byteOffset, message.byteLength);
        const packetId = header.getUint16(4, true), sequence = header.getUint32(8, true);
        if (packetId === 8) leaving = true;
        if (leaving) {
          if (packetId === 16) postLeaveInputs++;
          if ([15, 16, 18, 20, 23, 25].includes(packetId)) postLeaveCommands++;
          wireHeaders.push({ packetId, sequence });
          if (wireHeaders.length > 12) wireHeaders.shift();
        }
      }
      server.send(message);
    });
  });
  const player = await context.newPage();
  let stage = 'labels-register';
  try {
    await player.goto('http://127.0.0.1:25041/dev/'); await player.bringToFront();
    await player.waitForFunction(() => Boolean(window.sirupSagaInspector));
    const suffix = Date.now().toString(36);
    await player.fill('#account-name', 'label_' + suffix);
    await player.fill('#account-password', await player.evaluate(() => crypto.randomUUID()));
    await player.check('#account-eula'); await player.click('#register-account');
    await player.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('계정을 등록했다'));
    stage = 'labels-login-create';
    await player.locator('#account-form button[type="submit"]').click();
    await player.waitForFunction(() => !document.querySelector('#world-controls').hidden);
    await player.selectOption('#world-select', '1');
    await player.waitForFunction(() => !document.querySelector('#create-character').disabled);
    await player.fill('#character-name', '가독' + suffix); await player.locator('#character-form button[type="submit"]').click();
    await player.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('캐릭터를 생성했다'));
    const characterId = await player.locator('#character-select option').nth(1).getAttribute('value');
    await player.selectOption('#character-select', characterId);
    await player.check('input[name="channel"][value="2"]'); await player.click('#enter-world');
    await player.waitForFunction(() => window.sirupSagaMovement?.authoritativeState && window.sirupSagaCombat?.stats && !window.sirupSagaWorld.loading);
    const hashes = await player.evaluate(async () => ({
      api: (await (await fetch('/api/content/preview')).json()).contentHash,
      browser: window.sirupSagaInspector.preview.contentHash,
      baseline: window.sirupSagaWorld.baseline.contentHash,
      evidenceStatus: (await fetch('/api/content/evidence/runtime-content-cards')).status
    }));
    assert(hashes.api === hashes.browser && hashes.api === hashes.baseline && hashes.evidenceStatus === 200, '콘텐츠 hash 왕복 또는 완료근거 API가 다르다.');
    stage = 'labels-nearby-actors';
    await player.locator('.world-viewport').focus(); await player.keyboard.down('ArrowRight');
    await player.waitForFunction(() => window.sirupSagaMovement.authoritativeState.x / 256 >= 250, undefined, { timeout: 10000 });
    await player.keyboard.up('ArrowRight'); await player.locator('#attack-ranged').focus();
    await player.waitForFunction(() => window.sirupSagaMovement.authoritativeState.vx === 0);
    await player.waitForFunction(() => window.sirupSagaWorld.actors.some(actor => actor.kind === 3 && actor.hp > 0 && Math.abs(actor.x - window.sirupSagaMovement.authoritativeState.x / 256) <= 20), undefined, { timeout: 30000 });
    stage = 'labels-melee-damage';
    for (let attempt = 0; attempt < 8; attempt++) {
      const mob = await player.evaluate(() => window.sirupSagaWorld.actors.find(actor => actor.kind === 3 && actor.hp > 0));
      await player.selectOption('#combat-target', `${mob.slot}:${mob.generation}`);
      await player.selectOption('#attack-direction', mob.x >= await player.evaluate(() => window.sirupSagaMovement.authoritativeState.x / 256) ? '1' : '-1');
      const previous = await player.evaluate(() => window.sirupSagaCombat.lastAttack?.attackId);
      await player.click('#attack-melee');
      await player.waitForFunction(previous => window.sirupSagaCombat.lastAttack?.attackId !== previous, previous);
      if (await player.evaluate(() => window.sirupSagaCombat.lastAttack.accepted && window.sirupSagaCombat.lastAttack.damage > 0)) break;
      await player.waitForTimeout(550);
    }
    const visible = await player.evaluate(() => {
      const viewport = document.querySelector('.world-viewport').getBoundingClientRect();
      const bounds = selector => [...document.querySelectorAll(selector)].map(element => element.getBoundingClientRect()).filter(rect => rect.left < viewport.right && rect.right > viewport.left && rect.top < viewport.bottom && rect.bottom > viewport.top);
      const names = bounds('.world-actor-name'), damages = bounds('.world-damage');
      const overlap = (first, second) => first.left < second.right && first.right > second.left && first.top < second.bottom && first.bottom > second.top;
      return { nameCount: names.length, damageCount: damages.length,
        nameOverlap: names.some((first, index) => names.slice(index + 1).some(second => overlap(first, second))),
        damageNameOverlap: damages.some(damage => names.some(name => overlap(damage, name))) };
    });
    assert(visible.nameCount >= 3 && visible.damageCount > 0 && !visible.nameOverlap && !visible.damageNameOverlap, '이름 또는 피해 숫자의 bounding rect가 겹친다.');
    await player.locator('.world-panel').screenshot({ path: '.runtime/P05-combat-labels.png' });
    stage = 'movement-pause-contract';
    const pause = await player.evaluate(async () => (await import('/scripts/movement-pause-contract.js')).verifyMovementPause());
    assert(pause.runningInputs > 0 && pause.afterSameBaseline === 0 && pause.afterNewBaseline === 0 && pause.resumedInputs > 0 && pause.whilePartial === 0 && pause.recoveries === 1 && pause.duringRecovery === 0 && pause.recoveredInputs > 0, 'MOVEMENT_PAUSE_DIAGNOSTIC:' + JSON.stringify(pause));
    await player.waitForFunction(() => Boolean(window.sirupSagaMovement?.authoritativeState));
    stage = 'labels-saved-leave';
    await player.click('#leave-world'); await player.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다') || document.querySelector('#entry-status').textContent.includes('연결이 끊겼다'), undefined, { timeout: 5000 });
    assert(postLeaveCommands === 0, 'LeaveWorld 뒤 새 월드 명령을 다시 생성했다.');
    assert((await player.locator('#entry-status').textContent()).includes('퇴장 저장을 확정했다'), '저장 퇴장 확인 전에 연결이 종료됐다.');
    await player.waitForFunction(() => !document.querySelector('#logout-account').disabled);
    await player.click('#logout-account'); await player.waitForFunction(() => document.querySelector('#world-controls').hidden);
    return { actualGatewayRender: true, contentHashRoundTrip: hashes.api, runtimeEvidenceApi: true, pauseContract: pause, nearbyActors: visible.nameCount, nameBoundsDoNotOverlap: true, damageAboveNames: true, postLeaveInputs, postLeaveCommands, savedLeaveAndLogout: true };
  } catch (error) {
    const diagnostic = await player.evaluate(() => ({ entryStatus: document.querySelector('#entry-status')?.textContent, combatStatus: document.querySelector('#combat-status')?.textContent,
      position: window.sirupSagaMovement?.authoritativeState, actors: window.sirupSagaWorld?.actors.map(actor => ({ kind: actor.kind, x: actor.x, y: actor.y, hp: actor.hp })) })).catch(() => ({ unavailable: true }));
    throw new Error('P05_BROWSER_DIAGNOSTIC:' + JSON.stringify({ stage, errorName: error.name, error: error.message.split('\n')[0], postLeaveInputs, postLeaveCommands, wireHeaders, pages: [diagnostic] }));
  } finally { await context.close(); }
}
