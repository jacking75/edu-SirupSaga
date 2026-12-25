async page => {
  const prepared=await page.evaluate(()=>window.__sirupCommunityPlayers),contexts=[],assert=(condition,message)=>{if(!condition)throw new Error(message);};
  const origin=page.url().split("/").slice(0, 3).join("/");
  try {
    assert(prepared?.length===4&&prepared.every(value=>value.durable),'P14 재시작 전 네 저장 상태가 없다.');
    for(const context of page.context().browser().contexts())if(context!==page.context())await context.close();
    for(const credentials of prepared) {
      const context=await page.context().browser().newContext({viewport:{width:1440,height:1200}});contexts.push(context);
      const player=await context.newPage();await player.goto(origin+'/dev/');await player.bringToFront();
      await player.fill('#account-name',credentials.username);await player.fill('#account-password',credentials.password);await player.locator('#account-form button[type="submit"]').click();
      await player.waitForFunction(()=>!document.querySelector('#world-controls').hidden);
      if(await player.locator('#world-select').inputValue()!=='1')await player.selectOption('#world-select','1');
      await player.waitForFunction(id=>[...document.querySelector('#character-select').options].some(option=>option.value===id),credentials.characterId);
      await player.selectOption('#character-select',credentials.characterId);await player.click('#refresh-channels');
      await player.waitForFunction(channel=>Boolean(document.querySelector(`input[name="channel"][value="${channel}"]:not(:disabled)`)),credentials.channel);
      assert(await player.locator('input[name="channel"]:checked').count()===0,'재시작 뒤 P14 채널을 자동 선택했다.');
      await player.check(`input[name="channel"][value="${credentials.channel}"]`);await player.click('#enter-world');
      await player.waitForFunction(()=>window.sirupSagaWorld?.baseline&&!window.sirupSagaWorld.loading&&window.sirupSagaInventory?.snapshot&&!window.sirupSagaInventory.loading&&window.sirupSagaAbility?.snapshot&&!window.sirupSagaAbility.loading&&window.sirupSagaRoom?.full&&!window.sirupSagaRoom.pending&&window.sirupSagaCommunity?.full&&!window.sirupSagaCommunity.pending&&window.sirupSagaAdmin?.full&&!window.sirupSagaAdmin.pending,undefined,{timeout:20000});
      const state=await player.evaluate(()=>JSON.stringify({
        map:window.sirupSagaWorld.baseline.mapId,channel:window.sirupSagaWorld.baseline.channelId,
        items:[...window.sirupSagaInventory.snapshot.items].sort((a,b)=>a.instanceId.localeCompare(b.instanceId)),stats:window.sirupSagaInventory.snapshot.stats,
        record:{wins:window.sirupSagaRoom.full.wins,losses:window.sirupSagaRoom.full.losses,draws:window.sirupSagaRoom.full.draws,rating:window.sirupSagaRoom.full.rating},
        fame:window.sirupSagaCommunity.full.fame.find(value=>value.characterId===window.sirupSagaInventory.snapshot.characterId)?.fame??0,
        settings:{version:window.sirupSagaAdmin.full.settingsVersion,exp:window.sirupSagaAdmin.full.expPermille,drop:window.sirupSagaAdmin.full.dropPermille,mesos:window.sirupSagaAdmin.full.mesosPermille},
        authorized:window.sirupSagaAdmin.full.authorized,notices:window.sirupSagaAdmin.full.notices.map(value=>value.text)
      },(_,value)=>typeof value==='bigint'?String(value):value));
      assert(state===credentials.durable,'P14 재시작 뒤 자산·전적·명성·운영 설정이 저장 상태와 다르다: '+credentials.role);
      assert(await player.evaluate(()=>!window.sirupSagaRoom.currentRoom&&!window.sirupSagaCommunity.currentWindow),'종료한 방 또는 대화창이 재시작 뒤 되살아났다.');
      if(credentials.role==='gm')await player.screenshot({path:'C:/github_dev/SirupSaga/.runtime/P14-restart.png',fullPage:true});
      await player.click('#leave-world');await player.waitForFunction(()=>document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다'));await player.click('#logout-account');
    }
    return {actualAllServicesRestart:true,fourFreshContexts:true,explicitChannels:[1,1,1,2],sameAccountsAndSavedAssets:true,roomRecordsAndFamePreserved:true,worldSettingsAndNoticePreserved:true,ordinaryAuthorityNotElevated:true,closedRoomsAndConversationsStayClosed:true,allSavedLeave:true};
  } catch(error) { throw new Error('P14_BROWSER_DIAGNOSTIC:'+JSON.stringify({stage:'p14-native-all-service-restart',error:error.message.split('\n')[0]})); }
  finally {for(const context of contexts)await context.close();}
}
