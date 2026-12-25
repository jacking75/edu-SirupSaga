async page => {
  const saved = await page.evaluate(() => window.__sirupTransferRestart), assert = (value, text) => { if (!value) throw new Error(text); };
  assert(saved?.length === 2, '분산 재시작의 두 계정 저장 정보가 없다.'); const players = []; let stage = 'transfer-restart-login';
  const canonical = value => JSON.stringify({ mesos: value.assets.baseState.mesos, capacity: value.assets.inventory.capacity, items: value.assets.inventory.items.slice().sort((a,b) => a.instanceId.localeCompare(b.instanceId)), skills: value.abilities.skills, job: value.assets.baseState.job, level: value.assets.baseState.level, ap: value.assets.baseState.ap, sp: value.assets.baseState.sp }, (_, field) => typeof field === 'bigint' ? String(field) : field);
  try {
    for (const credentials of saved) {
      const context = await page.context().browser().newContext({ viewport: { width: 1440, height: 1200 } }), player = await context.newPage(); players.push(player);
      await player.goto('http://127.0.0.1:25041/dev/'); await player.fill('#account-name', credentials.username); await player.fill('#account-password', credentials.password); await player.locator('#account-form button[type="submit"]').click(); await player.waitForFunction(() => !document.querySelector('#world-controls').hidden);
      const durable = await player.evaluate(async id => (await (await fetch(`/api/characters/${id}/ability-state`)).json()), credentials.characterId); assert(canonical(durable) === canonical(credentials.durable), 'World와 두 node 재시작 뒤 자산 identity·학습·AP/SP가 바뀌었다.');
      assert(await player.locator('#world-select').inputValue() === '', '분산 재시작의 월드를 자동 선택했다.'); await player.selectOption('#world-select', '1'); await player.waitForFunction(id => [...document.querySelector('#character-select').options].some(option => option.value === id), credentials.characterId); await player.selectOption('#character-select', credentials.characterId);
      assert(await player.locator('input[name="channel"]:checked').count() === 0, '분산 재시작의 채널을 자동 선택했다.'); await player.check(`input[name="channel"][value="${credentials.channel}"]`); await player.click('#enter-world');
      await player.waitForFunction(channel => window.sirupSagaWorld?.baseline?.channelId === channel && !window.sirupSagaWorld.loading && window.sirupSagaInventory?.snapshot && !window.sirupSagaInventory.loading && window.sirupSagaAbility?.snapshot && !window.sirupSagaAbility.loading && window.sirupSagaSocial?.full && !window.sirupSagaSocial.pending, credentials.channel, { timeout: 20000 });
      assert(await player.evaluate(() => window.sirupSagaWorld.actors.filter(actor => actor.kind === 1).length === 1), '재시작 후 채널별 새 node AOI가 섞였다.'); await player.waitForFunction(() => window.sirupSagaSocial.full.partyMembers.length === 2);
    }
    stage = 'transfer-restart-cross-node-chat'; const text = '새incarnation소셜' + Date.now(); await players[0].selectOption('#social-channel', '4'); await players[0].fill('#social-text', text); await players[0].click('#social-chat-send'); await players[1].waitForFunction(text => [...document.querySelector('#social-messages').children].some(row => row.textContent.endsWith(': ' + text)), text, { timeout: 10000 });
    await players[0].screenshot({ path: 'C:/github_dev/SirupSaga/.runtime/P11-transfer-restart.png', fullPage: true });
    for (const player of players) { await player.click('#leave-world'); await player.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다')); await player.click('#logout-account'); await player.waitForFunction(() => document.querySelector('#world-controls').hidden); }
    await page.evaluate(() => { delete window.__sirupTransferRestart; delete window.__sirupAbilityPlayers; });
    return { worldAndTwoNodesProcessRestart: true, durableInventorySkillApSpIdentity: true, explicitChannelReselection: [1,2], distinctChannelAoi: true, crossNodePartyChatAfterRestart: true, savedLeaveAndLogout: true };
  } catch (error) { throw new Error('P11_BROWSER_DIAGNOSTIC:' + JSON.stringify({ stage, error: error.message.split('\n')[0] })); }
  finally { for (const player of players) await player.context().close(); }
}
