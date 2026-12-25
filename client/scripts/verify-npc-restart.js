async page => {
  const assert = (value, message) => { if (!value) throw new Error(message); };
  const saved = await page.evaluate(() => window.__sirupNpcRestart);
  assert(saved?.characterId && saved.durable && saved.storage, 'NPC 재시작 검증 정보가 없다.');
  const context = await page.context().browser().newContext({ viewport: { width: 1440, height: 1200 } }), player = await context.newPage();
  let stage = 'npc-restart-login';
  try {
    await player.goto('http://127.0.0.1:25041/dev/'); await player.bringToFront(); await player.waitForFunction(() => Boolean(window.sirupSagaInspector));
    await player.fill('#account-name', saved.username); await player.fill('#account-password', saved.password);
    await player.locator('#account-form button[type="submit"]').click(); await player.waitForFunction(() => !document.querySelector('#world-controls').hidden);
    const restored = await player.evaluate(async id => { const response = await fetch(`/api/characters/${id}/npc-state`); if (!response.ok) throw new Error('NPC 상태 조회 실패다.'); return response.json(); }, saved.characterId);
    assert(JSON.stringify(restored) === JSON.stringify(saved.durable), '서비스 재시작 뒤 NPC 자산·성장·외형·퀘스트가 달라졌다.');
    assert(await player.locator('#world-select').inputValue() === '', '재로그인 월드를 자동 선택했다.');
    await player.selectOption('#world-select', '1'); await player.waitForFunction(() => document.querySelector('#character-select').options.length > 1); await player.selectOption('#character-select', saved.characterId);
    assert(await player.locator('input[name="channel"]:checked').count() === 0, '재입장 채널을 자동 선택했다.');
    await player.check('input[name="channel"][value="1"]'); await player.click('#enter-world');
    await player.waitForFunction(() => window.sirupSagaNpc?.snapshot && !window.sirupSagaNpc.loading && window.sirupSagaInventory?.snapshot && !window.sirupSagaInventory.loading && window.sirupSagaMovement?.authoritativeState);
    stage = 'npc-restart-storage';
    const actor = await player.evaluate(() => window.sirupSagaWorld.actors.find(actor => actor.contentId === 'npc:1002005'));
    assert(actor, '재입장 창고 NPC가 없다.');
    await player.locator('.world-viewport').focus();
    const x = await player.evaluate(() => window.sirupSagaMovement.authoritativeState.x / 256);
    if (Math.abs(x - actor.x) > 10) { const key = x > actor.x ? 'ArrowLeft' : 'ArrowRight'; await player.keyboard.down(key); try { await player.waitForFunction(({ target, left }) => left ? window.sirupSagaMovement.authoritativeState.x / 256 <= target : window.sirupSagaMovement.authoritativeState.x / 256 >= target, { target: actor.x, left: key === 'ArrowLeft' }, { timeout: 15000 }); } finally { await player.keyboard.up(key); } }
    await player.locator('#npc-status').click(); await player.waitForFunction(() => window.sirupSagaMovement.authoritativeState.vx === 0);
    await player.selectOption('#npc-target', `${actor.slot}:${actor.generation}`); await player.click('#npc-open');
    await player.waitForFunction(() => window.sirupSagaNpc.snapshot?.storage && !window.sirupSagaNpc.ownPending && !window.sirupSagaNpc.loading);
    const storage = await player.evaluate(() => { const { revision, capacity, mesos, items } = window.sirupSagaNpc.snapshot.storage; return JSON.parse(JSON.stringify({ revision, capacity, mesos, items }, (_, value) => typeof value === 'bigint' ? value.toString() : value)); });
    assert(JSON.stringify(storage) === JSON.stringify(saved.storage), '서비스 재시작 뒤 계정 창고 상태가 달라졌다.');
    assert(await player.evaluate(hair => window.sirupSagaAppearance?.self?.hair === hair, saved.durable.appearance.hair), '확정된 외형을 재입장 화면에 복구하지 못했다.');
    await player.locator('#npc-actions button[data-npc-action="18"]').click(); await player.waitForFunction(() => !window.sirupSagaNpc.ownPending);
    await player.click('#leave-world'); await player.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다'));
    await player.waitForFunction(() => !document.querySelector('#logout-account').disabled); await player.click('#logout-account'); await player.waitForFunction(() => document.querySelector('#world-controls').hidden);
    await page.evaluate(() => { delete window.__sirupNpcRestart; delete window.__sirupNpcPlayers; });
    return { processRestart: true, sameCharacterAssetsAppearanceQuestsRestored: true, accountStorageRestored: true, explicitChannelReselection: true, savedLeaveAndLogout: true };
  } catch (error) { throw new Error('P07_BROWSER_DIAGNOSTIC:' + JSON.stringify({ stage, error: error.message.split('\n')[0] })); }
  finally { await context.close(); }
}
