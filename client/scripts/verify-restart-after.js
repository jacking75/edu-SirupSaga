async page => {
  let stage = 'restart-after-credentials';
  const checkpoint = async name => { stage = name; await page.evaluate(value => { window.sirupSagaVerificationStage = value; }, name); };
  try {
  const credentials = await page.evaluate(() => window.__sirupRestartCredentials);
  if (!credentials) throw new Error('재시작 전 테스트 메모리가 없다.');
  await page.goto('http://127.0.0.1:25041/dev/');
  await page.bringToFront();
  await page.waitForFunction(() => Boolean(window.sirupSagaInspector));
  await checkpoint('restart-after-login');
  await page.fill('#account-name', credentials.username);
  await page.fill('#account-password', credentials.password);
  await page.fill('#account-pin', credentials.pin);
  await page.locator('#account-form button[type="submit"]').click();
  await page.waitForFunction(() => !document.querySelector('#world-controls').hidden);
  if (await page.locator('#world-select').inputValue() !== '') throw new Error('재시작 후 월드를 자동 선택했다.');
  await page.selectOption('#world-select', '1');
  await checkpoint('restart-after-durable-state');
  await page.waitForFunction(() => document.querySelector('#character-select').options.length > 1);
  await page.selectOption('#character-select', credentials.characterId);
  const restored = await page.evaluate(async characterId => {
    const characters = await (await fetch('/api/characters')).json();
    return characters.find(character => character.characterId === characterId);
  }, credentials.characterId);
  if (!restored || JSON.stringify(restored.state) !== JSON.stringify(credentials.savedState)) throw new Error('프로세스 재시작 후 캐릭터 ID·저장 상태가 다르다.');
  if (await page.locator('input[name="channel"]:checked').count() !== 0 || !await page.locator('#enter-world').isDisabled()) throw new Error('재시작 후 채널을 자동 선택했다.');
  await page.check('input[name="channel"][value="2"]');
  await checkpoint('restart-after-enter');
  await page.click('#enter-world');
  await page.waitForFunction(() => document.querySelector('#entry-status').textContent.startsWith('입장했다.'), undefined, { timeout: 15000 });
  await page.waitForFunction(() => window.sirupSagaMovement?.state && !window.sirupSagaWorld.loading);
  const physics = await page.evaluate(() => window.sirupSagaMovement.authoritativeState);
  if (physics.x !== credentials.savedState.fixedX || physics.y !== credentials.savedState.fixedY) throw new Error('재시작 입장 full state에 1/256px 저장 좌표가 복구되지 않았다.');
  if (!(await page.locator('#entry-status').textContent()).includes('채널 2')) throw new Error('재선택한 채널과 확정 route가 다르다.');
  await checkpoint('restart-after-saved-leave');
  await page.click('#leave-world');
  await page.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다'));
  await page.waitForFunction(() => !document.querySelector('#logout-account').disabled);
  await checkpoint('restart-after-logout');
  await page.click('#logout-account');
  await page.waitForFunction(() => document.querySelector('#world-controls').hidden);
  return { afterRestartLogin: true, characterId: restored.characterId, persistedState: true, fractionalFixedStateRestored: true, explicitChannelReselection: true, gatewayEntry: true, savedLeave: true, loggedOut: true };
  } catch (error) {
    const diagnostic = await page.evaluate(() => ({
      entryStatus: document.querySelector('#entry-status')?.textContent,
      gatewayStatus: document.querySelector('#gateway-status')?.textContent,
      hasFocus: document.hasFocus(), hidden: document.hidden,
      baselineInstalled: Boolean(window.sirupSagaWorld?.baseline), loading: window.sirupSagaWorld?.loading,
      movement: window.sirupSagaMovement && { mapId: window.sirupSagaMovement.mapId, state: window.sirupSagaMovement.state, authoritativeState: window.sirupSagaMovement.authoritativeState }
    })).catch(() => ({ unavailable: true }));
    throw new Error('P04_BROWSER_DIAGNOSTIC:' + JSON.stringify({ stage, errorName: error.name, error: error.message.split('\n')[0], pages: [diagnostic] }));
  }
}
