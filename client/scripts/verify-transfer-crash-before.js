async page => {
  const prepared = await page.evaluate(() => window.__sirupAbilityPlayers), assert = (value, text) => { if (!value) throw new Error(text); };
  assert(prepared?.length === 2, '분산 이동의 실제 두 계정 fixture 준비가 필요하다.');
  const players = [], errors = [], empty = '00000000-0000-0000-0000-000000000000'; let stage = 'transfer-bind', retained = false;
  const checkpoint = async value => { stage = value; await page.evaluate(value => { window.sirupSagaVerificationStage = value; }, value); };
  const state = player => player.evaluate(() => ({ world: window.sirupSagaWorld, inventory: window.sirupSagaInventory.snapshot, ability: window.sirupSagaAbility.snapshot, social: window.sirupSagaSocial.full, economy: window.sirupSagaEconomy.full }));
  const settled = player => player.waitForFunction(() => window.sirupSagaWorld?.baseline && !window.sirupSagaWorld.loading && window.sirupSagaInventory?.snapshot && !window.sirupSagaInventory.loading && !window.sirupSagaInventory.pending && window.sirupSagaAbility?.snapshot && !window.sirupSagaAbility.loading && !window.sirupSagaAbility.ownPending && window.sirupSagaSocial?.full && !window.sirupSagaSocial.pending && window.sirupSagaEconomy?.full && !window.sirupSagaEconomy.pending && !window.sirupSagaMovement.waitingAbility && !window.sirupSagaTransfer?.pending, undefined, { timeout: 20000 });
  const enter = async (player, credentials, channel, resumeId) => {
    if (await player.locator('#world-select').inputValue() !== '1') {
      const refresh = player.waitForResponse(response => response.url().endsWith('/worlds/1/channels') && response.request().method() === 'GET'); await player.selectOption('#world-select', '1'); await refresh;
      await player.waitForFunction(() => document.querySelector('#character-select').value === '' && Boolean(document.querySelector('input[name="channel"][value="1"]')));
    }
    await player.waitForFunction(id => [...document.querySelector('#character-select').options].some(option => option.value === id), credentials.characterId); await player.selectOption('#character-select', credentials.characterId);
    await player.waitForFunction(() => !document.querySelector('#refresh-channels').disabled); await player.click('#refresh-channels'); await player.waitForFunction(channel => Boolean(document.querySelector(`input[name="channel"][value="${channel}"]:not(:disabled)`)), channel);
    assert(await player.locator('input[name="channel"]:checked').count() === 0, '분산 입장 채널을 자동 선택했다.'); await player.check(`input[name="channel"][value="${channel}"]`);
    if (resumeId) {
      assert(await player.evaluate(id => JSON.parse(sessionStorage.getItem('sirupSagaTransferRecovery') || 'null')?.id === id, resumeId), '이동 응답 유실 후 원래 TransferId를 보존하지 않았다.');
    }
    await player.click('#enter-world');
    await settled(player);
  };
  const leave = async player => { await player.click('#leave-world'); await player.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다')); };
  const socialAction = async (player, locator) => { const proxy=players.find(value=>value.page===player).proxy,previous=proxy.socials.length;await locator.click({timeout:5000});const deadline=Date.now()+5000;while(proxy.socials.length===previous&&Date.now()<deadline)await player.waitForTimeout(50);const result=proxy.socials[previous];assert(result?.accepted,'분산 소셜 요청이 거절됐다: '+result?.code);for(const other of players)await other.page.waitForFunction(revision=>window.sirupSagaSocial.full.revision>=revision,result.revision);await settled(player);await player.waitForTimeout(120); };
  const chat = async (sender, receiver, channel, text, target = '') => { await settled(sender); await sender.fill('#social-target', target); await sender.selectOption('#social-channel', String(channel)); await sender.fill('#social-text', text); await socialAction(sender,sender.locator('#social-chat-send')); await receiver.waitForFunction(text => [...document.querySelector('#social-messages').children].some(row => row.textContent.endsWith(': ' + text)), text, { timeout: 10000 }); };
  const assetIdentity = value => JSON.stringify({ mesos: value.inventory.stats.mesos, hp: value.inventory.stats.hp, mp: value.inventory.stats.mp, ap: value.inventory.stats.ap, sp: value.inventory.stats.sp, items: value.inventory.items.slice().sort((a,b) => a.instanceId.localeCompare(b.instanceId)), skills: value.ability.skills }, (_, field) => typeof field === 'bigint' ? String(field) : field);
  try {
    for (const account of prepared) {
      const character = account.characters.find(character => character.job === (account.role === 'primary' ? 410 : 231)), credentials = { ...account, ...character, channel: account.role === 'primary' ? 1 : 2 };
      let player; for (const context of page.context().browser().contexts()) for (const candidate of context.pages()) if (await candidate.evaluate(role => window.__sirupAbilityRole === role, account.role).catch(() => false)) player = candidate;
      assert(player && character, '분산 이동용 브라우저 또는 캐릭터가 없다.'); const proxy = { connections: 0, results: [], socials: [], suppress: false, suppressNextTransfer: false }; players.push({ page: player, credentials, proxy }); player.on('pageerror', error => errors.push(error.message.split('\n')[0]));
      await player.routeWebSocket('**/ws', route => {
        proxy.connections++; const server = route.connectToServer(); let outgoing = Promise.resolve(), incoming = Promise.resolve();
        const decode = (message, name) => player.evaluate(async ({ bytes, name }) => { const { decodePacket } = await import('/src/generated/protocol/PacketContract.ts'); return (await import(`/src/generated/protocol/${name}.ts`))[name].deserialize(decodePacket(new Uint8Array(bytes).buffer).body); }, { bytes: [...message], name });
        route.onMessage(message => { outgoing = outgoing.then(async () => { if (typeof message !== 'string' && new DataView(message.buffer, message.byteOffset, message.byteLength).getUint16(4, true) === 59) { proxy.lastUse = await decode(message, 'TransferUse'); if (proxy.suppressNextTransfer) { proxy.suppressNextTransfer = false; proxy.suppress = true; } } server.send(message); }).catch(error => errors.push(error.message.split('\n')[0])); });
        server.onMessage(message => { incoming = incoming.then(async () => { if (typeof message !== 'string') { const id = new DataView(message.buffer, message.byteOffset, message.byteLength).getUint16(4, true); if (id === 7) proxy.auth = await decode(message, 'AuthResult'); if (id === 51) proxy.socials.push(await decode(message, 'SocialResult')); if (id === 60) proxy.results.push(await decode(message, 'TransferResult')); if (proxy.suppress && [10,11,12,13,14,17,22,29,30,45,50,56,60].includes(id)) return; } route.send(message); }).catch(error => errors.push(error.message.split('\n')[0])); });
        proxy.disconnect = async () => { await server.close({ code: 1000, reason: 'transfer activated receipt recovery' }); await route.close({ code: 1000, reason: 'transfer activated receipt recovery' }); };
      });
      await player.reload(); await player.fill('#account-name', credentials.username); await player.fill('#account-password', credentials.password); await player.locator('#account-form button[type="submit"]').click(); await player.waitForFunction(() => !document.querySelector('#world-controls').hidden); await enter(player, credentials, credentials.channel);
      await player.evaluate(role => { window.__sirupTransferCrashRole = role; }, account.role); credentials.name = (await player.evaluate(async () => (await (await fetch('/api/characters')).json()))).find(character => character.characterId === credentials.characterId).name;
    }
    const first = players[0].page, second = players[1].page, primary = players[0].credentials, secondary = players[1].credentials, proxy = players[0].proxy;
    await checkpoint('transfer-cross-node-isolation'); for (const player of players) assert((await state(player.page)).world.actors.filter(actor => actor.kind === 1).length === 1, '서로 다른 채널의 플레이어 AOI가 섞였다.');
    await first.fill('#social-target',secondary.name);await socialAction(first,first.locator('#buddy-invite'));await socialAction(second,second.locator('#social-invitations button').filter({hasText:'수락'}));await socialAction(first,first.locator('#party-create'));await socialAction(first,first.locator('#party-invite'));await socialAction(second,second.locator('#social-invitations button').filter({hasText:'수락'}));await chat(first,second,4,'장애전파티'+Date.now());
    await checkpoint('transfer-channel-same-websocket');
    const before = await state(first), socketCount = proxy.connections, generation = proxy.auth.sessionGeneration, oldEpoch = proxy.auth.ownerEpoch; await first.selectOption('#transfer-channel', '2'); await first.click('#change-channel');
    await first.waitForFunction(() => window.sirupSagaWorld.baseline?.channelId === 2 && !window.sirupSagaWorld.loading); await settled(first); const after = await state(first), result = proxy.results.find(result => result.accepted && result.channelId === 2 && result.state === 'Activated');
    assert(result?.state === 'Activated' && result.ownerEpoch > oldEpoch && proxy.connections === socketCount && result.sessionGeneration === generation, '채널 이동이 같은 WS의 새 owner를 활성화하지 못했다.'); assert(assetIdentity(after) === assetIdentity(before), 'node 인계가 자산 identity 또는 학습 상태를 바꿨다.');
    await first.waitForFunction(() => window.sirupSagaWorld.actors.filter(actor => actor.kind === 1).length === 2); await second.waitForFunction(() => window.sirupSagaWorld.actors.filter(actor => actor.kind === 1).length === 2); assert((await first.locator('#entry-hud').textContent()).includes('채널 2'), '채널 이동 HUD가 이전 채널을 표시한다.'); await first.screenshot({ path: 'C:/github_dev/SirupSaga/.runtime/P11-transfer-channel.png', fullPage: true });
    await checkpoint('transfer-activated-lost-ack'); const previousTransfer = proxy.lastUse?.transferId; proxy.suppressNextTransfer = true; await first.selectOption('#transfer-channel', '1'); await first.click('#change-channel'); const deadline = Date.now() + 15000; while ((proxy.lastUse?.transferId === previousTransfer || !proxy.results.some(result => result.transferId === proxy.lastUse?.transferId && result.state === 'Activated' && result.accepted)) && Date.now() < deadline) await first.waitForTimeout(100);
    const lostId = proxy.lastUse?.transferId, committed = proxy.results.find(result => result.transferId === lostId && result.state === 'Activated' && result.accepted);
    assert(lostId && lostId !== previousTransfer && committed && committed.channelId === 1, '실제 대상 node-a의 Activated 응답 유실이 없다.');
    assert(await first.evaluate(id => JSON.parse(sessionStorage.getItem('sirupSagaTransferRecovery') || 'null')?.id === id, lostId), '장애 전에 원래 TransferId를 보존하지 않았다.');
    proxy.suppress = false;
    await first.screenshot({path:'C:/github_dev/SirupSaga/.runtime/P11-crash-before.png',fullPage:true});
    await page.evaluate(saved => {window.__sirupTransferCrash=saved;}, {players:players.map(player=>player.credentials),originalTransferId:lostId,targetChannel:1,targetOwnerEpoch:String(committed.ownerEpoch),assets:assetIdentity(before),connections:proxy.connections});
    retained=true;
    return { realPlayers:2,realActivatedBeforeTargetCrash:true,activatedAndFullLostBeforeDisconnect:true,originalTransferIdPreserved:true,targetChannel:1,targetOwnerEpoch:String(committed.ownerEpoch),sameWebSocketHappyTransfer:true,actualContentHash:await first.evaluate(()=>window.sirupSagaInspector.preview.contentHash) };
  } catch (error) { throw new Error('P11_BROWSER_DIAGNOSTIC:'+JSON.stringify({stage,error:error.message.split('\n')[0],pageErrors:errors})); }
  finally {if(!retained)for(const player of players)await player.page.context().close();}
}
