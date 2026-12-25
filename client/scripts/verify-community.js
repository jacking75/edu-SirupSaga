async page => {
  const installWire = () => {
    const codec = window.__sirupCommunityWireCodec;
    if (!codec) throw new Error('P14 정식 생성 wire codec이 없다.');
    const NativeSocket = window.WebSocket, keys = ['room', 'community', 'admin'], sockets = [];
    const state = window.__sirupCommunityWire = Object.fromEntries(keys.map(key => [key, { mutations: [], queries: [], lostResults: 0, lostFulls: 0, armed: false, holdRecovery: false, originalId: undefined }]));
    const packetId = data => data instanceof ArrayBuffer ? new DataView(data).getUint16(4, true) : ArrayBuffer.isView(data) ? new DataView(data.buffer, data.byteOffset, data.byteLength).getUint16(4, true) : 0;
    const decode = (data, name) => codec[name].deserialize(codec.decodePacket(data instanceof ArrayBuffer ? data : data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)).body);
    const message = event => {
      const ids = { 73: ['room', 'RoomFull', false], 74: ['room', 'RoomResult', true], 76: ['community', 'CommunityFull', false], 77: ['community', 'CommunityResult', true], 79: ['admin', 'WorldAdminFull', false], 80: ['admin', 'WorldAdminResult', true] };
      const route = ids[packetId(event.data)]; if (!route) return true;
      const current = state[route[0]]; if (!current.armed && !current.originalId) return true;
      const value = decode(event.data, route[1]);
      if (route[2]) {
        if (current.armed && value.accepted) { current.armed = false; current.originalId = value.operationId; current.lostResults++; return false; }
        if (current.holdRecovery && current.originalId === value.operationId) return false;
      } else if (current.originalId === value.lastOperationId && (current.holdRecovery || current.lostFulls === 0)) { current.lostFulls++; return false; }
      return true;
    };
    window.WebSocket = class extends NativeSocket {
      constructor(...args) { super(...args); sockets.push(this); }
      set onmessage(handler) { this.applicationMessageHandler = handler; super.onmessage = handler ? event => { if (message(event)) handler.call(this, event); } : null; }
      get onmessage() { return this.applicationMessageHandler; }
      send(data) {
        const routes = { 72: ['room', 'RoomUse'], 75: ['community', 'CommunityUse'], 78: ['admin', 'WorldAdminUse'] }, route = routes[packetId(data)];
        if (route) { const value = decode(data, route[1]); if (!value.requestFull) state[route[0]][value.readOnly ? 'queries' : 'mutations'].push(value.intent.operationId); }
        super.send(data);
      }
    };
    window.__sirupCommunityLose = key => { state[key].armed = true; state[key].holdRecovery = true; };
    window.__sirupCommunityRelease = key => { state[key].holdRecovery = false; };
    window.__sirupCommunityDisconnect = () => { for (const socket of sockets) if (socket.readyState === NativeSocket.OPEN) socket.close(1000, '검증 연결 종료'); };
  };
  const prepared = await page.evaluate(() => window.__sirupCommunityPlayers), players = [];
  const assert = (condition, message) => { if (!condition) throw new Error(message); }; let stage = 'p14-native-entry';
  const settled = player => player.waitForFunction(() => window.sirupSagaWorld?.baseline && !window.sirupSagaWorld.loading && window.sirupSagaInventory?.snapshot && !window.sirupSagaInventory.loading && !window.sirupSagaInventory.pending && window.sirupSagaAbility?.snapshot && !window.sirupSagaAbility.loading && window.sirupSagaRoom?.full && !window.sirupSagaRoom.pending && window.sirupSagaCommunity?.full && !window.sirupSagaCommunity.pending && window.sirupSagaAdmin?.full && !window.sirupSagaAdmin.pending, undefined, { timeout: 20000 });
  const action = async (player, kind, button, accepted = true) => {
    await player.bringToFront(); await settled(player);
    const key = { room: 'sirupSagaRoom', community: 'sirupSagaCommunity', admin: 'sirupSagaAdmin' }[kind];
    const previous = await player.evaluate(key => window[key].lastResult?.operationId, key);
    await button.click();
    await player.waitForFunction(({ key, previous }) => window[key].lastResult?.operationId !== previous && window[key].lastResult && !['Pending', 'room_io_busy', 'community_io_busy', 'admin_asset_busy'].includes(window[key].lastResult.code) && !window[key].pending, { key, previous }, { timeout: 20000 });
    const result = await player.evaluate(key => window[key].lastResult, key);
    assert(result.accepted === accepted, 'P14 요청 결과가 다르다: ' + result.code); return result;
  };
  const room = player => player.evaluate(() => window.sirupSagaRoom.currentRoom);
  const waitTurn = (player, index) => player.waitForFunction(index => window.sirupSagaRoom.currentRoom?.active && window.sirupSagaRoom.currentRoom.turn === index && !window.sirupSagaRoom.pending, index);
  try {
    assert(prepared?.length === 4, 'P14 실제 네 계정 준비가 없다.');
    for (const credentials of prepared) {
      let player;
      for (const context of page.context().browser().contexts()) for (const candidate of context.pages()) if (await candidate.evaluate(role => window.__sirupCommunityRole === role, credentials.role).catch(() => false)) player = candidate;
      assert(player, 'P14 준비 브라우저가 없다.'); players.push({ page: player, credentials });
    }
    const [gm, peer, observer, remote] = players.map(player => player.page), step = await page.evaluate(() => window.__sirupCommunityStep ?? 'entry');
    if (step === 'entry') {
      for (const { page: player, credentials } of players) {
        await player.bringToFront(); await player.reload();
        assert(typeof __sirupCommunityCodecSource === 'string', '정식 codec을 포함한 P14 검증 script가 필요하다.');
        await player.evaluate(source=>(0,eval)(source),__sirupCommunityCodecSource); await player.evaluate(installWire);
        await player.fill('#account-name', credentials.username); await player.fill('#account-password', credentials.password); await player.locator('#account-form button[type="submit"]').click();
        await player.waitForFunction(() => !document.querySelector('#world-controls').hidden);
        if (await player.locator('#world-select').inputValue() !== '1') await player.selectOption('#world-select', '1');
        await player.waitForFunction(id => [...document.querySelector('#character-select').options].some(option => option.value === id), credentials.characterId); await player.selectOption('#character-select', credentials.characterId);
        await player.click('#refresh-channels'); await player.waitForFunction(channel => Boolean(document.querySelector(`input[name="channel"][value="${channel}"]:not(:disabled)`)), credentials.channel);
        assert(await player.locator('input[name="channel"]:checked').count() === 0, 'P14 채널이 자동 선택됐다.');
        await player.check(`input[name="channel"][value="${credentials.channel}"]`); await player.click('#enter-world'); await settled(player);
        await player.evaluate(role => { window.__sirupCommunityRole = role; }, credentials.role);
        const state = await player.evaluate(() => ({ baseline: window.sirupSagaWorld.baseline, admin: window.sirupSagaAdmin.full, stats: window.sirupSagaInventory.snapshot.stats }));
        assert(state.baseline.channelId === credentials.channel && state.baseline.mapId === 103000000 && state.stats.level === 25 && state.stats.mesos === 6000000n, 'P14 owned fixture 입장 상태가 맞지 않는다.');
        assert(state.admin.authorized === (credentials.role === 'gm') && await player.locator('#admin-form').isVisible() === (credentials.role === 'gm'), '일반 계정의 운영 권한 또는 GM 메뉴 표시가 잘못됐다.');
      }
      await gm.screenshot({path:'C:/github_dev/SirupSaga/.runtime/P14-entry.png',fullPage:true});
      return { actualFourNativeEntries: true, explicitChannels: [1, 1, 1, 2], oneOwnedGmOnly: true, ordinaryAdminMenuHidden: true, characterIds: prepared.map(value => value.characterId) };
    }
    if (step === 'gomoku') {
      stage = 'p14-native-gomoku'; const title = '오목검증' + Date.now();
      await gm.selectOption('#room-kind', '0'); await gm.fill('#room-title', title); await action(gm, 'room', gm.locator('#room-create'));
      await gm.fill('#room-target', prepared[1].name); await action(gm, 'room', gm.locator('#room-invite'));
      await peer.waitForFunction(() => window.sirupSagaRoom.full.invitations.length === 1);
      await action(peer, 'room', peer.locator('#room-lobby p').filter({ hasText: title }).getByRole('button', { name: '입장', exact: true }));
      await observer.waitForFunction(title => window.sirupSagaRoom.full.rooms.some(room => room.title === title && room.players.length === 2), title);
      await action(observer, 'room', observer.locator('#room-lobby p').filter({ hasText: title }).getByRole('button', { name: '관전', exact: true }));
      await peer.waitForFunction(() => window.sirupSagaRoom.currentRoom.observers.length === 1);
      await action(peer, 'room', peer.locator('#room-ready')); await gm.waitForFunction(() => window.sirupSagaRoom.currentRoom.players[1].ready);
      await action(gm, 'room', gm.locator('#room-start')); await observer.waitForFunction(() => window.sirupSagaRoom.currentRoom?.active);
      assert(await observer.locator('#room-board button:enabled').count() === 0, '관전자의 실제 오목 입력이 허용됐다.');
      for (let x = 0; x < 5; x++) {
        await waitTurn(gm, 0); await action(gm, 'room', gm.locator(`#room-board button[data-x="${x}"][data-y="0"]`));
        if (x < 4) { await waitTurn(peer, 1); await action(peer, 'room', peer.locator(`#room-board button[data-x="${x}"][data-y="1"]`)); }
      }
      await Promise.all([peer, observer].map(player => player.waitForFunction(() => window.sirupSagaRoom.currentRoom?.winner === 0 && !window.sirupSagaRoom.currentRoom.active)));
      assert((await room(gm)).winner === 0 && await gm.evaluate(() => window.sirupSagaRoom.full.wins) === 1 && await peer.evaluate(() => window.sirupSagaRoom.full.losses) === 1 && await observer.evaluate(() => window.sirupSagaRoom.full.wins + window.sirupSagaRoom.full.losses) === 0, '오목 승패와 관전자 전적이 잘못됐다.');
      await gm.screenshot({ path: 'C:/github_dev/SirupSaga/.runtime/P14-gomoku.png', fullPage: true });
      await action(observer, 'room', observer.locator('#room-leave')); await peer.waitForFunction(() => window.sirupSagaRoom.currentRoom.observers.length === 0);
      await action(peer, 'room', peer.locator('#room-leave')); await gm.waitForFunction(() => window.sirupSagaRoom.currentRoom.players.length === 1);
      await action(gm, 'room', gm.locator('#room-leave'));
      return { nativeInvitationAndJoin: true, nativeObserver: true, observerBoardDisabled: true, nativeNineMoves: true, gomokuWinLoss: true, observerRecordUnchanged: true, allNativeRoomLeaves: true };
    }
    if (step === 'card-start') {
      stage = 'p14-native-six-pair-card-start'; const title = '카드검증' + Date.now();
      await gm.selectOption('#room-kind', '1'); await gm.selectOption('#room-size', '0'); await gm.fill('#room-title', title); await action(gm, 'room', gm.locator('#room-create'));
      await gm.fill('#room-target', prepared[1].name); await action(gm, 'room', gm.locator('#room-invite'));
      await peer.waitForFunction(() => window.sirupSagaRoom.full.invitations.length === 1);
      await action(peer, 'room', peer.locator('#room-lobby p').filter({ hasText: title }).getByRole('button', { name: '입장', exact: true }));
      await observer.waitForFunction(title => window.sirupSagaRoom.full.rooms.some(room => room.title === title && room.players.length === 2), title);
      await action(observer, 'room', observer.locator('#room-lobby p').filter({ hasText: title }).getByRole('button', { name: '관전', exact: true }));
      await peer.waitForFunction(() => window.sirupSagaRoom.currentRoom.observers.length === 1);
      await action(peer, 'room', peer.locator('#room-ready')); await gm.waitForFunction(() => window.sirupSagaRoom.currentRoom.players[1].ready);
      await action(gm, 'room', gm.locator('#room-start')); await observer.waitForFunction(() => window.sirupSagaRoom.currentRoom?.active);
      const initial = await room(gm);
      assert(initial.cards.length === 12 && initial.cards.every(card => card === -1) && await observer.locator('#room-board button:enabled').count() === 0, '시작 전 카드가 공개되거나 관전자의 입력이 허용됐다.');
      await gm.screenshot({path:'C:/github_dev/SirupSaga/.runtime/P14-card-start.png',fullPage:true});
      return { roomId: initial.roomId, nativeSixPairCardStart: true, originalHiddenCards: true, observerBoardDisabled: true };
    }
    if (step === 'card-pairs') {
      stage = 'p14-native-six-pair-card-finish';
      // 소유 검증 DB에서만 읽은 위치 쌍이다. 정답은 UI·일반 로그·반환 증거에 게시하지 않는다.
      const pairs = await page.evaluate(() => window.__sirupCommunityHints.pairs);
      assert(pairs?.length === 6 && new Set(pairs.flat()).size === 12, '소유 검증 DB 카드 쌍이 유효하지 않다.');
      for (const [first, second] of pairs) {
        await waitTurn(gm, 0); await action(gm, 'room', gm.locator(`#room-board button[data-card="${first}"]`));
        assert((await room(gm)).firstCard === first, '첫 선택 카드 상태가 맞지 않는다.');
        await action(gm, 'room', gm.locator(`#room-board button[data-card="${second}"]`));
      }
      await Promise.all([peer, observer].map(player => player.waitForFunction(() => window.sirupSagaRoom.currentRoom?.winner === 0 && !window.sirupSagaRoom.currentRoom.active)));
      const finished = await room(gm);
      assert(finished.scores[0] === 6 && finished.scores[1] === 0 && finished.matched.every(value => value === 1), '실제 카드 여섯 쌍의 승패와 점수가 맞지 않는다.');
      assert(await gm.evaluate(() => window.sirupSagaRoom.full.wins) === 2 && await peer.evaluate(() => window.sirupSagaRoom.full.losses) === 2 && await observer.evaluate(() => window.sirupSagaRoom.full.wins + window.sirupSagaRoom.full.losses) === 0, '오목 이후 카드 승패 또는 관전자 전적이 맞지 않는다.');
      await gm.screenshot({ path: 'C:/github_dev/SirupSaga/.runtime/P14-card.png', fullPage: true });
      await action(observer, 'room', observer.locator('#room-leave')); await peer.waitForFunction(() => window.sirupSagaRoom.currentRoom.observers.length === 0);
      await action(peer, 'room', peer.locator('#room-leave')); await gm.waitForFunction(() => window.sirupSagaRoom.currentRoom.players.length === 1); await action(gm, 'room', gm.locator('#room-leave'));
      return { nativeTwelveCardSelections: true, sixPairsMatched: true, nativeCardWinLoss: true, observerRecordUnchanged: true, privateAnswerNotPublished: true, allNativeRoomLeaves: true };
    }
    if (step === 'conversation') {
      stage = 'p14-native-cross-node-conversation'; await action(gm, 'community', gm.locator('#community-create'));
      await gm.fill('#community-target', prepared[3].name); await action(gm, 'community', gm.locator('#community-invite'));
      await remote.waitForFunction(() => window.sirupSagaCommunity.full.invitations.length === 1);
      await action(remote, 'community', remote.locator('#community-invitations button').filter({ hasText: '참가' }));
      await gm.waitForFunction(() => window.sirupSagaCommunity.currentWindow?.members.length === 2);
      const text = '다른 채널 실제 대화 ' + Date.now(); await remote.fill('#community-text', text); await action(remote, 'community', remote.locator('#community-chat-form button[type="submit"]'));
      await gm.waitForFunction(text => window.sirupSagaCommunity.currentWindow.chats.some(chat => chat.text === text), text);
      assert((await gm.locator('#community-messages').textContent()).includes(text), '다른 노드 메시지가 실제 UI에 표시되지 않았다.');
      assert((await gm.locator('#community-members').textContent()).includes('채널 2'), '다른 노드 구성원의 채널/외형을 표시하지 않았다.');
      await gm.fill('#community-target', prepared[1].name); const before = await gm.evaluate(id => window.sirupSagaCommunity.full.fame.find(value => value.characterId === id)?.fame ?? 0, prepared[1].characterId);
      await action(gm, 'community', gm.locator('#fame-up')); await peer.waitForFunction(value => window.sirupSagaCommunity.full.fame.some(item => item.characterId === value.id && item.fame === value.before + 1), { id: prepared[1].characterId, before });
      const repeated = await action(gm, 'community', gm.locator('#fame-up'), false); assert(repeated.code==='fame_daily_limit', '명성 24시간 제한의 거절 코드가 다르다: '+repeated.code);
      assert(await peer.evaluate(value=>window.sirupSagaCommunity.full.fame.find(item=>item.characterId===value.id)?.fame===value.before+1,{id:prepared[1].characterId,before}),'명성 거절이 대상의 수치를 다시 바꿨다.');
      await gm.screenshot({ path: 'C:/github_dev/SirupSaga/.runtime/P14-community.png', fullPage: true });
      await action(remote, 'community', remote.locator('#community-leave')); await gm.waitForFunction(() => window.sirupSagaCommunity.currentWindow.members.length === 1); await action(gm, 'community', gm.locator('#community-leave'));
      return { nativeCrossNodeInvitation: true, currentAppearanceAndChannel: true, actualCrossNodeMessageUi: true, fameIncrementOnce: true, repeatedFameRejected: true, nativeConversationLeaves: true };
    }
    if (step === 'admin-loss') {
      stage = 'p14-native-admin-assets-lost-ack'; await gm.bringToFront(); await settled(gm);
      const before = await gm.evaluate(() => window.sirupSagaInventory.snapshot.stats.mesos);
      assert(before === 6000000n, '운영 자산 유실 검증 전 메소가 바뀌었다.');
      await gm.selectOption('#admin-command', 'mesos'); await gm.fill('#admin-arguments', '6000100'); await gm.fill('#admin-target', '');
      await gm.evaluate(() => window.__sirupCommunityLose('admin')); await gm.click('#admin-submit');
      await gm.waitForFunction(() => window.__sirupCommunityWire.admin.originalId && window.__sirupCommunityWire.admin.lostResults === 1 && window.__sirupCommunityWire.admin.lostFulls > 0 && window.sirupSagaAdmin.pending && window.sirupSagaInventory.snapshot.stats.mesos === 6000100n);
      const wire = await gm.evaluate(() => window.__sirupCommunityWire.admin);
      assert(wire.mutations.filter(id => id === wire.originalId).length === 1, '응답 유실 중 운영 자산 mutation을 자동 재전송했다.');
      prepared[0].lostOperationId = wire.originalId;
      await gm.screenshot({path:'C:/github_dev/SirupSaga/.runtime/P14-admin-loss.png',fullPage:true});
      await page.evaluate(value => { window.__sirupCommunityPlayers = value; }, prepared);
      await gm.evaluate(() => window.__sirupCommunityDisconnect());
      await gm.waitForFunction(() => !window.sirupSagaWorld?.baseline);
      return { actualAdminAssetCommitLostResultAndFull: true, unresolvedOriginalId: wire.originalId, nativeSocketDisconnect: true, noMutationReplay: true };
    }
    if (step === 'admin-reconnect') {
      stage = 'p14-native-admin-original-query-reconnect'; await gm.bringToFront();
      const originalId = prepared[0].lostOperationId; assert(originalId, '재접속 원래 요청 ID가 없다.');
      await gm.evaluate(() => window.__sirupCommunityRelease('admin'));
      // 실제 disconnect 저장/예약 정리가 끝나야 같은 캐릭터의 새 입장을 요청한다.
      await gm.waitForFunction(async()=>{
        const response=await fetch('/api/worlds/1/channels');if(!response.ok)return false;
        const channels=await response.json();return channels.reduce((sum,value)=>sum+value.active+value.pending,0)===3;
      },undefined,{timeout:15000,polling:100});
      await gm.selectOption('#character-select', prepared[0].characterId); await gm.click('#refresh-channels');
      await gm.waitForFunction(() => Boolean(document.querySelector('input[name="channel"][value="1"]:not(:disabled)')));
      assert(await gm.locator('input[name="channel"]:checked').count() === 0, '운영 자산 복구 채널을 자동 선택했다.');
      await gm.check('input[name="channel"][value="1"]'); await gm.click('#enter-world'); await settled(gm);
      const state = await gm.evaluate(() => ({ admin: window.sirupSagaAdmin, mesos: window.sirupSagaInventory.snapshot.stats.mesos, wire: window.__sirupCommunityWire.admin, baseline: window.sirupSagaWorld.baseline }));
      assert(state.baseline.channelId === 1 && state.mesos === 6000100n && state.admin.lastResult?.operationId === originalId && state.admin.inventoryOperation === originalId && state.admin.abilityOperation === originalId, '새 owner의 원래 ID 조회와 현재 자산 barrier가 맞지 않는다.');
      assert(state.wire.mutations.filter(id => id === originalId).length === 1 && state.wire.queries.includes(originalId), '재접속 원래 ID를 읽기 조회만으로 복구하지 못했다.');
      assert(!await gm.evaluate(id => localStorage.getItem('sirupsaga.pending.admin.' + id) || localStorage.getItem('sirupsaga.p14.admin.' + id), prepared[0].characterId), '확정한 원래 요청을 LocalStorage에서 정리하지 않았다.');
      await gm.screenshot({ path: 'C:/github_dev/SirupSaga/.runtime/P14-admin-reconnect.png', fullPage: true });
      return { explicitChannelReselection: true, originalOperationIdReadOnlyQuery: true, inventoryAbilityOriginalIdBarrier: true, mesosAppliedOnce: true, noMutationReplay: true, durablePendingCleared: true };
    }
    if (step === 'admin-world') {
      stage = 'p14-native-authorized-world-settings';
      for (const [kind, field] of [['exp', 'expPermille'], ['drop', 'dropPermille'], ['mesos', 'mesosPermille']]) {
        const before = await gm.evaluate(() => window.sirupSagaAdmin.full.settingsVersion);
        await gm.selectOption('#admin-command', 'rate'); await gm.fill('#admin-arguments', kind + ' 2'); await gm.fill('#admin-target', '');
        await action(gm, 'admin', gm.locator('#admin-submit'));
        await Promise.all(players.map(({ page: player }) => player.waitForFunction(({ field, version }) => window.sirupSagaAdmin.full?.[field] === 2000 && window.sirupSagaAdmin.full.settingsVersion === version + 1n, { field, version: before })));
      }
      const text = '실제 월드 공지 ' + Date.now(); await gm.selectOption('#admin-command', 'notice'); await gm.fill('#admin-arguments', text);
      await action(gm, 'admin', gm.locator('#admin-submit'));
      await Promise.all(players.map(({ page: player }) => player.waitForFunction(text => window.sirupSagaAdmin.full.notices.some(notice => notice.text === text) && document.querySelector('#world-notices').textContent.includes(text), text)));
      for (const ordinary of [peer, observer, remote]) assert(!(await ordinary.evaluate(() => window.sirupSagaAdmin.full.authorized)) && !await ordinary.locator('#admin-form').isVisible(), '월드 설정 전파가 일반 계정의 권한을 승격했다.');
      await gm.screenshot({ path: 'C:/github_dev/SirupSaga/.runtime/P14-admin.png', fullPage: true });
      return { nativeThreeRateChanges: true, exactSettingsRevision: true, nativeCrossNodeNoticeUi: true, ordinaryAuthorityUnchanged: true };
    }
    if (step === 'before-restart') {
      stage='p14-native-saved-leave-before-service-restart';
      for(const {page:player,credentials} of players) {
        await player.bringToFront();await settled(player);
        credentials.durable=await player.evaluate(()=>JSON.stringify({
          map:window.sirupSagaWorld.baseline.mapId,channel:window.sirupSagaWorld.baseline.channelId,
          items:[...window.sirupSagaInventory.snapshot.items].sort((a,b)=>a.instanceId.localeCompare(b.instanceId)),stats:window.sirupSagaInventory.snapshot.stats,
          record:{wins:window.sirupSagaRoom.full.wins,losses:window.sirupSagaRoom.full.losses,draws:window.sirupSagaRoom.full.draws,rating:window.sirupSagaRoom.full.rating},
          fame:window.sirupSagaCommunity.full.fame.find(value=>value.characterId===window.sirupSagaInventory.snapshot.characterId)?.fame??0,
          settings:{version:window.sirupSagaAdmin.full.settingsVersion,exp:window.sirupSagaAdmin.full.expPermille,drop:window.sirupSagaAdmin.full.dropPermille,mesos:window.sirupSagaAdmin.full.mesosPermille},
          authorized:window.sirupSagaAdmin.full.authorized,
          notices:window.sirupSagaAdmin.full.notices.map(value=>value.text)
        },(_,value)=>typeof value==='bigint'?String(value):value));
        await player.click('#leave-world');await player.waitForFunction(()=>document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다'));
        await player.click('#logout-account');
      }
      await page.evaluate(value=>{window.__sirupCommunityPlayers=value;},prepared);
      await gm.screenshot({path:'C:/github_dev/SirupSaga/.runtime/P14-before-restart.png',fullPage:true});
      return {actualFourSavedLeaves:true,allNativeLogouts:true,ownedGmAuthorityOnly:true,durableSnapshotsInEphemeralMemory:true};
    }
    throw new Error('P14 브라우저 단계가 없다.');
  } catch (error) {
    const states = await Promise.all(players.map(value => value.page.evaluate(() => ({ entry: document.querySelector('#entry-status').textContent, room: document.querySelector('#room-status').textContent, community: document.querySelector('#community-status').textContent, admin: document.querySelector('#admin-status').textContent, map: window.sirupSagaWorld?.baseline?.mapId, channel: window.sirupSagaWorld?.baseline?.channelId, roomPending: !!window.sirupSagaRoom?.pending, communityPending: !!window.sirupSagaCommunity?.pending, adminPending: !!window.sirupSagaAdmin?.pending })).catch(() => null)));
    throw new Error('P14_BROWSER_DIAGNOSTIC:' + JSON.stringify({ stage, error: error.message.split('\n')[0], states }));
  }
}
