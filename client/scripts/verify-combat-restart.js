async page => {
  let stage = 'combat-restart-memory';
  const checkpoint = async name => { stage = name; await page.evaluate(value => { window.sirupSagaVerificationStage = value; }, name); };
  try {
    const credentials = await page.evaluate(() => window.__sirupCombatCredentials);
    if (!credentials) throw new Error('전투 재시작 검증에 필요한 메모리가 없다.');
    await page.goto('http://127.0.0.1:25041/dev/');
    await page.bringToFront();
    await page.waitForFunction(() => Boolean(window.sirupSagaInspector));
    await checkpoint('combat-restart-login');
    await page.fill('#account-name', credentials.username);
    await page.fill('#account-password', credentials.password);
    await page.locator('#account-form button[type="submit"]').click();
    await page.waitForFunction(() => !document.querySelector('#world-controls').hidden);
    if (await page.locator('#world-select').inputValue() !== '') throw new Error('전투 재시작 후 월드를 자동 선택했다.');
    await page.selectOption('#world-select', '1');
    await page.waitForFunction(() => document.querySelector('#character-select').options.length > 1);
    await page.selectOption('#character-select', credentials.characterId);
    if (await page.locator('input[name="channel"]:checked').count() !== 0 || !await page.locator('#enter-world').isDisabled()) throw new Error('전투 재시작 후 채널을 자동 선택했다.');
    await checkpoint('combat-restart-entry');
    await page.check('input[name="channel"][value="1"]');
    await page.click('#enter-world');
    await page.waitForFunction(() => window.sirupSagaCombat?.stats && window.sirupSagaMovement?.authoritativeState && !window.sirupSagaWorld.loading, undefined, { timeout: 15000 });
    const restored = await page.evaluate(() => window.sirupSagaCombat.stats);
    const fields = ['level', 'job', 'exp', 'mesos', 'hp', 'mp', 'maxHp', 'maxMp', 'ap', 'sp', 'strength', 'dexterity', 'intelligence', 'luck'];
    for (const field of fields) if (String(restored[field]) !== String(credentials.savedStats[field])) throw new Error(`전투 재시작 복구값이 다르다: ${field}`);
    if (restored.level < 2 || restored.statsRevision < BigInt(credentials.savedStats.statsRevision)) throw new Error('전투 성장 또는 stats revision이 재시작 후 역행했다.');
    await checkpoint('combat-restart-saved-leave');
    await page.click('#leave-world');
    await page.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다'));
    await page.waitForFunction(() => !document.querySelector('#logout-account').disabled);
    await page.click('#logout-account');
    await page.waitForFunction(() => document.querySelector('#world-controls').hidden);
    await page.evaluate(() => { delete window.__sirupCombatCredentials; });
    return { combatAfterProcessRestart: true, sameCharacter: true, explicitChannelReselection: true, persistedGrowthAndStats: true, savedLeaveAndLogout: true };
  } catch (error) {
    const diagnostic = await page.evaluate(() => ({
      entryStatus: document.querySelector('#entry-status')?.textContent,
      loading: window.sirupSagaWorld?.loading,
      hasFocus: document.hasFocus(), hidden: document.hidden,
      stats: window.sirupSagaCombat?.stats
    })).catch(() => ({ unavailable: true }));
    throw new Error('P05_BROWSER_DIAGNOSTIC:' + JSON.stringify({ stage, errorName: error.name, error: error.message.split('\n')[0], pages: [diagnostic] }, (_, value) => typeof value === 'bigint' ? value.toString() : value));
  }
}
