async page=>{
  let p;for(const context of page.context().browser().contexts())for(const candidate of context.pages())if(await candidate.evaluate(()=>window.__sirupAbilityExtendedRole==='primary').catch(()=>false))p=candidate;let stage='world-effects-instance';const assert=(v,m)=>{if(!v)throw new Error(m);};
  try{
    assert(p,'인스턴스 page 없음');await p.waitForFunction(()=>window.sirupSagaWorld.baseline?.instanceId!=='00000000-0000-0000-0000-000000000000'&&!window.sirupSagaWorld.loading&&!window.sirupSagaTransfer.pending&&!window.sirupSagaAbility.loading&&!window.sirupSagaInventory.loading,undefined,{timeout:20000});const before=await p.evaluate(()=>({baseline:window.sirupSagaWorld.baseline,ability:window.sirupSagaAbility.snapshot,inventory:window.sirupSagaInventory.snapshot}));
    assert(before.baseline.channelId===1&&await p.locator('[data-door-instance]').count()===0,'인스턴스에 일반 map 문이 노출됐다.');await p.selectOption('#ability-skill','2311002');const old=await p.evaluate(()=>window.sirupSagaAbility.lastResult?.operationId);await p.click('#ability-cast');await p.waitForFunction(old=>window.sirupSagaAbility.lastResult?.operationId!==old&&window.sirupSagaAbility.lastResult?.status==='Rejected',old);const after=await p.evaluate(()=>({result:window.sirupSagaAbility.lastResult,ability:window.sirupSagaAbility.snapshot,inventory:window.sirupSagaInventory.snapshot}));
    assert(after.result.code==='ability_door_destination_invalid'&&after.inventory.stats.mp===before.inventory.stats.mp&&after.inventory.revision===before.inventory.revision&&after.ability.lastCastSequence===before.ability.lastCastSequence,'인스턴스 문 시전 거절 비용/sequence 변경');
    const doorId=await page.evaluate(()=>window.__sirupAbilityWorldEffects.door.instanceId);
    const operationId=await p.evaluate(async doorInstanceId=>{
      const {DoorUse}=await import('/src/generated/protocol/DoorUse.ts'),{encodePacket,PacketId}=await import('/src/generated/protocol/PacketContract.ts');
      const baseline=window.sirupSagaWorld.baseline,operationId=crypto.randomUUID();
      const use=Object.assign(new DoorUse(),{operationId,doorInstanceId,action:0,mapId:baseline.mapId,baselineId:baseline.baselineId,ownerEpoch:baseline.ownerEpoch,sessionGeneration:window.sirupSagaAbility.snapshot.sessionGeneration});
      window.__sirupAbilityWorldEffectsWireProbe.send([...new Uint8Array(encodePacket(PacketId.DoorUse,1,BigInt(Date.now()),DoorUse.serialize(use)))]);return operationId;
    },doorId);
    await p.waitForFunction(id=>window.__sirupAbilityWorldEffectsWireProbe.results.some(result=>result.operationId===id&&result.status==='Rejected'),operationId,{timeout:10000});
    const rejected=await p.evaluate(id=>({result:window.__sirupAbilityWorldEffectsWireProbe.results.find(result=>result.operationId===id&&result.status==='Rejected'),ability:window.sirupSagaAbility.snapshot,inventory:window.sirupSagaInventory.snapshot}),operationId);
    assert(!rejected.result.accepted&&rejected.result.code==='door_instance_forbidden'&&rejected.inventory.stats.mp===before.inventory.stats.mp&&rejected.inventory.revision===before.inventory.revision&&rejected.ability.lastCastSequence===before.ability.lastCastSequence,'인스턴스 과거 문 typed 사용 거절 자원 변경');
    await p.screenshot({path:'.runtime/P08-world-effects-instance.png',fullPage:true});return{sameChannelRemoteInstance:true,instanceDoorUiEmpty:true,actualDoorCastRejected:true,rejectedCode:after.result.code,actualOldDoorUseRejected:true,oldDoorUseCode:rejected.result.code,costInventorySequenceUnchanged:true,instanceId:before.baseline.instanceId,ownerEpoch:String(before.baseline.ownerEpoch)};
  }catch(error){throw new Error('P08_BROWSER_DIAGNOSTIC:'+JSON.stringify({stage,error:error.message.split('\n')[0]}));}
}
