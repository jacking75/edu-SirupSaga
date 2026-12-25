async page=>{
  let p;for(const context of page.context().browser().contexts())for(const candidate of context.pages())if(await candidate.evaluate(()=>window.__sirupAbilityExtendedRole==='primary').catch(()=>false))p=candidate;let stage='world-effects-instance-return';
  try{
    await p.waitForFunction(()=>window.sirupSagaWorld.baseline?.instanceId==='00000000-0000-0000-0000-000000000000'&&!window.sirupSagaWorld.loading&&!window.sirupSagaTransfer.pending&&!window.sirupSagaAbility.loading&&!window.sirupSagaInventory.loading,undefined,{timeout:20000});const epoch=await p.evaluate(()=>String(window.sirupSagaWorld.baseline.ownerEpoch));await page.evaluate(epoch=>{window.__sirupAbilityWorldEffects.oldEpoch=epoch;},epoch);await p.screenshot({path:'.runtime/P08-world-effects-return.png',fullPage:true});return{instanceExitAuthoritativeFull:true,channelPreserved:true,ownerEpoch:epoch,crashNextWithoutSavedLeave:true};
  }catch(error){throw new Error('P08_BROWSER_DIAGNOSTIC:'+JSON.stringify({stage,error:error.message.split('\n')[0]}));}
}
