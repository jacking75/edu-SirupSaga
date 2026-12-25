async page => {
  const prepared=await page.evaluate(()=>window.__sirupSackPlayers),assert=(condition,message)=>{if(!condition)throw new Error(message);};
  const contexts=[],origin=page.url().split("/").slice(0, 3).join("/");let stage='restart-entry';
  try {
    assert(prepared?.length===2,'두 계정 재시작 근거가 없다.');
    for(const saved of prepared) {
      const context=await page.context().browser().newContext({viewport:{width:1440,height:1200}});contexts.push(context);
      const player=await context.newPage();await player.goto(origin+'/dev/');await player.bringToFront();
      await player.fill('#account-name',saved.username);await player.fill('#account-password',saved.password);await player.locator('#account-form button[type="submit"]').click();
      await player.waitForFunction(()=>!document.querySelector('#world-controls').hidden);
      if(await player.locator('#world-select').inputValue()!=='1')await player.selectOption('#world-select','1');
      await player.waitForFunction(id=>[...document.querySelector('#character-select').options].some(option=>option.value===id),saved.characterId);
      await player.selectOption('#character-select',saved.characterId);await player.click('#refresh-channels');
      await player.waitForFunction(channel=>Boolean(document.querySelector(`input[name="channel"][value="${channel}"]:not(:disabled)`)),saved.channel);
      assert(await player.locator('input[name="channel"]:checked').count()===0,'재시작 뒤 채널이 자동 선택됐다.');
      await player.check(`input[name="channel"][value="${saved.channel}"]`);await player.click('#enter-world');
      await player.waitForFunction(()=>window.sirupSagaWorld?.baseline&&!window.sirupSagaWorld.loading&&window.sirupSagaInventory?.snapshot&&!window.sirupSagaInventory.loading&&window.sirupSagaAbility?.snapshot&&!window.sirupSagaAbility.loading);
      stage='restart-assets-'+saved.role;
      const actual=await player.evaluate(()=>({map:window.sirupSagaWorld.baseline.mapId,channel:window.sirupSagaWorld.baseline.channelId,
        exp:String(window.sirupSagaInventory.snapshot.stats.exp),mesos:String(window.sirupSagaInventory.snapshot.stats.mesos),bag:window.sirupSagaInventory.snapshot.items.find(item=>item.itemId===2100000)?.quantity,
        killedVisible:window.sirupSagaWorld.actors.some(actor=>actor.kind===3&&actor.contentId==='mob:100100'&&actor.hp>0)}));
      assert(actual.map===180000000&&actual.channel===saved.channel&&actual.exp===saved.exp&&actual.mesos===saved.mesos&&actual.bag===3&&!actual.killedVisible,'서비스 재시작 뒤 자산/채널/처치 seed 상태가 달라졌다.');
      await player.screenshot({path:`C:/github_dev/SirupSaga/.runtime/P16-sack-${saved.role}-restart.png`,fullPage:true});
      stage='restart-saved-leave-'+saved.role;
      await player.click('#leave-world');await player.waitForFunction(()=>document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다'));
      await player.waitForFunction(()=>!document.querySelector('#logout-account').disabled);await player.click('#logout-account');await player.waitForFunction(()=>document.querySelector('#world-controls').hidden);
    }
    return {players:prepared.map(({characterId,channel,operationId,exp,mesos,bag})=>({characterId,channel,operationId,exp,mesos,bag})),fiveServicesRestarted:true,freshTwoBrowserContexts:true,explicitChannelsAndAssetsPreserved:true,killedSeedNoRespawn:true,savedLeaveAndLogout:true};
  } catch(error) {throw new Error('P16_SACK_DIAGNOSTIC:'+JSON.stringify({stage,error:error.message.split('\n')[0]}));}
  finally {for(const context of contexts)await context.close();}
}
