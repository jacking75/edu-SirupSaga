async page => {
  const prepared=await page.evaluate(()=>window.__sirupEventPlayers), players=[], proof=[];
  const assert=(value,message)=>{if(!value)throw new Error(message);};
  try {
  assert(prepared?.length===4,'실제 네 계정 준비가 필요하다.');
  for(const credentials of prepared){
    let player;
    for(const context of page.context().browser().contexts())for(const candidate of context.pages())
      if(await candidate.evaluate(role=>window.__sirupEventRole===role,credentials.role).catch(()=>false))player=candidate;
    assert(player,'준비 브라우저가 없다.');
    await player.evaluate(async()=>{
      const {decodePacket,PacketId,ProtocolHash}=await import('/src/generated/protocol/PacketContract.ts');
      const {MoveInput}=await import('/src/generated/protocol/MoveInput.ts');
      const {MoveAck}=await import('/src/generated/protocol/MoveAck.ts');
      const Native=window.WebSocket, state={protocol:ProtocolHash,moves:[],acks:[],drop:0,dropped:0,requests:0};
      window.__clockWire=state;
      const buffer=data=>data instanceof ArrayBuffer?data:data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength);
      window.WebSocket=class extends Native{
        send(data){
          const frame=decodePacket(buffer(data));
          if(frame.packetId===PacketId.MoveInput){
            const input=MoveInput.deserialize(frame.body);state.moves.push({sequence:input.inputSequence,tick:input.clientTick,baseline:input.baselineId});
            if(state.drop>0){state.drop--;state.dropped++;return;}
          }
          if(frame.packetId===PacketId.BaselineRequest)state.requests++;
          super.send(data);
        }
        set onmessage(handler){this.applicationMessageHandler=handler;super.onmessage=handler?event=>{
          const frame=decodePacket(buffer(event.data));
          if(frame.packetId===PacketId.MoveAck){const ack=MoveAck.deserialize(frame.body);state.acks.push({tick:ack.serverTick,accepted:ack.lastAcceptedInput,baseline:ack.baselineId,origin:ack.inputOrigin});}
          handler.call(this,event);
        }:null;}
        get onmessage(){return this.applicationMessageHandler;}
      };
    });
    await player.selectOption('#character-select',credentials.characterId);
    await player.click('#refresh-channels');await player.waitForFunction(()=>Boolean(document.querySelector('input[name="channel"][value="1"]:not(:disabled)')));
    await player.check('input[name="channel"][value="1"]');await player.click('#enter-world');
    await player.waitForFunction(()=>window.sirupSagaMovement?.authoritativeState&&!window.sirupSagaMovement.blocked&&window.sirupSagaAbility?.snapshot);
    players.push(player);
  }
  for(const [index,player] of players.entries()){
    await player.bringToFront();const viewport=player.locator('.world-viewport');await viewport.scrollIntoViewIfNeeded();await viewport.click({position:{x:20,y:20}});
    const before=await player.evaluate(()=>window.sirupSagaMovement.acceptedInput);
    await player.keyboard.down('ArrowRight');
    try{
      await player.waitForFunction(before=>window.sirupSagaMovement.acceptedInput>=before+30n,before,{timeout:10000});
      await player.evaluate(()=>{const deadline=performance.now()+750;while(performance.now()<deadline){};});
      const stalled=await player.evaluate(()=>window.sirupSagaMovement.acceptedInput);
      await player.waitForFunction(before=>window.sirupSagaMovement.acceptedInput>=before+10n,stalled,{timeout:5000});
    }finally{await player.keyboard.up('ArrowRight');}
    await player.waitForFunction(()=>window.sirupSagaMovement.authoritativeState.vx===0);
    proof.push(await player.evaluate(index=>({index,origin:window.sirupSagaMovement.inputOrigin,clock:window.sirupSagaMovement.clock,accepted:window.sirupSagaMovement.acceptedInput,sequence:window.sirupSagaMovement.inputSequence,position:window.sirupSagaMovement.authoritativeState.x}),index));
  }
  const leader=players[0];await leader.bringToFront();await leader.locator('.world-viewport').click({position:{x:20,y:20}});
  const original=await leader.evaluate(()=>({baseline:window.sirupSagaMovement.baselineId,accepted:window.sirupSagaMovement.acceptedInput,origin:window.sirupSagaMovement.inputOrigin}));
  await leader.evaluate(()=>{window.__clockWire.drop=64;});await leader.keyboard.down('ArrowLeft');
  try{
    await leader.waitForFunction(baseline=>window.sirupSagaMovement.baselineId!==baseline&&window.__clockWire.dropped===64,original.baseline,{timeout:15000});
    await leader.waitForFunction(accepted=>!window.sirupSagaMovement.blocked&&window.sirupSagaMovement.acceptedInput>=accepted+5n,original.accepted,{timeout:5000});
  }finally{await leader.keyboard.up('ArrowLeft');}
  const recovery=await leader.evaluate(()=>({state:window.sirupSagaMovement,wire:window.__clockWire}));
  assert(recovery.wire.requests===1,'64 입력 유실은 한 번의 전체 상태 요청으로 복구해야 한다.');
  const after=recovery.wire.moves.filter(input=>input.baseline===recovery.state.baselineId);
  const baselineAck=recovery.wire.acks.find(ack=>ack.baseline===recovery.state.baselineId);
  assert(after[0].sequence===baselineAck.accepted+1n,'새 baseline 첫 입력을 마지막 수락 번호 다음에서 재개하지 않았다.');
  assert(after.every((input,index)=>index===0||input.sequence>after[index-1].sequence),'같은 baseline 입력 번호를 되감았다.');
  assert(recovery.state.inputOrigin.clientTick===original.origin.clientTick&&recovery.state.inputOrigin.serverTick===original.origin.serverTick,'새 baseline이 실제 입력 원점을 바꿨다.');
  for(const player of players){
    const state=await player.evaluate(()=>window.sirupSagaMovement);
    assert(state.clock.offset===state.inputOrigin.serverTick-state.inputOrigin.clientTick,'실제 서버 원점 대신 ACK 게시 시점으로 시계를 계산했다.');
    assert(state.inputSequence-state.acceptedInput<10n,'실제 이동 수락이 정체됐다.');
  }
  await leader.screenshot({path:'C:/github_dev/SirupSaga/.runtime/movement-clock-browser.png',fullPage:true});
  const protocol=recovery.wire.protocol;
  for(const player of players){await player.click('#leave-world');await player.waitForFunction(()=>document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다'));await player.click('#logout-account');}
  return JSON.parse(JSON.stringify({protocol,actualFourNativeMovement:true,actual750msStallRecovery:true,actual64DroppedInputs:true,newBaselineSequenceRebase:true,sameBaselineSequenceMonotonic:true,originUnchangedAcrossBaseline:true,proof,recovery:{requests:recovery.wire.requests,dropped:recovery.wire.dropped,firstInput:after[0],accepted:recovery.state.acceptedInput,baseline:recovery.state.baselineId}},(_,value)=>typeof value==='bigint'?String(value):value));
  } catch(error) {
    const movement=[];
    for(const player of players)movement.push(await player.evaluate(()=>({movement:window.sirupSagaMovement,wire:window.__clockWire})).catch(()=>({unavailable:true})));
    throw new Error('P12_BROWSER_DIAGNOSTIC:'+JSON.stringify({scope:'movement-clock',message:error.message.split('\n')[0],movement},(_,value)=>typeof value==='bigint'?String(value):value));
  }
}
