async page => {
  await page.goto('http://127.0.0.1:25041/dev/');
  const prepared=[],contexts=[];let stage='extended-prepare';
  try{
    for(const role of ['primary','secondary']){
      const context=await page.context().browser().newContext({viewport:{width:1440,height:1200}});contexts.push(context);
      const player=await context.newPage();await player.goto('http://127.0.0.1:25041/dev/');await player.waitForFunction(()=>Boolean(window.sirupSagaInspector));
      const suffix=Date.now().toString(36)+(role==='primary'?'a':'b');
      const credential={username:'ae_'+suffix,password:await player.evaluate(()=>crypto.randomUUID()),role,characters:[]};
      await player.fill('#account-name',credential.username);await player.fill('#account-password',credential.password);await player.check('#account-eula');await player.click('#register-account');
      await player.waitForFunction(()=>document.querySelector('#entry-status').textContent.includes('계정을 등록했다'));await player.locator('#account-form button[type="submit"]').click();
      await player.waitForFunction(()=>!document.querySelector('#world-controls').hidden);await player.selectOption('#world-select','1');
      for(const job of role==='primary'?[231,100,111,121,200,410,420]:[231]){
        stage='extended-create-'+job;await player.waitForFunction(()=>!document.querySelector('#create-character').disabled);
        const name='회'+suffix+job;await player.fill('#character-name',name);await player.locator('#character-form button[type="submit"]').click();
        await player.waitForFunction(()=>document.querySelector('#entry-status').textContent.includes('캐릭터를 생성했다'));
        const characterId=await player.locator('#character-select option').filter({hasText:name}).getAttribute('value');credential.characters.push({characterId,name,role:role+'-'+job,job});
      }
      await player.evaluate(role=>{window.__sirupAbilityExtendedRole=role;},role);prepared.push(credential);
    }
    await page.evaluate(value=>{window.__sirupAbilityExtendedPlayers=value;},prepared);
    return{fixtureCharacters:prepared.flatMap(c=>c.characters.map(({characterId,role,job})=>({characterId,role,job}))),registeredNotEntered:true,credentialsInEphemeralMemory:true};
  }catch(error){for(const context of contexts)await context.close();throw new Error('P08_BROWSER_DIAGNOSTIC:'+JSON.stringify({stage,error:error.message.split('\n')[0]}));}
}
