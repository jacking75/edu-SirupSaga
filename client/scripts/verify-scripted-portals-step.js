async page=>{
  const {assert,players,state,enter,leave,portal,identity,fixtures,save}=await __sirupScriptSupport(page),phase=await page.evaluate(()=>window.__sirupScriptPortalPhase);let stage=phase+'-entry';
  try{
    for(const {player,credential}of players)await enter(player,credential);
    const primary=players.find(value=>value.credential.role==='primary').player,secondary=players.find(value=>value.credential.role==='secondary').player,before=await state(primary),sockets=await primary.evaluate(()=>window.__sirupScriptWire.sockets);
    const entrance=phase==='pap'?'in00':phase==='zakum'?'ps00':'boss00',target=phase==='pap'?220080001:phase==='zakum'?280030000:230040420;
    stage=phase+'-rejected-level';if(phase!=='pianus')await portal(secondary,entrance,0,'script_portal_level_required');
    stage=phase+'-allowed-entrance';await portal(primary,entrance,target);assert(identity(await state(primary))===identity(before),'보스 입장으로 현재 자산을 변경했다.');assert(await primary.evaluate(count=>window.__sirupScriptWire.sockets===count,sockets),'보스 입장에서 native WS를 바꿨다.');
    if(phase==='pianus'){
      await portal(secondary,entrance,target);
      // 이 단계는 원본 최소 레벨 없음과 저장된 이전 비FM 맵의 재시작 보존을 확인한다.
      await save();
    }
    await primary.screenshot({path:`.runtime/P16-scripted-portals-${phase}.png`,fullPage:true});
    await leave(primary);await leave(secondary);
    return{fixtureCharacters:fixtures(),phase,actualNativeKeyboardPortal:true,targetMap:target,levelBoundary:phase==='pap'?[119,120]:phase==='zakum'?[49,50]:[1],sameWebSocket:true,inventoryHpMpMesosIdentityUnchanged:true,savedLeave:true};
  }catch(error){throw new Error('P16_SCRIPT_PORTAL_DIAGNOSTIC:'+JSON.stringify({stage,error:error.message.split('\n')[0]}));}
}
