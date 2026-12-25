async page => {
  const installWire = () => {
    // 실제 native socket과 전송 순서를 유지한다. 유실할 Event 패킷만 동기적으로 버린다.
    // Playwright Node 중계의 패킷별 IPC 비용을 제품의 입력·렌더 성능으로 측정하지 않는다.
    const NativeSocket = window.WebSocket, codec = window.__sirupEventWireCodec;
    const state = window.__sirupEventWireProxy = { uses: [], queries: [], results: [], transfers: [], moves: [], connections: 0, lostResults: 0, lostFulls: 0, holdRecovery: false, loseCoupon: false, dropCoupon: false };
    const names = { 16: 'MoveInput', 60: 'TransferResult', 62: 'EventUse', 63: 'EventRequest', 64: 'EventFull', 65: 'EventResult' };
    const packetId = data => data instanceof ArrayBuffer ? new DataView(data).getUint16(4, true) : ArrayBuffer.isView(data) ? new DataView(data.buffer, data.byteOffset, data.byteLength).getUint16(4, true) : 0;
    const decode = (data, id) => codec[names[id]].deserialize(codec.decodePacket(data instanceof ArrayBuffer ? data : data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)).body);
    const inbound = event => {
      const id = packetId(event.data);
      if (id !== 60 && id !== 65 && !(id === 64 && (state.loseCoupon || state.lossPending || state.holdRecovery))) return true;
      const value = decode(event.data, id);
      if (id === 60) { state.transfers.push(value); if (value.state === 'OwnerTransferred') state.moves = []; }
      if (id === 65) {
        state.results.push(value);
        if (state.holdRecovery && state.lostId === value.operationId) return false;
        if (state.loseCoupon && value.accepted && value.code === 'PersonalRewardClaimed') { state.loseCoupon = false; state.lossPending = true; state.lostId = value.operationId; state.lostResults++; return false; }
        if (state.lossPending && value.operationId === state.lostId) state.lossPending = false;
      }
      if (id === 64 && state.lostId === value.lastOperationId && (state.holdRecovery || state.lostFulls === 0)) { state.lostFulls++; return false; }
      return true;
    };
    window.WebSocket = class extends NativeSocket {
      constructor(...args) { super(...args); state.connections++; }
      send(data) {
        const id = packetId(data);
        if (id === 16 && state.moves.length < 8) { const value = decode(data, id); state.moves.push({ sequence: String(value.inputSequence), clientTick: String(value.clientTick), horizontal: value.horizontal, vertical: value.vertical, owner: String(value.ownerEpoch), now: Date.now() }); }
        if (id === 62 || id === 63) {
          const value = decode(data, id); (id === 62 ? state.uses : state.queries).push(value);
          if (id === 62 && state.dropCoupon && value.intent.action === 2 && value.intent.answer === 0) { state.dropCoupon = false; state.droppedId = value.intent.operationId; return; }
        }
        super.send(data);
      }
      set onmessage(handler) { this.applicationMessageHandler = handler; super.onmessage = handler ? event => { if (inbound(event)) handler.call(this, event); } : null; }
      get onmessage() { return this.applicationMessageHandler; }
    };
    window.__sirupLoseEventReward = () => { state.loseCoupon = true; };
    window.__sirupReleaseEventRecovery = () => { state.holdRecovery = false; };
    window.__sirupEventRecoveryWire = () => ({ originalId: state.lostId, mutationIds: state.uses.map(value => value.intent.operationId), queryIds: state.queries.map(value => value.pendingOperationId), lostResults: state.lostResults, lostFulls: state.lostFulls });
    window.__sirupFullEventWire = () => ({ originalId: state.lostId, mutations: state.uses.filter(value => value.intent.operationId === state.lostId).length, queries: state.queries.filter(value => value.pendingOperationId === state.lostId).length, lostResults: state.lostResults, lostFulls: state.lostFulls });
  };
  const prepared = await page.evaluate(() => window.__sirupEventPlayers), players = [], errors = [];
  const mode = await page.evaluate(() => window.__sirupEventMode);
  const partyQuest = mode === 'ludibrium-full'
    ? { count: 6, outside: 922010000, level: 40, entryNpc: 2040034, entry: 922010100, stageNpc: 2040036 }
    : mode === 'deadmine-full'
      ? { count: 4, outside: 211042300, level: 50, entryNpc: 2030008, entry: 280010000, stageNpc: 2032002 }
      : { count: 4, outside: 103000000, level: 25, entryNpc: 9020000, entry: 103000800, stageNpc: 9020001 };
  const assert = (value, message) => { if (!value) throw new Error(message); }; let stage = 'event-four-browser-entry';
  const settled = async player => { await player.waitForFunction(() => window.sirupSagaWorld?.baseline && !window.sirupSagaWorld.loading && window.sirupSagaInventory?.snapshot && !window.sirupSagaInventory.loading && !window.sirupSagaInventory.pending && window.sirupSagaAbility?.snapshot && !window.sirupSagaAbility.loading && window.sirupSagaSocial?.full && !window.sirupSagaSocial.pending && window.sirupSagaEconomy?.full && !window.sirupSagaEconomy.pending && window.sirupSagaEvent?.full && window.sirupSagaEvent.assetsReady && !window.sirupSagaEvent.pending && !window.sirupSagaEvent.suspended && !window.sirupSagaTransfer?.pending, undefined, { timeout: 20000 }); await players.find(value => value.page === player)?.proxy.flush(); };
  const snapshot = player => player.evaluate(() => ({ baseline: window.sirupSagaWorld.baseline, event: window.sirupSagaEvent.full, inventory: window.sirupSagaInventory.snapshot, ability: window.sirupSagaAbility.snapshot, economy: window.sirupSagaEconomy.full }));
  const count = (state, id) => state.inventory.items.filter(item => item.itemId === id).reduce((total, item) => total + item.quantity, 0);
  const socialAction = async (player, button) => { await settled(player); const revision = await player.evaluate(() => window.sirupSagaSocial.full.revision); await button.click(); await player.waitForFunction(revision => window.sirupSagaSocial.full?.revision > revision && !window.sirupSagaSocial.pending, revision); await Promise.all(players.map(other => other.page.waitForFunction(revision => window.sirupSagaSocial.full?.revision > revision, revision))); };
  const eventAction = async (player, button, accepted = true) => { await settled(player); const previous = await player.evaluate(() => window.sirupSagaEvent.lastResult?.operationId); await button.click(); await player.waitForFunction(previous => window.sirupSagaEvent.lastResult?.operationId !== previous && window.sirupSagaEvent.lastResult && !['Pending','event_busy','event_members_busy','event_unavailable','event_io_busy'].includes(window.sirupSagaEvent.lastResult.code), previous); await settled(player); const result = await player.evaluate(() => window.sirupSagaEvent.lastResult); assert(result.accepted === accepted, '이벤트 요청 결과가 다르다: ' + result.code); return result; };
  const moveTo = async (player, x) => { await player.bringToFront(); await player.locator('.world-viewport').scrollIntoViewIfNeeded(); await player.locator('.world-viewport').click({ position: { x: 20, y: 20 } }); const current = await player.evaluate(() => window.sirupSagaMovement.authoritativeState.x / 256); if (Math.abs(current - x) > 8) { const key = current > x ? 'ArrowLeft' : 'ArrowRight'; await player.keyboard.down(key); try { await player.waitForFunction(({ x, left }) => left ? window.sirupSagaMovement.authoritativeState.x / 256 <= x : window.sirupSagaMovement.authoritativeState.x / 256 >= x, { x, left: key === 'ArrowLeft' }, { timeout: 10000 }); } finally { await player.keyboard.up(key); } } await player.locator('#event-status').click(); await player.waitForFunction(() => window.sirupSagaMovement.authoritativeState.vx === 0); };
  const selectNpc = async (player, id) => { const actor = await player.evaluate(id => window.sirupSagaWorld.actors.find(actor => actor.contentId === 'npc:' + id), id); assert(actor, '현재 맵 이벤트 NPC가 없다: ' + id); await player.selectOption('#event-npc', `${actor.slot}:${actor.generation}`); return actor; };
  const economyAction = async (player, button) => { await settled(player); const previous = await player.evaluate(() => window.sirupSagaEconomy.lastResult?.operationId); await button.click(); await player.waitForFunction(id => window.sirupSagaEconomy.lastResult?.operationId !== id && ['Committed','Rejected'].includes(window.sirupSagaEconomy.lastResult?.status), previous); await settled(player); const result = await player.evaluate(() => window.sirupSagaEconomy.lastResult); assert(result.accepted, '통행증 실제 거래가 거절됐다: ' + result.code); for (const other of players) await other.page.waitForFunction(revision => window.sirupSagaEconomy.full?.revision >= revision, result.revision); };
  const tradeButton = (player, id, action) => player.locator('#economy-trades p').filter({ hasText: id }).locator(`[data-action="${action}"]`);
  try {
    assert(prepared?.length === partyQuest.count, '파티 퀘스트별 실제 계정 수가 맞지 않는다.');
    for (const credentials of prepared) {
      let player; for (const context of page.context().browser().contexts()) for (const candidate of context.pages()) if (await candidate.evaluate(role => window.__sirupEventRole === role, credentials.role).catch(() => false)) player = candidate;
      assert(player, '실제 이벤트 준비 브라우저가 없다.'); player.on('pageerror', error => errors.push(error.message.split('\n')[0]));
      const proxy = { uses: [], queries: [], results: [], transfers: [], moves: [], lostResults: 0, lostFulls: 0, connections: 0, holdRecovery: false, loseCoupon: false, dropCoupon: false, droppedId: undefined, lostId: undefined };
      proxy.flush = async () => Object.assign(proxy, await player.evaluate(() => window.__sirupEventWireProxy));
      proxy.armLoss = async () => { await player.evaluate(() => { window.__sirupEventWireProxy.loseCoupon = true; }); };
      proxy.armDrop = async () => { await player.evaluate(() => { window.__sirupEventWireProxy.dropCoupon = true; }); };
      players.push({ page: player, credentials, proxy }); await player.reload();
      await player.evaluate(async ({ source, factory }) => {
        if (source) (0, eval)(source);
        else {
          const contract = await import('/src/generated/protocol/PacketContract.ts');
          const codec = { decodePacket: contract.decodePacket };
          for (const name of ['MoveInput','TransferResult','EventUse','EventRequest','EventFull','EventResult']) codec[name] = (await import('/src/generated/protocol/' + name + '.ts'))[name];
          window.__sirupEventWireCodec = codec;
        }
        (0, eval)('(' + factory + ')()');
      }, { source: typeof __sirupCodecSource === 'undefined' ? undefined : __sirupCodecSource, factory: installWire.toString() });
 await player.fill('#account-name', credentials.username); await player.fill('#account-password', credentials.password); await player.locator('#account-form button[type="submit"]').click();
      await player.waitForFunction(() => !document.querySelector('#world-controls').hidden); if (await player.locator('#world-select').inputValue() !== '1') await player.selectOption('#world-select', '1'); await player.waitForFunction(id => [...document.querySelector('#character-select').options].some(option => option.value === id), credentials.characterId); await player.selectOption('#character-select', credentials.characterId); await player.click('#refresh-channels'); await player.waitForFunction(() => Boolean(document.querySelector('input[name="channel"][value="1"]:not(:disabled)'))); assert(await player.locator('input[name="channel"]:checked').count() === 0, '이벤트 채널이 자동 선택됐다.'); await player.check('input[name="channel"][value="1"]'); await player.click('#enter-world'); await settled(player); await player.evaluate(role => { window.__sirupEventRole = role; }, credentials.role);
      const state = await snapshot(player); assert(state.baseline.mapId === partyQuest.outside && state.inventory.stats.level === partyQuest.level && state.baseline.instanceId === '00000000-0000-0000-0000-000000000000', '이벤트 입장 fixture가 맞지 않는다.');
    }
    const leader = players[0].page; stage = 'event-native-party-create'; await socialAction(leader, leader.locator('#party-create'));
    for (const member of players.slice(1)) { await leader.fill('#social-target', member.credentials.name); await socialAction(leader, leader.locator('#party-invite')); await socialAction(member.page, member.page.locator('#social-invitations button').filter({ hasText: '수락' })); }
    stage = 'event-native-entry-npc'; const entryActor = await selectNpc(leader, partyQuest.entryNpc); await leader.selectOption('#npc-target', `${entryActor.slot}:${entryActor.generation}`); const originalConnections = players.map(value => value.proxy.connections); await leader.click('#npc-open');
    if (mode === 'deadmine-full') await leader.click('#event-enter');
    await Promise.all(players.map(async player => {
      await player.page.waitForFunction(map => window.sirupSagaWorld.baseline?.mapId === map && window.sirupSagaWorld.baseline.instanceId !== '00000000-0000-0000-0000-000000000000', partyQuest.entry); await settled(player.page);
      await player.page.evaluate(() => {
        const value = window.__sirupBrowserTiming = { startedAt: performance.now(), lastAt: performance.now(), frames: 0, gaps: [], longTasks: 0, longTaskMs: 0, longestTaskMs: 0 };
        const gl = document.querySelector('.world-viewport canvas')?.getContext('webgl2'), renderer = gl?.getExtension('WEBGL_debug_renderer_info'); value.renderer = renderer ? gl.getParameter(renderer.UNMASKED_RENDERER_WEBGL) : 'unavailable';
        const observer = new PerformanceObserver(list => { for (const task of list.getEntries()) { value.longTasks++; value.longTaskMs += task.duration; value.longestTaskMs = Math.max(value.longestTaskMs, task.duration); } });
        observer.observe({ type: 'longtask', buffered: false });
        const frame = at => { value.frames++; value.gaps.push(at - value.lastAt); if (value.gaps.length > 256) value.gaps.shift(); value.lastAt = at; if (at - value.startedAt < 60000) requestAnimationFrame(frame); else observer.disconnect(); };
        requestAnimationFrame(frame);
      });
    }));
    for (const player of players) { await moveTo(player.page, 250); await selectNpc(player.page, partyQuest.stageNpc); }
    const entered = await snapshot(leader); const browserTiming = await Promise.all(players.map(value => value.page.evaluate(() => { const sample = window.__sirupBrowserTiming, elapsedMs = performance.now() - sample.startedAt, ordered = sample.gaps.slice().sort((a,b) => a-b); return { elapsedMs: Math.round(elapsedMs), frames: sample.frames, fps: sample.frames * 1000 / elapsedMs, frameP99Ms: ordered[Math.floor((ordered.length-1)*.99)] ?? 0, longTasks: sample.longTasks, longTaskMs: sample.longTaskMs, longestTaskMs: sample.longestTaskMs }; }))); assert(entered.event.participants.length === partyQuest.count && entered.event.status === 'Active' && entered.event.deadline > BigInt(Date.now()) && !entered.event.question && players.every((value, index) => value.proxy.connections === originalConnections[index]), '실제 파티 입장·동일 WS·deadline·개인 질문 구분이 맞지 않는다.'); await leader.screenshot({ path: 'C:/github_dev/SirupSaga/.runtime/P12-event-entry.png', fullPage: true });
    if (mode === 'ludibrium-full' || mode === 'deadmine-full') {
      assert((await Promise.all(players.map(value => snapshot(value.page)))).every(value => !value.event.question), '다른 파티 퀘스트에 뒷골목 쿠폰 질문이 게시됐다.');
      return { actualNativePartySize: players.length, explicitChannels: players.map(() => 1), nativeNpcEntry: true, sameWebSocketInstancePlacement: true, noKerningCouponQuestions: true, eventId: entered.event.eventId, characterIds: prepared.map(value => value.characterId) };
    }
    if (await page.evaluate(() => window.__sirupEventMode === 'crash')) {
      stage = 'event-crash-accepted-coupon-lost-result-full'; const member = players[1]; await member.page.evaluate(() => { window.__sirupEventWireProxy.holdRecovery = true; }); await member.proxy.armLoss();
      await member.page.click('#event-coupon'); const deadline = Date.now() + 10000; while (!member.proxy.lostId && Date.now() < deadline) { await member.page.waitForTimeout(50); await member.proxy.flush(); }
      assert(member.proxy.lostId && await member.page.evaluate(id => window.sirupSagaEvent.pending?.operationId === id, member.proxy.lostId), '실제 확정 coupon의 유실된 원래 요청이 pending으로 남지 않았다.');
      member.credentials.lostOperationId = member.proxy.lostId;
      for (const player of players) { const state = await snapshot(player.page); player.credentials.originalOwner = String(state.baseline.ownerEpoch); player.credentials.beforeStatsRevision = String(state.inventory.stats.statsRevision); player.credentials.beforeCrashAssets = JSON.stringify({ stats: { ...state.inventory.stats, statsRevision: undefined }, items: state.inventory.items.filter(item => ![4001007,4001008].includes(item.itemId)).slice().sort((a,b) => a.instanceId.localeCompare(b.instanceId)) },(_,value) => typeof value === 'bigint' ? String(value) : value); }
      await page.evaluate(value => { window.__sirupEventPlayers = value; }, players.map(value => value.credentials));
      return { actualFourBrowserPartyEntry: true, explicitChannels: [1,1,1,1], nativeNpcEntry: true, actualAcceptedCouponLostResultAndFull: true, unresolvedOriginalId: member.proxy.lostId, eventId: entered.event.eventId, characterIds: prepared.map(value => value.characterId) };
    }
    if (await page.evaluate(() => ['timeout','kerning-full'].includes(window.__sirupEventMode))) return { actualFourBrowserPartyEntry: true, explicitChannels: [1,1,1,1], nativeNpcEntry: true, sameWebSocketInstancePlacement: true, browserTiming, deadline: String(entered.event.deadline), eventId: entered.event.eventId, characterIds: prepared.map(value => value.characterId) };
    stage = 'event-stage-items-guard'; const missing = await eventAction(leader, leader.locator('#event-stage'), false); assert(missing.code === 'event_stage_items_missing' && !(await snapshot(leader)).event.clearedMaps.includes(103000800), '통행증 없는 단계 요청을 거절하지 못했다.');
    stage = 'event-native-locked-portal'; await moveTo(leader,750); await leader.click('#use-portal'); await leader.waitForFunction(() => window.sirupSagaTransfer.lastResult?.code === 'event_portal_locked' && !window.sirupSagaTransfer.pending); await settled(leader); assert((await snapshot(leader)).baseline.mapId === 103000800 && await leader.locator('.world-event-gate[data-portal-id="spawn"]').count() === 0, '잠긴 단계 포탈이 이동했거나 spawn 포탈을 입력 대상으로 표시했다.'); await moveTo(leader,250);
    stage = 'event-personal-coupon-original-id-query';
    for (const [index, member] of players.slice(1).entries()) {
      const before = await snapshot(member.page); assert(before.event.question && !before.event.questionCompleted && count(before, 4001007) === 40, '원래 개인 질문과 준비 쿠폰이 없다.');
      let result;
      if (index === 0) { await member.proxy.armLoss(); result = await eventAction(member.page, member.page.locator('#event-coupon')); }
      else {
        await member.proxy.armDrop(); await member.page.click('#event-coupon');
        await member.page.waitForFunction(() => window.sirupSagaEvent.lastResult?.code === 'event_operation_not_found' && !document.querySelector('#event-retry').hidden && !document.querySelector('#event-cancel').hidden);
        await member.proxy.flush(); const original = member.proxy.uses.find(value => value.intent.operationId === member.proxy.droppedId).intent;
        assert(count(await snapshot(member.page),4001007) === 40 && count(await snapshot(member.page),4001008) === 0 && member.proxy.uses.filter(value => value.intent.operationId === original.operationId).length === 1, '미수신 요청의 Query가 자산을 바꾸거나 자동 mutation을 재전송했다.');
        if (index === 1) {
          await member.page.click('#event-retry'); await member.page.waitForFunction(id => window.sirupSagaEvent.lastResult?.operationId === id && window.sirupSagaEvent.lastResult.accepted, original.operationId); await settled(member.page); result = await member.page.evaluate(() => window.sirupSagaEvent.lastResult);
          const uses = member.proxy.uses.filter(value => value.intent.operationId === original.operationId), semantic = value => JSON.stringify(value,(_,value) => typeof value === 'bigint' ? String(value) : value);
          assert(uses.length === 2 && semantic(uses[0].intent) === semantic(uses[1].intent), '명시 재전송이 원래 ID 또는 NPC/event/revision 내용을 바꿨다.');
        } else {
          await member.page.click('#event-cancel'); await settled(member.page); assert(member.proxy.uses.filter(value => value.intent.operationId === original.operationId).length === 1, '미확정 요청 취소가 mutation을 전송했다.');
          result = await eventAction(member.page, member.page.locator('#event-coupon')); assert(result.operationId !== original.operationId, '미확정 취소 후 새 선택이 원래 ID를 다시 사용했다.');
        }
      }
      const after = await snapshot(member.page); assert(result.code === 'PersonalRewardClaimed' && after.event.questionCompleted && count(after, 4001008) === 1 && [8,10,15,20,25,35].includes(count(before,4001007)-count(after,4001007)), '개인 쿠폰 질문의 실제 비용과 통행증을 한 번 확정하지 못했다.');
      await Promise.all(players.map(player => player.page.waitForFunction(revision => window.sirupSagaEvent.full?.stageRevision >= revision, after.event.stageRevision)));
      if (index === 0) assert(member.proxy.lostResults === 1 && member.proxy.lostFulls === 1 && member.proxy.uses.filter(value => value.intent.operationId === member.proxy.lostId).length === 1 && member.proxy.queries.some(value => value.pendingOperationId === member.proxy.lostId), '응답·Full 유실 뒤 원래 ID readonly Query만으로 복구하지 못했다.');
    }
    await players[1].page.screenshot({ path: 'C:/github_dev/SirupSaga/.runtime/P12-event-coupon.png', fullPage: true });
    stage = 'event-native-pass-trades';
    for (const member of players.slice(1)) { await member.page.fill('#economy-target', players[0].credentials.name); await economyAction(member.page, member.page.locator('#trade-invite')); const trade = (await snapshot(member.page)).economy.trades.find(value => value.state === 'Invited').tradeId; await economyAction(leader, tradeButton(leader, trade, 1)); const item = (await snapshot(member.page)).inventory.items.find(item => item.itemId === 4001008); await member.page.selectOption('#economy-item', item.instanceId); await member.page.fill('#economy-quantity', '1'); await economyAction(member.page, tradeButton(member.page, trade, 2)); await economyAction(member.page, tradeButton(member.page, trade, 4)); await economyAction(leader, tradeButton(leader, trade, 4)); await economyAction(member.page, tradeButton(member.page, trade, 5)); await economyAction(leader, tradeButton(leader, trade, 5)); }
    assert(count(await snapshot(leader),4001008) === 3, '세 통행증을 실제 거래로 파티장에게 모으지 못했다.'); stage = 'event-native-stage-clear'; const beforeClear = await snapshot(leader); const clear = await eventAction(leader, leader.locator('#event-stage')); assert(clear.code === 'StageCleared', '실제 첫 단계 통과가 아니다.'); for (const player of players) { await player.page.waitForFunction(() => window.sirupSagaEvent.full.clearedMaps.includes(103000800)); await settled(player.page); }
    const afterClear = await snapshot(leader); assert(count(afterClear,4001008) === 0 && afterClear.inventory.stats.exp === beforeClear.inventory.stats.exp + 100n, '첫 단계 비용과 EXP100을 한 번 적용하지 못했다.'); await leader.screenshot({ path: 'C:/github_dev/SirupSaga/.runtime/P12-event-stage.png', fullPage: true });
    stage = 'event-native-cleared-stage-portal';
    for (const [index, player] of players.entries()) { const before = await snapshot(player.page); await moveTo(player.page,750); await player.page.click('#use-portal'); await player.page.waitForFunction(() => window.sirupSagaWorld.baseline?.mapId === 103000801 && !window.sirupSagaTransfer.pending); await settled(player.page); const after = await snapshot(player.page); assert(after.baseline.channelId === 1 && after.baseline.instanceId === entered.event.eventId && after.baseline.ownerEpoch > before.baseline.ownerEpoch && player.proxy.connections === originalConnections[index], '단계 포탈이 동일 채널·같은 WS·event instance·새 owner를 유지하지 못했다.'); }
    stage = 'event-native-leader-leave'; await eventAction(leader, leader.locator('#event-leave')); for (const player of players) { await player.page.waitForFunction(() => window.sirupSagaWorld.baseline?.mapId === 103000890 && window.sirupSagaWorld.baseline.instanceId === '00000000-0000-0000-0000-000000000000'); await settled(player.page); const after = await snapshot(player.page); assert(after.baseline.channelId === 1 && count(after,4001007) === 0 && count(after,4001008) === 0, '파티장 퇴장이 동일 채널 전원 정상맵과 아이템 정리를 확정하지 못했다.'); await player.page.evaluate(() => { window.__sirupEventDurable = JSON.stringify({ map: window.sirupSagaWorld.baseline?.mapId, items: window.sirupSagaInventory.snapshot.items, stats: window.sirupSagaInventory.snapshot.stats }, (_,value) => typeof value === 'bigint' ? String(value) : value); }); }
    for (const player of players) player.credentials.durable = await player.page.evaluate(() => window.__sirupEventDurable); await page.evaluate(value => { window.__sirupEventPlayers = value; }, players.map(value => value.credentials)); await leader.screenshot({ path: 'C:/github_dev/SirupSaga/.runtime/P12-event-leave.png', fullPage: true });
    for (const player of players) { await player.page.click('#leave-world'); await player.page.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다')); await player.page.click('#logout-account'); }
    assert(errors.length === 0, '이벤트 브라우저 오류: ' + errors.join(' | '));
    return { actualFourBrowserPartyEntry: true, explicitChannels: [1,1,1,1], nativeNpcEntry: true, sameWebSocketInstancePlacement: true, ownOriginalQuestions: true, actualCouponCostsAndOnePassEach: true, originalIdReadOnlyQueryAfterLostResultAndFull: true, noAutomaticMutationResend: true, notFoundExplicitOriginalIntentRetry: true, notFoundCancelAndNewIntent: true, actualThreePassTrades: true, actualStageOneCostAndExp: true, actualLockedAndClearedStagePortal: true, sameChannelSameSocketInstanceGateTransfer: true, leaderLeaveAllExitAndCleanup: true, eventId: entered.event.eventId, characterIds: prepared.map(value => value.characterId), pageErrors: errors.length };
  } catch (error) { for (const player of players) await player.proxy.flush().catch(() => {}); const states = []; for (const player of players) states.push(await player.page.evaluate(() => ({ entry: document.querySelector('#entry-status').textContent, event: document.querySelector('#event-status').textContent, summary: document.querySelector('#event-summary').textContent, baseline: window.sirupSagaWorld?.baseline && { map: window.sirupSagaWorld.baseline?.mapId, instance: window.sirupSagaWorld.baseline.instanceId, owner: String(window.sirupSagaWorld.baseline.ownerEpoch) }, eventReady: window.sirupSagaEvent?.assetsReady, eventPending: !!window.sirupSagaEvent?.pending, transferPending: !!window.sirupSagaTransfer?.pending, inventoryLoading: window.sirupSagaInventory?.loading, abilityLoading: window.sirupSagaAbility?.loading, movement: JSON.parse(JSON.stringify(window.sirupSagaMovement, (_, value) => typeof value === 'bigint' ? String(value) : value)), focusedElement: document.activeElement?.className, hidden: document.hidden, documentFocused: document.hasFocus(), browserTiming: window.__sirupBrowserTiming })).catch(() => null)); throw new Error('P12_BROWSER_DIAGNOSTIC:' + JSON.stringify({ stage, error: error.message.split('\n')[0], pageErrors: errors, states, wire: players.map(value => ({ role: value.credentials.role, moves: value.proxy.moves, eventResults: value.proxy.results.slice(-6).map(result => ({ id: result.operationId, accepted: result.accepted, code: result.code })), transfers: value.proxy.transfers.slice(-12).map(result => ({ id: result.transferId, state: result.state, code: result.code, accepted: result.accepted, map: result.mapId, instance: result.instanceId, owner: String(result.ownerEpoch) })) })) })); }
}
