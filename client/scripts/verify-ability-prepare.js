async page => {
  await page.goto('http://127.0.0.1:25041/dev/');
  const prepared = [], fixtureCharacters = [], contexts = [];
  try {
    for (const role of ['primary', 'secondary']) {
      const context = await page.context().browser().newContext({ viewport: { width: 1440, height: 1200 } }); contexts.push(context);
      const player = await context.newPage(); await player.goto('http://127.0.0.1:25041/dev/'); await player.bringToFront();
      await player.waitForFunction(() => Boolean(window.sirupSagaInspector));
      const suffix = Date.now().toString(36) + (role === 'primary' ? 'a' : 'b');
      const credentials = { username: 'ability_' + suffix, password: await player.evaluate(() => crypto.randomUUID()), role, characters: [] };
      await player.fill('#account-name', credentials.username); await player.fill('#account-password', credentials.password); await player.check('#account-eula'); await player.click('#register-account');
      await player.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('계정을 등록했다'));
      await player.locator('#account-form button[type="submit"]').click(); await player.waitForFunction(() => !document.querySelector('#world-controls').hidden);
      await player.selectOption('#world-select', '1'); await player.waitForFunction(() => !document.querySelector('#create-character').disabled);
      for (const job of role === 'primary' ? [110, 130, 211, 231, 310, 410, 0] : [231]) {
        const name = '능력' + job + suffix;
        await player.fill('#character-name', name); await player.locator('#character-form button[type="submit"]').click();
        await player.waitForFunction(name => [...document.querySelector('#character-select').options].some(option => option.textContent.includes(name)), name);
        const characterId = await player.evaluate(async name => (await (await fetch('/api/characters')).json()).find(character => character.name === name).characterId, name);
        credentials.characters.push({ job, characterId }); fixtureCharacters.push({ role: job === 0 ? 'beginner' : role + '-' + job, job, characterId });
      }
      await player.evaluate(role => { window.__sirupAbilityRole = role; }, role); prepared.push(credentials);
    }
    await page.evaluate(value => { window.__sirupAbilityPlayers = value; }, prepared);
    return { fixtureCharacters, registeredNotEntered: true, credentialsInEphemeralMemory: true };
  } catch (error) { for (const context of contexts) await context.close(); throw new Error('P08 prepare를 완료하지 못했다: ' + error.message.split('\n')[0]); }
}
