async page => {
  const saved = await page.evaluate(() => window.__sirupAbilityRestart), assert = (value, text) => { if (!value) throw new Error(text); };
  assert(saved?.characterId && saved.durable, '능력 재시작 정보가 없다.');
  const context = await page.context().browser().newContext({ viewport: { width: 1440, height: 1200 } }), player = await context.newPage(); let stage = 'ability-restart-login';
  const canonical = snapshot => ({ assets: { baseState: snapshot.assets.baseState, effectiveStats: snapshot.assets.effectiveStats, inventory: snapshot.assets.inventory }, learned: snapshot.abilities.skills, cooldowns: snapshot.abilities.cooldowns, skillRevision: snapshot.abilities.skillRevision });
  try {
    await player.goto('http://127.0.0.1:25041/dev/'); await player.bringToFront(); await player.waitForFunction(() => Boolean(window.sirupSagaInspector));
    await player.fill('#account-name', saved.username); await player.fill('#account-password', saved.password); await player.locator('#account-form button[type="submit"]').click(); await player.waitForFunction(() => !document.querySelector('#world-controls').hidden);
    const restored = await player.evaluate(async id => { const response = await fetch(`/api/characters/${id}/ability-state`); if (!response.ok) throw new Error('능력 상태를 읽지 못했다.'); return response.json(); }, saved.characterId);
    assert(JSON.stringify(canonical(restored)) === JSON.stringify(canonical(saved.durable)), '재시작 뒤 AP·SP·기본 능력·학습·비용·장비·재사용 durable 상태가 달라졌다.');
    assert(await player.locator('#world-select').inputValue() === '', '재로그인 월드를 자동 선택했다.'); await player.selectOption('#world-select', '1'); await player.waitForFunction(id => [...document.querySelector('#character-select').options].some(option => option.value === id), saved.characterId); await player.selectOption('#character-select', saved.characterId);
    assert(await player.locator('input[name="channel"]:checked').count() === 0, '재입장 채널을 자동 선택했다.'); await player.check('input[name="channel"][value="1"]'); await player.click('#enter-world');
    stage = 'ability-restart-current-effects'; await player.waitForFunction(() => window.sirupSagaAbility?.snapshot && !window.sirupSagaAbility.loading && window.sirupSagaInventory?.snapshot && !window.sirupSagaInventory.loading && !window.sirupSagaMovement.waitingAbility, undefined, { timeout: 20000 });
    const now = await player.evaluate(() => ({ ability: window.sirupSagaAbility.snapshot, inventory: window.sirupSagaInventory.snapshot }));
    assert(now.ability.skills.every(skill => saved.durable.abilities.skills.some(before => before.skillId === skill.skillId && before.level === skill.level)), '학습한 스킬 level이 재입장 뒤 달라졌다.');
    assert(now.ability.skillRevision === now.inventory.skillRevision && now.ability.effectRevision === now.inventory.effectRevision && now.ability.inventoryRevision <= now.inventory.revision && now.ability.statsRevision <= now.inventory.stats.statsRevision, '재시작 뒤 4revision 상태가 수렴하지 않았다.');
    assert(now.ability.buffs.every(buff => buff.expiresAt === 0n || buff.expiresAt > now.ability.serverNow), '과거 만료 효과를 새 세션에 재설치했다.');
    await player.screenshot({ path: 'C:/github_dev/SirupSaga/.runtime/P08-restart.png', fullPage: true });
    await player.click('#leave-world'); await player.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다')); await player.waitForFunction(() => !document.querySelector('#logout-account').disabled); await player.click('#logout-account'); await player.waitForFunction(() => document.querySelector('#world-controls').hidden);
    await page.evaluate(() => { delete window.__sirupAbilityRestart; delete window.__sirupAbilityPlayers; });
    return { processRestart: true, durableBaseApSpSkillInventoryRestored: true, expiredEffectsNotReapplied: true, fourRevisionConvergence: true, explicitChannelReselection: true, savedLeaveAndLogout: true };
  } catch (error) { throw new Error('P08_BROWSER_DIAGNOSTIC:' + JSON.stringify({ stage, error: error.message.split('\n')[0] })); }
  finally { await context.close(); }
}
