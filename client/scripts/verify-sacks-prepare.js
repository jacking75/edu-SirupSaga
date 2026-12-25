async page => {
  const origin=page.url().split("/").slice(0, 3).join("/"),prepared=[],contexts=[];
  try {
    for(const [index,role] of ['primary','secondary'].entries()) {
      const context=await page.context().browser().newContext({viewport:{width:1440,height:1200}});contexts.push(context);
      const player=await context.newPage();await player.goto(origin+'/dev/');await player.bringToFront();
      await player.waitForFunction(()=>Boolean(window.sirupSagaInspector));
      const suffix=Date.now().toString(36)+index;
      const credentials={username:'sacks_'+suffix,password:await player.evaluate(()=>crypto.randomUUID()),name:'가방'+suffix,role,channel:index+1};
      await player.fill('#account-name',credentials.username);await player.fill('#account-password',credentials.password);
      await player.check('#account-eula');await player.click('#register-account');
      await player.waitForFunction(()=>document.querySelector('#entry-status').textContent.includes('계정을 등록했다'));
      await player.locator('#account-form button[type="submit"]').click();await player.waitForFunction(()=>!document.querySelector('#world-controls').hidden);
      if(await player.locator('#world-select').inputValue()!=='1')await player.selectOption('#world-select','1');
      await player.waitForFunction(()=>!document.querySelector('#create-character').disabled);
      await player.fill('#character-name',credentials.name);await player.locator('#character-form button[type="submit"]').click();
      await player.waitForFunction(name=>[...document.querySelector('#character-select').options].some(option=>option.textContent.includes(name)),credentials.name);
      credentials.characterId=await player.evaluate(async name=>(await(await fetch('/api/characters')).json()).find(character=>character.name===name).characterId,credentials.name);
      await player.evaluate(role=>{window.__sirupSackRole=role;},role);prepared.push(credentials);
    }
    await page.evaluate(value=>{window.__sirupSackPlayers=value;},prepared);
    return {fixtureCharacters:prepared.map(({characterId,channel})=>({characterId,channel})),nativeTwoAccountRegistration:true,registeredNotEntered:true,credentialsInEphemeralMemory:true};
  } catch(error) {for(const context of contexts)await context.close();throw new Error('P16_SACK_DIAGNOSTIC:'+JSON.stringify({stage:'prepare',error:error.message.split('\n')[0]}));}
}
