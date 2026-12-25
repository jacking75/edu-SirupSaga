async page => {
  await page.goto('http://127.0.0.1:25041/dev/');
  const prepared = [], fixtureCharacters = [], contexts = [];
  try {
    for (const role of ['primary', 'secondary']) {
      const context = await page.context().browser().newContext({ viewport: { width: 1440, height: 1200 } }); contexts.push(context);
      const player = await context.newPage(); await player.goto('http://127.0.0.1:25041/dev/'); await player.bringToFront();
      await player.waitForFunction(() => Boolean(window.sirupSagaInspector));
      const suffix = Date.now().toString(36) + (role === 'primary' ? 'a' : 'b');
      const credentials = { username: 'npc_' + suffix, password: await player.evaluate(() => crypto.randomUUID()), role };
      await player.fill('#account-name', credentials.username); await player.fill('#account-password', credentials.password);
      await player.check('#account-eula'); await player.click('#register-account');
      await player.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('계정을 등록했다'));
      await player.locator('#account-form button[type="submit"]').click(); await player.waitForFunction(() => !document.querySelector('#world-controls').hidden);
      await player.selectOption('#world-select', '1'); await player.waitForFunction(() => !document.querySelector('#create-character').disabled);
      const create = async name => {
        await player.fill('#character-name', name); await player.locator('#character-form button[type="submit"]').click();
        await player.waitForFunction(name => [...document.querySelector('#character-select').options].some(option => option.textContent.includes(name)), name);
        return player.evaluate(async name => (await (await fetch('/api/characters')).json()).find(character => character.name === name).characterId, name);
      };
      credentials.characterId = await create('대화' + suffix); fixtureCharacters.push({ role, characterId: credentials.characterId });
      if (role === 'primary') { credentials.lowHpCharacterId = await create('로저' + suffix); fixtureCharacters.push({ role: 'low-hp', characterId: credentials.lowHpCharacterId }); }
      await player.selectOption('#character-select', credentials.characterId); await player.evaluate(role => { window.__sirupNpcRole = role; }, role);
      prepared.push(credentials);
    }
    await page.evaluate(value => { window.__sirupNpcPlayers = value; }, prepared);
    return { fixtureCharacters, registeredNotEntered: true, credentialsInEphemeralMemory: true, sameAccountCharacters: 2 };
  } catch (error) { for (const context of contexts) await context.close(); throw new Error('P07 prepare를 완료하지 못했다: ' + error.message.split('\n')[0]); }
}
