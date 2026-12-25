async page => {
  const assert = (value, message) => { if (!value) throw new Error(message); };
  let stage = 'content-preview';
  const observedPages = [], networkFailures = [];
  const requestPath = value => value.replace(/^https?:\/\/[^/]+/, '').split(/[?#]/)[0];
  const observe = player => {
    observedPages.push(player);
    player.on('requestfailed', request => networkFailures.push({ method: request.method(), path: requestPath(request.url()), failure: request.failure()?.errorText }));
    player.on('response', response => { if (response.status() >= 400) networkFailures.push({ method: response.request().method(), path: requestPath(response.url()), status: response.status() }); });
  };
  observe(page);
  const checkpoint = async name => { stage = name; await page.evaluate(value => { window.sirupSagaVerificationStage = value; }, name); };
  try {
  await page.goto('http://127.0.0.1:25041/dev/');
  await page.waitForFunction(() => Boolean(window.sirupSagaInspector));
  const content = await page.evaluate(async () => {
    const server = await (await fetch('/api/content/preview')).json();
    const client = window.sirupSagaInspector;
    const actors = client.preview.actors, ids = new Set(actors.map(actor => actor.contentId));
    const rectangles = actors.flatMap(actor => [actor.visualBounds, actor.collisionBounds, actor.hitbox]);
    return { same: JSON.stringify(server) === JSON.stringify(client.preview), units: client.preview.unitsPerPixel,
      uniqueActors: actors.length > 0 && ids.size === actors.length,
      integerBounds: rectangles.every(rect => [rect.x, rect.y, rect.width, rect.height].every(Number.isInteger) && rect.width > 0 && rect.height > 0),
      validReferences: client.preview.maps.every(map => map.spawns.every(spawn => ids.has(spawn.contentId))) };
  });
  assert(content.same && content.units === 1 && content.uniqueActors && content.integerBounds && content.validReferences, 'API와 브라우저 manifest·단위·actor 경계·참조 계약이 다르다.');
  await page.selectOption('#map-select', '100000001');
  await page.uncheck('#collision');
  assert(await page.evaluate(() => window.sirupSagaInspector.selectedMap.mapId === 100000001 && !window.sirupSagaInspector.overlays.collision), '맵 선택 또는 overlay 상태가 반영되지 않았다.');
  await page.click('#connect');
  await checkpoint('gateway-hello');
  await page.waitForFunction(() => window.sirupSagaGateway?.accepted === true);
  await page.click('#ping');
  await checkpoint('gateway-ping');
  await page.waitForFunction(() => Boolean(window.sirupSagaGateway?.pong));
  const ping = await page.evaluate(() => ({ label: window.sirupSagaGateway.pong.label, samples: window.sirupSagaGateway.pong.samples.map(String), tick: String(window.sirupSagaGateway.pong.serverTick) }));
  assert(ping.label.includes('한글') && ping.samples[0] === '9007199254740993', '한글 또는 bigint 왕복이 손상되었다.');
  await page.click('#disconnect');

  const players = [];
  const browser = page.context().browser();
  const anonymous = await browser.newContext();
  const anonymousPage = await anonymous.newPage();
  observe(anonymousPage);
  await checkpoint('anonymous-csrf-origin');
  await anonymousPage.goto('http://127.0.0.1:25041/dev/');
  const protection = await anonymousPage.evaluate(async () => {
    const anonymous = await fetch('/api/worlds');
    const csrf = await (await fetch('/api/auth/csrf')).json();
    const noHeader = await fetch('/api/characters', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ worldId: 1, name: '무효요청', skin: 0, face: 20000, hair: 30000, gender: 0 }) });
    return { anonymous: anonymous.status, noHeader: noHeader.status, csrf: csrf.csrfToken };
  });
  assert(protection.anonymous === 401 && protection.noHeader === 403, '익명 요청 또는 CSRF 없는 요청을 허용했다.');
  const wrongOrigin = await anonymousPage.request.post('http://127.0.0.1:25041/api/characters', {
    headers: { Origin: 'https://invalid.example', 'X-CSRF-Token': protection.csrf },
    data: { worldId: 1, name: '무효요청', skin: 0, face: 20000, hair: 30000, gender: 0 }
  });
  assert(wrongOrigin.status() === 403, '허용되지 않은 Origin 요청을 통과시켰다.');
  await anonymous.close();
  for (const channelId of [1, 2]) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const actorPage = await context.newPage();
    observe(actorPage);
    await actorPage.goto('http://127.0.0.1:25041/dev/');
    await actorPage.waitForFunction(() => Boolean(window.sirupSagaInspector));
    const suffix = Date.now().toString(36) + channelId;
    const password = await actorPage.evaluate(() => crypto.randomUUID());
    const username = 'browser_' + suffix;
    const pin = await actorPage.evaluate(() => (1000 + crypto.getRandomValues(new Uint32Array(1))[0] % 9000).toString());
    await actorPage.fill('#account-name', username);
    await actorPage.fill('#account-password', password);
    await actorPage.fill('#account-pin', pin);
    await actorPage.check('#account-eula');
    await actorPage.click('#register-account');
    await checkpoint(`channel-${channelId}-register`);
    await actorPage.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('계정을 등록했다'));
    await actorPage.locator('#account-form button[type="submit"]').click();
    await checkpoint(`channel-${channelId}-login`);
    await actorPage.waitForFunction(() => !document.querySelector('#world-controls').hidden);
    const cookies = await context.cookies();
    const session = cookies.find(cookie => cookie.name === 'SirupSaga.Session');
    assert(session?.httpOnly && session.sameSite === 'Strict', '세션 cookie 보호 계약이 다르다.');
    assert(await actorPage.evaluate(() => !document.cookie.includes('SirupSaga.Session')), '세션 token이 JavaScript에 노출된다.');
    await actorPage.selectOption('#world-select', '1');
    await actorPage.waitForFunction(() => document.querySelector('#create-character').disabled === false);
    await actorPage.fill('#character-name', '브라우저' + suffix);
    await actorPage.locator('#character-form button[type="submit"]').click();
    await checkpoint(`channel-${channelId}-create-character`);
    await actorPage.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('캐릭터를 생성했다'));
    const characterId = await actorPage.locator('#character-select option').nth(1).getAttribute('value');
    await actorPage.selectOption('#character-select', characterId);
    assert(await actorPage.locator('#enter-world').isDisabled(), '채널 선택 전에 입장 버튼이 활성화된다.');
    assert(await actorPage.locator('input[name="channel"]:checked').count() === 0, '채널을 자동 선택했다.');
    await actorPage.check(`input[name="channel"][value="${channelId}"]`);
    await actorPage.click('#enter-world');
    await checkpoint(`channel-${channelId}-gateway-entry`);
    await actorPage.waitForFunction(() => document.querySelector('#entry-status').textContent.startsWith('입장했다.'), undefined, { timeout: 15000 });
    assert((await actorPage.locator('#entry-status').textContent()).includes(`채널 ${channelId}`), '선택 채널 route가 다르다.');
    await actorPage.screenshot({ path: `.runtime/P02-channel-${channelId}.png`, fullPage: true });
    players.push({ context, page: actorPage, characterId, channelId, username, password, pin });
  }
  const populations = await players[0].page.evaluate(async () => await (await fetch('/api/worlds/1/channels')).json());
  assert(populations.find(channel => channel.channelId === 1).active >= 1 && populations.find(channel => channel.channelId === 2).active >= 1, '선택 채널 admission이 각각 활성화되지 않았다.');
  const first = players[0];
  await checkpoint('active-account-logout');
  const logoutDeadline = Date.now() + 5000;
  const revokedLogout = await first.page.evaluate(async () => {
    const csrf = await (await fetch('/api/auth/csrf')).json();
    return (await fetch('/api/auth/logout', { method: 'POST', headers: { 'X-CSRF-Token': csrf.csrfToken } })).status;
  });
  assert(revokedLogout === 200, '활성 계정의 API logout이 실패했다.');
  await first.page.waitForFunction(() => document.querySelector('#leave-world').disabled && document.querySelector('#entry-status').textContent.includes('연결이 끊겼다'), undefined, { timeout: Math.max(1, logoutDeadline - Date.now()), polling: 100 });
  let reclaimed = false;
  while (Date.now() < logoutDeadline) {
    reclaimed = await players[1].page.evaluate(async expected => {
      const channels = await (await fetch('/api/worlds/1/channels')).json();
      return channels.find(channel => channel.channelId === 1).active === expected;
    }, populations.find(channel => channel.channelId === 1).active - 1);
    if (reclaimed) break;
    await players[1].page.waitForTimeout(100);
  }
  assert(reclaimed, '활성 logout 후 5초 안에 채널 counter를 회수하지 않았다.');
  for (const player of players.slice(1)) {
    await checkpoint(`channel-${player.channelId}-saved-leave`);
    await player.page.click('#leave-world');
    await player.page.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다'));
    await player.page.waitForFunction(() => document.querySelector('#channels input:checked') === null && document.querySelector('#enter-world').disabled);
    await player.page.click('#logout-account');
    await player.page.waitForFunction(() => document.querySelector('#world-controls').hidden);
    await player.context.close();
  }
  const loginExisting = async (actorPage, player) => {
    await actorPage.goto('http://127.0.0.1:25041/dev/');
    await actorPage.fill('#account-name', player.username);
    await actorPage.fill('#account-password', player.password);
    await actorPage.fill('#account-pin', player.pin);
    await actorPage.locator('#account-form button[type="submit"]').click();
    await actorPage.waitForFunction(() => !document.querySelector('#world-controls').hidden);
    assert(await actorPage.locator('#world-select').inputValue() === '', '재로그인 후 월드를 자동 선택했다.');
    await actorPage.selectOption('#world-select', '1');
    await actorPage.waitForFunction(() => document.querySelector('#character-select option[value=""]').parentElement.options.length > 1);
    await actorPage.selectOption('#character-select', player.characterId);
    assert(await actorPage.locator('input[name="channel"]:checked').count() === 0 && await actorPage.locator('#enter-world').isDisabled(), '재로그인 후 채널을 자동 선택했다.');
  };
  await loginExisting(first.page, first);
  await checkpoint('relogin-persisted-character');
  const sameCharacters = await first.page.evaluate(async () => await (await fetch('/api/characters')).json());
  assert(sameCharacters.some(character => character.characterId === first.characterId), '재로그인 후 영속 캐릭터를 복구하지 못했다.');
  const replacementContext = await browser.newContext();
  const replacementPage = await replacementContext.newPage();
  observe(replacementPage);
  await checkpoint('replacement-login-old-cookie-revocation');
  await loginExisting(replacementPage, first);
  const oldSessionStatus = await first.page.evaluate(async () => (await fetch('/api/worlds')).status);
  assert(oldSessionStatus === 401, '새 로그인 후 과거 세션 cookie가 여전히 유효하다.');
  await replacementPage.click('#logout-account');
  await replacementPage.waitForFunction(() => document.querySelector('#world-controls').hidden);
  await replacementContext.close();
  await first.context.close();
  await checkpoint('pass');
  return { manifestMatch: content.same, units: content.units, mapSelection: true, overlayToggle: true, hello: true, koreanAndBigint: true, serverTick: ping.tick, browserPlayers: 2, explicitChannels: [1, 2], httpOnlySession: true, savedLeaveAndLogout: true, activeLogoutClosedAndReleased: true, oldSessionRevoked: true, reloginCharacterPersistence: true, explicitReloginSelection: true, csrf403: true, wrongOrigin403: true, anonymous401: true };
  } catch (error) {
    const pages = [];
    for (const observed of observedPages) if (!observed.isClosed()) pages.push(await observed.evaluate(() => ({
      entryStatus: document.querySelector('#entry-status')?.textContent,
      gatewayStatus: document.querySelector('#gateway-status')?.textContent,
      previewLoaded: Boolean(window.sirupSagaInspector), helloAccepted: window.sirupSagaGateway?.accepted === true,
      loggedIn: document.querySelector('#world-controls')?.hidden === false,
      world: document.querySelector('#world-select')?.value,
      characterCount: document.querySelector('#character-select')?.options.length,
      channel: document.querySelector('input[name="channel"]:checked')?.value,
      enterDisabled: document.querySelector('#enter-world')?.disabled,
      leaveDisabled: document.querySelector('#leave-world')?.disabled,
      baselineInstalled: Boolean(window.sirupSagaWorld?.baseline), loading: window.sirupSagaWorld?.loading
    })).catch(() => ({ unavailable: true })));
    throw new Error('P04_BROWSER_DIAGNOSTIC:' + JSON.stringify({ stage, errorName: error.name, error: error.message.split('\n')[0], pages, networkFailures: networkFailures.slice(-20) }));
  }
}
