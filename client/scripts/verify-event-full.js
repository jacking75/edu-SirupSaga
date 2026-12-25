async page => {
  const prepared = await page.evaluate(() => window.__sirupEventPlayers), players = [];
  const assert = (value, message) => { if (!value) throw new Error(message); }; let stage = 'full-pq-rebind';
  const settled = player => player.waitForFunction(() => window.sirupSagaWorld?.baseline && !window.sirupSagaWorld.loading && window.sirupSagaInventory?.snapshot && !window.sirupSagaInventory.loading && !window.sirupSagaInventory.pending && window.sirupSagaAbility?.snapshot && !window.sirupSagaAbility.loading && window.sirupSagaEvent?.full && window.sirupSagaEvent.assetsReady && !window.sirupSagaEvent.pending && !window.sirupSagaTransfer?.pending, undefined, {timeout:20000});
  const snapshot = player => player.evaluate(() => ({baseline:window.sirupSagaWorld.baseline,event:window.sirupSagaEvent.full,inventory:window.sirupSagaInventory.snapshot,economy:window.sirupSagaEconomy.full}));
  const count = (value, itemId) => value.inventory.items.filter(item => item.itemId === itemId).reduce((sum,item) => sum+item.quantity,0);
  const move = async (player,x) => {
    await player.bringToFront(); await player.locator('.world-viewport').scrollIntoViewIfNeeded(); await player.locator('.world-viewport').click({ position: { x: 20, y: 20 } }); const current = await player.evaluate(() => window.sirupSagaMovement.authoritativeState.x/256);
    if (Math.abs(current-x)>6) { const key=current>x?'ArrowLeft':'ArrowRight'; await player.keyboard.down(key); try { await player.waitForFunction(({x,left}) => left?window.sirupSagaMovement.authoritativeState.x/256<=x:window.sirupSagaMovement.authoritativeState.x/256>=x,{x,left:key==='ArrowLeft'},{timeout:10000,polling:20}); } finally { await player.keyboard.up(key); } }
    await player.locator('#event-status').click(); await player.waitForFunction(() => window.sirupSagaMovement.authoritativeState.vx===0);
  };
  const npc = async (player,id=9020001) => { const actor=await player.evaluate(id=>window.sirupSagaWorld.actors.find(actor=>actor.contentId==='npc:'+id),id); assert(actor,'현재 단계 NPC가 없다.'); await player.selectOption('#event-npc',`${actor.slot}:${actor.generation}`); };
  const event = async (player,id,accepted=true) => {
    await settled(player); const previous=await player.evaluate(()=>window.sirupSagaEvent.lastResult?.operationId); await player.click(id);
    await player.waitForFunction(previous => window.sirupSagaEvent.lastResult && window.sirupSagaEvent.lastResult.operationId!==previous && !['Pending','event_busy','event_members_busy','event_unavailable','event_io_busy'].includes(window.sirupSagaEvent.lastResult.code),previous);
    await settled(player); const result=await player.evaluate(()=>window.sirupSagaEvent.lastResult); assert(result.accepted===accepted,'단계 요청 결과가 다르다: '+result.code); return result;
  };
  const next = async mapId => { for(const player of players) { await move(player.page,750); await player.page.click('#use-portal'); await player.page.waitForFunction(map=>window.sirupSagaWorld.baseline?.mapId===map && !window.sirupSagaTransfer.pending,mapId); await settled(player.page); await move(player.page,250); await npc(player.page); } };
  const farm = async (player,itemId,quantity) => {
    const initial=count(await snapshot(player),itemId), characterId=players.find(entry=>entry.page===player).credentials.characterId;
    const attackCooldownTicks=await page.evaluate(()=>window.__sirupFullAttackCooldownTicks);
    assert(Number.isInteger(attackCooldownTicks)&&attackCooldownTicks>0,'현재 콘텐츠의 공격 쿨다운 규칙이 없다.');
    let kills=0,pickups=0,rangeRejections=0,cooldownRejections=0,pickupRangeRejections=0; const defeated = new Map();
    while(count(await snapshot(player),itemId)<quantity&&kills<4) {
      assert(kills<quantity+12,'실제 아이템 획득 상한을 초과했다.'); await settled(player);
      const candidates=await player.evaluate(()=>window.sirupSagaWorld.actors.filter(actor=>actor.kind===3&&actor.hp>0));
      if(!candidates.length) { await player.waitForTimeout(200); continue; }
      const currentX=await player.evaluate(()=>window.sirupSagaMovement.authoritativeState.x/256);
      const target=candidates.find(actor=>actor.contentId==='mob:9300000')??candidates.reduce((closest,actor)=>Math.abs(actor.x-currentX)<Math.abs(closest.x-currentX)?actor:closest);
      await move(player,target.x);
      await player.selectOption('#combat-target',`${target.slot}:${target.generation}`);
      let killed=false;
      for(let hit=0;hit<24&&!killed;hit++) {
        // 실제 ACK tick이 콘텐츠의 공격 대기 간격을 지나야 다음 native 버튼을 누른다.
        const previousAttack=await player.evaluate(()=>window.sirupSagaCombat.lastAttack);
        if(previousAttack?.accepted)await player.waitForFunction(tick=>window.sirupSagaMovement.serverTick>=tick,previousAttack.serverTick+BigInt(attackCooldownTicks),{timeout:5000});
        // 몹의 현재 권위 위치를 다시 읽는다. 이동 전 위치와 고정 우향 공격으로 범위를 가정하지 않는다.
        let pose=await player.evaluate(target=>({target:window.sirupSagaWorld.actors.find(actor=>actor.slot===target.slot&&actor.generation===target.generation),x:window.sirupSagaMovement.authoritativeState.x/256}),target);
        assert(pose.target?.hp>0,'선택한 진행 몬스터가 전투 전에 사라졌다.');
        if(Math.abs(pose.target.x-pose.x)>40) {
          await move(player,pose.target.x);
          pose=await player.evaluate(target=>({target:window.sirupSagaWorld.actors.find(actor=>actor.slot===target.slot&&actor.generation===target.generation),x:window.sirupSagaMovement.authoritativeState.x/256}),target);
        }
        assert(pose.target?.hp>0,'현재 몬스터 세대가 바뀌었다.'); await player.selectOption('#attack-direction',pose.target.x>=pose.x?'1':'-1');
        const previous=await player.evaluate(()=>window.sirupSagaCombat.lastAttack?.attackId); await player.click('#attack-melee'); await player.waitForFunction(id=>window.sirupSagaCombat.lastAttack?.attackId!==id,previous); const attack=await player.evaluate(()=>window.sirupSagaCombat.lastAttack);
        if(!attack.accepted&&attack.code==='OutOfRange') { rangeRejections++; continue; }
        if(!attack.accepted&&attack.code==='Cooldown') { cooldownRejections++; await player.waitForFunction(tick=>window.sirupSagaMovement.serverTick>=tick,attack.serverTick+BigInt(attackCooldownTicks),{timeout:5000}); continue; }
        assert(attack.accepted,'전투 요청이 거절됐다: '+attack.code); killed=attack.killed;
      }
      assert(killed,'진행 아이템 몬스터를 실제 전투로 처치하지 못했다.'); kills++; defeated.set(target.contentId,(defeated.get(target.contentId)??0)+1);
      await player.waitForFunction(({itemId,characterId})=>window.sirupSagaCombat.drops?.some(drop=>drop.itemId===itemId&&drop.ownerCharacterId===characterId),{itemId,characterId},{timeout:5000});
      const drop=await player.evaluate(({itemId,characterId})=>window.sirupSagaCombat.drops.find(drop=>drop.itemId===itemId&&drop.ownerCharacterId===characterId),{itemId,characterId});
      let pickup;
      for(let attempt=0;attempt<3;attempt++) {
        const currentDrop=await player.evaluate(id=>window.sirupSagaCombat.drops.find(drop=>drop.dropId===id),drop.dropId);
        assert(currentDrop,'선택한 실제 드롭이 줍기 전에 사라졌다.'); await move(player,currentDrop.x); await player.selectOption('#drop-select',drop.dropId);
        const before=await player.evaluate(()=>window.sirupSagaCombat.lastPickup?.operationId); await player.click('#pickup-drop');
        await player.waitForFunction(({id,dropId})=>{
          const reply=window.sirupSagaCombat.lastPickup,inventory=window.sirupSagaInventory;
          return reply&&reply.operationId!==id&&reply.dropId===dropId&&['Committed','Rejected'].includes(reply.status)&&inventory.snapshot&&!inventory.loading&&inventory.snapshot.serverTick>=reply.serverTick;
        },{id:before,dropId:drop.dropId},{timeout:15000}); await settled(player);
        pickup=await player.evaluate(()=>window.sirupSagaCombat.lastPickup);
        if(pickup.accepted)break;
        const pose=await player.evaluate(()=>({x:window.sirupSagaMovement.authoritativeState.x/256,y:window.sirupSagaMovement.authoritativeState.y/256,serverTick:String(window.sirupSagaMovement.serverTick)}));
        assert(pickup.code==='drop_too_far'&&attempt<2&&Math.abs(pose.y-currentDrop.y)<=72,'실제 드롭 줍기를 확정하지 못했다: '+JSON.stringify({code:pickup.code,drop:{x:currentDrop.x,y:currentDrop.y},pose,attempt}));
        // 확정 거리 거절은 자산 효과가 없다. 현재 드롭에 실제로 재접근한 뒤 새 버튼 요청을 보낸다.
        pickupRangeRejections++;
      }
      assert(pickup?.accepted,'실제 드롭 줍기의 접근 상한을 초과했다.'); pickups++;
    }
    return {nativeKills:kills,nativePickups:pickups,rangeRejections,cooldownRejections,pickupRangeRejections,defeated:Object.fromEntries(defeated),obtained:count(await snapshot(player),itemId)-initial,complete:count(await snapshot(player),itemId)>=quantity};
  };
  const economy = async (player,button) => { await settled(player); const previous=await player.evaluate(()=>window.sirupSagaEconomy.lastResult?.operationId); await button.click(); await player.waitForFunction(id=>window.sirupSagaEconomy.lastResult?.operationId!==id&&['Committed','Rejected'].includes(window.sirupSagaEconomy.lastResult?.status),previous); await settled(player); const reply=await player.evaluate(()=>window.sirupSagaEconomy.lastResult); assert(reply.accepted,'통행증 거래가 거절됐다: '+reply.code); await Promise.all(players.map(entry=>entry.page.waitForFunction(revision=>window.sirupSagaEconomy.full?.revision>=revision,reply.revision))); };
  const tradeButton=(player,id,action)=>player.locator('#economy-trades p').filter({hasText:id}).locator(`[data-action="${action}"]`);
  try {
    assert(prepared?.length===4,'실제 네 계정이 없다.');
    for(const credentials of prepared) { let player; for(const context of page.context().browser().contexts()) for(const candidate of context.pages()) if(await candidate.evaluate(role=>window.__sirupEventRole===role,credentials.role).catch(()=>false))player=candidate; assert(player,'준비 브라우저가 없다.'); players.push({page:player,credentials}); }
    const leader=players[0].page, step=await page.evaluate(()=>window.__sirupFullStep);
    if(step==='farm'||step==='final-farm') {
      const index=await page.evaluate(()=>window.__sirupFullFarmIndex), member=players[index]; stage='full-pq-native-coupon-'+index;
      const final=step==='final-farm', actor=final?players[0]:member, itemId=final?4001008:4001007, key=final?'final':String(index);
      const target=final?10:await page.evaluate(role=>window.__sirupFullHints.questions.find(question=>question.role===role).quantity,member.credentials.role);
      let progress=await page.evaluate(key=>window.__sirupFullFarmProgress?.[key],key);
      if(!progress) {
        assert(count(await snapshot(actor.page),itemId)===0,'진행 아이템을 fixture로 미리 지급했다.');
        progress={nativeKills:0,nativePickups:0,rangeRejections:0,cooldownRejections:0,pickupRangeRejections:0,obtained:0,defeated:{},actualMainThreadStallMs:0};
      }
      const actualMainThreadStallMs = !final&&index===1&&progress.nativeKills===0 ? await actor.page.evaluate(() => {
        const start = performance.now();
        while (performance.now() - start < 750) { /* 실제 브라우저 스톨 뒤 권위 입력 재개를 검사한다. */ }
        return Math.round(performance.now() - start);
      }) : 0;
      const evidence=await farm(actor.page,itemId,target);
      for(const name of ['nativeKills','nativePickups','rangeRejections','cooldownRejections','pickupRangeRejections','obtained'])progress[name]+=evidence[name];
      assert(progress.nativeKills<=target+12,'진행 아이템의 실제 처치 누적 상한을 초과했다.');
      for(const [name,amount] of Object.entries(evidence.defeated))progress.defeated[name]=(progress.defeated[name]??0)+amount;
      progress.actualMainThreadStallMs+=actualMainThreadStallMs; progress.complete=evidence.complete;
      await page.evaluate(({key,progress})=>{(window.__sirupFullFarmProgress??={})[key]=progress;},{key,progress});
      await actor.page.screenshot({path:'C:/github_dev/SirupSaga/.runtime/P12-'+(final?'full-final':'full-coupon')+'.png',fullPage:true});
      if(!evidence.complete)return {role:actor.credentials.role,...progress,actualQuestionCouponConsumed:false};
      if(final) { assert(progress.defeated['mob:9300000']>0,'마지막 단계 King Slime을 실제 전투로 처치하지 않았다.'); return {role:actor.credentials.role,...progress,actualKingSlimeKilled:true}; }
      await move(member.page,250); await npc(member.page); const reward=await event(member.page,'#event-coupon'); assert(reward.code==='PersonalRewardClaimed'&&count(await snapshot(member.page),4001008)===1&&count(await snapshot(member.page),4001007)===0,'질문의 실제 획득 쿠폰을 한 번 소비하지 못했다.');
      await member.page.screenshot({path:'C:/github_dev/SirupSaga/.runtime/P12-full-coupon.png',fullPage:true}); await page.evaluate(()=>{window.__sirupFullFarmIndex++;}); return {role:member.credentials.role,...progress,actualQuestionCouponConsumed:true,onePass:true};
    }
    if(step==='trade-stage') {
      stage='full-pq-native-three-pass-trades';
      for(const member of players.slice(1)) {
        await member.page.fill('#economy-target',players[0].credentials.name); await economy(member.page,member.page.locator('#trade-invite')); const id=(await snapshot(member.page)).economy.trades.find(trade=>trade.state==='Invited').tradeId; await economy(leader,tradeButton(leader,id,1)); const item=(await snapshot(member.page)).inventory.items.find(item=>item.itemId===4001008); await member.page.selectOption('#economy-item',item.instanceId); await member.page.fill('#economy-quantity','1'); await economy(member.page,tradeButton(member.page,id,2)); for(const action of [4,5]) { await economy(member.page,tradeButton(member.page,id,action)); await economy(leader,tradeButton(leader,id,action)); }
      }
      await move(leader,250); await npc(leader); await event(leader,'#event-stage'); await next(103000801); await leader.screenshot({path:'C:/github_dev/SirupSaga/.runtime/P12-full-trade-stage.png',fullPage:true}); return {nativePassTrades:3,stageOneCleared:true,sameChannelPortal:true};
    }
    if(step==='puzzle') {
      const hints=await page.evaluate(()=>window.__sirupFullHints), map=(await snapshot(leader)).baseline.mapId; stage='full-pq-actual-puzzle-'+map;
      const rejected=await event(leader,'#event-stage',false); assert(rejected.code==='event_puzzle_wrong','잘못된 점유를 거절하지 않았다: '+rejected.code);
      for(const [index,position] of hints.positions.entries()) {
        const member=players[index+1].page; await move(member,position.x); await member.locator('.world-viewport').focus();
        const pose=await member.evaluate(()=>({x:window.sirupSagaMovement.authoritativeState.x/256,y:window.sirupSagaMovement.authoritativeState.y/256}));
        const approach=pose.x<position.x?'ArrowRight':'ArrowLeft'; await member.keyboard.down('ArrowUp');
        try {
          // 키를 놓은 뒤 잔여 이동으로 12px 부착 범위를 벗어날 수 있다. 위 입력을 유지해 실제 사다리 부착까지 접근한다.
          if(Math.abs(pose.x-position.x)>8) {
            await member.keyboard.down(approach);
            try { await member.waitForFunction(y=>window.sirupSagaMovement.authoritativeState.climbingId!=null||window.sirupSagaMovement.authoritativeState.y/256<y-4,pose.y,{timeout:5000}); }
            finally { await member.keyboard.up(approach); }
          }
          await member.waitForFunction(y=>{
            const state=window.sirupSagaMovement.authoritativeState;
            return Math.abs(state.y/256-y)<3 && state.climbingId===null && state.footholdId!==0;
          },position.y,{timeout:8000});
        } finally { await member.keyboard.up('ArrowUp'); }
        await member.locator('#event-status').click(); await member.waitForFunction(()=>window.sirupSagaMovement.authoritativeState.vx===0&&window.sirupSagaMovement.authoritativeState.vy===0);
      }
      const before=(await snapshot(leader)).inventory.stats.exp; const clear=await event(leader,'#event-stage'); assert(clear.code==='StageCleared'&&(await snapshot(leader)).inventory.stats.exp===before+BigInt(hints.exp),'실제 발판 점유와 단계 EXP를 확정하지 못했다.');
      await leader.screenshot({path:'C:/github_dev/SirupSaga/.runtime/P12-puzzle-'+map+'.png',fullPage:true}); await next(map+1); return {mapId:map,wrongOccupancyRejected:true,actualNativeLadderOccupants:3,stageCleared:true,exp:hints.exp,answerNotPublished:true};
    }
    if(step==='final-clear') {
      stage='full-pq-native-final-ten-passes'; assert((await page.evaluate(()=>window.__sirupFullFarmProgress?.final))?.complete,'마지막 통행증 실제 획득이 끝나지 않았다.'); await move(leader,250); await npc(leader); const clear=await event(leader,'#event-stage'); assert(clear.code==='StageCleared'&&count(await snapshot(leader),4001008)===0,'마지막 단계의 실제 통행증 비용을 소비하지 못했다.'); await leader.screenshot({path:'C:/github_dev/SirupSaga/.runtime/P12-full-final.png',fullPage:true}); return {finalTenPassesConsumed:true,stageFiveCleared:true};
    }
    if(step==='final-prize') {
      const index=await page.evaluate(()=>window.__sirupFullHints.index),member=players[index]; stage='full-pq-native-final-personal-prize-'+index;
      await move(member.page,250); await npc(member.page); const before=(await snapshot(member.page)).inventory.items.reduce((sum,item)=>sum+item.quantity,0); if(index===0)await member.page.evaluate(()=>window.__sirupLoseEventReward()); const reward=await event(member.page,'#event-prize'); await member.page.waitForFunction(()=>window.sirupSagaWorld.baseline?.mapId===103000805); await settled(member.page); assert(reward.code==='PersonalRewardClaimed'&&(await snapshot(member.page)).inventory.items.reduce((sum,item)=>sum+item.quantity,0)>before,'최종 개인 보상을 실제 현재 가방에 지급하지 못했다.'); if(index===0) { const wire=await member.page.evaluate(()=>window.__sirupFullEventWire()); assert(wire.originalId===reward.operationId&&wire.mutations===1&&wire.queries>0&&wire.lostResults===1&&wire.lostFulls===1,'최종 보상 응답/Full 유실을 원래 ID 읽기 조회만으로 복구하지 못했다.'); }
      await member.page.screenshot({path:'C:/github_dev/SirupSaga/.runtime/P12-full-final.png',fullPage:true}); return {role:member.credentials.role,actualPersonalPrize:true,bonusMap:103000805,originalIdQueryWithoutMutationReplay:index===0};
    }
    if(step==='final-leave') {
      stage='full-pq-native-bonus-leave'; assert((await Promise.all(players.map(member=>snapshot(member.page)))).every(state=>state.baseline.mapId===103000805),'네 개인 최종 보상이 모두 끝나지 않았다.');
      await leader.screenshot({path:'C:/github_dev/SirupSaga/.runtime/P12-full-final.png',fullPage:true}); await event(leader,'#event-leave'); for(const member of players) { await member.page.waitForFunction(()=>window.sirupSagaWorld.baseline?.mapId===103000890); await settled(member.page); assert(count(await snapshot(member.page),4001007)===0&&count(await snapshot(member.page),4001008)===0,'보너스 퇴장이 진행 아이템을 남겼다.'); member.credentials.durable=await member.page.evaluate(()=>JSON.stringify({map:window.sirupSagaWorld.baseline.mapId,items:window.sirupSagaInventory.snapshot.items,stats:window.sirupSagaInventory.snapshot.stats},(_,value)=>typeof value==='bigint'?String(value):value)); await member.page.click('#leave-world'); await member.page.waitForFunction(()=>document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다')); await member.page.click('#logout-account'); }
      await page.evaluate(value=>{window.__sirupEventPlayers=value;},prepared); return {allFiveStagesCleared:true,fourOriginalPersonalPrizes:true,finalPrizeLostResultFullOriginalIdQuery:true,noPrizeMutationReplay:true,bonusExitAndCleanup:true,allSavedLeave:true};
    }
    throw new Error('PQ 검증 단계가 없다.');
  } catch(error) { const states = await Promise.all(players.map(value => value.page.evaluate(() => ({ movement: JSON.parse(JSON.stringify(window.sirupSagaMovement,(_,value)=>typeof value === 'bigint'?String(value):value)), hidden: document.hidden, documentFocused: document.hasFocus(), browserTiming: window.__sirupBrowserTiming, focusedElement: document.activeElement?.className, baseline: window.sirupSagaWorld?.baseline && { map: window.sirupSagaWorld.baseline.mapId, owner: String(window.sirupSagaWorld.baseline.ownerEpoch) }, eventReady: window.sirupSagaEvent?.assetsReady, eventPending: !!window.sirupSagaEvent?.pending, lastAttack: window.sirupSagaCombat?.lastAttack && { accepted: window.sirupSagaCombat.lastAttack.accepted, code: window.sirupSagaCombat.lastAttack.code, killed: window.sirupSagaCombat.lastAttack.killed } })).catch(()=>null))); throw new Error('P12_BROWSER_DIAGNOSTIC:'+JSON.stringify({stage,error:error.message.split('\n')[0],states})); }
}
