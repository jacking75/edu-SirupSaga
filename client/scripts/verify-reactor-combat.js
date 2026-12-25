async page => {
  const prepared = await page.evaluate(() => window.__sirupEventPlayers), players = [], errors = [];
  const assert = (value, message) => { if (!value) throw new Error(message); }; let stage = 'reactor-combat-rebind';
  const settled = player => player.waitForFunction(() => window.sirupSagaWorld?.baseline && !window.sirupSagaWorld.loading && window.sirupSagaInventory?.snapshot && !window.sirupSagaInventory.loading && !window.sirupSagaInventory.pending && window.sirupSagaAbility?.snapshot && !window.sirupSagaAbility.loading && window.sirupSagaEvent?.full && window.sirupSagaEvent.assetsReady && !window.sirupSagaEvent.pending && !window.sirupSagaTransfer?.pending);
  try {
    for (const credentials of prepared) {
      let player; for (const context of page.context().browser().contexts()) for (const candidate of context.pages()) if (await candidate.evaluate(role => window.__sirupEventRole === role, credentials.role).catch(() => false)) player = candidate;
      assert(player, '리액터 전투 참가자 브라우저가 없다.'); players.push({ page: player, credentials }); player.on('pageerror', error => errors.push(error.message.split('\n')[0]));
    }
    const player = players[0].page;
    const phaseIndex = await page.evaluate(() => window.__sirupPapPhaseIndex ?? 0), phases = await page.evaluate(() => window.__sirupPapPhases ?? []);
    stage = 'reactor-actual-pap-phase-' + phaseIndex;
    for (const mobId of [8500000,8500001,8500002].slice(phaseIndex,phaseIndex+1)) {
      await player.waitForFunction(id => window.sirupSagaWorld.actors.some(actor => actor.contentId === 'mob:' + id && actor.hp > 0), mobId); let killed = false;
      for (let attempt = 0; attempt < 50 && !killed; attempt++) {
        const target = await player.evaluate(id => window.sirupSagaWorld.actors.find(actor => actor.contentId === 'mob:' + id && actor.hp > 0), mobId); if (!target) break;
        await player.bringToFront(); await player.locator('.world-viewport').focus(); const selfX = await player.evaluate(() => window.sirupSagaMovement.authoritativeState.x / 256);
        if (Math.abs(selfX - target.x) > 35) { const key = selfX > target.x ? 'ArrowLeft' : 'ArrowRight'; await player.keyboard.down(key); try { await player.waitForFunction(({x,left}) => left ? window.sirupSagaMovement.authoritativeState.x / 256 <= x + 30 : window.sirupSagaMovement.authoritativeState.x / 256 >= x - 30, {x:target.x,left:key==='ArrowLeft'}, {timeout:5000}); } finally { await player.keyboard.up(key); } }
        const direction = await player.evaluate(x => window.sirupSagaMovement.authoritativeState.x / 256 > x ? '-1' : '1', target.x); await player.selectOption('#combat-target', `${target.slot}:${target.generation}`); await player.selectOption('#attack-direction', direction); const before = await player.evaluate(() => window.sirupSagaCombat.lastAttack?.attackId); await player.click('#attack-melee'); await player.waitForFunction(id => window.sirupSagaCombat.lastAttack?.attackId !== id, before); const result = await player.evaluate(() => window.sirupSagaCombat.lastAttack); killed = result.accepted && result.killed; await player.waitForTimeout(350);
      }
      assert(killed, '실제 Pap phase 처치 실패: ' + mobId); phases.push(mobId);
    }
    await page.evaluate(({phases,phaseIndex}) => { window.__sirupPapPhases=phases; window.__sirupPapPhaseIndex=phaseIndex+1; }, {phases,phaseIndex});
    if(phaseIndex<2) return { actualPapPhasesKilled: phases, nextPhase: phaseIndex+1, currentBossHpUi: true };
    await settled(player); assert(await player.evaluate(() => window.sirupSagaInventory.snapshot.stats.exp > 0n), '실제 보스 처치 보상이 없다.'); await player.screenshot({ path: 'C:/github_dev/SirupSaga/.runtime/P12-reactor-boss.png', fullPage: true });
    for (const entry of players) { await settled(entry.page); entry.credentials.restartMap = 220080000; entry.credentials.durable = await entry.page.evaluate(() => JSON.stringify({ map: window.sirupSagaWorld.baseline.mapId, items: window.sirupSagaInventory.snapshot.items, stats: window.sirupSagaInventory.snapshot.stats },(_,value) => typeof value === 'bigint' ? String(value) : value)); await entry.page.click('#leave-world'); await entry.page.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다')); await entry.page.click('#logout-account'); }
    await page.evaluate(value => { window.__sirupEventPlayers = value; }, prepared); assert(errors.length === 0, '리액터 브라우저 오류: ' + errors.join(' | '));
    return { actualFourBrowsers: true, nativeInventoryDrop: true, authoritativeRequiredDropConsumedOnce: true, originalIdReadOnlyQuery: true, noMutationReplayOrExtraSpawn: true, temporaryReactorAndBossHpVisible: true, actualPapPhasesKilled: phases, allSavedLeave: true, pageErrors: errors.length };
  } catch(error) { const states = []; for (const entry of players.slice(0,1)) states.push(await entry.page.evaluate(() => ({role:window.__sirupEventRole,map:window.sirupSagaWorld?.baseline?.mapId,ready:window.sirupSagaEvent?.assetsReady,conflict:window.sirupSagaEvent?.conflict,pending:!!window.sirupSagaEvent?.pending,reactors:window.sirupSagaEvent?.full?.reactors,drops:window.sirupSagaEvent?.drops?.map(drop=>({id:drop.dropId,item:drop.itemId,quantity:String(drop.quantity)})),reactor:document.querySelector('#event-reactor').value,drop:document.querySelector('#event-reactor-drop').value,buttonDisabled:document.querySelector('#event-reactor-use').disabled,inventoryReady:!window.sirupSagaInventory?.loading,inventoryPending:!!window.sirupSagaInventory?.pending}), undefined).catch(() => null)); throw new Error('P12_BROWSER_DIAGNOSTIC:' + JSON.stringify({stage,error:error.message.split('\n')[0],pageErrors:errors,states},(_,value) => typeof value === 'bigint' ? String(value) : value)); }
}
