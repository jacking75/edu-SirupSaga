async page => {
  const assert = (value, message) => { if (!value) throw new Error(message); };
  await page.goto('http://127.0.0.1:25041/dev/');
  const ids = await page.evaluate(async () => (await import('/src/generated/protocol/PacketContract.ts')).PacketId);
  const contexts = [], players = [], errors = [];
  let droppedInputs = 0, duplicateInput = false, outboundOffset = 0;
  let lossBudget = 0, duplicateNext = false;
  let nativeHiddenObserved = false;
  const waitState = async (player, predicate, timeout = 12000) => {
    try { await player.waitForFunction(predicate, undefined, { timeout }); }
    catch (error) {
      const diagnostic = await player.evaluate(() => JSON.stringify({ movement: window.sirupSagaMovement, world: window.sirupSagaWorld, status: document.querySelector('#entry-status')?.textContent }, (_, value) => typeof value === 'bigint' ? value.toString() : value));
      throw new Error(`${String(predicate)}: ${error.message}\n${diagnostic}`);
    }
  };
  const moveTo = async (player, target) => {
    await player.bringToFront();
    await player.locator('.world-viewport').focus();
    const x = await player.evaluate(() => window.sirupSagaMovement.state.x / 256);
    const key = target < x ? 'ArrowLeft' : 'ArrowRight';
    await player.keyboard.down(key);
    try { await player.waitForFunction(({ target, left }) => left ? window.sirupSagaMovement.state.x / 256 <= target : window.sirupSagaMovement.state.x / 256 >= target, { target, left: key === 'ArrowLeft' }, { timeout: 15000 }); }
    catch (error) {
      const state = await player.evaluate(() => JSON.stringify({ motion: window.sirupSagaMovement, hidden: document.hidden, status: document.querySelector('#entry-status').textContent }, (_, value) => typeof value === 'bigint' ? value.toString() : value));
      throw new Error(`목표 x${target} 이동: ${error.message}\n${state}`);
    }
    finally { await player.keyboard.up(key); }
  };
  const create = async number => {
    const context = await page.context().browser().newContext({ viewport: { width: 1440, height: 1100 } });
    contexts.push(context);
    if (number === 1) await context.routeWebSocket('**/ws', route => {
      const server = route.connectToServer();
      server.onMessage(message => { void page.waitForTimeout(100).then(() => route.send(message)).catch(() => {}); });
      route.onMessage(message => {
        if (typeof message === 'string') { server.send(message); return; }
        const bytes = message, view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const packetId = view.getUint16(4, true);
        view.setUint32(8, view.getUint32(8, true) + outboundOffset, true);
        if (packetId === ids.MoveInput && lossBudget > 0) { lossBudget--; droppedInputs++; return; }
        server.send(bytes);
        if (packetId === ids.MoveInput && duplicateNext) {
          duplicateNext = false; duplicateInput = true; outboundOffset++;
          const duplicate = bytes.constructor.from(bytes);
          new DataView(duplicate.buffer, duplicate.byteOffset, duplicate.byteLength).setUint32(8, view.getUint32(8, true) + 1, true);
          server.send(duplicate);
        }
      });
    });
    const player = await context.newPage();
    player.on('pageerror', error => errors.push(error.message));
    await player.goto('http://127.0.0.1:25041/dev/');
    await player.waitForFunction(() => Boolean(window.sirupSagaInspector));
    const suffix = Date.now().toString(36) + number;
    await player.fill('#account-name', 'motion_' + suffix);
    await player.fill('#account-password', await player.evaluate(() => crypto.randomUUID()));
    await player.check('#account-eula');
    await player.click('#register-account');
    await player.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('계정을 등록했다'));
    await player.locator('#account-form button[type="submit"]').click();
    await player.waitForFunction(() => !document.querySelector('#world-controls').hidden);
    await player.selectOption('#world-select', '1');
    await player.waitForFunction(() => !document.querySelector('#create-character').disabled);
    const name = '이동' + suffix;
    await player.fill('#character-name', name);
    await player.locator('#character-form button[type="submit"]').click();
    await player.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('캐릭터를 생성했다'));
    await player.selectOption('#character-select', await player.locator('#character-select option').nth(1).getAttribute('value'));
    await player.check('input[name="channel"][value="1"]');
    await player.click('#enter-world');
    await waitState(player, () => window.sirupSagaMovement?.state && !window.sirupSagaWorld.loading);
    const handle = await player.evaluate(() => ({ slot: window.sirupSagaWorld.baseline.selfSlot, generation: window.sirupSagaWorld.baseline.selfGeneration }));
    players.push({ page: player, name, handle }); return player;
  };
  try {
    const first = await create(1), second = await create(2);
    await first.waitForFunction(name => window.sirupSagaWorld?.actors?.some(actor => actor.name === name), players[1].name);
    await first.bringToFront();
    await first.locator('.world-viewport').focus();
    await first.keyboard.down('Space');
    await waitState(first, () => window.sirupSagaMovement.state.action === 'jump');
    await first.keyboard.up('Space');
    await waitState(first, () => window.sirupSagaMovement.state.footholdId === 2 && window.sirupSagaMovement.authoritativeState.footholdId === 2);
    await first.keyboard.down('ArrowDown'); await first.keyboard.down('Space');
    await waitState(first, () => window.sirupSagaMovement.state.dropRemaining > 0);
    await first.keyboard.up('Space'); await first.keyboard.up('ArrowDown');
    await waitState(first, () => window.sirupSagaMovement.state.footholdId === 1 && window.sirupSagaMovement.authoritativeState.footholdId === 1);
    await first.keyboard.down('ArrowUp');
    await waitState(first, () => window.sirupSagaMovement.state.climbingId === 'rope-1');
    await waitState(first, () => window.sirupSagaMovement.state.y / 256 <= 223 && window.sirupSagaMovement.state.footholdId === 2 && window.sirupSagaMovement.state.climbingId === null && window.sirupSagaMovement.authoritativeState.footholdId === 2 && window.sirupSagaMovement.authoritativeState.climbingId === null);
    await first.keyboard.up('ArrowUp');
    await first.keyboard.down('ArrowDown');
    await waitState(first, () => window.sirupSagaMovement.state.climbingId === 'rope-1' && window.sirupSagaMovement.state.y / 256 >= 260);
    await first.keyboard.up('ArrowDown');
    await first.keyboard.down('Space');
    await waitState(first, () => window.sirupSagaMovement.state.climbingId === null && window.sirupSagaMovement.state.action === 'jump');
    await first.keyboard.up('Space');
    await waitState(first, () => window.sirupSagaMovement.state.footholdId === 2 && window.sirupSagaMovement.authoritativeState.footholdId === 2);
    await first.keyboard.down('ArrowDown'); await first.keyboard.down('Space');
    await waitState(first, () => window.sirupSagaMovement.state.dropRemaining > 0);
    await first.keyboard.up('Space'); await first.keyboard.up('ArrowDown');
    await waitState(first, () => window.sirupSagaMovement.state.footholdId === 1 && window.sirupSagaMovement.authoritativeState.footholdId === 1);
    await moveTo(first, 448);
    await first.keyboard.down('ArrowUp');
    await waitState(first, () => window.sirupSagaMovement.state.climbingId === 'ladder-1');
    await waitState(first, () => window.sirupSagaMovement.state.y / 256 <= 102);
    await first.keyboard.up('ArrowUp');
    await first.keyboard.down('ArrowDown');
    await waitState(first, () => window.sirupSagaMovement.state.y / 256 >= 298 && window.sirupSagaMovement.state.climbingId === null && window.sirupSagaMovement.authoritativeState.climbingId === null && window.sirupSagaMovement.authoritativeState.footholdId === 1);
    await first.keyboard.up('ArrowDown');
    await moveTo(first, 740);
    await second.waitForFunction(name => !window.sirupSagaWorld.actors.some(actor => actor.name === name), players[0].name);
    await moveTo(first, 500);
    await second.waitForFunction(name => window.sirupSagaWorld.actors.some(actor => actor.name === name), players[0].name);
    const returned = await second.evaluate(name => window.sirupSagaWorld.actors.find(actor => actor.name === name), players[0].name);
    assert(returned.slot === players[0].handle.slot && returned.generation === players[0].handle.generation, 'AOI 복귀 때 살아 있는 actor handle이 바뀌었다.');
    lossBudget = 6; duplicateNext = true;
    await first.locator('.world-viewport').focus();
    await first.keyboard.down('ArrowLeft');
    await waitState(first, () => window.sirupSagaMovement.state.x / 256 < 400);
    await first.keyboard.up('ArrowLeft');
    await first.locator('#leave-world').focus();
    await first.waitForTimeout(600);
    await first.waitForFunction(() => window.sirupSagaMovement.state.vx === 0 && window.sirupSagaMovement.pendingCount <= 4);
    assert(droppedInputs === 6 && duplicateInput, '실제 이동 입력 손실·중복을 주입하지 않았다.');
    const stopped = await first.evaluate(() => window.sirupSagaMovement.state.x);
    await first.waitForTimeout(400);
    assert(Math.abs((await first.evaluate(() => window.sirupSagaMovement.state.x)) - stopped) <= 256, '포커스를 잃은 뒤 이동이 계속됐다.');
    const nativeFocus = await first.context().newCDPSession(first);
    await nativeFocus.send('Emulation.setFocusEmulationEnabled', { enabled: false });
    await first.bringToFront();
    const backgroundPage = first.context().waitForEvent('page');
    await first.evaluate(() => window.open('about:blank', '_blank'));
    const backgroundTab = await backgroundPage;
    await backgroundTab.waitForLoadState(); await backgroundTab.bringToFront();
    await first.waitForFunction(() => !document.hasFocus(), undefined, { timeout: 5000, polling: 100 });
    nativeHiddenObserved = await first.evaluate(() => document.hidden);
    await first.waitForTimeout(500);
    await first.bringToFront();
    await first.waitForFunction(() => document.hasFocus(), undefined, { timeout: 5000, polling: 100 });
    await backgroundTab.close();
    await nativeFocus.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await nativeFocus.detach();
    await first.waitForFunction(() => window.sirupSagaMovement.pendingCount <= 4 && window.sirupSagaMovement.acceptedInput > 0n);
    await second.click('#leave-world');
    await second.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다'));
    const third = await create(3);
    assert(players[2].handle.slot === players[1].handle.slot && players[2].handle.generation > players[1].handle.generation, '실제 actor slot 재사용 generation이 증가하지 않았다.');
    await first.bringToFront();
    await first.waitForFunction(name => window.sirupSagaWorld.actors.some(actor => actor.name === name), players[2].name);
    await moveTo(first, -390);
    await first.waitForFunction(() => !document.querySelector('#use-portal').disabled);
    const oldBaseline = await first.evaluate(() => window.sirupSagaWorld.baseline.baselineId.toString());
    await first.click('#use-portal');
    await waitState(first, () => window.sirupSagaMovement.mapId === 100000001 && window.sirupSagaMovement.state && !window.sirupSagaWorld.loading);
    await first.locator('.world-viewport').focus();
    await first.keyboard.down('Space'); await first.waitForTimeout(150); await first.keyboard.up('Space');
    assert(await first.evaluate(() => window.sirupSagaMovement.state.action !== 'jump'), '점프 금지 맵에서 점프했다.');
    const swimY = await first.evaluate(() => window.sirupSagaMovement.state.y);
    await first.keyboard.down('ArrowUp');
    await first.waitForFunction(y => window.sirupSagaMovement.state.y < y - 10 * 256, swimY);
    await first.keyboard.up('ArrowUp');
    await first.keyboard.down('ArrowDown');
    await waitState(first, () => window.sirupSagaMovement.state.y / 256 >= 290);
    await first.keyboard.up('ArrowDown');
    await first.waitForFunction(() => !document.querySelector('#use-portal').disabled);
    await first.locator('.world-panel').screenshot({ path: '.runtime/P04-swim-camera.png' });
    await first.click('#use-portal');
    await waitState(first, () => window.sirupSagaMovement.mapId === 100000000 && window.sirupSagaMovement.state && !window.sirupSagaWorld.loading);
    assert(await first.evaluate(old => window.sirupSagaWorld.baseline.baselineId > BigInt(old), oldBaseline), '포탈 왕복 때 baseline이 바뀌지 않았다.');
    await first.waitForTimeout(100);
    await first.locator('.world-panel').screenshot({ path: '.runtime/P04-return-camera.png' });
    await first.click('#leave-world');
    await first.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다'));
    await third.click('#leave-world');
    await third.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다'));
    assert(errors.length === 0, '브라우저 예외가 발생했다: ' + errors.join(', '));
    return { actualGatewayMovement: true, jumpSlopeLanding: true, jumpDown: true, ropeClimbDownJumpDetach: true, ladder: true, aoiExitReturnSameGeneration: true, actorSlotReuseGeneration: true, serverDelayMs: 100, droppedInputs, duplicateInputIgnored: duplicateInput, blurNeutral: true, nativeTabFocusRecovery: true, nativeHiddenObserved, negativeCoordinates: true, swimAndJumpLimit: true, portalRoundTripNewBaseline: true, cameraScreenshots: true, pageErrors: errors.length };
  } catch (error) {
    const diagnostics = [];
    for (const player of players) diagnostics.push(await player.page.evaluate(() => JSON.stringify({ movement: window.sirupSagaMovement, world: window.sirupSagaWorld, status: document.querySelector('#entry-status')?.textContent }, (_, value) => typeof value === 'bigint' ? value.toString() : value)));
    throw new Error(error.message + '\n플레이어 진단: ' + diagnostics.join('\n'));
  } finally { for (const context of contexts) await context.close(); }
}
