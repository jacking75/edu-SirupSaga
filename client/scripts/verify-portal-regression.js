async page => {
  const assert = (value, message) => { if (!value) throw new Error(message); };
  const context = await page.context().browser().newContext({ viewport: { width: 1440, height: 1100 } });
  const player = await context.newPage();
  let stage = 'portal-register';
  try {
    await player.goto('http://127.0.0.1:25041/dev/'); await player.bringToFront();
    await player.waitForFunction(() => Boolean(window.sirupSagaInspector));
    const suffix = Date.now().toString(36);
    await player.fill('#account-name', 'portal_' + suffix);
    await player.fill('#account-password', await player.evaluate(() => crypto.randomUUID()));
    await player.check('#account-eula'); await player.click('#register-account');
    await player.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('계정을 등록했다'));
    await player.locator('#account-form button[type="submit"]').click();
    await player.waitForFunction(() => !document.querySelector('#world-controls').hidden);
    await player.selectOption('#world-select', '1');
    await player.waitForFunction(() => !document.querySelector('#create-character').disabled);
    await player.fill('#character-name', '포탈' + suffix); await player.locator('#character-form button[type="submit"]').click();
    await player.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('캐릭터를 생성했다'));
    await player.selectOption('#character-select', await player.locator('#character-select option').nth(1).getAttribute('value'));
    await player.check('input[name="channel"][value="2"]'); await player.click('#enter-world');
    await player.waitForFunction(() => window.sirupSagaMovement?.authoritativeState && window.sirupSagaCombat?.stats && !window.sirupSagaWorld.loading);
    const original = await player.evaluate(() => String(window.sirupSagaWorld.baseline.baselineId));
    stage = 'portal-negative-movement';
    await player.locator('.world-viewport').focus(); await player.keyboard.down('ArrowLeft');
    await player.waitForFunction(() => window.sirupSagaMovement.authoritativeState.x / 256 <= -390, undefined, { timeout: 10000 });
    await player.keyboard.up('ArrowLeft'); await player.locator('#use-portal').focus();
    await player.waitForFunction(() => !document.querySelector('#use-portal').disabled);
    stage = 'portal-swim-enter';
    await player.click('#use-portal');
    await player.waitForFunction(() => window.sirupSagaMovement?.mapId === 100000001 && window.sirupSagaMovement.authoritativeState && !window.sirupSagaWorld.loading && document.querySelector('#entry-status').textContent.includes('포탈을 이용했다'));
    await player.locator('.world-viewport').focus();
    await player.keyboard.down('Space'); await player.waitForTimeout(150); await player.keyboard.up('Space');
    assert(await player.evaluate(() => window.sirupSagaMovement.authoritativeState.action !== 'jump'), '점프 금지 맵에서 점프했다.');
    const swimY = await player.evaluate(() => window.sirupSagaMovement.authoritativeState.y);
    await player.keyboard.down('ArrowUp');
    await player.waitForFunction(y => window.sirupSagaMovement.authoritativeState.y < y - 10 * 256, swimY);
    await player.keyboard.up('ArrowUp'); await player.keyboard.down('ArrowDown');
    await player.waitForFunction(() => window.sirupSagaMovement.authoritativeState.y / 256 >= 290);
    await player.keyboard.up('ArrowDown'); await player.locator('#use-portal').focus();
    await player.waitForFunction(() => !document.querySelector('#use-portal').disabled);
    stage = 'portal-return-and-resume';
    await player.click('#use-portal');
    await player.waitForFunction(() => window.sirupSagaMovement?.mapId === 100000000 && window.sirupSagaMovement.authoritativeState && !window.sirupSagaWorld.loading && document.querySelector('#entry-status').textContent.includes('포탈을 이용했다'));
    assert(await player.evaluate(old => window.sirupSagaWorld.baseline.baselineId > BigInt(old), original), '왕복 포탈의 baseline이 갱신되지 않았다.');
    const returnX = await player.evaluate(() => window.sirupSagaMovement.authoritativeState.x);
    await player.locator('.world-viewport').focus(); await player.keyboard.down('ArrowRight');
    await player.waitForFunction(x => window.sirupSagaMovement.authoritativeState.x > x + 10 * 256, returnX);
    await player.keyboard.up('ArrowRight'); await player.locator('#use-portal').focus();
    stage = 'portal-saved-leave';
    await player.click('#leave-world');
    await player.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다'));
    await player.waitForFunction(() => !document.querySelector('#logout-account').disabled);
    await player.click('#logout-account'); await player.waitForFunction(() => document.querySelector('#world-controls').hidden);
    return { actualGateway: true, negativeMovement: true, portalRoundTrip: true, swimAndJumpLimit: true, newBaseline: true, explicitResumeInput: true, savedLeaveAndLogout: true };
  } catch (error) {
    const diagnostic = await player.evaluate(() => ({ entryStatus: document.querySelector('#entry-status')?.textContent,
      mapId: window.sirupSagaMovement?.mapId, authority: window.sirupSagaMovement?.authoritativeState, hp: window.sirupSagaCombat?.stats?.hp })).catch(() => ({ unavailable: true }));
    throw new Error('P05_BROWSER_DIAGNOSTIC:' + JSON.stringify({ stage, error: error.message.split('\n')[0], pages: [diagnostic] }));
  } finally { await context.close(); }
}
