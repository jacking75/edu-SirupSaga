async page => {
  const saved = await page.evaluate(() => window.__sirupSocialRestart), assert = (value, text) => { if (!value) throw new Error(text); };
  assert(saved?.primary && saved.secondary, '소셜 재시작 정보가 없다.'); const players = []; let stage = 'social-restart-login';
  try {
    for (const credentials of [saved.primary, saved.secondary]) {
      const context = await page.context().browser().newContext({ viewport: { width: 1440, height: 1200 } }), player = await context.newPage(); players.push(player);
      await player.goto('http://127.0.0.1:25041/dev/'); await player.fill('#account-name', credentials.username); await player.fill('#account-password', credentials.password); await player.locator('#account-form button[type="submit"]').click();
      await player.waitForFunction(() => !document.querySelector('#world-controls').hidden); assert(await player.locator('#world-select').inputValue() === '', '재로그인 월드를 자동 선택했다.'); await player.selectOption('#world-select', '1');
      await player.waitForFunction(id => [...document.querySelector('#character-select').options].some(option => option.value === id), credentials.characterId); await player.selectOption('#character-select', credentials.characterId);
      await player.waitForFunction(() => Boolean(document.querySelector('input[name="channel"][value="1"]:not(:disabled)'))); assert(await player.locator('input[name="channel"]:checked').count() === 0, '소셜 재시작 채널을 자동 선택했다.'); await player.check('input[name="channel"][value="1"]'); await player.click('#enter-world');
      await player.waitForFunction(() => window.sirupSagaSocial?.full && !window.sirupSagaSocial.pending && !window.sirupSagaWorld.loading && !window.sirupSagaInventory.loading);
    }
    stage = 'social-restart-membership';
    await players[0].waitForFunction(id => window.sirupSagaSocial.full.buddies.length === 1 && window.sirupSagaSocial.full.buddies.some(buddy => buddy.characterId === id && buddy.online), saved.secondary.characterId);
    await players[1].waitForFunction(id => window.sirupSagaSocial.full.buddies.length === 1 && window.sirupSagaSocial.full.buddies.some(buddy => buddy.characterId === id && buddy.online), saved.primary.characterId);
    for (const player of players) assert(await player.evaluate(() => window.sirupSagaSocial.full.partyId === '00000000-0000-0000-0000-000000000000' && window.sirupSagaSocial.full.invitations.length === 0), '해산한 파티 또는 확정된 초대가 재시작 후 복원됐다.');
    await players[0].screenshot({ path: 'C:/github_dev/SirupSaga/.runtime/P09-social-restart.png', fullPage: true });
    for (const player of players) { await player.click('#leave-world'); await player.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다')); await player.waitForFunction(() => !document.querySelector('#logout-account').disabled); await player.click('#logout-account'); }
    await page.evaluate(() => { delete window.__sirupSocialRestart; });
    return { processRestart: true, durableBuddiesRestored: true, freshOnlinePresence: true, closedPartyAndResolvedInvitationsRemainClosed: true, explicitChannelReselection: true, savedLeaveAndLogout: true };
  } catch (error) { throw new Error('P09_BROWSER_DIAGNOSTIC:' + JSON.stringify({ stage, error: error.message.split('\n')[0] })); }
  finally { for (const player of players) await player.context().close(); }
}
