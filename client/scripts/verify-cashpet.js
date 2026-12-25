async page => {
  const assert=(v,m)=>{if(!v)throw new Error(m);};
  const credentials=await page.evaluate(()=>window.__sirupCashPetPlayers);
  const players=[],errors=[];let stage='cashpet-entry';
  const full=p=>p.evaluate(()=>window.sirupSagaCashPet.full);
  const settled=p=>p.waitForFunction(()=>window.sirupSagaCashPet?.full&&!window.sirupSagaCashPet.pending&&window.sirupSagaInventory?.snapshot&&!window.sirupSagaInventory.pending&&window.sirupSagaCashPet.full.inventoryRevision===window.sirupSagaInventory.snapshot.revision,undefined,{timeout:15000});
  const action=async(p,id)=>{await p.bringToFront();await p.click(`[data-cash-action="${id}"]`);await settled(p);};
  try{
    for(const credential of credentials){
      let player;for(const context of page.context().browser().contexts())for(const candidate of context.pages())if(await candidate.evaluate(role=>window.__sirupCashPetRole===role,credential.role).catch(()=>false))player=candidate;
      assert(player,'펫 준비 page가 없다.');
      player.on('pageerror',error=>errors.push(error.message.split('\n')[0]));
      const observation={uses:[],results:[],lost:0,loseNext:false,routes:0,messageTypes:[]};
      await player.routeWebSocket('**',route=>{
        observation.routes++;
        const server=route.connectToServer();let outgoing=Promise.resolve(),incoming=Promise.resolve();
        const decode=message=>player.evaluate(async bytes=>{const {decodePacket}=await import('/src/generated/protocol/PacketContract.ts');const packet=decodePacket(new Uint8Array(bytes).buffer);const name=packet.packetId===69?'CashPetUse':'CashPetResult';const Type=(await import(`/src/generated/protocol/${name}.ts`))[name];return Type.deserialize(packet.body);},Array.from(message));
        route.onMessage(message=>{outgoing=outgoing.then(async()=>{if(observation.messageTypes.length<5)observation.messageTypes.push({type:typeof message,length:message.length,id:typeof message==='string'?0:new DataView(message.buffer,message.byteOffset,message.byteLength).getUint16(4,true)});if(typeof message!=='string'&&new DataView(message.buffer,message.byteOffset,message.byteLength).getUint16(4,true)===69){const use=await decode(message);observation.uses.push({operationId:use.operationId,query:use.query,action:use.action});}server.send(message);}).catch(e=>errors.push(e.message.split('\n')[0]));});
        server.onMessage(message=>{incoming=incoming.then(async()=>{if(typeof message!=='string'&&new DataView(message.buffer,message.byteOffset,message.byteLength).getUint16(4,true)===71){const result=await decode(message);observation.results.push({operationId:result.operationId,accepted:result.accepted,code:result.code,status:result.status});if(observation.loseNext&&result.status==='Committed'){observation.loseNext=false;observation.lost++;return;}}route.send(message);}).catch(e=>errors.push(e.message.split('\n')[0]));});
      });
      await player.reload();await player.bringToFront();await player.waitForFunction(()=>Boolean(window.sirupSagaInspector));await player.fill('#account-name',credential.username);await player.fill('#account-password',credential.password);await player.locator('#account-form button[type="submit"]').click();await player.waitForFunction(()=>!document.querySelector('#world-controls').hidden);await player.selectOption('#world-select','1');await player.waitForFunction(()=>document.querySelector('#character-select').options.length>1);await player.selectOption('#character-select',credential.characterId);
      await player.check('input[name="channel"][value="1"]');await player.click('#enter-world');await settled(player);
      players.push({player,credential,observation});
    }
    const a=players.find(p=>p.credential.role==='primary'),b=players.find(p=>p.credential.role==='secondary');
    assert((await full(a.player)).nx===10000n&&(await full(b.player)).nx===0n,'잔액 격리');
    await a.player.bringToFront();await a.player.locator('.cashpet-panel details').evaluate(e=>{e.open=true;});
    stage='cashpet-lost-purchase-original-query';a.observation.loseNext=true;
    await a.player.click('[data-cash-action="buy-90000200"]');await a.player.waitForFunction(()=>window.sirupSagaCashPet.full?.nx===8900n);
    if(await a.player.locator('[data-cash-query]').isVisible())await a.player.locator('[data-cash-query]').click({timeout:1000}).catch(()=>{});await settled(a.player);
    assert(a.observation.lost===1&&a.observation.uses.some(u=>u.query&&u.operationId===a.observation.uses[0].operationId),'유실 구매 원래ID 조회');
    let state=await full(a.player);assert(state.locker.length===3&&state.nx===8900n,'구매 재전송 비용/지급0');
    const pet=state.locker.find(i=>i.itemId===5000000),nameTag=state.locker.find(i=>i.itemId===5170000);
    stage='cashpet-withdraw-equip';await action(a.player,'withdraw-'+pet.instanceId);await action(a.player,'withdraw-'+nameTag.instanceId);await action(a.player,'equip-pet');
    await b.player.waitForFunction(id=>window.sirupSagaCashPet.full.pets.some(p=>p.instanceId===id),pet.instanceId);assert((await full(a.player)).pets.some(p=>p.instanceId===pet.instanceId),'펫 actor 표시');
    stage='cashpet-autopickup';await a.player.locator('.inventory-panel details').evaluate(e=>{e.open=true;});
    const beforeDrop=await a.player.evaluate(()=>window.sirupSagaInventory.snapshot.revision);await a.player.fill('#inventory-mesos','20');await a.player.click('#inventory-drop-mesos');
    await a.player.waitForFunction(before=>window.sirupSagaInventory.snapshot.revision>before&&window.sirupSagaInventory.snapshot.stats.mesos===100n&&!window.sirupSagaInventory.pending,beforeDrop,{timeout:15000});
    stage='cashpet-name';await a.player.fill('[data-cash-text]','검증펫');await action(a.player,'rename-pet');await b.player.waitForFunction(id=>window.sirupSagaCashPet.full.pets.some(p=>p.instanceId===id&&p.name==='검증펫'),pet.instanceId);
    stage='cashpet-follow';await a.player.bringToFront();await a.player.locator('.world-viewport').scrollIntoViewIfNeeded();await a.player.locator('.world-viewport').click({position:{x:20,y:20}});await a.player.keyboard.down('ArrowRight');try{await a.player.waitForFunction(()=>window.sirupSagaMovement.authoritativeState.x>=500*256);}finally{await a.player.keyboard.up('ArrowRight');}await a.player.locator('.cashpet-panel h3').click();await b.player.waitForFunction(id=>window.sirupSagaCashPet.full.pets.some(p=>p.instanceId===id&&p.x>=480),pet.instanceId);
    const buyWithdraw=async itemId=>{const product=(await full(a.player)).products.find(p=>p.itemId===itemId);await action(a.player,'buy-'+product.sn);const item=(await full(a.player)).locker.find(p=>p.itemId===itemId);await action(a.player,'withdraw-'+item.instanceId);return item.instanceId;};
    stage='cashpet-weather';const weather=await buyWithdraw(5120000);await a.player.fill('[data-cash-text]','펫 캐시 날씨 검증이다.');await a.player.click(`[data-cash-instance="${weather}"] [data-cash-action="use-cash"]`);await settled(a.player);await b.player.waitForFunction(()=>window.sirupSagaCashPet.full.effects.some(e=>e.itemId===5120000));
    stage='cashpet-slots';await action(a.player,'slots-5');assert((await a.player.evaluate(()=>window.sirupSagaInventory.snapshot.capacity.cash))===28,'유료 캐시가방+4');
    await a.player.screenshot({path:'.runtime/P13-cashpet.png',fullPage:true});
    await a.player.locator('.world-viewport').screenshot({path:'.runtime/P13-cashpet-pet.png'});await a.player.locator('.cashpet-panel').screenshot({path:'.runtime/P13-cashpet-panel.png'});
    const versions=await a.player.evaluate(async()=>({protocolHash:(await import('/src/generated/protocol/PacketContract.ts')).ProtocolHash,contentHash:window.sirupSagaWorld.baseline.contentHash}));
    stage='cashpet-saved-leave';const serial=await a.player.evaluate(()=>JSON.parse(JSON.stringify({cash:window.sirupSagaCashPet.full,inventory:window.sirupSagaInventory.snapshot},(_,v)=>typeof v==='bigint'?v.toString():v)));
    for(const {player}of players){await player.click('#leave-world');await player.waitForFunction(()=>document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다'));await player.click('#logout-account');await player.waitForFunction(()=>document.querySelector('#world-controls').hidden);}
    await page.evaluate(value=>{window.__sirupCashPetRestart=value;},{...a.credential,...serial,petId:pet.instanceId});
    assert(errors.length===0,'wire 오류: '+errors.join(','));
    return{...versions,actualTwoBrowsers:true,purchaseLostResultOriginalIdQuery:true,packageAtomicCost1100:true,accountIsolated:true,lockerOriginalInstance:true,petActorOtherUser:true,serverAutoPickup:true,nameTagConsumed:true,keyboardMovePetFollowOtherUser:true,weatherOtherUser:true,slotExpansion4:true,savedLeave:true};
  }catch(error){const states=[];for(const c of page.context().browser().contexts())for(const p of c.pages())states.push(await p.evaluate(()=>({url:location.href,status:document.querySelector('#entry-status')?.textContent,cash:Boolean(window.sirupSagaCashPet?.full),pending:Boolean(window.sirupSagaCashPet?.pending),inventory:Boolean(window.sirupSagaInventory?.snapshot),loading:window.sirupSagaInventory?.loading,ability:window.sirupSagaAbility?.loading,movement:window.sirupSagaMovement})));throw new Error('P13_BROWSER_DIAGNOSTIC:'+JSON.stringify({stage,error:error.message.split('\n')[0],states,wireErrors:errors.slice(-3),observed:players.map(p=>({role:p.credential.role,...p.observation,results:p.observation.results.slice(-4)}))}));}
}
