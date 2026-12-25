async page => {
  await page.goto('http://127.0.0.1:25041/dev/');
  const prepared = [], fixtureCharacters = [], contexts = [];
  try {
    for (const [index, role] of ['leader', 'member-a', 'member-b', 'member-c', 'member-d', 'member-e'].entries()) {
      const context = await page.context().browser().newContext({ viewport: { width: 1440, height: 1200 } }); contexts.push(context);
      const player = await context.newPage(); await player.goto('http://127.0.0.1:25041/dev/'); await player.bringToFront();
      await player.waitForFunction(() => Boolean(window.sirupSagaInspector));
      const suffix = Date.now().toString(36) + index;
      const credentials = { username: 'ludi_' + suffix, password: await player.evaluate(() => crypto.randomUUID()), name: '루디' + suffix.slice(-7), role };
      await player.fill('#account-name', credentials.username); await player.fill('#account-password', credentials.password); await player.check('#account-eula'); await player.click('#register-account');
      await player.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('계정을 등록했다'));
      await player.locator('#account-form button[type="submit"]').click();
      await player.waitForFunction(() => !document.querySelector('#world-controls').hidden);
      if (await player.locator('#world-select').inputValue() !== '1') await player.selectOption('#world-select', '1');
      await player.waitForFunction(() => !document.querySelector('#create-character').disabled); await player.fill('#character-name', credentials.name); await player.locator('#character-form button[type="submit"]').click();
      await player.waitForFunction(name => [...document.querySelector('#character-select').options].some(option => option.textContent.includes(name)), credentials.name);
      credentials.characterId = await player.evaluate(async name => (await (await fetch('/api/characters')).json()).find(character => character.name === name).characterId, credentials.name);
      await player.evaluate(role => { window.__sirupEventRole = role; }, role); prepared.push(credentials); fixtureCharacters.push({ role, characterId: credentials.characterId });
    }
    await page.evaluate(value => { window.__sirupEventPlayers = value; window.__sirupEventMode = 'ludibrium-full'; }, prepared);
    return { fixtureCharacters, actualSixAccountGuiRegistration: true, registeredNotEntered: true, credentialsInEphemeralMemory: true };
  } catch (error) {
    for (const context of contexts) await context.close();
    throw new Error('P12 루디 여섯 계정 준비를 완료하지 못했다: ' + error.message.split('\n')[0]);
  }
}
