async page => {
  const installWire=()=>{
    const codec=window.__sirupSackWireCodec;if(!codec)throw new Error('S5 정식 codec이 없다.');
    const Native=window.WebSocket,state=window.__sirupSackWire={uses:[],queries:[],originalId:undefined,hold:false,lostResults:0,lostAssets:0,fullIds:[],abilityIds:[]};
    const packetId=data=>data instanceof ArrayBuffer?new DataView(data).getUint16(4,true):ArrayBuffer.isView(data)?new DataView(data.buffer,data.byteOffset,data.byteLength).getUint16(4,true):0;
    const decode=(data,name)=>codec[name].deserialize(codec.decodePacket(data instanceof ArrayBuffer?data:data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength)).body);
    const deliver=event=>{
      const name={28:'InventoryResult',29:'InventoryFull',30:'InventoryDelta',45:'AbilityFull'}[packetId(event.data)];if(!name)return true;
      const value=decode(event.data,name);
      if(state.originalId===value.operationId&&state.hold){if(name==='InventoryResult'&&value.accepted)state.lostResults++;else if(name!=='InventoryResult')state.lostAssets++;return false;}
      if(name==='InventoryFull')state.fullIds.push(value.operationId);
      if(name==='AbilityFull')state.abilityIds.push(value.operationId);
      return true;
    };
    window.WebSocket=class extends Native {
      set onmessage(handler){this.applicationMessageHandler=handler;super.onmessage=handler?event=>{if(deliver(event))handler.call(this,event);}:null;}
      get onmessage(){return this.applicationMessageHandler;}
      send(data){const id=packetId(data);if(id===27){const value=decode(data,'InventoryUse');if(value.intent.action===3){state.uses.push(value.intent.operationId);state.originalId=value.intent.operationId;state.hold=true;}}
        else if(id===31)state.queries.push(decode(data,'InventoryQuery').intent.operationId);super.send(data);}
    };
  };
  const prepared=await page.evaluate(()=>window.__sirupSackPlayers),players=[],assert=(condition,message)=>{if(!condition)throw new Error(message);};
  const origin=page.url().split("/").slice(0, 3).join("/");let stage='entry';
  const settled=player=>player.waitForFunction(()=>window.sirupSagaWorld?.baseline&&!window.sirupSagaWorld.loading&&window.sirupSagaInventory?.snapshot&&!window.sirupSagaInventory.loading&&!window.sirupSagaInventory.pending&&window.sirupSagaAbility?.snapshot&&!window.sirupSagaAbility.loading,undefined,{timeout:20000});
  const moveTo=async(player,x)=>{
    await player.bringToFront();await player.locator('.world-viewport').focus();
    const current=await player.evaluate(()=>window.sirupSagaMovement.authoritativeState.x/256);if(Math.abs(current-x)>3){const key=current>x?'ArrowLeft':'ArrowRight';await player.keyboard.down(key);
      try{await player.waitForFunction(({x,left})=>left?window.sirupSagaMovement.authoritativeState.x/256<=x:window.sirupSagaMovement.authoritativeState.x/256>=x,{x,left:key==='ArrowLeft'},{timeout:8000});}
      finally{await player.keyboard.up(key);}}
    await player.locator('#inventory-tooltip').click();await player.waitForFunction(()=>window.sirupSagaMovement.authoritativeState.vx===0);
  };
  try {
    assert(prepared?.length===2,'S5 실제 두 계정 준비가 없다.');
    for(const credentials of prepared) {
      let player;for(const context of page.context().browser().contexts())for(const candidate of context.pages())if(await candidate.evaluate(role=>window.__sirupSackRole===role,credentials.role).catch(()=>false))player=candidate;
      assert(player,'S5 준비한 브라우저가 없다.');players.push(player);await player.bringToFront();await player.reload();
      assert(typeof __sirupSackCodecSource==='string','S5 codec 주입 script가 필요하다.');await player.evaluate(source=>(0,eval)(source),__sirupSackCodecSource);await player.evaluate(installWire);
      await player.fill('#account-name',credentials.username);await player.fill('#account-password',credentials.password);await player.locator('#account-form button[type="submit"]').click();
      await player.waitForFunction(()=>!document.querySelector('#world-controls').hidden);
      if(await player.locator('#world-select').inputValue()!=='1')await player.selectOption('#world-select','1');
      await player.waitForFunction(id=>[...document.querySelector('#character-select').options].some(option=>option.value===id),credentials.characterId);await player.selectOption('#character-select',credentials.characterId);
      await player.click('#refresh-channels');await player.waitForFunction(channel=>Boolean(document.querySelector(`input[name="channel"][value="${channel}"]:not(:disabled)`)),credentials.channel);
      assert(await player.locator('input[name="channel"]:checked').count()===0,'S5 채널이 자동 선택됐다.');
      await player.check(`input[name="channel"][value="${credentials.channel}"]`);await player.click('#enter-world');await settled(player);
      assert(await player.evaluate(channel=>window.sirupSagaWorld.baseline.mapId===180000000&&window.sirupSagaWorld.baseline.channelId===channel,credentials.channel),'S5 입장 map/channel이 다르다.');
      stage='native-sack-'+credentials.role;
      const bag=await player.evaluate(()=>window.sirupSagaInventory.snapshot.items.find(value=>value.itemId===2100000));assert(bag?.quantity===4,'소유 fixture 가방4가 없다.');
      await player.click('[data-inventory-category="2"]');await player.click(`.inventory-slot[data-instance="${bag.instanceId}"]`);await player.click('#inventory-use');
      await player.waitForFunction(()=>window.__sirupSackWire.lostResults>0&&window.sirupSagaInventory.pending&&window.sirupSagaWorld.actors.some(actor=>actor.kind===3&&actor.contentId==='mob:100100'&&actor.hp>0),undefined,{timeout:15000});
      credentials.operationId=await player.evaluate(()=>window.__sirupSackWire.originalId);
      await player.screenshot({path:`C:/github_dev/SirupSaga/.runtime/P16-sack-${credentials.role}-spawn.png`,fullPage:true});
      await player.evaluate(()=>{window.__sirupSackWire.hold=false;});await player.click('#inventory-query');await settled(player);
      const wire=await player.evaluate(()=>window.__sirupSackWire);
      assert(wire.uses.length===1&&wire.queries.includes(credentials.operationId)&&wire.fullIds.includes(credentials.operationId)&&wire.abilityIds.includes(credentials.operationId),'원래 ID readonly Inventory/Ability barrier가 없다.');
      assert(await player.evaluate(()=>window.sirupSagaInventory.snapshot.items.find(item=>item.itemId===2100000).quantity===3),'원래 ID 조회로 가방이 다시 소비됐다.');
      stage='native-kill-'+credentials.role;
      let killed=false;for(let attempt=0;attempt<12&&!killed;attempt++) {
        const mob=await player.evaluate(()=>window.sirupSagaWorld.actors.find(actor=>actor.kind===3&&actor.contentId==='mob:100100'&&actor.hp>0));assert(mob,'처치 전에 소환 몹이 사라졌다.');
        await moveTo(player,Math.max(-430,Math.min(800,mob.x-35)));await player.selectOption('#combat-target',`${mob.slot}:${mob.generation}`);await player.selectOption('#attack-direction','1');
        const previous=await player.evaluate(()=>window.sirupSagaCombat.lastAttack?.attackId);await player.waitForFunction(()=>!document.querySelector('#attack-melee').disabled);await player.click('#attack-melee');
        await player.waitForFunction(previous=>window.sirupSagaCombat.lastAttack?.attackId&&window.sirupSagaCombat.lastAttack.attackId!==previous,previous,{timeout:8000});
        killed=await player.evaluate(()=>window.sirupSagaCombat.lastAttack.killed);
      }
      assert(killed,'실제 소환 달팽이 처치가 수렴하지 않았다.');await player.waitForFunction(()=>window.sirupSagaInventory.snapshot.stats.exp===3n&&window.sirupSagaCombat.drops.some(drop=>drop.isMesos));
      const drop=await player.evaluate(()=>window.sirupSagaCombat.drops.find(drop=>drop.isMesos));await moveTo(player,drop.x);
      await player.selectOption('#drop-select',drop.dropId);await player.waitForFunction(()=>!document.querySelector('#pickup-drop').disabled);await player.click('#pickup-drop');
      await player.waitForFunction(id=>window.sirupSagaCombat.lastPickup?.dropId===id&&window.sirupSagaCombat.lastPickup.accepted&&window.sirupSagaInventory.snapshot.stats.mesos>0n,drop.dropId);
      await settled(player);
      const durable=await player.evaluate(()=>({exp:String(window.sirupSagaInventory.snapshot.stats.exp),mesos:String(window.sirupSagaInventory.snapshot.stats.mesos),bag:window.sirupSagaInventory.snapshot.items.find(item=>item.itemId===2100000).quantity,alive:window.sirupSagaWorld.actors.filter(actor=>actor.kind===3&&actor.hp>0).map(actor=>actor.contentId).sort()}));
      Object.assign(credentials,durable);assert(durable.bag===3,'처치/줍기 뒤 가방 수량이 바뀌었다.');
      await player.screenshot({path:`C:/github_dev/SirupSaga/.runtime/P16-sack-${credentials.role}-killed.png`,fullPage:true});
      await player.click('#leave-world');await player.waitForFunction(()=>document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다'));await player.click('#logout-account');
    }
    await page.evaluate(value=>{window.__sirupSackPlayers=value;},prepared);
    return {players:prepared.map(({characterId,channel,operationId,exp,mesos,bag})=>({characterId,channel,operationId,exp,mesos,bag})),nativeTwoBrowserSackUses:true,originalResponseLossAndReadonlyBarriers:true,oneConsumeEach:true,nativeMobDisplayKillsAndPickup:true,bothSavedLeaves:true};
  } catch(error) {
    const states=await Promise.all(players.map(player=>player.evaluate(()=>({map:window.sirupSagaWorld?.baseline?.mapId,channel:window.sirupSagaWorld?.baseline?.channelId,pending:Boolean(window.sirupSagaInventory?.pending),entry:document.querySelector('#entry-status')?.textContent,inventory:document.querySelector('#inventory-status')?.textContent,combat:document.querySelector('#combat-status')?.textContent,lostResults:window.__sirupSackWire?.lostResults,uses:window.__sirupSackWire?.uses.length,queries:window.__sirupSackWire?.queries.length})).catch(()=>null)));
    throw new Error('P16_SACK_DIAGNOSTIC:'+JSON.stringify({stage,error:error.message.split('\n')[0],states}));
  }
}
