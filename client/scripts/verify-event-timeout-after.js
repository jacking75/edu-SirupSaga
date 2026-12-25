async page => {
  const prepared = await page.evaluate(() => window.__sirupEventPlayers), players = []; const assert = (value, message) => { if (!value) throw new Error(message); };
  try {
    for (const credentials of prepared) {
      let player; for (const context of page.context().browser().contexts()) for (const candidate of context.pages()) if (await candidate.evaluate(role => window.__sirupEventRole === role, credentials.role).catch(() => false)) player = candidate;
      assert(player, '실제 timeout 참가자 브라우저가 없다.'); players.push(player);
      await player.waitForFunction(() => window.sirupSagaWorld?.baseline?.mapId === 103000890 && window.sirupSagaWorld.baseline.instanceId === '00000000-0000-0000-0000-000000000000' && !window.sirupSagaWorld.loading && window.sirupSagaEvent?.full && window.sirupSagaEvent.full.status !== 'Active' && window.sirupSagaEvent.assetsReady && !window.sirupSagaEvent.pending && !window.sirupSagaTransfer?.pending, undefined, { timeout: 25000 });
      assert(await player.evaluate(() => window.sirupSagaWorld.baseline.channelId === 1 && window.sirupSagaInventory.snapshot.items.every(item => ![4001007,4001008].includes(item.itemId))), '실제 시간 종료가 동일 채널·전원 정상맵·이벤트 재료 정리를 확정하지 못했다.');
      await player.evaluate(() => { window.__sirupEventDurable = JSON.stringify({ map: window.sirupSagaWorld.baseline.mapId, items: window.sirupSagaInventory.snapshot.items, stats: window.sirupSagaInventory.snapshot.stats }, (_,value) => typeof value === 'bigint' ? String(value) : value); });
    }
    for (let index = 0; index < players.length; index++) prepared[index].durable = await players[index].evaluate(() => window.__sirupEventDurable); await page.evaluate(value => { window.__sirupEventPlayers = value; }, prepared); await players[0].screenshot({ path: 'C:/github_dev/SirupSaga/.runtime/P12-event-timeout.png', fullPage: true });
    for (const player of players) { await player.click('#leave-world'); await player.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다')); await player.click('#logout-account'); }
    return { actualFourBrowserDeadlineTimeout: true, actualProductionLifecyclePoll: true, allNormalMapExits: true, sameChannelPreserved: true, eventItemCleanup: true, ownedDeadlineFixtureOnly: true, allSavedLeave: true };
  } catch (error) { const states = []; for (const player of players) states.push(await player.evaluate(() => ({ entry: document.querySelector('#entry-status').textContent, event: document.querySelector('#event-status').textContent, status: window.sirupSagaEvent?.full?.status, map: window.sirupSagaWorld?.baseline?.mapId, pending: !!window.sirupSagaTransfer?.pending })).catch(() => null)); throw new Error('P12_BROWSER_DIAGNOSTIC:' + JSON.stringify({ stage: 'event-timeout-after', error: error.message.split('\n')[0], states })); }
}
