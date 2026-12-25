async page => {
  const assert = (value, message) => { if (!value) throw new Error(message); };
  const saved = await page.evaluate(() => window.__sirupInventoryRestart);
  assert(saved?.characterId && saved.inventory, '같은 캐릭터의 재시작 검증 정보가 없다.');
  const context = await page.context().browser().newContext({ viewport: { width: 1440, height: 1200 } }), player = await context.newPage();
  let stage = 'inventory-restart-login';
  try {
    await player.goto('http://127.0.0.1:25041/dev/'); await player.bringToFront();
    await player.waitForFunction(() => Boolean(window.sirupSagaInspector));
    await player.fill('#account-name', saved.username); await player.fill('#account-password', saved.password);
    await player.locator('#account-form button[type="submit"]').click(); await player.waitForFunction(() => !document.querySelector('#world-controls').hidden);
    assert(await player.locator('#world-select').inputValue() === '', '재로그인 때 월드를 자동 선택했다.');
    await player.selectOption('#world-select', '1'); await player.waitForFunction(() => document.querySelector('#character-select').options.length > 1);
    await player.selectOption('#character-select', saved.characterId);
    assert(await player.locator('input[name="channel"]:checked').count() === 0, '재입장 때 채널을 자동 선택했다.');
    stage = 'inventory-restart-restore';
    await player.check('input[name="channel"][value="1"]'); await player.click('#enter-world');
    await player.waitForFunction(() => window.sirupSagaInventory?.snapshot && !window.sirupSagaInventory.loading);
    const restored = await player.evaluate(() => JSON.parse(JSON.stringify(window.sirupSagaInventory.snapshot, (_, value) => typeof value === 'bigint' ? value.toString() : value)));
    assert(restored.revision === saved.inventory.revision && restored.items.length === saved.inventory.items.length && restored.items.every(item => saved.inventory.items.some(old => old.instanceId === item.instanceId && old.itemId === item.itemId && old.slot === item.slot && old.quantity === item.quantity && old.upgradeSlots === item.upgradeSlots && old.scrollLevel === item.scrollLevel && JSON.stringify(old.stats) === JSON.stringify(item.stats))), '서비스 재시작 뒤 가방·장비·강화 상태가 달라졌다.');
    stage = 'inventory-restart-saved-leave';
    await player.click('#leave-world'); await player.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다'));
    await player.waitForFunction(() => !document.querySelector('#logout-account').disabled); await player.click('#logout-account'); await player.waitForFunction(() => document.querySelector('#world-controls').hidden);
    await page.evaluate(() => { delete window.__sirupInventoryRestart; });
    return { processRestart: true, sameCharacterInventoryRestored: true, equipmentAndScrollStatsRestored: true, explicitChannelReselection: true, savedLeaveAndLogout: true };
  } catch (error) { throw new Error('P06_BROWSER_DIAGNOSTIC:' + JSON.stringify({ stage, error: error.message.split('\n')[0] })); }
  finally { await context.close(); }
}
