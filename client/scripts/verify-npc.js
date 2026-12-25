async page => {
  const assert = (value, message) => { if (!value) throw new Error(message); };
  const prepared = await page.evaluate(() => window.__sirupNpcPlayers);
  assert(prepared?.length === 2, '격리 NPC fixture 준비가 필요하다.');
  const players = [], errors = []; let stage = 'npc-bind';
  const checkpoint = async value => { stage = value; await page.evaluate(value => { window.sirupSagaVerificationStage = value; }, value); };
  const npc = player => player.evaluate(() => window.sirupSagaNpc);
  const inventory = player => player.evaluate(() => window.sirupSagaInventory.snapshot);
  const settled = player => player.waitForFunction(() => window.sirupSagaNpc?.snapshot && !window.sirupSagaNpc.loading && !window.sirupSagaNpc.ownPending && !window.sirupSagaNpc.conflict && window.sirupSagaInventory?.snapshot && !window.sirupSagaInventory.loading && !window.sirupSagaInventory.pending && !window.sirupSagaInventory.npcPresentation && !window.sirupSagaWorld.loading && window.sirupSagaMovement?.authoritativeState, undefined, { timeout: 20000 });
  const moveTo = async (player, x) => {
    await player.bringToFront(); await player.locator('.world-viewport').focus();
    await player.waitForFunction(() => window.sirupSagaMovement?.authoritativeState && !window.sirupSagaWorld.loading);
    const current = await player.evaluate(() => window.sirupSagaMovement.authoritativeState.x / 256);
    if (Math.abs(current - x) > 10) {
      const key = current > x ? 'ArrowLeft' : 'ArrowRight'; await player.keyboard.down(key);
      try { await player.waitForFunction(({ x, left }) => left ? window.sirupSagaMovement.authoritativeState.x / 256 <= x : window.sirupSagaMovement.authoritativeState.x / 256 >= x, { x, left: key === 'ArrowLeft' }, { timeout: 15000 }); }
      finally { await player.keyboard.up(key); }
    }
    await player.locator('#npc-status').click(); await player.waitForFunction(() => window.sirupSagaMovement.authoritativeState.vx === 0);
  };
  const act = async (player, action) => { await player.bringToFront(); await player.locator(`#npc-actions button[data-npc-action="${action}"]`).click(); await settled(player); return (await npc(player)).lastResult; };
  const choose = async (player, value) => { await player.selectOption('#npc-choice', String(value)); return act(player, 4); };
  const open = async (player, npcId) => {
    const actor = await player.evaluate(id => window.sirupSagaWorld.actors.find(actor => actor.contentId === `npc:${id}`), npcId);
    assert(actor, '대표 NPC가 현재 맵에 없다.');
    if (await player.evaluate(() => window.sirupSagaMovement.authoritativeState.footholdId !== 3)) await climb(player);
    await moveTo(player, Math.max(390, Math.min(620, actor.x)));
    assert(await player.evaluate(() => window.sirupSagaMovement.authoritativeState.footholdId === 3), 'NPC 대화 준비에서 안전 발판을 벗어났다.');
    await player.selectOption('#npc-target', `${actor.slot}:${actor.generation}`); await player.click('#npc-open'); await settled(player);
    assert((await npc(player)).snapshot.full.conversation?.npcId === npcId, '선택 NPC의 대화를 설치하지 못했다.');
  };
  const cancel = async player => { if (await player.locator('#npc-actions button[data-npc-action="18"]').count()) await act(player, 18); };
  const enter = async (player, characterId) => {
    if (await player.locator('#world-select').inputValue() !== '1') await player.selectOption('#world-select', '1');
    await player.waitForFunction(id => [...document.querySelector('#character-select').options].some(option => option.value === id), characterId);
    await player.selectOption('#character-select', characterId);
    await player.waitForFunction(() => !document.querySelector('#refresh-channels').disabled && Boolean(document.querySelector('input[name="channel"][value="1"]'))); await player.click('#refresh-channels');
    await player.waitForFunction(() => Boolean(document.querySelector('input[name="channel"][value="1"]:not(:disabled)')));
    assert(await player.locator('input[name="channel"]:checked').count() === 0, '채널을 자동 선택했다.');
    await player.check('input[name="channel"][value="1"]'); await player.waitForFunction(() => !document.querySelector('#enter-world').disabled); await player.click('#enter-world'); await settled(player);
  };
  const leave = async player => { await player.click('#leave-world'); await player.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다')); await player.waitForFunction(() => !document.querySelector('#refresh-characters').disabled); };
  const climb = async player => {
    await player.bringToFront(); await player.locator('.world-viewport').focus();
    let start = await player.evaluate(() => window.sirupSagaMovement.authoritativeState);
    if (start.footholdId !== 3 || start.y !== 25600) {
      if (start.climbingId !== 'ladder-1' && Math.abs(start.x - 450 * 256) > 60 * 256) {
        await moveTo(player, start.x < 450 * 256 ? 400 : 500);
        await player.locator('.world-viewport').focus();
        start = await player.evaluate(() => window.sirupSagaMovement.authoritativeState);
      }
      const horizontal = start.x > 450 * 256 ? 'ArrowLeft' : 'ArrowRight';
      await player.keyboard.down('ArrowUp');
      try {
        if (Math.abs(start.x - 450 * 256) > 12 * 256) await player.keyboard.down(horizontal);
        try { await player.waitForFunction(() => window.sirupSagaMovement.authoritativeState.climbingId === 'ladder-1' || window.sirupSagaMovement.authoritativeState.footholdId === 3, undefined, { timeout: 15000 }); }
        finally { await player.keyboard.up(horizontal); }
        await player.waitForFunction(() => window.sirupSagaMovement.authoritativeState.footholdId === 3 && window.sirupSagaMovement.authoritativeState.y === 25600, undefined, { timeout: 15000 });
      } finally { await player.keyboard.up('ArrowUp'); await player.keyboard.up(horizontal); }
    }
    await player.locator('#npc-status').click(); await player.waitForFunction(() => window.sirupSagaMovement.authoritativeState.vx === 0 && window.sirupSagaMovement.authoritativeState.vy === 0 && window.sirupSagaMovement.authoritativeState.footholdId === 3);
  };
  const returnTaxi = async player => {
    await moveTo(player, -400); await player.waitForFunction(() => !document.querySelector('#use-portal').disabled); await player.click('#use-portal');
    await player.waitForFunction(() => window.sirupSagaWorld?.baseline?.mapId === 100000000 && !window.sirupSagaWorld.loading && window.sirupSagaMovement.authoritativeState);
    await settled(player); await climb(player);
  };
  const awaitReleased = async (player, characterId) => {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      if (await player.evaluate(async id => { const response = await fetch('/api/worlds/1/characters'); if (!response.ok) return false; return (await response.json()).some(character => character.characterId === id && !character.isActive); }, characterId)) return;
      await player.waitForTimeout(100);
    }
    throw new Error('연결 종료 뒤 동일 캐릭터의 반납을 확정하지 못했다.');
  };
  try {
    for (const credentials of prepared) {
      let player;
      for (const context of page.context().browser().contexts()) for (const candidate of context.pages()) if (await candidate.evaluate(role => window.__sirupNpcRole === role, credentials.role).catch(() => false)) player = candidate;
      assert(player, '준비한 NPC 브라우저가 없다.');
      const proxy = { offset: 0, sequence: 0, use: undefined, queryCount: 0, replies: [], useStages: [], wire: [], catalogResponses: [], dropResult: false, dropUse: false, suppress: false, suppressNextUse: false, holdAssets: false, held: undefined };
      players.push({ page: player, credentials, proxy }); player.on('pageerror', error => errors.push(error.message.split('\n')[0]));
      player.on('response', response => { const url = response.url().split('?')[0]; if (response.request().method() === 'GET' && (url.endsWith('/api/worlds/1/characters') || url.endsWith('/api/worlds/1/channels'))) { proxy.catalogResponses.push({ stage, kind: url.endsWith('/characters') ? 'characters' : 'channels', status: response.status() }); if (proxy.catalogResponses.length > 16) proxy.catalogResponses.shift(); } });
      await player.routeWebSocket('**/ws', route => {
        proxy.offset = 0; proxy.sequence = 0; const server = route.connectToServer(); let outgoing = Promise.resolve(), incoming = Promise.resolve();
        const decode = (message, className) => player.evaluate(async ({ bytes, className }) => { const { decodePacket } = await import('/src/generated/protocol/PacketContract.ts'); const packet = decodePacket(new Uint8Array(bytes).buffer); return (await import(`/src/generated/protocol/${className}.ts`))[className].deserialize(packet.body); }, { bytes: [...message], className });
        proxy.disconnect = async () => { await server.close({ code: 1000, reason: 'verification reconnect' }); await route.close({ code: 1000, reason: 'verification reconnect' }); };
        route.onMessage(message => { outgoing = outgoing.then(async () => {
          if (typeof message === 'string') { server.send(message); return; }
          const header = new DataView(message.buffer, message.byteOffset, message.byteLength), id = header.getUint16(4, true);
          if (id === 35 && proxy.dropUse) { proxy.wire.push({ direction: 'out', stage, id, dropped: true, sequence: header.getUint32(8, true), offset: proxy.offset }); proxy.dropUse = false; proxy.offset--; return; }
          header.setUint32(8, header.getUint32(8, true) + proxy.offset, true); proxy.sequence = header.getUint32(8, true);
          if (id >= 34 && id <= 37) proxy.wire.push({ direction: 'out', stage, id, sequence: proxy.sequence, previousSequence: proxy.previousSequence, offset: proxy.offset });
          if (id === 35) {
            proxy.use = message.constructor.from(message); proxy.lastUse = await decode(message, 'NpcUse');
            proxy.useStages.push({ stage, action: proxy.lastUse.intent.action, mapId: proxy.lastUse.mapId, baseline: String(proxy.lastUse.baselineId), ownerEpoch: String(proxy.lastUse.ownerEpoch), sessionGeneration: String(proxy.lastUse.sessionGeneration), expectedStep: String(proxy.lastUse.intent.expectedStepId), sequence: proxy.sequence });
            proxy.useObserved = await player.evaluate(intent => {
              const world = window.sirupSagaWorld.baseline, full = window.sirupSagaNpc.authoritativeSnapshot?.full;
              return { worldMap: world?.mapId, worldBaseline: String(world?.baselineId), worldOwner: String(world?.ownerEpoch), fullMap: full?.mapId, fullBaseline: String(full?.baselineId), fullOwner: String(full?.ownerEpoch), fullSession: String(full?.sessionGeneration), fullStep: String(full?.conversation?.stepId), conversationMatches: full?.conversation?.conversationId === intent.conversationId, operationMatchesPending: window.sirupSagaNpc.pending?.intent?.operationId === intent.operationId };
            }, proxy.lastUse.intent);
            if (proxy.suppressNextUse) { proxy.suppressNextUse = false; proxy.suppress = true; }
          }
          if (id === 36) { proxy.queryCount++; proxy.lastQuery = await decode(message, 'NpcQuery'); }
          if (proxy.wire.length > 64) proxy.wire.shift();
          proxy.previousSequence = proxy.sequence; server.send(message);
        }).catch(error => errors.push(error.message.split('\n')[0])); });
        server.onMessage(message => { incoming = incoming.then(async () => {
          if (typeof message !== 'string') {
            const incomingHeader = new DataView(message.buffer, message.byteOffset, message.byteLength), id = incomingHeader.getUint16(4, true);
            if (id >= 38 && id <= 41) { proxy.wire.push({ direction: 'in', stage, id, sequence: incomingHeader.getUint32(8, true) }); if (proxy.wire.length > 64) proxy.wire.shift(); }
            if (id === 39) { const result = await decode(message, 'NpcResult'); proxy.replies.push(result); if (proxy.replies.length > 64) proxy.replies.shift(); if (proxy.dropResult && result.status === 'Committed') { proxy.dropResult = false; proxy.lostResult = true; return; } }
            if (proxy.holdAssets && [29, 30].includes(id)) {
              proxy.holdAssets = false; await player.waitForTimeout(250);
              proxy.held = await player.evaluate(() => ({ inventory: window.sirupSagaInventory.snapshot, self: window.sirupSagaAppearance?.self, npc: window.sirupSagaNpc.snapshot?.full.appearance, combat: window.sirupSagaCombat.stats, coupon: document.querySelector('#inventory-grid .inventory-slot.selected')?.textContent, hud: document.querySelector('#combat-hud')?.textContent }));
              await player.waitForTimeout(750);
            }
            if (proxy.suppress && [22, 29, 30, 38, 39, 40, 41].includes(id)) return;
          }
          route.send(message);
        }).catch(error => errors.push(error.message.split('\n')[0])); });
        proxy.replay = async () => { outgoing = outgoing.then(() => { const value = proxy.use.constructor.from(proxy.use); proxy.offset++; new DataView(value.buffer, value.byteOffset, value.byteLength).setUint32(8, ++proxy.sequence, true); proxy.previousSequence = proxy.sequence; server.send(value); }); await outgoing; };
      });
      await player.reload(); await player.bringToFront(); await player.waitForFunction(() => Boolean(window.sirupSagaInspector));
      await player.fill('#account-name', credentials.username); await player.fill('#account-password', credentials.password);
      await player.locator('#account-form button[type="submit"]').click(); await player.waitForFunction(() => !document.querySelector('#world-controls').hidden);
      await enter(player, credentials.characterId);
    }
    const first = players[0].page, second = players[1].page, proxy = players[0].proxy;
    const publicBoundary = await first.evaluate(async () => (await import('/scripts/npc-presentation-contract.js')).verifyNpcPresentation());
    await checkpoint('npc-shop-unknown-query'); await open(first, 1001000);
    const shopItemId = (await npc(first)).snapshot.full.view.shopEntries[0].itemId;
    await first.selectOption('#npc-shop-item', '0'); await first.fill('#npc-quantity', '1'); proxy.dropUse = true;
    await first.locator('#npc-actions button[data-npc-action="7"]').click();
    await first.waitForFunction(() => window.sirupSagaNpc.lastResult?.status === 'NotFound', undefined, { timeout: 15000 });
    const unknown = (await npc(first)).pending.intent.operationId; await first.click('#npc-retry'); await settled(first);
    assert((await npc(first)).lastResult.operationId === unknown && (await npc(first)).lastResult.accepted, '미발급 작업이 원래 ID로 확정되지 않았다.');
    const bought = await inventory(first); const purchaseId = (await npc(first)).lastResult.operationId;
    await proxy.replay(); await first.waitForTimeout(300);
    assert((await inventory(first)).revision === bought.revision && (await inventory(first)).stats.mesos === bought.stats.mesos, '같은 구매 operation을 재실행해 비용이나 수량이 중복됐다.');
    const potion = bought.items.find(item => item.itemId === shopItemId && item.slot > 0); assert(potion?.quantity === 1, '원본 장비 상점의 실제 수량이 맞지 않는다.');
    const star = (await inventory(first)).items.find(item => item.itemId === 2070000); await first.selectOption('#npc-bag-item', star.instanceId); const recharge = await act(first, 9);
    assert(!recharge.accepted && recharge.code === 'npc_recharge_price_missing', '누락 충전 가격을 임의로 처리했다.');
    // CL33: 판매가는 아이템 규칙(어느 상점에서나)이며 표창은 묶음 전체를 판다.
    const beforeSell = (await inventory(first)).stats.mesos; await first.fill('#npc-quantity', String(star.quantity)); const sell = await act(first, 8);
    assert(sell.accepted && (await inventory(first)).stats.mesos > beforeSell && !(await inventory(first)).items.some(item => item.instanceId === star.instanceId), '표창 묶음 판매가 판매가 지급·가방 제거로 확정되지 않았다.');
    await cancel(first);
    await checkpoint('npc-storage-account'); await open(first, 1002005);
    await first.selectOption('#npc-bag-item', potion.instanceId); await first.fill('#npc-quantity', '1'); await act(first, 10);
    await first.fill('#npc-mesos', '50'); await act(first, 12);
    const stored = (await npc(first)).snapshot.storage;
    assert(stored.mesos === 50n && stored.items.some(item => item.itemId === shopItemId && item.quantity === 1), '아이템·메소 창고 이동이 맞지 않는다.');
    const storedItem = stored.items.find(item => item.instanceId === potion.instanceId), beforeWithdraw = await inventory(first);
    assert(storedItem, '아이템을 맡길 때 원래 instance ID를 보존하지 않았다.');
    await first.selectOption('#npc-storage-item', storedItem.instanceId); await first.fill('#npc-quantity', '1'); await act(first, 11);
    const afterWithdraw = await inventory(first), withdrawn = afterWithdraw.items.find(item => item.instanceId === storedItem.instanceId), storageAfterWithdraw = (await npc(first)).snapshot.storage;
    assert(withdrawn?.quantity === storedItem.quantity && JSON.stringify(withdrawn.stats) === JSON.stringify(storedItem.stats) && withdrawn.flags === storedItem.flags && withdrawn.expiresAt === storedItem.expiresAt, '창고 꺼내기가 GUID·수량·능력치·만료를 보존하지 않았다.');
    assert(afterWithdraw.revision === beforeWithdraw.revision + 1n && storageAfterWithdraw.revision === stored.revision + 1n && !storageAfterWithdraw.items.some(item => item.instanceId === storedItem.instanceId), '아이템 꺼내기의 두 revision과 수량이 함께 확정되지 않았다.');
    await first.fill('#npc-mesos', '50'); await act(first, 13);
    const afterMesos = await inventory(first), storageAfterMesos = (await npc(first)).snapshot.storage;
    assert(storageAfterMesos.mesos === 0n && afterMesos.stats.mesos + storageAfterMesos.mesos === beforeWithdraw.stats.mesos + stored.mesos && afterMesos.revision === afterWithdraw.revision + 1n && storageAfterMesos.revision === storageAfterWithdraw.revision + 1n, '메소 꺼내기의 총량과 revision을 보존하지 않았다.');
    await first.selectOption('#npc-bag-item', withdrawn.instanceId); await first.fill('#npc-quantity', '1'); await act(first, 10);
    await first.fill('#npc-mesos', '50'); await act(first, 12);
    const restoredStorage = (await npc(first)).snapshot.storage;
    assert(restoredStorage.mesos === stored.mesos && restoredStorage.items.some(item => item.instanceId === storedItem.instanceId && item.quantity === storedItem.quantity), '꺼낸 자산을 다시 맡길 때 원래 GUID와 총량이 달라졌다.');
    await first.locator('.npc-panel').screenshot({ path: '.runtime/P07-storage.png' }); await cancel(first);
    await checkpoint('npc-smith-number-back-rollback'); await open(first, 1022004); await choose(first, 2); await choose(first, 1);
    await first.fill('#npc-number', '1'); await act(first, 5); const beforeCraft = await inventory(first); const rejected = await act(first, 2);
    assert(!rejected.accepted && rejected.code === 'inventory_full', '부분 제작이 가방 포화를 거절하지 않았다.');
    await first.locator('.npc-panel').screenshot({ path: '.runtime/P07-smith-rollback.png' });
    assert((await inventory(first)).revision === beforeCraft.revision && (await inventory(first)).stats.mesos === beforeCraft.stats.mesos && (await inventory(first)).items.find(item => item.itemId === 4000018).quantity === 10, '실패 제작이 재료·비용을 부분 변경했다.');
    await act(first, 1); await first.fill('#npc-number', '2'); await act(first, 5);
    await first.locator('.npc-panel').screenshot({ path: '.runtime/P07-smith.png' }); await act(first, 2);
    assert((await inventory(first)).items.find(item => item.itemId === 4003001)?.quantity === 2 && !(await inventory(first)).items.some(item => item.itemId === 4000018), '숫자 2 제작의 재료·결과 수량이 맞지 않는다.');
    await cancel(first);
    await checkpoint('npc-style-atomic-and-lost-result'); await moveTo(second, 420); await open(first, 1012103); await choose(first, 0);
    const beforeStyle = await inventory(first), oldAppearance = (await npc(first)).snapshot.full.appearance;
    const coupon = beforeStyle.items.find(item => item.itemId === 5150001); await first.click('[data-inventory-category="5"]'); await first.click(`.inventory-slot[data-instance="${coupon.instanceId}"]`);
    const oldHud = await first.locator('#combat-hud').textContent();
    await first.selectOption('#npc-choice', '1'); proxy.holdAssets = true; proxy.dropResult = true;
    await act(first, 14);
    assert(proxy.held?.inventory.revision === beforeStyle.revision && proxy.held.self.hair === oldAppearance.hair && proxy.held.npc.hair === oldAppearance.hair, '자산 지연 중 쿠폰과 자기 외형을 부분 확정했다.');
    assert(proxy.held.coupon?.includes('×2') && proxy.held.hud === oldHud, '지연 중 실제 쿠폰 DOM이나 성장 HUD를 부분 갱신했다.');
    assert(proxy.lostResult && proxy.queryCount > 1, '유실 외형 결과를 같은 작업 조회로 복구하지 않았다.');
    const newAppearance = (await npc(first)).snapshot.full.appearance;
    assert(newAppearance.revision > oldAppearance.revision && newAppearance.hair !== oldAppearance.hair && (await inventory(first)).items.find(item => item.itemId === 5150001).quantity === 1, '외형과 쿠폰을 함께 확정하지 않았다.');
    await second.waitForFunction(hair => window.sirupSagaAppearance?.actors.some(actor => actor.appearance?.hair === hair), newAppearance.hair);
    await first.locator('.world-viewport').screenshot({ path: '.runtime/P07-style-self-remote.png' }); await cancel(first);
    const stylistRules = await first.evaluate(async () => { const response = await fetch('/api/content/rules/npcs'); if (!response.ok) throw new Error('NPC 외형 규칙 조회 실패다.'); return (await response.json()).stylist; });
    const verifyStyle = async (npcId, menu, couponId, choice) => {
      await open(first, npcId);
      const before = await inventory(first), appearance = (await npc(first)).snapshot.full.appearance, count = before.items.filter(item => item.itemId === couponId).reduce((sum, item) => sum + item.quantity, 0);
      assert(count > 0, '검증 소유 외형 쿠폰이 없다.');
      const result = await choose(first, menu);
      let applied = result;
      if (choice !== undefined) { await first.selectOption('#npc-choice', String(choice)); applied = await act(first, 14); }
      const after = await inventory(first), changed = (await npc(first)).snapshot.full.appearance;
      const pool = menu === 1 ? Array.from({ length: 8 }, (_, color) => Math.floor(appearance.hair / 10) * 10 + color) : stylistRules[appearance.gender === 0 ? 'randomMale' : 'randomFemale'].map(hair => hair + appearance.hair % 10);
      assert(applied.accepted && changed.revision === appearance.revision + 1n && pool.includes(changed.hair) && after.revision === before.revision + 1n && after.items.filter(item => item.itemId === couponId).reduce((sum, item) => sum + item.quantity, 0) === count - 1, '외형 허용 pool·revision·원본 쿠폰 소비가 맞지 않는다.');
      if (menu === 1) assert(Math.floor(changed.hair / 10) === Math.floor(appearance.hair / 10), '염색이 기본 머리 형태를 바꿨다.');
      await proxy.replay(); await first.waitForTimeout(300);
      const replayed = (await npc(first)).snapshot.full.appearance;
      assert(replayed.revision === changed.revision && replayed.hair === changed.hair && (await inventory(first)).revision === after.revision && (await inventory(first)).items.filter(item => item.itemId === couponId).reduce((sum, item) => sum + item.quantity, 0) === count - 1, '같은 외형 operation이 RNG나 쿠폰 소비를 재적용했다.');
      await cancel(first);
    };
    await checkpoint('npc-reg-cut-and-vip-reg-dye');
    await verifyStyle(1012104, 0, 5150000);
    await verifyStyle(1012103, 1, 5151001, 3);
    await verifyStyle(1012104, 1, 5151000);
    await checkpoint('npc-roger-quest-and-claim-replay'); await open(first, 2000); await choose(first, 0); await act(first, 0); await act(first, 0); await act(first, 2); await cancel(first);
    const apple = (await inventory(first)).items.find(item => item.itemId === 2010000); assert(apple?.quantity === 1, '퀘스트 시작 사과가 없다.');
    await first.click('[data-inventory-category="2"]'); await first.click(`.inventory-slot[data-instance="${apple.instanceId}"]`); await first.click('#inventory-use');
    await first.waitForFunction(() => !window.sirupSagaInventory.pending && !window.sirupSagaInventory.snapshot.items.some(item => item.itemId === 2010000));
    await open(first, 2000); await choose(first, 0); await act(first, 0); await act(first, 16);
    const reward = await inventory(first); assert((await npc(first)).snapshot.quests.quests.some(quest => quest.questId === 2 && quest.status === 2 && quest.record === 'end'), '퀘스트 완료 기록이 없다.');
    await proxy.replay(); await first.waitForTimeout(300);
    assert((await inventory(first)).stats.exp === reward.stats.exp && (await inventory(first)).revision === reward.revision, '같은 quest claim이 중복 지급됐다.');
    await first.locator('.npc-panel').screenshot({ path: '.runtime/P07-quest.png' }); await cancel(first);
    await checkpoint('npc-distance-close'); await open(first, 1001000); await moveTo(first, 630);
    await first.waitForFunction(() => !window.sirupSagaNpc.snapshot?.full.conversation || window.sirupSagaNpc.snapshot.full.conversation.state === 1, undefined, { timeout: 10000 });
    assert(await first.locator('#npc-actions button:enabled').count() === 0, '거리 이탈 뒤 과거 대화 버튼이 활성이다.');
    const distant = await first.evaluate(() => window.sirupSagaWorld.actors.find(actor => actor.contentId === 'npc:1001000'));
    await first.selectOption('#npc-target', `${distant.slot}:${distant.generation}`); await first.click('#npc-open'); await settled(first);
    assert((await npc(first)).lastResult.code === 'NpcOutOfRange' && !(await npc(first)).ownPending && await first.locator('#npc-status').textContent().then(text => text.includes('NPC 가까이')), '확정된 거리 거절이 잠금을 남기거나 구현 코드만 표시했다.');
    await checkpoint('npc-unresolved-same-character-reconnect'); await open(first, 1001000); await first.selectOption('#npc-shop-item', '0'); await first.fill('#npc-quantity', '1');
    const beforeReconnect = await inventory(first);
    proxy.reconnectReady = await first.evaluate(() => {
      const buttons = document.querySelectorAll('#npc-actions button[data-npc-action="7"]'), button = buttons[0], box = button?.getBoundingClientRect(), css = button && getComputedStyle(button);
      const hit = box && document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return { npcLoading: window.sirupSagaNpc.loading, inventoryLoading: window.sirupSagaInventory.loading, ownPending: window.sirupSagaNpc.ownPending, conflict: window.sirupSagaNpc.conflict, buyDisabled: button?.disabled, baseline: String(window.sirupSagaWorld.baseline.baselineId),
        buttonCount: buttons.length, box: box && { x: box.x, y: box.y, width: box.width, height: box.height }, display: css?.display, visibility: css?.visibility, pointerEvents: css?.pointerEvents, hitTag: hit?.tagName, hitClass: hit?.className, hitButton: hit === button };
    });
    const beforeUseCount = proxy.useStages.filter(value => value.stage === stage).length;
    proxy.suppressNextUse = true; await first.locator('#npc-actions button[data-npc-action="7"]').click();
    const original = (await npc(first)).pending.intent.operationId;
    const deadline = Date.now() + 10000;
    while (!proxy.replies.some(reply => reply.operationId === original && reply.status === 'Committed') && Date.now() < deadline) await first.waitForTimeout(100);
    assert(proxy.replies.some(reply => reply.operationId === original && reply.status === 'Committed'), '재접속 준비 작업의 실제 커밋을 관측하지 못했다.');
    assert(proxy.useStages.filter(value => value.stage === stage).length === beforeUseCount + 1, '실제 구매 클릭 한 번이 원래 Use 한 번을 만들지 않았다.');
    await proxy.disconnect(); await awaitReleased(first, prepared[0].characterId); proxy.suppress = false;
    await enter(first, prepared[0].characterId);
    assert((await npc(first)).lastResult.operationId === original && (await inventory(first)).revision === beforeReconnect.revision + 1n, '동일 캐릭터 재접속이 원래 ID를 새 fence로 조회하지 않았다.');
    assert(!(await npc(first)).snapshot.full.conversation || (await npc(first)).snapshot.full.conversation.state === 1, '재접속으로 과거 대화를 다시 열었다.');
    await checkpoint('npc-taxi-cost-and-warp'); await open(first, 1032000); await act(first, 0); await choose(first, 0);
    const beforeTaxi = (await inventory(first)).stats.mesos; await act(first, 2);
    assert((await inventory(first)).stats.mesos < beforeTaxi && (await npc(first)).snapshot.full.mapId !== 100000000, '택시 비용과 목적지 맵을 함께 확정하지 않았다.');
    const taxiMap = (await npc(first)).snapshot.full.mapId, taxiMesos = (await inventory(first)).stats.mesos;
    await first.locator('.world-viewport').screenshot({ path: '.runtime/P07-taxi.png' });
    await proxy.replay(); await first.waitForTimeout(300);
    assert((await npc(first)).snapshot.full.mapId === taxiMap && (await inventory(first)).stats.mesos === taxiMesos, '과거 택시 명령이 이동과 비용을 재적용했다.');
    await returnTaxi(first); await open(first, 1002004); await act(first, 0); await act(first, 2);
    assert((await npc(first)).snapshot.full.mapId === 105070001, 'VIP 택시의 원본 목적지가 맞지 않는다.'); await returnTaxi(first);
    await checkpoint('npc-low-hp-roger-and-account-storage'); await leave(first); await enter(first, prepared[0].lowHpCharacterId);
    await open(first, 1002005); const shared = (await npc(first)).snapshot.storage;
    assert(shared.mesos === stored.mesos && shared.items.some(item => item.instanceId === stored.items[0].instanceId), '같은 계정의 다른 캐릭터가 창고를 공유하지 않았다.'); await cancel(first);
    await open(first, 2000); await choose(first, 0); await act(first, 0); await act(first, 0); await act(first, 2);
    await first.waitForFunction(() => window.sirupSagaInventory.snapshot?.stats.hp === 0 && window.sirupSagaInventory.snapshot.stats.exp === 5n && window.sirupSagaNpc.snapshot && (!window.sirupSagaNpc.snapshot.full.conversation || window.sirupSagaNpc.snapshot.full.conversation.state === 1));
    assert((await inventory(first)).items.some(item => item.itemId === 2010000 && item.quantity === 1) && (await npc(first)).snapshot.quests.quests.some(quest => quest.questId === 2 && quest.status === 1 && quest.record === '1'), 'HP 0 Roger 작업의 사과와 시작 퀘스트를 함께 확정하지 않았다.');
    assert(await first.locator('#npc-actions button:enabled').count() === 0 && !(await npc(first)).ownPending, 'HP 0 자동 대화 종료 뒤 버튼이나 작업 잠금이 남았다.');
    assert(await first.locator('#attack-melee').isDisabled(), 'HP 0에서 공격이 활성이다.');
    await first.locator('.npc-panel').screenshot({ path: '.runtime/P07-roger-low-hp.png' });
    await first.click('#revive-character'); await first.waitForFunction(() => window.sirupSagaInventory.snapshot?.stats.hp > 0 && !window.sirupSagaInventory.loading && !window.sirupSagaWorld.loading && window.sirupSagaMovement?.authoritativeState, undefined, { timeout: 15000 });
    assert((await inventory(first)).stats.exp === 5n, 'Roger의 HP 변경이 전투 사망 EXP 손실을 적용했다.'); await leave(first);
    await enter(first, prepared[0].characterId); await climb(first); await open(first, 1002005);
    const { revision, capacity, mesos, items } = (await npc(first)).snapshot.storage;
    const finalStorage = { revision, capacity, mesos, items }; await cancel(first); await leave(first);
    const durable = await first.evaluate(async id => { const response = await fetch(`/api/characters/${id}/npc-state`); if (!response.ok) throw new Error('NPC 상태 조회 실패다.'); return response.json(); }, prepared[0].characterId);
    await page.evaluate(value => { window.__sirupNpcRestart = value; }, { ...prepared[0], durable, storage: JSON.parse(JSON.stringify(finalStorage, (_, value) => typeof value === 'bigint' ? value.toString() : value)) });
    await leave(second);
    for (const player of [first, second]) { await player.waitForFunction(() => !document.querySelector('#logout-account').disabled); await player.click('#logout-account'); await player.waitForFunction(() => document.querySelector('#world-controls').hidden); }
    assert(errors.length === 0, '실제 NPC 브라우저에서 오류가 발생했다.');
    return { publicBoundary, shopImmutableUnknownRetry: true, duplicateCostAndQuestClaim: true, storageSameAccount: true, storageWithdrawGuidStatsMesosConserved: true, smithNumberBackAtomicRollback: true, styleCouponAndAppearanceAtomic: true, selfAndRemoteAppearance: true, randomStyle: true, vipAndRegDyePoolAndReplay: true, distanceDialogClose: true, unresolvedSameCharacterQuery: true, normalAndVipTaxi: true, lowHpRogerNoExpLoss: true, explicitRevive: true, savedLeave: true, sourceTextNpcMissing: true };
  } catch (error) {
    const diagnostics = [];
    const entryReadiness = await Promise.all(players.map(player => player.page.evaluate(id => ({ world: document.querySelector('#world-select')?.value, hasCharacter: Boolean(document.querySelector('#character-select')?.value), originalCharacterSelected: document.querySelector('#character-select')?.value === id, enterDisabled: document.querySelector('#enter-world')?.disabled, characterDisabled: document.querySelector('#character-select')?.disabled, refreshChannelsDisabled: document.querySelector('#refresh-channels')?.disabled, radioCount: document.querySelectorAll('input[name="channel"]').length, selectedChannel: document.querySelector('input[name="channel"]:checked')?.value }), player.credentials.characterId).catch(() => ({ unavailable: true }))));
    for (const player of players) if (!player.page.isClosed()) diagnostics.push(await player.page.evaluate(() => ({ entry: document.querySelector('#entry-status')?.textContent, npc: { loading: window.sirupSagaNpc?.loading, pending: Boolean(window.sirupSagaNpc?.pending), status: window.sirupSagaNpc?.lastResult?.status, code: window.sirupSagaNpc?.lastResult?.code, ownPending: window.sirupSagaNpc?.ownPending, conflict: window.sirupSagaNpc?.conflict, conversationNpc: window.sirupSagaNpc?.snapshot?.full.conversation?.npcId, step: String(window.sirupSagaNpc?.snapshot?.full.conversation?.stepId) }, inventory: { loading: window.sirupSagaInventory?.loading, revision: String(window.sirupSagaInventory?.snapshot?.revision), authoritativeRevision: String(window.sirupSagaInventory?.authoritativeSnapshot?.revision), hp: window.sirupSagaInventory?.snapshot?.stats.hp, presentation: window.sirupSagaInventory?.npcPresentation }, movement: window.sirupSagaMovement?.authoritativeState, npcStatus: document.querySelector('#npc-status')?.textContent })).catch(() => ({ unavailable: true })));
    throw new Error('P07_BROWSER_DIAGNOSTIC:' + JSON.stringify({ stage, error: error.message.split('\n')[0], errors, pages: diagnostics, entryReadiness, catalogResponses: players.map(player => player.proxy.catalogResponses),
      transport: players.map(player => ({ reconnectReady: player.proxy.reconnectReady, useStages: player.proxy.useStages.slice(-8), useObserved: player.proxy.useObserved, originalReplies: player.proxy.replies.filter(reply => reply.operationId === player.proxy.lastUse?.intent.operationId).map(reply => ({ status: reply.status, code: reply.code, accepted: reply.accepted, baseline: String(reply.baselineId), serverTick: String(reply.serverTick) })), wire: player.proxy.wire.slice(-24), queryCount: player.proxy.queryCount, queryFence: player.proxy.lastQuery && { mapId: player.proxy.lastQuery.mapId, baseline: String(player.proxy.lastQuery.baselineId), ownerEpoch: String(player.proxy.lastQuery.ownerEpoch), sessionGeneration: String(player.proxy.lastQuery.sessionGeneration), originalOperationMatches: player.proxy.lastQuery.intent?.operationId === player.proxy.lastUse?.intent.operationId }, suppress: player.proxy.suppress, suppressNextUse: player.proxy.suppressNextUse, lastReply: player.proxy.replies.at(-1) && { status: player.proxy.replies.at(-1).status, code: player.proxy.replies.at(-1).code, accepted: player.proxy.replies.at(-1).accepted, baseline: String(player.proxy.replies.at(-1).baselineId), ownerEpoch: String(player.proxy.replies.at(-1).ownerEpoch), sessionGeneration: String(player.proxy.replies.at(-1).sessionGeneration), originalOperationMatches: player.proxy.replies.at(-1).operationId === player.proxy.lastUse?.intent.operationId } })) }, (_, value) => typeof value === 'bigint' ? value.toString() : value));
  } finally { for (const player of players) await player.page.context().close(); }
}
