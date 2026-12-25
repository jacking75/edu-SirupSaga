async page => {
  const assert = (value, message) => { if (!value) throw new Error(message); };
  await page.goto('http://127.0.0.1:25041/dev/');
  const snapshotId = await page.evaluate(async () => (await import('/src/generated/protocol/PacketContract.ts')).PacketId.SnapshotChunk);
  const browser = page.context().browser();
  const contexts = [];
  const players = [];
  let dropped = false;
  let snapshotSeen = 0;
  let atomicLoading = false;
  try {
    for (const number of [1, 2, 3]) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 1100 }, deviceScaleFactor: number === 1 ? 2 : 1 });
      contexts.push(context);
      if (number === 1) {
        await context.routeWebSocket('**/ws', route => {
          const server = route.connectToServer();
          server.onMessage(message => {
            if (!dropped && typeof message !== 'string') {
              const bytes = new Uint8Array(message);
              const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
              if (bytes.byteLength >= 24 && header.getUint16(4, true) === snapshotId && ++snapshotSeen === 2) {
                dropped = true;
                return;
              }
            }
            route.send(message);
          });
          route.onMessage(message => server.send(message));
        });
      }
      const playerPage = await context.newPage();
      await playerPage.goto('http://127.0.0.1:25041/dev/');
      await playerPage.waitForFunction(() => Boolean(window.sirupSagaInspector));
      const suffix = Date.now().toString(36) + number;
      const password = await playerPage.evaluate(() => crypto.randomUUID());
      await playerPage.fill('#account-name', 'world_' + suffix);
      await playerPage.fill('#account-password', password);
      await playerPage.check('#account-eula');
      await playerPage.click('#register-account');
      await playerPage.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('계정을 등록했다'));
      await playerPage.locator('#account-form button[type="submit"]').click();
      await playerPage.waitForFunction(() => !document.querySelector('#world-controls').hidden);
      await playerPage.selectOption('#world-select', '1');
      await playerPage.waitForFunction(() => !document.querySelector('#create-character').disabled);
      const name = '월드' + suffix;
      await playerPage.fill('#character-name', name);
      await playerPage.locator('#character-form button[type="submit"]').click();
      await playerPage.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('캐릭터를 생성했다'));
      const characterId = await playerPage.locator('#character-select option').nth(1).getAttribute('value');
      await playerPage.selectOption('#character-select', characterId);
      await playerPage.check(`input[name="channel"][value="${number === 3 ? 2 : 1}"]`);
      await playerPage.click('#enter-world');
      if (number === 1) {
        await playerPage.waitForFunction(() => window.sirupSagaWorld?.baseline?.baselineId === 1n && window.sirupSagaWorld.loading && window.sirupSagaWorld.actors.length === 0, undefined, { timeout: 5000 });
        atomicLoading = await playerPage.evaluate(() => document.querySelector('.world-viewport').style.visibility === 'hidden');
      }
      await playerPage.waitForFunction(() => window.sirupSagaWorld?.baseline && !window.sirupSagaWorld.loading && window.sirupSagaWorld.actors.length >= 3, undefined, { timeout: 15000 });
      players.push({ page: playerPage, name, characterId });
    }
    for (const [index, player] of players.entries()) {
      const visibleNames = index === 2 ? [player.name] : players.slice(0, 2).map(player => player.name);
      const hiddenNames = index === 2 ? players.slice(0, 2).map(player => player.name) : [players[2].name];
      await player.page.waitForFunction(names => names.every(name => window.sirupSagaWorld.actors.some(actor => actor.kind === 1 && actor.name === name)), visibleNames, { timeout: 10000 });
      const isolation = await player.page.evaluate(names => names.every(name => !window.sirupSagaWorld.actors.some(actor => actor.name === name)), hiddenNames);
      assert(isolation, '다른 채널 actor가 표시됐다.');
      assert(await player.page.locator('.world-actor-name').count() >= (index === 2 ? 3 : 4), '서버 actor 이름이 DOM에 모두 표시되지 않았다.');
      const world = await player.page.evaluate(() => ({ channel: window.sirupSagaWorld.baseline.channelId, baseline: String(window.sirupSagaWorld.baseline.baselineId), count: window.sirupSagaWorld.actors.length, canvas: document.querySelector('.world-viewport canvas').width, mapId: window.sirupSagaWorld.baseline.mapId }));
      assert(world.channel === (index === 2 ? 2 : 1) && world.mapId === 100000000 && world.canvas > 0, '선택 채널·맵·실제 캔버스가 다르다.');
      assert(await player.page.evaluate(() => new Set(window.sirupSagaWorld.actors.map(actor => `${actor.slot}:${actor.generation}`)).size === window.sirupSagaWorld.actors.length), 'actor가 중복 설치됐다.');
    }
    const recovered = await players[0].page.evaluate(() => String(window.sirupSagaWorld.baseline.baselineId));
    assert(dropped && atomicLoading && BigInt(recovered) >= 2n, '부분 SnapshotChunk를 누락한 뒤 atomic full baseline으로 복구하지 않았다.');
    await players[0].page.locator('.world-panel summary').click();
    await players[0].page.check('[data-world-overlay="anchors"]');
    await players[0].page.check('[data-world-overlay="collision"]');
    await players[0].page.locator('.world-panel').screenshot({ path: '.runtime/P03-world-two-players.png' });
    await players[2].page.locator('.world-panel').screenshot({ path: '.runtime/P03-world-isolated-channel.png' });
    assert(await players[0].page.evaluate(() => document.querySelector('.world-minimap svg').getAttribute('viewBox').startsWith('-500 -300')), '음수 맵 경계가 미니맵에 반영되지 않았다.');
    await players[1].page.click('#leave-world');
    await players[1].page.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다'));
    await players[0].page.waitForFunction(name => !window.sirupSagaWorld.actors.some(actor => actor.name === name), players[1].name, { timeout: 5000 });
    await players[0].page.click('#leave-world');
    await players[0].page.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다'));
    await players[2].page.click('#leave-world');
    await players[2].page.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다'));
    return { actualGateway: true, browserPlayers: 3, mutualActorDisplay: true, channelVisibilityIsolation: true, partialSnapshotInvisible: atomicLoading, snapshotChunkDropped: true, fullBaselineRecovered: true, recoveredBaseline: recovered, noDuplicateActors: true, negativeBoundsMinimap: true, actorNamesAndMinimap: true, savedLeaveDespawn: true };
  } finally {
    for (const context of contexts) await context.close();
  }
}
