async page => {
  await page.goto('http://127.0.0.1:25041/dev/');
  const prepared = [], contexts = []; let stage='prepare-inspector';
  try {
    for (const role of ['primary', 'secondary']) {
      const context = await page.context().browser().newContext({ viewport: { width: 1440, height: 1200 } });
      contexts.push(context); const player = await context.newPage();
      await player.goto('http://127.0.0.1:25041/dev/'); await player.bringToFront();
      await player.waitForFunction(() => Boolean(window.sirupSagaInspector));
      const suffix = Date.now().toString(36) + (role === 'primary' ? 'a' : 'b');
      const credentials = { username: 'cp_' + suffix, password: await player.evaluate(() => crypto.randomUUID()), role };
      stage='prepare-register';
      await player.fill('#account-name', credentials.username); await player.fill('#account-password', credentials.password);
      await player.check('#account-eula'); await player.click('#register-account');
      await player.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('계정을 등록했다'));
      stage='prepare-login';await player.locator('#account-form button[type="submit"]').click();
      await player.waitForFunction(() => !document.querySelector('#world-controls').hidden);
      await player.selectOption('#world-select', '1');
      await player.waitForFunction(() => !document.querySelector('#create-character').disabled);
      stage='prepare-character';await player.fill('#character-name', '펫' + suffix); await player.locator('#character-form button[type="submit"]').click();
      await player.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('캐릭터를 생성했다'));
      credentials.characterId = await player.locator('#character-select option').nth(1).getAttribute('value');
      await player.selectOption('#character-select', credentials.characterId);
      await player.evaluate(role => { window.__sirupCashPetRole = role; }, role); prepared.push(credentials);
    }
    await page.evaluate(value => { window.__sirupCashPetPlayers = value; }, prepared);
    return { fixtureCharacters: prepared.map(({ characterId, role }) => ({ characterId, role })), registeredNotEntered: true, credentialsInEphemeralMemory: true };
  } catch (error) { const statuses=[];for(const context of contexts)for(const p of context.pages())statuses.push(await p.locator('#entry-status').textContent().catch(()=>''));for (const context of contexts) await context.close(); throw new Error('P13_BROWSER_DIAGNOSTIC:'+JSON.stringify({stage,error:error.message.split('\n')[0],statuses})); }
}
