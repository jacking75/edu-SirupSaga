const __sirupScriptSupport = async page => {
  const assert=(value,text)=>{if(!value)throw new Error(text);};
  const credentials=await page.evaluate(()=>window.__sirupCashPetPlayers),players=[];
  for(const credential of credentials){let player;for(const context of page.context().browser().contexts())for(const candidate of context.pages())if(await candidate.evaluate(role=>window.__sirupCashPetRole===role,credential.role).catch(()=>false))player=candidate;assert(player,'준비한 포탈 브라우저가 없다.');players.push({player,credential});}
  const state=player=>player.evaluate(()=>JSON.parse(JSON.stringify({baseline:window.sirupSagaWorld.baseline,inventory:window.sirupSagaInventory.snapshot,ability:window.sirupSagaAbility.snapshot,movement:window.sirupSagaMovement.authoritativeState},(_,value)=>typeof value==='bigint'?value.toString():value)));
  const settle=player=>player.waitForFunction(()=>window.sirupSagaWorld?.baseline&&!window.sirupSagaWorld.loading&&window.sirupSagaInventory?.snapshot&&!window.sirupSagaInventory.loading&&!window.sirupSagaInventory.pending&&window.sirupSagaAbility?.snapshot&&!window.sirupSagaAbility.loading&&!window.sirupSagaTransfer?.pending&&window.sirupSagaMovement?.authoritativeState&&!window.sirupSagaMovement.waitingAbility&&window.sirupSagaAdmin?.full?.mapId===window.sirupSagaWorld.baseline.mapId&&window.sirupSagaAdmin.full.baselineId===window.sirupSagaWorld.baseline.baselineId,undefined,{timeout:20000});
  const enter=async(player,credential)=>{
    await player.bringToFront();if(await player.inputValue('#world-select')!=='1'){await player.selectOption('#world-select','1');}
    await player.waitForFunction(id=>[...document.querySelector('#character-select').options].some(option=>option.value===id),credential.characterId);await player.selectOption('#character-select',credential.characterId);
    await player.waitForFunction(()=>!document.querySelector('#refresh-channels').disabled);await player.click('#refresh-channels');await player.waitForFunction(()=>document.querySelector('input[name="channel"][value="1"]:not(:disabled)'));
    assert(await player.locator('input[name="channel"]:checked').count()===0,'포탈 입장의 채널을 자동 선택했다.');await player.check('input[name="channel"][value="1"]');await player.click('#enter-world');await settle(player);
  };
  const leave=async player=>{await settle(player);await player.click('#leave-world');await player.waitForFunction(()=>document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다'),undefined,{timeout:15000});};
  const move=async(player,x)=>{
    await player.bringToFront();await player.locator('.world-viewport').scrollIntoViewIfNeeded();await player.locator('.world-viewport').click({position:{x:20,y:20}});
    const before=await player.evaluate(()=>window.sirupSagaMovement.authoritativeState.x),key=before>x*256?'ArrowLeft':'ArrowRight';
    if(Math.abs(before-x*256)>3*256){await player.keyboard.down(key);try{await player.waitForFunction(({x,left})=>left?window.sirupSagaMovement.authoritativeState.x<=x*256:window.sirupSagaMovement.authoritativeState.x>=x*256,{x,left:key==='ArrowLeft'},{timeout:12000});}finally{await player.keyboard.up(key);}}
    await player.waitForFunction(()=>window.sirupSagaMovement.authoritativeState.vx===0,undefined,{timeout:10000});
  };
  const portal=async(player,id,map,expectedError)=>{
    const target=await player.evaluate(id=>window.sirupSagaInspector.preview.maps.find(map=>map.mapId===window.sirupSagaWorld.baseline.mapId)?.portals.find(portal=>portal.id===id),id);assert(target,'원본 이름의 포탈이 없다.');
    await move(player,target.x);await player.waitForFunction(id=>[...document.querySelector('#portal-select').options].some(option=>option.value===id)&&!document.querySelector('#use-portal').disabled,id,{timeout:10000});
    await player.selectOption('#portal-select',id);const resultCount=await player.evaluate(()=>window.__sirupScriptWire.results.length);await player.click('#use-portal');
    if(expectedError){await player.waitForFunction(({count,code})=>window.__sirupScriptWire.results.slice(count).some(result=>result.state==='Rejected'&&result.code===code),{count:resultCount,code:expectedError},{timeout:15000});await settle(player);return null;}
    await player.waitForFunction(map=>window.sirupSagaWorld?.baseline?.mapId===map&&!window.sirupSagaWorld.loading&&!window.sirupSagaTransfer.pending,map,{timeout:20000});await settle(player);
    return player.evaluate(count=>window.__sirupScriptWire.results.slice(count).find(result=>result.state==='Activated'),resultCount);
  };
  const identity=value=>JSON.stringify({revision:value.inventory.revision,mesos:value.inventory.stats.mesos,hp:value.inventory.stats.hp,mp:value.inventory.stats.mp,items:value.inventory.items.slice().sort((a,b)=>a.instanceId.localeCompare(b.instanceId)),skills:value.ability.skills});
  const fixtures=()=>players.map(({credential})=>({characterId:credential.characterId,role:credential.role}));
  const save=async()=>{const saved=[];for(const {player,credential}of players)saved.push({...credential,snapshot:await state(player)});await page.evaluate(value=>{window.__sirupScriptPortalRestart=value;},saved);};
  return{assert,players,state,settle,enter,leave,move,portal,identity,fixtures,save};
};
