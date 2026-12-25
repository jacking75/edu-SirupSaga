async page => {
  const saved = await page.evaluate(() => window.__sirupEconomyRestart), assert = (value, text) => { if (!value) throw new Error(text); };
  assert(saved?.players?.length === 3 && saved.guild, '경제 재시작 정보가 없다.'); const players = []; let stage = 'economy-restart-login';
  const canonical = snapshot => ({ mesos: snapshot.assets.baseState.mesos, capacity: snapshot.assets.inventory.capacity, items: snapshot.assets.inventory.items.slice().sort((a,b) => a.instanceId.localeCompare(b.instanceId)) });
  const guildCanonical = guild => ({ guildId: guild.guildId, name: guild.name, leaderId: guild.leaderId, notice: guild.notice, titles: guild.titles, background: guild.emblemBackground, symbol: guild.emblemSymbol, color: guild.emblemColor, points: String(guild.points), members: guild.members.slice().sort((a,b) => a.characterId.localeCompare(b.characterId)) });
  try {
    for (const credentials of saved.players) {
      const context = await page.context().browser().newContext({ viewport: { width: 1440, height: 1200 } }), player = await context.newPage(); players.push(player);
      await player.goto('http://127.0.0.1:25041/dev/'); await player.fill('#account-name', credentials.username); await player.fill('#account-password', credentials.password); await player.locator('#account-form button[type="submit"]').click();
      await player.waitForFunction(() => !document.querySelector('#world-controls').hidden); const durable = await player.evaluate(async id => (await (await fetch(`/api/characters/${id}/ability-state`)).json()), credentials.characterId);
      assert(JSON.stringify(canonical(durable)) === JSON.stringify(canonical(credentials.durable)), '재시작 뒤 경제 자산·메소·장비 identity·가방이 달라졌다.');
      assert(await player.locator('#world-select').inputValue() === '', '경제 재시작 월드를 자동 선택했다.'); await player.selectOption('#world-select', '1'); await player.waitForFunction(id => [...document.querySelector('#character-select').options].some(option => option.value === id), credentials.characterId); await player.selectOption('#character-select', credentials.characterId);
      await player.waitForFunction(() => Boolean(document.querySelector('input[name="channel"][value="1"]:not(:disabled)'))); assert(await player.locator('input[name="channel"]:checked').count() === 0, '경제 재시작 채널을 자동 선택했다.'); await player.check('input[name="channel"][value="1"]'); await player.waitForFunction(() => !document.querySelector('#enter-world').disabled); await player.click('#enter-world');
      await player.waitForFunction(() => window.sirupSagaEconomy?.full && !window.sirupSagaEconomy.pending && !window.sirupSagaInventory.loading && !window.sirupSagaWorld.loading, undefined, { timeout: 20000 });
      const restored = await player.evaluate(() => window.sirupSagaEconomy.full);
      if (credentials.role === 'competitor') assert(!restored.guild, '경쟁 구매자에게 다른 길드가 지급됐다.');
      else assert(JSON.stringify(guildCanonical(restored.guild)) === JSON.stringify(guildCanonical(saved.guild)), '재시작 뒤 길드 회원·직급·공지·문장·점수가 달라졌다.'); assert(restored.listings.length === 0 && restored.returns.length === 0 && restored.trades.every(trade => ['Committed', 'Cancelled'].includes(trade.state)), '종료된 교환·상점·수령한 반환이 재설치됐다.');
    }
    stage = 'economy-restart-guild-disband'; await players[0].screenshot({ path: 'C:/github_dev/SirupSaga/.runtime/P10-economy-restart.png', fullPage: true });
    await players[0].click('#guild-disband'); for (const player of players) await player.waitForFunction(() => window.sirupSagaEconomy?.full && !window.sirupSagaEconomy.full.guild && !window.sirupSagaEconomy.pending);
    for (const player of players) { await player.click('#leave-world'); await player.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다')); await player.waitForFunction(() => !document.querySelector('#logout-account').disabled); await player.click('#logout-account'); }
    await page.evaluate(() => { delete window.__sirupEconomyRestart; delete window.__sirupEconomyPlayers; });
    return { processRestart: true, durableInventoryIdentityAndMesos: true, durableGuildMembershipRoleNoticeTitlesEmblemPoints: true, terminalTradeShopReturnsRemainClosed: true, guildDisbandUi: true, explicitChannelReselection: true, savedLeaveAndLogout: true };
  } catch (error) { throw new Error('P10_BROWSER_DIAGNOSTIC:' + JSON.stringify({ stage, error: error.message.split('\n')[0] })); }
  finally { for (const player of players) await player.context().close(); }
}
