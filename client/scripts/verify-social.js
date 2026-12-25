async page => {
  const assert = (value, text) => { if (!value) throw new Error(text); };
  const players = [], errors = [], empty = '00000000-0000-0000-0000-000000000000'; let stage = 'social-register';
  const checkpoint = async value => { stage = value; await page.evaluate(value => { window.sirupSagaVerificationStage = value; }, value); };
  const settled = player => player.waitForFunction(() => window.sirupSagaSocial?.full && !window.sirupSagaSocial.pending && !window.sirupSagaWorld.loading && !window.sirupSagaInventory.loading, undefined, { timeout: 20000 });
  const enter = async (player, credentials, channel) => {
    if (await player.locator('#world-select').inputValue() !== '1') await player.selectOption('#world-select', '1');
    await player.waitForFunction(id => [...document.querySelector('#character-select').options].some(option => option.value === id), credentials.characterId);
    await player.selectOption('#character-select', credentials.characterId); await player.waitForFunction(() => !document.querySelector('#refresh-channels').disabled); await player.click('#refresh-channels');
    await player.waitForFunction(channel => Boolean(document.querySelector(`input[name="channel"][value="${channel}"]:not(:disabled)`)), channel);
    assert(await player.locator('input[name="channel"]:checked').count() === 0, '소셜 재입장 채널을 자동 선택했다.');
    await player.check(`input[name="channel"][value="${channel}"]`); await player.waitForFunction(() => !document.querySelector('#enter-world').disabled); await player.click('#enter-world'); await settled(player);
  };
  const leave = async player => { await player.click('#leave-world'); await player.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다')); };
  const chat = async (sender, receiver, channel, text, target = '') => {
    await settled(sender); await sender.fill('#social-target', target); await sender.selectOption('#social-channel', String(channel)); await sender.fill('#social-text', text); await sender.click('#social-chat-send');
    await settled(sender); await receiver.waitForFunction(text => [...document.querySelector('#social-messages').children].some(row => row.textContent.endsWith(': ' + text)), text, { timeout: 10000 });
    assert(await receiver.locator('#social-messages li').filter({ hasText: text }).count() === 1, '같은 소셜 메시지를 두 번 표시했다.');
  };
  try {
    for (const index of [0, 1]) {
      const context = await page.context().browser().newContext({ viewport: { width: 1440, height: 1200 } }), player = await context.newPage();
      const credentials = { username: 'social_' + Date.now().toString(36) + index, password: await page.evaluate(() => crypto.randomUUID()), name: '소셜' + Date.now().toString(36).slice(-6) + index };
      const proxy = { sequence: 0, offset: 0, suppress: false, suppressNextUse: false, replies: [] };
      players.push({ page: player, credentials, proxy }); player.on('pageerror', error => errors.push(error.message.split('\n')[0]));
      await player.routeWebSocket('**/ws', route => {
        const server = route.connectToServer(); proxy.sequence = 0; proxy.offset = 0; let outgoing = Promise.resolve(), incoming = Promise.resolve();
        const decode = (message, name) => player.evaluate(async ({ bytes, name }) => { const { decodePacket } = await import('/src/generated/protocol/PacketContract.ts'); return (await import(`/src/generated/protocol/${name}.ts`))[name].deserialize(decodePacket(new Uint8Array(bytes).buffer).body); }, { bytes: [...message], name });
        route.onMessage(message => { outgoing = outgoing.then(async () => {
          if (typeof message !== 'string') {
            const header = new DataView(message.buffer, message.byteOffset, message.byteLength); header.setUint32(8, header.getUint32(8, true) + proxy.offset, true); proxy.sequence = header.getUint32(8, true);
            if (header.getUint16(4, true) === 48) { proxy.lastUse = await decode(message, 'SocialUse'); proxy.wire = message.constructor.from(message); if (proxy.suppressNextUse) { proxy.suppressNextUse = false; proxy.suppress = true; } }
          }
          server.send(message);
        }).catch(error => errors.push(error.message.split('\n')[0])); });
        server.onMessage(message => { incoming = incoming.then(async () => {
          if (typeof message !== 'string') {
            const id = new DataView(message.buffer, message.byteOffset, message.byteLength).getUint16(4, true);
            if (id === 51) proxy.replies.push(await decode(message, 'SocialResult'));
            if (proxy.suppress && [50, 51].includes(id)) return;
          }
          route.send(message);
        }).catch(error => errors.push(error.message.split('\n')[0])); });
        proxy.replay = async () => { outgoing = outgoing.then(() => { const message = proxy.wire.constructor.from(proxy.wire); proxy.offset++; new DataView(message.buffer, message.byteOffset, message.byteLength).setUint32(8, ++proxy.sequence, true); server.send(message); }); await outgoing; };
        proxy.disconnect = async () => { await server.close({ code: 1000, reason: 'social reconnect verification' }); await route.close({ code: 1000, reason: 'social reconnect verification' }); };
      });
      await player.goto('http://127.0.0.1:25041/dev/'); await player.bringToFront(); await player.waitForFunction(() => Boolean(window.sirupSagaInspector));
      await player.fill('#account-name', credentials.username); await player.fill('#account-password', credentials.password); await player.check('#account-eula'); await player.click('#register-account');
      await player.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('계정을 등록했다')); await player.locator('#account-form button[type="submit"]').click();
      await player.waitForFunction(() => !document.querySelector('#world-controls').hidden); await player.selectOption('#world-select', '1'); await player.waitForFunction(() => !document.querySelector('#create-character').disabled);
      await player.fill('#character-name', credentials.name); await player.locator('#character-form button[type="submit"]').click();
      await player.waitForFunction(name => [...document.querySelector('#character-select').options].some(option => option.textContent.includes(name)), credentials.name);
      credentials.characterId = await player.evaluate(async name => (await (await fetch('/api/characters')).json()).find(character => character.name === name).characterId, credentials.name);
      await enter(player, credentials, '1');
    }
    const first = players[0].page, second = players[1].page, primary = players[0].credentials, secondary = players[1].credentials;
    await checkpoint('social-buddy-invite-accept'); await first.fill('#social-target', secondary.name); await first.click('#buddy-invite'); await settled(first);
    await second.locator('#social-invitations button').filter({ hasText: '수락' }).click(); await settled(second);
    await first.waitForFunction(id => window.sirupSagaSocial.full.buddies.some(buddy => buddy.characterId === id && buddy.online && buddy.channelId === 1), secondary.characterId);
    await second.waitForFunction(id => window.sirupSagaSocial.full.buddies.some(buddy => buddy.characterId === id), primary.characterId);
    await players[1].proxy.replay(); await settled(second); assert(await second.locator('#social-buddies > div').count() === 1, '친구 수락 재전송이 회원을 중복 생성했다.');
    await checkpoint('social-party-create-invite-accept'); await first.click('#party-create'); await settled(first); await first.click('#party-invite'); await settled(first);
    await second.locator('#social-invitations button').filter({ hasText: '수락' }).click(); await settled(second);
    for (const player of [first, second]) await player.waitForFunction(() => window.sirupSagaSocial.full.partyMembers.length === 2 && window.sirupSagaSocial.full.partyMembers.every(member => member.online && member.maxHp > 0));
    for (const player of [first, second]) await player.waitForFunction(() => {
      const full = window.sirupSagaSocial.full, stats = window.sirupSagaInventory.snapshot.stats, member = full.partyMembers.find(member => member.characterId === full.characterId);
      const row = document.querySelector(`#social-party [data-character-id="${full.characterId}"]`);
      return member?.hp === stats.hp && member.maxHp === stats.maxHp && row?.textContent.includes(`HP ${stats.hp}/${stats.maxHp}`);
    });
    const partyId = await first.evaluate(() => window.sirupSagaSocial.full.partyId);
    await checkpoint('social-five-chat-scopes'); const token = Date.now().toString(36);
    for (const channel of [0, 1, 2, 3, 4]) await chat(first, second, channel, `소셜검증-${token}-${channel}`, secondary.name);
    await players[0].proxy.replay(); await settled(first); await second.waitForTimeout(500); assert(await second.locator('#social-messages li').filter({ hasText: `소셜검증-${token}-4` }).count() === 1, '파티 채팅 재전송이 메시지를 중복 표시했다.');
    await checkpoint('social-channel-scope-and-presence'); await leave(second); await enter(second, secondary, '2');
    await first.waitForFunction(id => window.sirupSagaSocial.full.buddies.some(buddy => buddy.characterId === id && buddy.online && buddy.channelId === 2), secondary.characterId);
    await settled(first); await first.fill('#social-target', secondary.name); await first.selectOption('#social-channel', '0'); await first.fill('#social-text', `채널격리-${token}`); await first.click('#social-chat-send'); await settled(first);
    await chat(first, second, 1, `월드장벽-${token}`, secondary.name); assert(await second.locator('#social-messages li').filter({ hasText: `채널격리-${token}` }).count() === 0, '지역 채팅이 다른 채널로 유출됐다.');
    await chat(first, second, 2, `채널귓속말-${token}`, secondary.name); await chat(first, second, 3, `채널친구-${token}`); await chat(first, second, 4, `채널파티-${token}`);
    await checkpoint('social-original-operation-reconnect'); const proxy = players[0].proxy, previousUse = proxy.lastUse?.intent.operationId; proxy.suppressNextUse = true;
    await first.fill('#social-target', secondary.name); await first.selectOption('#social-channel', '2'); await first.fill('#social-text', `재접속-${token}`); await first.click('#social-chat-send');
    const deadline = Date.now() + 10000; while ((proxy.lastUse?.intent.operationId === previousUse || !proxy.replies.some(reply => reply.operationId === proxy.lastUse?.intent.operationId && reply.accepted)) && Date.now() < deadline) await first.waitForTimeout(100);
    const originalId = proxy.lastUse?.intent.operationId; assert(originalId && originalId !== previousUse && proxy.replies.some(reply => reply.operationId === originalId && reply.accepted), '재접속할 원래 소셜 작업이 서버에서 확정되지 않았다.');
    await second.waitForFunction(text => [...document.querySelector('#social-messages').children].some(row => row.textContent.endsWith(': ' + text)), `재접속-${token}`);
    await proxy.disconnect(); await first.waitForFunction(async id => (await (await fetch('/api/worlds/1/characters')).json()).some(character => character.characterId === id && !character.isActive), primary.characterId);
    proxy.suppress = false; await enter(first, primary, '1'); assert(proxy.lastUse.intent.operationId === originalId, '재접속이 원래 소셜 작업 ID를 버렸다.');
    assert(await second.locator('#social-messages li').filter({ hasText: `재접속-${token}` }).count() === 1, '미확정 작업 복구가 메시지를 다시 배달했다.');
    await first.waitForFunction(partyId => window.sirupSagaSocial.full.partyId === partyId && window.sirupSagaSocial.full.partyMembers.length === 2, partyId);
    await first.screenshot({ path: 'C:/github_dev/SirupSaga/.runtime/P09-social.png', fullPage: true });
    await checkpoint('social-party-kick-leave'); await first.locator(`#social-party [data-character-id="${secondary.characterId}"] button`).click(); await settled(first);
    await second.waitForFunction(empty => window.sirupSagaSocial.full.partyId === empty && window.sirupSagaSocial.full.partyMembers.length === 0, empty);
    await first.waitForFunction(() => window.sirupSagaSocial.full.partyMembers.length === 1); await first.click('#party-leave'); await settled(first);
    await first.waitForFunction(empty => window.sirupSagaSocial.full.partyId === empty, empty);
    for (const player of [first, second]) await leave(player);
    await page.evaluate(value => { window.__sirupSocialRestart = value; }, { primary, secondary });
    assert(errors.length === 0, '실제 소셜 UI에 오류가 있다: ' + errors.join(' | '));
    return { realAccountsAndCharacters: 2, buddyInviteAcceptAndReplay: true, partyCreateInviteAcceptKickLeave: true, partyHpMatchesAuthoritativeInventory: true, chatScopesExecuted: [0,1,2,3,4], crossChannelLocalIsolation: true, crossChannelWorldWhisperBuddyParty: true, onlineChannelPresence: true, originalOperationReconnect: true, duplicateChatDisplaySuppressed: true, savedLeave: true };
  } catch (error) {
    const diagnostic = []; for (const player of players) diagnostic.push(await player.page.evaluate(() => ({ entry: document.querySelector('#entry-status')?.textContent, social: document.querySelector('#social-status')?.textContent, pending: Boolean(window.sirupSagaSocial?.pending), buddies: window.sirupSagaSocial?.full?.buddies.length, invitations: window.sirupSagaSocial?.full?.invitations.length, partyMembers: window.sirupSagaSocial?.full?.partyMembers.length })).catch(() => ({ unavailable: true })));
    throw new Error('P09_BROWSER_DIAGNOSTIC:' + JSON.stringify({ stage, error: error.message.split('\n')[0], pageErrors: errors, diagnostic }));
  } finally { for (const player of players) await player.page.context().close(); }
}
