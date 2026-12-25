async page => {
  const assert = (value, message) => { if (!value) throw new Error(message); };
  const credentials = await page.evaluate(() => window.__sirupInventoryPlayers);
  assert(credentials?.length === 2, '격리 DB fixture 준비가 필요하다.');
  const players = [], errors = [];
  let stage = 'inventory-bind-fixtures';
  const snapshot = player => player.evaluate(() => window.sirupSagaInventory.snapshot);
  const settled = player => player.waitForFunction(() => window.sirupSagaInventory?.snapshot && !window.sirupSagaInventory.loading && !window.sirupSagaInventory.pending, undefined, { timeout: 15000 });
  const item = async (player, itemId) => (await snapshot(player)).items.find(value => value.itemId === itemId);
  const select = async (player, value) => {
    await player.bringToFront();
    if (value.slot > 0) await player.click(`[data-inventory-category="${value.category}"]`);
    await player.click(`.inventory-slot[data-instance="${value.instanceId}"]`);
  };
  const act = async (player, value, button) => { await select(player, value); await player.click(button); await settled(player); };
  const moveTo = async (player, x) => {
    await player.bringToFront(); await player.locator('.world-viewport').focus();
    await player.evaluate(x => {
      const movement = window.sirupSagaMovement;
      window.__sirupMoveTrace = { requestedX: x, start: { baselineId: String(movement.baselineId), releaseCount: movement.releaseCount, releaseReason: movement.releaseReason, held: [...movement.held], focused: movement.focused, blocked: movement.blocked } };
    }, x);
    const current = await player.evaluate(() => window.sirupSagaMovement.authoritativeState.x / 256), key = current > x ? 'ArrowLeft' : 'ArrowRight';
    await player.keyboard.down(key);
    try { await player.waitForFunction(({ x, left }) => left ? window.sirupSagaMovement.authoritativeState.x / 256 <= x : window.sirupSagaMovement.authoritativeState.x / 256 >= x, { x, left: key === 'ArrowLeft' }, { timeout: 15000 }); }
    catch (error) {
      await player.evaluate(() => {
        const movement = window.sirupSagaMovement;
        window.__sirupMoveTrace.beforeKeyUp = { baselineId: String(movement.baselineId), releaseCount: movement.releaseCount, releaseReason: movement.releaseReason, held: [...movement.held], focused: movement.focused, blocked: movement.blocked };
      });
      throw error;
    }
    finally { await player.keyboard.up(key); }
    await player.locator('#inventory-tooltip').click(); await player.waitForFunction(() => window.sirupSagaMovement.authoritativeState.vx === 0);
  };
  const climbPlatform = async player => {
    if (await player.evaluate(() => window.sirupSagaMovement.authoritativeState.footholdId === 3)) {
      await player.bringToFront(); await player.locator('#inventory-tooltip').click();
      await player.waitForFunction(() => window.sirupSagaMovement.authoritativeState.vx === 0 && window.sirupSagaMovement.authoritativeState.climbingId === null);
      return;
    }
    // fixed-6(CL29) 감속 미끄러짐으로 moveTo(450)가 사다리 잡기 범위(±12px)를 지나칠 수 있어, 사다리 옆에서 ↑를 누른 채 걸어 잡는다.
    const start = await player.evaluate(() => window.sirupSagaMovement.authoritativeState.x);
    await moveTo(player, start < 450 * 256 ? 400 : 500); await player.locator('.world-viewport').focus();
    const horizontal = (await player.evaluate(() => window.sirupSagaMovement.authoritativeState.x)) > 450 * 256 ? 'ArrowLeft' : 'ArrowRight';
    await player.keyboard.down('ArrowUp'); await player.keyboard.down(horizontal);
    try {
      try { await player.waitForFunction(() => window.sirupSagaMovement.authoritativeState.climbingId === 'ladder-1' || window.sirupSagaMovement.authoritativeState.footholdId === 3, undefined, { timeout: 8000 }); }
      finally { await player.keyboard.up(horizontal); }
      await player.waitForFunction(() => window.sirupSagaMovement.authoritativeState.y <= 100 * 256 && window.sirupSagaMovement.authoritativeState.footholdId === 3, undefined, { timeout: 8000 });
    } finally { await player.keyboard.up('ArrowUp'); await player.keyboard.up(horizontal); }
    await player.locator('#inventory-tooltip').click();
  };
  try {
    for (const credential of credentials) {
      let player;
      for (const context of page.context().browser().contexts()) for (const candidate of context.pages()) {
        if (await candidate.evaluate(role => window.__sirupInventoryRole === role, credential.role).catch(() => false)) player = candidate;
      }
      assert(player, '준비한 실제 브라우저를 찾지 못했다.');
      const proxy = { offset: 0, sequence: 0, use: undefined, queryCount: 0, results: [], lostResults: 0, dropResultAction: undefined, dropUseAction: undefined,
        holdDelta: false, heldState: undefined, futureCombat: undefined, dropPortalResult: false, lostPortalResults: 0,
        suppressAssets: false, helloCount: 0, ticketRequests: [], ticketResponses: [], movementInputs: [], reviveSends: 0, reviveResults: [], deathGrowth: [], assetReplies: [], useSends: [], reconnect: undefined };
      player.on('request', request => {
        try { if (request.method() === 'POST' && request.url().split('?')[0].endsWith('/api/game-tickets')) proxy.ticketRequests.push({ stage }); }
        catch { errors.push('ticket request 안전 관측을 완료하지 못했다.'); }
      });
      player.on('response', async response => {
        try {
          if (response.request().method() !== 'POST' || !response.url().split('?')[0].endsWith('/api/game-tickets')) return;
          const observation = { stage, status: response.status() };
          // 성공 body에는 ticket이 있으므로 읽지 않는다. 오류 code만 조건부로 추출한다.
          if (response.status() >= 400) observation.code = (await response.json().catch(() => ({}))).code;
          proxy.ticketResponses.push(observation);
        } catch { errors.push('ticket response 안전 관측을 완료하지 못했다.'); }
      });
      await player.routeWebSocket('**/ws', route => {
        proxy.offset = 0; proxy.sequence = 0;
        const server = route.connectToServer(); let outgoing = Promise.resolve(), incoming = Promise.resolve();
        proxy.disconnect = async () => { await server.close({ code: 1000, reason: 'verification reconnect' }); await route.close({ code: 1000, reason: 'verification reconnect' }); };
        const decode = (message, className) => player.evaluate(async ({ bytes, className }) => {
          const { decodePacket } = await import('/src/generated/protocol/PacketContract.ts');
          const packet = decodePacket(new Uint8Array(bytes).buffer);
          const Class = (await import(`/src/generated/protocol/${className}.ts`))[className];
          return Class.deserialize(packet.body);
        }, { bytes: [...message], className });
        route.onMessage(message => { outgoing = outgoing.then(async () => {
          if (typeof message === 'string') { server.send(message); return; }
          const header = new DataView(message.buffer, message.byteOffset, message.byteLength), id = header.getUint16(4, true);
          if (id === 1) proxy.helloCount++;
          if (id === 25) proxy.reviveSends++;
          if (id === 16 && stage === 'inventory-confirmed-death-revive-alive') {
            const input = await decode(message, 'MoveInput');
            proxy.movementInputs.push({ sequence: String(input.inputSequence), horizontal: input.horizontal, vertical: input.vertical, jump: input.jump, dropThrough: input.dropThrough });
            if (proxy.movementInputs.length > 12) proxy.movementInputs.shift();
          }
          if (id === 27 && proxy.dropUseAction !== undefined) {
            const use = await decode(message, 'InventoryUse');
            if (use.intent.action === proxy.dropUseAction) { proxy.dropUseAction = undefined; proxy.offset--; return; }
          }
          header.setUint32(8, header.getUint32(8, true) + proxy.offset, true); proxy.sequence = header.getUint32(8, true);
          if (id === 27) {
            proxy.use = message.constructor.from(message);
            const use = await decode(message, 'InventoryUse');
            proxy.useSends.push({ operationId: use.intent.operationId, action: use.intent.action, expectedRevision: String(use.intent.expectedRevision), baselineId: String(use.baselineId), mapId: use.mapId, ownerEpoch: String(use.ownerEpoch), sessionGeneration: String(use.sessionGeneration) });
            if (proxy.useSends.length > 32) proxy.useSends.shift();
          }
          if (id === 31) proxy.queryCount++;
          server.send(message);
        }).catch(error => errors.push(error.message.split('\n')[0])); });
        server.onMessage(message => { incoming = incoming.then(async () => {
          if (typeof message !== 'string') {
            const header = new DataView(message.buffer, message.byteOffset, message.byteLength), id = header.getUint16(4, true);
            if (stage === 'inventory-unresolved-same-character-reconnect' && [22, 28, 29, 30].includes(id)) {
              const value = await decode(message, { 22: 'CombatFull', 28: 'InventoryResult', 29: 'InventoryFull', 30: 'InventoryDelta' }[id]);
              proxy.assetReplies.push({ id, operationId: value.operationId, accepted: value.accepted, status: value.status, code: value.code, reason: value.reason,
                baselineId: String(value.baselineId), mapId: value.mapId, inventoryRevision: String(value.inventoryRevision ?? value.revision ?? value.toRevision),
                fromRevision: value.fromRevision === undefined ? undefined : String(value.fromRevision), statsRevision: String(value.statsRevision ?? value.stats?.statsRevision),
                hp: value.stats?.hp, serverTick: String(value.serverTick), chunkIndex: value.chunkIndex, chunkCount: value.chunkCount });
              if (proxy.assetReplies.length > 32) proxy.assetReplies.shift();
            }
            if (id === 26) {
              const result = await decode(message, 'ReviveResult');
              proxy.reviveResults.push({ accepted: result.accepted, code: result.code, baselineId: String(result.baselineId), serverTick: String(result.serverTick) });
            }
            if (id === 22 && stage === 'inventory-confirmed-death-revive-alive') {
              const full = await decode(message, 'CombatFull');
              proxy.deathGrowth.push({ reason: full.reason, hp: full.stats.hp, statsRevision: String(full.stats.statsRevision), inventoryRevision: String(full.inventoryRevision), serverTick: String(full.serverTick) });
              if (proxy.deathGrowth.length > 12) proxy.deathGrowth.shift();
            }
            if (id === 22 && proxy.holdDelta) {
              const full = await decode(message, 'CombatFull');
              proxy.futureCombat = { revision: full.inventoryRevision, hp: full.stats.hp };
            }
            if (id === 30 && proxy.holdDelta) {
              proxy.holdDelta = false;
              await player.waitForTimeout(250);
              proxy.heldState = await player.evaluate(() => ({ revision: window.sirupSagaInventory.snapshot.revision,
                inventoryHp: window.sirupSagaInventory.snapshot.stats.hp, combatHp: window.sirupSagaCombat.stats?.hp,
                selfHpTitle: document.querySelector('.world-actor-name.self .world-hp')?.title,
                portalDisabled: document.querySelector('#use-portal').disabled }));
              await player.waitForTimeout(750);
            }
            if (id === 19 && proxy.dropPortalResult) { proxy.dropPortalResult = false; proxy.lostPortalResults++; return; }
            if (id === 28) {
              const result = await decode(message, 'InventoryResult');
              proxy.results.push({ operationId: result.operationId, action: result.action, accepted: result.accepted, status: result.status, code: result.code,
                baselineId: String(result.baselineId), inventoryRevision: String(result.inventoryRevision), statsRevision: String(result.statsRevision) });
              if (proxy.results.length > 64) proxy.results.shift();
              if (result.action === proxy.dropResultAction && result.status === 'Committed') { proxy.dropResultAction = undefined; proxy.lostResults++; return; }
            }
            if (proxy.suppressAssets && [22, 28, 29, 30].includes(id)) return;
          }
          route.send(message);
        }).catch(error => errors.push(error.message.split('\n')[0])); });
        proxy.replay = async () => {
          outgoing = outgoing.then(() => { const replay = proxy.use.constructor.from(proxy.use); proxy.offset++; new DataView(replay.buffer, replay.byteOffset, replay.byteLength).setUint32(8, ++proxy.sequence, true); server.send(replay); });
          await outgoing;
        };
        proxy.stale = async () => {
          const bytes = await player.evaluate(async bytes => {
            const { decodePacket, encodePacket } = await import('/src/generated/protocol/PacketContract.ts');
            const { InventoryUse } = await import('/src/generated/protocol/InventoryUse.ts');
            const packet = decodePacket(new Uint8Array(bytes).buffer), value = InventoryUse.deserialize(packet.body);
            value.intent.operationId = crypto.randomUUID(); value.intent.expectedRevision = 0n;
            return [...encodePacket(27, 1, packet.requestId, InventoryUse.serialize(value))];
          }, [...proxy.use]);
          outgoing = outgoing.then(() => { const message = proxy.use.constructor.from(bytes); proxy.offset++; new DataView(message.buffer, message.byteOffset, message.byteLength).setUint32(8, ++proxy.sequence, true); server.send(message); });
          await outgoing;
        };
      });
      players.push({ page: player, credential, proxy });
      player.on('pageerror', error => errors.push(error.message.split('\n')[0]));
      // route instrumentation을 새 document에 설치한 뒤 동일 계정·캐릭터를 명시적으로 다시 선택한다.
      await player.reload(); await player.bringToFront(); await player.waitForFunction(() => Boolean(window.sirupSagaInspector));
      await player.evaluate(role => {
        window.__sirupInventoryRole = role;
        window.__sirupInputEvents = [];
        const record = event => {
          if (event.type.startsWith('key') && !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'KeyW', 'KeyS', 'Space'].includes(event.code)) return;
          window.__sirupInputEvents.push({ type: event.type, code: event.code, trusted: event.isTrusted, target: event.target?.className, at: performance.now() });
          if (window.__sirupInputEvents.length > 24) window.__sirupInputEvents.shift();
        };
        for (const event of ['keydown', 'keyup', 'focus', 'blur']) window.addEventListener(event, record, true);
      }, credential.role);
      await player.fill('#account-name', credential.username); await player.fill('#account-password', credential.password);
      await player.locator('#account-form button[type="submit"]').click(); await player.waitForFunction(() => !document.querySelector('#world-controls').hidden);
      await player.selectOption('#world-select', '1'); await player.waitForFunction(() => document.querySelector('#character-select').options.length > 1);
      await player.selectOption('#character-select', credential.characterId);
      assert(await player.locator('input[name="channel"]:checked').count() === 0, 'route 설치 후 채널을 자동 선택했다.');
      await player.bringToFront(); await player.check('input[name="channel"][value="1"]'); await player.click('#enter-world'); await settled(player);
      if (credential.role === 'secondary') await climbPlatform(player);
      else await moveTo(player, -460);
    }
    const first = players[0].page, second = players[1].page, proxy = players[0].proxy;
    await first.bringToFront();
    const movementRecovery = await first.evaluate(async () => (await import('/scripts/movement-recovery-contract.js')).verifyMovementRecovery());
    const reviveSettlement = await first.evaluate(async () => (await import('/scripts/revive-settlement-contract.js')).verifyReviveSettlement());
    assert(typeof proxy.replay === 'function' && typeof proxy.stale === 'function' && proxy.helloCount > 0, '새 문서의 Hello에 page WebSocket route가 설치되지 않았다.');
    const initial = await snapshot(first);
    const ownership = await second.evaluate(async characterId => (await fetch(`/api/characters/${characterId}/inventory`)).status, credentials[0].characterId);
    assert(ownership === 400, '다른 계정의 캐릭터 인벤토리 조회를 허용했다.');
    assert(initial.capacity.use === 4 && initial.items.filter(value => value.category === 2 && value.slot > 0).length === 4, '가방 만원 fixture가 아니다.');
    assert(await first.locator('#attack-ranged').isDisabled(), '실제 활을 장착하기 전에 원거리 공격을 허용했다.');
    stage = 'inventory-potion-duplicate';
    const potion = await item(first, 2000000), previousPotionHp = initial.stats.hp;
    await moveTo(first, -390); await first.waitForFunction(() => !document.querySelector('#use-portal').disabled);
    proxy.holdDelta = true;
    await act(first, potion, '#inventory-use');
    assert(proxy.futureCombat && proxy.futureCombat.revision > initial.revision && proxy.futureCombat.hp > previousPotionHp &&
      proxy.heldState?.revision === initial.revision && proxy.heldState.inventoryHp === previousPotionHp && proxy.heldState.combatHp === previousPotionHp &&
      proxy.heldState.selfHpTitle === `HP ${previousPotionHp}/${initial.stats.maxHp}`,
      '미래 inventory revision의 성장 상태를 이전 아이템과 혼합 표시했다.');
    assert(proxy.heldState.portalDisabled, '자산 작업을 확정하는 동안 포탈을 허용했다.');
    await first.waitForFunction(() => !document.querySelector('#use-portal').disabled);
    const consumed = await snapshot(first); assert(consumed.items.find(value => value.instanceId === potion.instanceId).quantity === potion.quantity - 1 && consumed.stats.hp > previousPotionHp, '실제 포션을 한 개 소비하여 회복하지 못했다.');
    await proxy.replay(); await first.waitForTimeout(350);
    const duplicated = await snapshot(first);
    assert(duplicated.revision === consumed.revision && duplicated.items.find(value => value.instanceId === potion.instanceId).quantity === potion.quantity - 1 && duplicated.stats.hp === consumed.stats.hp, '같은 포션 operation을 두 번 적용했다.');
    stage = 'inventory-past-revision';
    const beforeStale = proxy.results.length; await proxy.stale();
    await first.waitForTimeout(400);
    assert(proxy.results.slice(beforeStale).some(value => !value.accepted && value.status === 'Rejected'), '과거 inventory revision 명령을 거절하지 않았다.');
    assert((await snapshot(first)).revision === consumed.revision, '과거 revision이 현재 가방을 바꿨다.');
    stage = 'inventory-drag-and-equip';
    await climbPlatform(first);
    const cape = await item(first, 1102054); await select(first, cape);
    await first.locator(`.inventory-slot[data-instance="${cape.instanceId}"]`).dragTo(first.locator('.inventory-slot[data-category="1"][data-slot="8"]'));
    await settled(first); assert((await item(first, 1102054)).slot === 8, '실제 드래그가 서버 가방 슬롯을 바꾸지 않았다.');
    const bow = await item(first, 1452000); await act(first, bow, '#inventory-equip');
    await first.waitForFunction(() => window.sirupSagaWorld.actors.find(actor => actor.slot === window.sirupSagaWorld.baseline.selfSlot).equipment.some(value => value.slot === -11 && value.itemId === 1452000));
    await second.waitForFunction(() => window.sirupSagaWorld.actors.some(actor => actor.equipment?.some(value => value.slot === -11 && value.itemId === 1452000)));
    await act(first, await item(first, 1002067), '#inventory-equip'); await act(first, await item(first, 1102054), '#inventory-equip');
    await first.locator('.inventory-panel').screenshot({ path: '.runtime/P06-inventory-grid.png' });
    await first.locator('.world-viewport').screenshot({ path: '.runtime/P06-equipment-attachments.png' });
    stage = 'inventory-lost-scroll-result-query';
    const hat = await item(first, 1002067), scroll = await item(first, 2040002), queriesBefore = proxy.queryCount;
    proxy.dropResultAction = 4;
    await select(first, scroll); await first.selectOption('#inventory-scroll-target', hat.instanceId); await first.click('#inventory-scroll');
    await settled(first);
    assert(proxy.lostResults === 1 && proxy.queryCount > queriesBefore, '강화 결과 유실을 같은 operation 조회로 복구하지 않았다.');
    const afterScroll = await snapshot(first), remainingHat = afterScroll.items.find(value => value.instanceId === hat.instanceId);
    assert(afterScroll.items.find(value => value.instanceId === scroll.instanceId).quantity === scroll.quantity - 1 && (!remainingHat || remainingHat.upgradeSlots === hat.upgradeSlots - 1), '강화 응답 유실 뒤 주문서 또는 강화 슬롯을 두 번 소비했다.');
    stage = 'inventory-not-found-same-id-retry';
    const currentCape = await item(first, 1102054); proxy.dropUseAction = 2;
    await select(first, currentCape); await first.click('#inventory-unequip');
    await first.waitForFunction(() => window.sirupSagaInventory.lastResult?.status === 'NotFound', undefined, { timeout: 15000 });
    const originalId = await first.evaluate(() => window.sirupSagaInventory.pending.operationId);
    await first.click('#inventory-retry'); await settled(first);
    assert(await first.evaluate(id => window.sirupSagaInventory.lastResult.operationId === id, originalId), '미확정 작업을 새 operationId로 재전송했다.');
    assert((await item(first, 1102054)).slot > 0, '같은 미확정 작업의 재전송이 장착 해제를 확정하지 않았다.');
    stage = 'inventory-unresolved-same-character-reconnect';
    const reconnectPotion = await item(first, 2000000), beforeReconnectRevision = (await snapshot(first)).revision;
    const reconnectStart = await first.evaluate(() => ({ baselineId: String(window.sirupSagaWorld.baseline.baselineId), inventoryRevision: String(window.sirupSagaInventory.snapshot.revision), serverTick: String(window.sirupSagaMovement.serverTick) }));
    proxy.suppressAssets = true; await select(first, reconnectPotion); await first.click('#inventory-use');
    const originalReconnectId = await first.evaluate(() => window.sirupSagaInventory.pending.operationId);
    proxy.reconnect = { operationId: originalReconnectId, start: reconnectStart };
    const reconnectDeadline = Date.now() + 10000;
    while (!proxy.results.some(value => value.operationId === originalReconnectId && value.status === 'Committed') && Date.now() < reconnectDeadline) await first.waitForTimeout(100);
    assert(proxy.results.some(value => value.operationId === originalReconnectId && value.status === 'Committed'), '응답 유실 전 실제 포션 commit을 확인하지 못했다.');
    assert(await first.evaluate(id => window.sirupSagaInventory.pending?.operationId === id, originalReconnectId), '유실된 자산 응답의 원래 작업 ID를 버렸다.');
    const beforeDisconnect = await first.evaluate(async () => (await (await fetch('/api/worlds/1/channels')).json()).find(channel => channel.channelId === 1));
    assert(beforeDisconnect.active === 2 && beforeDisconnect.pending === 0 && await second.evaluate(() => Boolean(window.sirupSagaWorld?.baseline && !document.querySelector('#leave-world').disabled)),
      '재접속 직전 두 계정이 정상 입장 상태가 아니다.');
    const releaseDeadline = Date.now() + 5000;
    await proxy.disconnect(); proxy.suppressAssets = false;
    await first.waitForFunction(() => !document.querySelector('#refresh-channels').disabled && document.querySelector('input[name="channel"]') && !document.querySelector('input[name="channel"]:checked'), undefined, { timeout: Math.max(1, releaseDeadline - Date.now()) });
    let released = false;
    while (Date.now() < releaseDeadline) {
      released = await first.evaluate(async characterId => {
        const [channels, characters] = await Promise.all([fetch('/api/worlds/1/channels').then(response => response.json()), fetch('/api/worlds/1/characters').then(response => response.json())]);
        const selected = channels.find(value => value.channelId === 1), own = characters.find(value => value.characterId === characterId);
        return selected.active === 1 && selected.pending === 0 && own?.isActive === false;
      }, credentials[0].characterId);
      if (released) break;
      await first.waitForTimeout(100);
    }
    assert(released, '5초 안에 동일 캐릭터 admission과 채널 counter를 반납하지 않았다.');
    await first.check('input[name="channel"][value="1"]'); await first.click('#enter-world'); await settled(first);
    const reconnected = await snapshot(first);
    assert(await first.evaluate(id => window.sirupSagaInventory.lastResult?.operationId === id && window.sirupSagaInventory.lastResult.status === 'Committed', originalReconnectId), '같은 캐릭터 재접속에서 새 fence로 원래 자산 작업을 조회하지 않았다.');
    assert(reconnected.revision === beforeReconnectRevision + 1n && reconnected.items.find(value => value.instanceId === reconnectPotion.instanceId).quantity === reconnectPotion.quantity - 1,
      '미확정 포션의 재접속 조회가 다시 소비하거나 자산 revision을 증가시켰다.');
    stage = 'inventory-full-bag-pickup';
    // 소유권 보호 대기는 실제 사다리로 오른 발판 위에서 진행해 정상 접촉 피해와 분리한다.
    await climbPlatform(first); await climbPlatform(second);
    const arrow = await item(second, 2061000); await act(second, arrow, '#inventory-drop');
    await first.waitForFunction(() => window.sirupSagaCombat.drops.some(drop => drop.itemId === 2061000));
    const fullDrop = await first.evaluate(() => window.sirupSagaCombat.drops.find(drop => drop.itemId === 2061000));
    await first.waitForFunction(until => Date.now() > Number(until) + 50, String(fullDrop.ownerUntil), { timeout: 35000, polling: 100 });
    await first.selectOption('#drop-select', fullDrop.dropId); await first.click('#pickup-drop');
    await first.waitForFunction(() => window.sirupSagaCombat.lastPickup?.status === 'Rejected');
    assert(await first.evaluate(() => window.sirupSagaCombat.lastPickup.code.includes('inventory_full')), '가득 찬 가방의 새 묶음 획득을 거절하지 않았다.');
    stage = 'inventory-contended-mesos-pickup';
    await second.fill('#inventory-mesos', '10'); await second.click('#inventory-drop-mesos'); await settled(second);
    await first.waitForFunction(() => window.sirupSagaCombat.drops.some(drop => drop.isMesos && drop.quantity === 10n));
    const mesosDrop = await first.evaluate(() => window.sirupSagaCombat.drops.find(drop => drop.isMesos && drop.quantity === 10n));
    await first.waitForFunction(until => Date.now() > Number(until) + 50, String(mesosDrop.ownerUntil), { timeout: 35000, polling: 100 });
    await first.selectOption('#drop-select', mesosDrop.dropId); await second.selectOption('#drop-select', mesosDrop.dropId);
    const previousFirst = await first.evaluate(() => window.sirupSagaCombat.lastPickup?.operationId), previousSecond = await second.evaluate(() => window.sirupSagaCombat.lastPickup?.operationId);
    await Promise.all([first.click('#pickup-drop'), second.click('#pickup-drop')]);
    await first.waitForFunction(old => window.sirupSagaCombat.lastPickup?.operationId !== old && ['Committed', 'Rejected'].includes(window.sirupSagaCombat.lastPickup.status), previousFirst);
    await second.waitForFunction(old => window.sirupSagaCombat.lastPickup?.operationId !== old && ['Committed', 'Rejected'].includes(window.sirupSagaCombat.lastPickup.status), previousSecond);
    assert(Number(await first.evaluate(() => window.sirupSagaCombat.lastPickup.accepted)) + Number(await second.evaluate(() => window.sirupSagaCombat.lastPickup.accepted)) === 1, '메소 경합 획득이 두 번 확정됐다.');
    stage = 'inventory-confirmed-death-revive-alive';
    await settled(first);
    await moveTo(first, 600);
    await first.bringToFront(); await first.locator('.world-viewport').focus(); await first.keyboard.down('ArrowDown'); await first.keyboard.down('Space');
    try { await first.waitForFunction(() => window.sirupSagaMovement.authoritativeState.dropRemaining > 0, undefined, { timeout: 5000 }); }
    finally { await first.keyboard.up('Space'); await first.keyboard.up('ArrowDown'); }
    await first.waitForFunction(() => window.sirupSagaMovement.authoritativeState.footholdId === 1 && window.sirupSagaMovement.authoritativeState.y >= 300 * 256, undefined, { timeout: 5000 });
    await moveTo(first, 350);
    await first.waitForFunction(() => window.sirupSagaWorld.actors.some(actor => actor.kind === 3 && actor.hp > 0), undefined, { timeout: 10000 });
    const mobX = await first.evaluate(() => window.sirupSagaWorld.actors.find(actor => actor.kind === 3 && actor.hp > 0)?.x);
    assert(Number.isInteger(mobX), '접촉 사망 회귀의 살아 있는 몬스터가 없다.');
    await moveTo(first, mobX);
    await first.waitForFunction(() => window.sirupSagaCombat.stats?.hp === 0 && window.sirupSagaInventory.snapshot?.stats.hp === 0, undefined, { timeout: 20000 });
    assert(await first.locator('.world-actor-name.self .world-hp').getAttribute('title') === `HP 0/${(await snapshot(first)).stats.maxHp}`, '사망 HPbar가 같은 revision 성장 상태와 다르다.');
    await first.click('#revive-character');
    await first.waitForFunction(() => window.sirupSagaCombat.stats?.hp > 0 && window.sirupSagaInventory.snapshot?.stats.hp > 0 && !window.sirupSagaInventory.loading && window.sirupSagaMovement?.authoritativeState, undefined, { timeout: 15000 });
    const reviveX = await first.evaluate(() => window.sirupSagaMovement.authoritativeState.x);
    await first.locator('.world-viewport').focus(); await first.keyboard.down('ArrowLeft');
    try { await first.waitForFunction(x => window.sirupSagaMovement.authoritativeState.x < x - 10 * 256, reviveX); }
    finally { await first.keyboard.up('ArrowLeft'); }
    stage = 'inventory-lost-portal-result-recovery';
    await settled(first); await moveTo(first, -390);
    await first.waitForFunction(() => !document.querySelector('#use-portal').disabled);
    proxy.dropPortalResult = true; await first.click('#use-portal');
    await first.waitForFunction(() => window.sirupSagaMovement?.mapId === 100000001 && document.querySelector('#entry-status').textContent.includes('현재 맵과 이동 상태를 복구했다'), undefined, { timeout: 15000 });
    assert(proxy.lostPortalResults === 1, '실제 포탈 결과 하나를 유실시키지 않았다.');
    const resumedX = await first.evaluate(() => window.sirupSagaMovement.authoritativeState.x);
    await first.locator('.world-viewport').focus(); await first.keyboard.down('ArrowRight');
    try { await first.waitForFunction(x => window.sirupSagaMovement.authoritativeState.x > x + 10 * 256, resumedX); }
    finally { await first.keyboard.up('ArrowRight'); }
    const returnPortalX = await first.evaluate(() => window.sirupSagaInspector.preview.maps.find(map => map.mapId === window.sirupSagaMovement.mapId).portals.find(portal => portal.targetMapId === 100000000).x);
    await moveTo(first, returnPortalX); await first.waitForFunction(() => !document.querySelector('#use-portal').disabled); await first.click('#use-portal');
    await first.waitForFunction(() => window.sirupSagaMovement?.mapId === 100000000 && document.querySelector('#entry-status').textContent.includes('포탈을 이용했다'));
    stage = 'inventory-saved-leave-convergence';
    await settled(first); const final = await snapshot(first);
    for (const { page: player } of players) { await player.click('#leave-world'); await player.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다')); }
    const durable = await first.evaluate(async characterId => (await fetch(`/api/characters/${characterId}/inventory`)).json(), credentials[0].characterId);
    assert(durable.revision === String(final.revision) && durable.items.length === final.items.length && durable.items.every(value => final.items.some(item => item.instanceId === value.instanceId && item.quantity === value.quantity && item.slot === value.slot && item.upgradeSlots === value.upgradeSlots)), '서버 DB와 브라우저 가방이 수렴하지 않았다.');
    await page.evaluate(value => { window.__sirupInventoryRestart = value; delete window.__sirupInventoryPlayers; }, { ...credentials[0], inventory: durable });
    for (const { page: player } of players) { await player.waitForFunction(() => !document.querySelector('#logout-account').disabled); await player.click('#logout-account'); await player.waitForFunction(() => document.querySelector('#world-controls').hidden); }
    assert(errors.length === 0, '브라우저 또는 wire proxy 예외가 있다.');
    return { actualGateway: true, movementRecovery, reviveSettlement, inventoryApiOwnershipProtected: true, potionDuplicateOnce: true, futureInventoryCombatAtomic: true, assetPendingPortalBlocked: true,
      lostPortalResultFullRecovery: true, pastRevisionRejected: true, actualDrag: true, selfAndRemoteEquipment: true, lostScrollSameIdQuery: true,
      notFoundSameIdRetry: true, unresolvedSameCharacterReconnectQuery: true, fullBagPickupRejected: true, contendedPickupExactlyOne: true,
      confirmedSelfDeathReviveAlive: true, durableConvergence: true, savedLeave: true };
  } catch (error) {
    const diagnostics = [];
    for (const { page: player, proxy } of players) diagnostics.push({ ...(await player.evaluate(() => ({ entryStatus: document.querySelector('#entry-status')?.textContent, combatStatus: document.querySelector('#combat-status')?.textContent, inventoryStatus: document.querySelector('#inventory-status')?.textContent, inventory: window.sirupSagaInventory && { loading: window.sirupSagaInventory.loading, revision: String(window.sirupSagaInventory.snapshot?.revision), pendingAction: window.sirupSagaInventory.pending?.action, lastStatus: window.sirupSagaInventory.lastResult?.status, lastCode: window.sirupSagaInventory.lastResult?.code }, hp: window.sirupSagaCombat?.stats?.hp,
      movement: window.sirupSagaMovement && { authoritative: window.sirupSagaMovement.authoritativeState, inputSequence: String(window.sirupSagaMovement.inputSequence), acceptedInput: String(window.sirupSagaMovement.acceptedInput), pendingCount: window.sirupSagaMovement.pendingCount, mapId: window.sirupSagaMovement.mapId,
        baselineId: String(window.sirupSagaMovement.baselineId), focused: window.sirupSagaMovement.focused, held: window.sirupSagaMovement.held, blocked: window.sirupSagaMovement.blocked, loading: window.sirupSagaMovement.loading, paused: window.sirupSagaMovement.paused, recovering: window.sirupSagaMovement.recovering, dead: window.sirupSagaMovement.dead, releaseReason: window.sirupSagaMovement.releaseReason, releaseCount: window.sirupSagaMovement.releaseCount },
      focus: { hasFocus: document.hasFocus(), hidden: document.hidden, activeElement: document.activeElement?.className }, nativeInputEvents: window.__sirupInputEvents, moveTrace: window.__sirupMoveTrace })).catch(() => ({ unavailable: true }))), ticketRequests: proxy.ticketRequests, ticketResponses: proxy.ticketResponses, movementInputs: proxy.movementInputs, reviveSends: proxy.reviveSends, reviveResults: proxy.reviveResults, deathGrowth: proxy.deathGrowth,
      reconnectStart: proxy.reconnect?.start,
      reconnectSends: proxy.useSends.filter(value => value.operationId === proxy.reconnect?.operationId).map(({ operationId, ...safe }) => safe),
      reconnectResults: proxy.results.filter(value => value.operationId === proxy.reconnect?.operationId).map(({ operationId, ...safe }) => safe),
      reconnectAssets: proxy.assetReplies.map(({ operationId, ...safe }) => ({ ...safe, matchesOriginal: operationId === proxy.reconnect?.operationId })) });
    throw new Error('P06_BROWSER_DIAGNOSTIC:' + JSON.stringify({ stage, error: error.message.split('\n')[0], pageErrors: errors, pages: diagnostics }));
  } finally { for (const { page: player } of players) await player.context().close(); }
}
