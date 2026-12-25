async page => {
  let stage = 'restart-before-open';
  const checkpoint = async name => { stage = name; await page.evaluate(value => { window.sirupSagaVerificationStage = value; }, name); };
  try {
  await page.goto('http://127.0.0.1:25041/dev/');
  await page.bringToFront();
  await page.waitForFunction(() => Boolean(window.sirupSagaInspector));
  await checkpoint('restart-before-register');
  const suffix = Date.now().toString(36);
  const credentials = {
    username: 'restart_' + suffix,
    password: await page.evaluate(() => crypto.randomUUID()),
    pin: await page.evaluate(() => (1000 + crypto.getRandomValues(new Uint32Array(1))[0] % 9000).toString())
  };
  await page.fill('#account-name', credentials.username);
  await page.fill('#account-password', credentials.password);
  await page.fill('#account-pin', credentials.pin);
  await page.check('#account-eula');
  await page.click('#register-account');
  await page.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('계정을 등록했다'));
  await checkpoint('restart-before-login');
  await page.locator('#account-form button[type="submit"]').click();
  await page.waitForFunction(() => !document.querySelector('#world-controls').hidden);
  await page.selectOption('#world-select', '1');
  await page.waitForFunction(() => !document.querySelector('#create-character').disabled);
  await checkpoint('restart-before-create-character');
  await page.fill('#character-name', '재시작' + suffix);
  await page.locator('#character-form button[type="submit"]').click();
  await page.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('캐릭터를 생성했다'));
  credentials.characterId = await page.locator('#character-select option').nth(1).getAttribute('value');
  await page.selectOption('#character-select', credentials.characterId);
  if (!await page.locator('#enter-world').isDisabled()) throw new Error('채널 선택 이전에 입장이 가능하다.');
  await page.check('input[name="channel"][value="2"]');
  await checkpoint('restart-before-enter');
  await page.click('#enter-world');
  await page.waitForFunction(() => document.querySelector('#entry-status').textContent.startsWith('입장했다.'), undefined, { timeout: 15000 });
  await page.waitForFunction(() => window.sirupSagaMovement?.state && !window.sirupSagaWorld.loading);
  await checkpoint('restart-before-portal-round-trip');
  await page.bringToFront();
  await page.locator('.world-viewport').focus();
  await page.keyboard.down('ArrowLeft');
  await page.waitForFunction(() => window.sirupSagaMovement.state.x / 256 <= -390, undefined, { timeout: 10000 });
  await page.keyboard.up('ArrowLeft');
  await page.waitForFunction(() => !document.querySelector('#use-portal').disabled);
  await page.click('#use-portal');
  await page.waitForFunction(() => window.sirupSagaMovement.mapId === 100000001 && window.sirupSagaMovement.state && !window.sirupSagaWorld.loading);
  await page.waitForFunction(() => !document.querySelector('#use-portal').disabled);
  await page.click('#use-portal');
  await page.waitForFunction(() => window.sirupSagaMovement.mapId === 100000000 && window.sirupSagaMovement.state && !window.sirupSagaWorld.loading);
  await checkpoint('restart-before-authoritative-fraction');
  let fractional = false;
  for (let attempt = 0; attempt < 12 && !fractional; attempt++) {
    await page.bringToFront();
    await page.locator('.world-viewport').focus();
    await page.keyboard.down('ArrowRight');
    await page.waitForFunction(() => window.sirupSagaMovement.authoritativeState.x % 256 !== 0 && window.sirupSagaMovement.authoritativeState.vx !== 0, undefined, { timeout: 5000 });
    await page.keyboard.up('ArrowRight');
    await page.locator('#leave-world').focus();
    await page.waitForFunction(() => window.sirupSagaMovement.authoritativeState.vx === 0);
    await page.waitForTimeout(200);
    fractional = await page.evaluate(() => window.sirupSagaMovement.authoritativeState.x % 256 !== 0);
  }
  if (!fractional) throw new Error('재시작 검증에 필요한 1/256px 분수 좌표를 만들지 못했다.');
  const confirmed = await page.evaluate(() => ({ x: window.sirupSagaMovement.authoritativeState.x, y: window.sirupSagaMovement.authoritativeState.y }));
  await checkpoint('restart-before-saved-leave');
  await page.click('#leave-world');
  await page.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다'));
  credentials.savedState = await page.evaluate(async characterId => {
    const characters = await (await fetch('/api/characters')).json();
    return characters.find(character => character.characterId === characterId).state;
  }, credentials.characterId);
  if (credentials.savedState.fixedX == null || credentials.savedState.fixedX % 256 === 0) throw new Error('퇴장 저장에 분수 fixed 좌표가 보존되지 않았다.');
  if (credentials.savedState.fixedX !== confirmed.x || credentials.savedState.fixedY !== confirmed.y) throw new Error('확정 중립 상태와 퇴장 저장 좌표가 다르다.');
  await checkpoint('restart-before-logout');
  await page.waitForFunction(() => !document.querySelector('#logout-account').disabled);
  await page.click('#logout-account');
  await page.waitForFunction(() => document.querySelector('#world-controls').hidden);
  await page.evaluate(value => { window.__sirupRestartCredentials = value; }, credentials);
  return { restartReady: true, characterId: credentials.characterId, portalRoundTrip: true, fractionalFixedState: true, savedLeave: true, loggedOut: true };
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
