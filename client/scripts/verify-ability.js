async page => {
  const assert = (value, text) => { if (!value) throw new Error(text); };
  const prepared = await page.evaluate(() => window.__sirupAbilityPlayers);
  assert(prepared?.length === 2, '능력 격리 fixture 준비가 필요하다.');
  const players = [], errors = [], verified = new Set(), guarded = new Set(); let stage = 'ability-bind', dispelUnrestrictedCastCost = false;
  const checkpoint = async value => { stage = value; await page.evaluate(value => { window.sirupSagaVerificationStage = value; }, value); };
  const state = player => player.evaluate(() => ({ ability: window.sirupSagaAbility, inventory: window.sirupSagaInventory.snapshot, combat: window.sirupSagaCombat, movement: window.sirupSagaMovement }));
  const settled = player => player.waitForFunction(() => window.sirupSagaAbility?.snapshot && !window.sirupSagaAbility.loading && !window.sirupSagaAbility.ownPending && !window.sirupSagaAbility.conflict && window.sirupSagaInventory?.snapshot && !window.sirupSagaInventory.loading && !window.sirupSagaInventory.pending && !window.sirupSagaInventory.npcPresentation && !window.sirupSagaNpc?.ownPending && !window.sirupSagaWorld.loading && window.sirupSagaMovement?.authoritativeState && !window.sirupSagaMovement.waitingAbility && window.sirupSagaChair?.ready && !window.sirupSagaChair.ownPending, undefined, { timeout: 20000 });
  const enter = async (player, id) => {
    if (await player.locator('#world-select').inputValue() !== '1') await player.selectOption('#world-select', '1');
    await player.waitForFunction(id => [...document.querySelector('#character-select').options].some(option => option.value === id), id); await player.selectOption('#character-select', id);
    await player.waitForFunction(() => !document.querySelector('#refresh-channels').disabled); await player.click('#refresh-channels'); await player.waitForFunction(() => Boolean(document.querySelector('input[name="channel"][value="1"]:not(:disabled)')));
    assert(await player.locator('input[name="channel"]:checked').count() === 0, '채널을 자동 선택했다.'); await player.check('input[name="channel"][value="1"]'); await player.waitForFunction(() => !document.querySelector('#enter-world').disabled); await player.click('#enter-world'); await settled(player);
  };
  const leave = async player => { await player.click('#leave-world'); await player.waitForFunction(() => document.querySelector('#entry-status').textContent.includes('퇴장 저장을 확정했다')); await player.waitForFunction(() => !document.querySelector('#refresh-characters').disabled); };
  const moveTo = async (player, x) => {
    await player.bringToFront(); await player.locator('.world-viewport').focus();
    const current = await player.evaluate(() => window.sirupSagaMovement.authoritativeState.x / 256);
    if (Math.abs(current - x) > 10) { const key = current > x ? 'ArrowLeft' : 'ArrowRight'; await player.keyboard.down(key); try { await player.waitForFunction(({ x, left }) => left ? window.sirupSagaMovement.authoritativeState.x / 256 <= x : window.sirupSagaMovement.authoritativeState.x / 256 >= x, { x, left: key === 'ArrowLeft' }, { timeout: 15000 }); } finally { await player.keyboard.up(key); } }
    await player.locator('#ability-status').click(); await player.waitForFunction(() => window.sirupSagaMovement.authoritativeState.vx === 0);
  };
  const cast = async (player, id, targets = [], prepared = false) => {
    await player.bringToFront(); if (!prepared) await player.waitForFunction(() => window.sirupSagaAbility?.snapshot && window.sirupSagaAbility.snapshot.cooldowns.length === 0 && !window.sirupSagaAbility.loading, undefined, { timeout: 5000 }); await settled(player); await player.selectOption('#ability-skill', String(id)); await player.selectOption('#ability-targets', targets);
    if (targets.length) { const direction = await player.evaluate(handle => { const [slot, generation] = handle.split(':').map(Number), target = window.sirupSagaWorld.actors.find(actor => actor.slot === slot && actor.generation === generation); if (!target) throw new Error('타격 직전 대상 generation이 사라졌다.'); return target.x >= window.sirupSagaMovement.authoritativeState.x / 256 ? '1' : '-1'; }, targets[0]); await player.selectOption('#ability-direction', direction); }
    const before = (await state(player)).ability.lastResult?.operationId; await player.click('#ability-cast');
    await checkpoint(stage + '-result');
    await player.waitForFunction(before => window.sirupSagaAbility?.lastResult?.operationId !== before && ['Committed', 'Rejected'].includes(window.sirupSagaAbility.lastResult?.status), before, { timeout: 15000 }); await settled(player);
    return (await state(player)).ability.lastResult;
  };
  const cancelBuff = async (player, skillId) => {
    await player.waitForFunction(() => window.sirupSagaAbility?.snapshot && window.sirupSagaAbility.snapshot.cooldowns.length === 0 && !window.sirupSagaAbility.loading, undefined, { timeout: 5000 }); await settled(player);
    const buff = (await state(player)).ability.snapshot.buffs.find(buff => buff.skillId === skillId); if (!buff) return;
    await player.locator(`[data-buff-instance="${buff.instanceId}"] button`).click(); await settled(player);
    assert(!(await state(player)).ability.snapshot.buffs.some(value => value.instanceId === buff.instanceId), '명시 버프 해제가 원자 상태에 반영되지 않았다.');
  };
  const equip = async (player, itemId) => {
    await settled(player); const items = (await state(player)).inventory.items, current = items.find(item => item.slot === -11);
    if (current?.itemId === itemId) return;
    if (current) { await player.locator(`#equipment-grid [data-instance="${current.instanceId}"]`).click(); await player.click('#inventory-unequip'); await settled(player); }
    const target = (await state(player)).inventory.items.find(item => item.itemId === itemId && item.slot > 0); assert(target, '직업별 실제 무기 fixture가 없다.');
    await player.click('[data-inventory-category="1"]'); await player.locator(`#inventory-grid [data-instance="${target.instanceId}"]`).click(); await player.selectOption('#inventory-equip-slot', '-11'); await player.click('#inventory-equip'); await settled(player);
  };
  const awaitReleased = async (player, id) => {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) { if (await player.evaluate(async id => { const response = await fetch('/api/worlds/1/characters'); return response.ok && (await response.json()).some(character => character.characterId === id && !character.isActive); }, id)) return; await player.waitForTimeout(100); }
    throw new Error('끊긴 동일 캐릭터의 저장 반납을 확정하지 못했다.');
  };
  try {
    for (const credentials of prepared) {
      let player;
      for (const context of page.context().browser().contexts()) for (const candidate of context.pages()) if (await candidate.evaluate(role => window.__sirupAbilityRole === role, credentials.role).catch(() => false)) player = candidate;
      assert(player, '준비된 능력 브라우저가 없다.'); player.on('pageerror', error => errors.push(error.message.split('\n')[0]));
      const proxy = { sequence: 0, offset: 0, queries: 0, suppress: false, suppressNextUse: false, dropUse: false, holdFull: false, replies: [] }; players.push({ page: player, credentials, proxy });
      await player.routeWebSocket('**/ws', route => {
        const server = route.connectToServer(); proxy.sequence = 0; proxy.offset = 0; let outgoing = Promise.resolve(), incoming = Promise.resolve();
        const decode = (message, name) => player.evaluate(async ({ bytes, name }) => { const { decodePacket } = await import('/src/generated/protocol/PacketContract.ts'); const packet = decodePacket(new Uint8Array(bytes).buffer); return (await import(`/src/generated/protocol/${name}.ts`))[name].deserialize(packet.body); }, { bytes: [...message], name });
        proxy.disconnect = async () => { await server.close({ code: 1000, reason: 'verification reconnect' }); await route.close({ code: 1000, reason: 'verification reconnect' }); };
        route.onMessage(message => { outgoing = outgoing.then(async () => {
          if (typeof message === 'string') { server.send(message); return; }
          const header = new DataView(message.buffer, message.byteOffset, message.byteLength), id = header.getUint16(4, true);
          if (id === 42 && proxy.dropUse) { proxy.dropUse = false; proxy.offset--; return; }
          header.setUint32(8, header.getUint32(8, true) + proxy.offset, true); proxy.sequence = header.getUint32(8, true);
          if (id === 42) { proxy.use = message.constructor.from(message); proxy.lastUse = await decode(message, 'AbilityUse'); if (proxy.suppressNextUse) { proxy.suppressNextUse = false; proxy.suppress = true; } }
          if (id === 43) { proxy.queries++; proxy.lastQuery = await decode(message, 'AbilityQuery'); }
          server.send(message);
        }).catch(error => errors.push(error.message.split('\n')[0])); });
        server.onMessage(message => { incoming = incoming.then(async () => {
          if (typeof message !== 'string') {
            const id = new DataView(message.buffer, message.byteOffset, message.byteLength).getUint16(4, true);
            if (id === 7) proxy.sessionGeneration = (await decode(message, 'AuthResult')).sessionGeneration;
            if (id === 46) { const result = await decode(message, 'AbilityResult'); proxy.replies.push(result); if (proxy.replies.length > 64) proxy.replies.shift(); }
            if (id === 45 && proxy.holdFull) { proxy.holdFull = false; await player.waitForTimeout(300); proxy.held = await player.evaluate(() => ({ ability: window.sirupSagaAbility.snapshot, inventory: window.sirupSagaInventory.snapshot, hud: document.querySelector('#combat-hud').textContent, points: document.querySelector('#ability-points').textContent, buffs: document.querySelector('#ability-buffs').textContent })); await player.waitForTimeout(700); }
            if (proxy.suppress && [22, 29, 30, 45, 46, 47].includes(id)) return;
          }
          route.send(message);
        }).catch(error => errors.push(error.message.split('\n')[0])); });
        proxy.replay = async () => { outgoing = outgoing.then(() => { const message = proxy.use.constructor.from(proxy.use); proxy.offset++; new DataView(message.buffer, message.byteOffset, message.byteLength).setUint32(8, ++proxy.sequence, true); server.send(message); }); await outgoing; };
        proxy.castUnsupported = async skillId => {
          const operationId = await player.evaluate(() => crypto.randomUUID());
          const bytes = await player.evaluate(async ({ skillId, operationId, generation }) => {
            const { AbilityUse } = await import('/src/generated/protocol/AbilityUse.ts'), { AbilityInputIntent } = await import('/src/generated/protocol/AbilityInputIntent.ts'), { encodePacket, PacketId } = await import('/src/generated/protocol/PacketContract.ts');
            const snapshot = window.sirupSagaAbility.authoritativeSnapshot, inventory = window.sirupSagaInventory.snapshot, baseline = window.sirupSagaWorld.baseline;
            const intent = Object.assign(new AbilityInputIntent(), { operationId, action: 2, skillId, castSequence: snapshot.lastCastSequence + 1n, direction: 1, targets: [], expectedStatsRevision: inventory.stats.statsRevision, expectedInventoryRevision: inventory.revision, expectedSkillRevision: snapshot.skillRevision, expectedEffectRevision: snapshot.effectRevision });
            const use = Object.assign(new AbilityUse(), { intent, mapId: baseline.mapId, baselineId: baseline.baselineId, ownerEpoch: baseline.ownerEpoch, sessionGeneration: generation });
            return [...encodePacket(PacketId.AbilityUse, 1, BigInt(Date.now()), AbilityUse.serialize(use))];
          }, { skillId, operationId, generation: proxy.sessionGeneration });
          outgoing = outgoing.then(() => { const message = proxy.use.constructor.from(bytes); proxy.offset++; new DataView(message.buffer, message.byteOffset, message.byteLength).setUint32(8, ++proxy.sequence, true); server.send(message); }); await outgoing;
          const deadline = Date.now() + 10000; while (!proxy.replies.some(reply => reply.operationId === operationId && reply.status === 'Rejected') && Date.now() < deadline) await player.waitForTimeout(100);
          return proxy.replies.find(reply => reply.operationId === operationId);
        };
      });
      await player.reload(); await player.bringToFront(); await player.waitForFunction(() => Boolean(window.sirupSagaInspector)); await player.fill('#account-name', credentials.username); await player.fill('#account-password', credentials.password); await player.locator('#account-form button[type="submit"]').click(); await player.waitForFunction(() => !document.querySelector('#world-controls').hidden);
      await enter(player, credentials.characters[0].characterId);
    }
    const first = players[0].page, second = players[1].page, proxy = players[0].proxy;
    await first.bringToFront();
    const publicBoundary = await first.evaluate(async () => (await import('/scripts/ability-presentation-contract.js')).verifyAbilityPresentation());
    const movementBoundary = await first.evaluate(async () => (await import('/scripts/movement-recovery-contract.js')).verifyMovementRecovery());
    await checkpoint('ability-ap-unknown-query'); const initial = await state(first);
    proxy.dropUse = true; await first.selectOption('#ability-stat', '0'); await first.fill('#ability-ap-amount', '1'); await first.click('#ability-ap');
    await first.waitForFunction(() => window.sirupSagaAbility.lastResult?.status === 'NotFound', undefined, { timeout: 15000 });
    const unknown = (await state(first)).ability.pending.operationId; await first.click('#ability-retry'); await settled(first); assert((await state(first)).ability.lastResult.operationId === unknown, 'AP 재시도가 원래 ID를 버렸다.');
    const allocated = await state(first); assert(allocated.inventory.stats.ap === initial.inventory.stats.ap - 1 && allocated.ability.snapshot.baseStats.strength === initial.ability.snapshot.baseStats.strength + 1, `AP의 기본치·유효치·잔액이 수렴하지 않았다: ap ${initial.inventory.stats.ap}→${allocated.inventory.stats.ap}, str ${initial.ability.snapshot.baseStats.strength}→${allocated.ability.snapshot.baseStats.strength}(권위 ${allocated.ability.authoritativeSnapshot?.baseStats?.strength}), result ${allocated.ability.lastResult?.status}/${allocated.ability.lastResult?.code}`);
    await proxy.replay(); await first.waitForTimeout(300); assert((await state(first)).inventory.stats.ap === allocated.inventory.stats.ap, '같은 AP operation을 중복 분배했다.');
    await checkpoint('ability-four-revision-atomic'); proxy.holdFull = true; await first.selectOption('#ability-skill', '1000001'); await first.fill('#ability-sp-amount', '1'); await first.click('#ability-sp'); await settled(first);
    assert(proxy.held && proxy.held.inventory.stats.sp === allocated.inventory.stats.sp && proxy.held.ability.skillRevision === allocated.ability.snapshot.skillRevision, '지연 AbilityFull 전에 새 SP·수동 능력이 부분 표시됐다.');
    const learnedPassive = await state(first); assert(learnedPassive.inventory.stats.sp === allocated.inventory.stats.sp - 1 && learnedPassive.inventory.stats.hp === allocated.inventory.stats.hp && learnedPassive.ability.snapshot.skills.find(skill => skill.skillId === 1000001).level === allocated.ability.snapshot.skills.find(skill => skill.skillId === 1000001).level + 1, 'HP passive 학습 level·SP·현재 HP가 수렴하지 않았다.'); verified.add(1000001);
    await first.selectOption('#ability-stat', '4'); await first.click('#ability-ap'); await settled(first); const passive = await state(first);
    assert(passive.inventory.stats.maxHp > learnedPassive.inventory.stats.maxHp && passive.inventory.stats.hp === learnedPassive.inventory.stats.hp, '배운 HP 증가를 최대 HP AP 분배에 반영하지 못하거나 현재 HP를 자동 회복했다.');
    await first.fill('#ability-ap-amount', '100'); await first.click('#ability-ap'); await settled(first); assert(!(await state(first)).ability.lastResult.accepted && (await state(first)).inventory.stats.ap === passive.inventory.stats.ap, 'AP 부족 거절이 상태를 일부 변경했다.'); await first.fill('#ability-ap-amount', '1');
    const pack = await first.evaluate(async () => (await (await fetch('/api/content/rules/abilities')).json()));
    const representativeIds = [1001,1002,1000001,1001003,1101007,1301007,2000001,2001002,2001005,2111003,2301002,2311001,2311003,2311006,3101004,3101005,4001003,4001334,4001344,4101004];
    const definitions = pack.skills.filter(skill => representativeIds.includes(skill.skillId)); assert(definitions.length === 20 && pack.skills.length >= 146, '대표 스킬 카드 범위가 달라졌다.');
    for (const character of players[0].credentials.characters.filter(character => character.job !== 0)) {
      await checkpoint('ability-job-' + character.job);
      if (character.characterId !== players[0].credentials.characters[0].characterId) { await leave(first); await enter(first, character.characterId); }
      const lineage = pack.jobLineage[String(character.job)], supported = definitions.filter(skill => lineage.includes(skill.jobId));
      for (const skill of supported.filter(skill => !verified.has(skill.skillId) && [0,4,5,6,7,8].includes(skill.effect))) {
        await checkpoint('ability-job-' + character.job + '-skill-' + skill.skillId);
        if (skill.runtimeSupported === false) {
          await first.waitForFunction(() => window.sirupSagaAbility.snapshot.cooldowns.length === 0); await settled(first); await first.selectOption('#ability-skill', String(skill.skillId));
          assert(await first.locator('#ability-cast').isDisabled() && (await first.locator('#ability-skill option:checked').textContent()).includes('실행 미지원'), '미지원 스킬을 사용 가능한 카드로 표시했다.');
          const unchanged = value => JSON.stringify({ hp: value.inventory.stats.hp, mp: value.inventory.stats.mp, mesos: value.inventory.stats.mesos, inventoryRevision: value.ability.snapshot.inventoryRevision, statsRevision: value.ability.snapshot.statsRevision, skillRevision: value.ability.snapshot.skillRevision, effectRevision: value.ability.snapshot.effectRevision, sequence: value.ability.snapshot.lastCastSequence, cooldowns: value.ability.snapshot.cooldowns }, (_, field) => typeof field === 'bigint' ? String(field) : field);
          const before = await state(first), reply = await players[0].proxy.castUnsupported(skill.skillId); await settled(first);
          assert(reply?.status === 'Rejected' && !reply.accepted && reply.code === 'ability_data_missing' && unchanged(await state(first)) === unchanged(before), '미지원 스킬의 서버 거절이 비용·revision·sequence·cooldown을 바꿨다.'); guarded.add(skill.skillId); continue;
        }
        if (skill.effect === 0) { const before = await state(first); await first.selectOption('#ability-skill', String(skill.skillId)); await first.fill('#ability-sp-amount', '1'); await first.click('#ability-sp'); await settled(first); assert((await state(first)).ability.lastResult.accepted && (await state(first)).inventory.stats.mp === before.inventory.stats.mp, 'MP passive 학습이 실패하거나 자동 회복했다.'); }
        else { const before = await state(first), reply = await cast(first, skill.skillId); assert(reply.accepted, '대표 스킬 사용이 거절됐다: ' + skill.skillId + '/' + reply.code);
          if (skill.skillId === 2311001) {
            const after = await state(first), level = skill.levels.find(level => level.level === before.ability.snapshot.skills.find(learned => learned.skillId === skill.skillId).level);
            assert(level && after.inventory.stats.mp === before.inventory.stats.mp - level.mpCost && after.inventory.stats.hp === before.inventory.stats.hp && after.inventory.stats.mesos === before.inventory.stats.mesos && after.ability.snapshot.lastCastSequence === before.ability.snapshot.lastCastSequence + 1n && (after.ability.snapshot.ailments ?? []).length === 0, '질병 없는 Dispel이 정상 MP 비용·한 번의 cast sequence·질병 상태에 수렴하지 않았다.');
            dispelUnrestrictedCastCost = true;
          }
          if (skill.effect === 4) { assert((await state(first)).ability.snapshot.buffs.some(buff => buff.skillId === skill.skillId), '확정 버프를 설치하지 못했다.');
            if (skill.skillId === 1301007) assert((await state(first)).inventory.stats.hp === before.inventory.stats.hp && (await state(first)).inventory.stats.maxHp > before.inventory.stats.maxHp, 'HyperBody가 최대치만 변경하는 계약을 위반했다.');
            if (skill.skillId === 1001) { await first.waitForFunction(hp => window.sirupSagaInventory.snapshot.stats.hp > hp, before.inventory.stats.hp, { timeout: 3000 }); }
            if (skill.skillId === 4101004) { await first.waitForFunction(() => window.sirupSagaMovement?.effectRevision === window.sirupSagaAbility.snapshot.effectRevision && !window.sirupSagaMovement.waitingAbility && window.sirupSagaMovement.modifiers.speedPercent > 100); await first.screenshot({ path: 'C:/github_dev/SirupSaga/.runtime/P08-haste-buff.png', fullPage: true }); await first.waitForFunction(() => !window.sirupSagaAbility.snapshot.buffs.some(buff => buff.skillId === 4101004), undefined, { timeout: 15000 }); await settled(first); assert((await state(first)).movement.modifiers.speedPercent === 100, '하스트 만료 뒤 서버 modifier가 기본값으로 돌아오지 않았다.'); }
            else await cancelBuff(first, skill.skillId);
          }
          if (skill.effect === 7 || skill.effect === 8) { await first.waitForFunction(kind => window.sirupSagaWorld.actors.some(actor => actor.kind === kind), skill.effect === 7 ? 4 : 5); await first.screenshot({ path: 'C:/github_dev/SirupSaga/.runtime/P08-' + (skill.effect === 7 ? 'summon' : 'mist') + '.png', fullPage: true }); }
        }
        verified.add(skill.skillId);
      }
      const attacks = supported.filter(skill => !verified.has(skill.skillId) && [1,2,3].includes(skill.effect));
      if (attacks.length) {
        await checkpoint('ability-job-' + character.job + '-attack-descend');
        if (await first.evaluate(() => window.sirupSagaMovement.authoritativeState.footholdId === 3)) {
          await moveTo(first, 600); await settled(first); await first.locator('.world-viewport').focus();
          await first.waitForFunction(() => document.hasFocus() && document.activeElement?.classList.contains('world-viewport') && !window.sirupSagaMovement.waitingAbility);
          await first.keyboard.down('ArrowDown'); await first.keyboard.down('Space');
          try { await first.waitForFunction(() => window.sirupSagaMovement.authoritativeState.dropRemaining > 0 || window.sirupSagaMovement.authoritativeState.footholdId === 1, undefined, { timeout: 5000 }); }
          finally { await first.keyboard.up('Space'); await first.keyboard.up('ArrowDown'); }
        }
        await first.waitForFunction(() => window.sirupSagaMovement.authoritativeState.footholdId === 1);
        for (const skill of attacks) {
          await checkpoint('ability-job-' + character.job + '-attack-' + skill.skillId);
          if (character.job === 410) { const type = skill.skillId === 4001344 ? 147 : 133; const item = (await state(first)).inventory.items.find(item => Math.floor(item.itemId / 10000) === type); assert(item, '도적 실제 무기가 없다.'); await equip(first, item.itemId); }
          await first.waitForFunction(() => window.sirupSagaAbility?.snapshot && window.sirupSagaAbility.snapshot.cooldowns.length === 0 && !window.sirupSagaAbility.loading, undefined, { timeout: 5000 }); await settled(first);
          await checkpoint('ability-job-' + character.job + '-attack-' + skill.skillId + '-target-visible');
          // 몹은 이전 캐릭터를 추격해 현재 플레이어의 AOI 밖에 있을 수 있다.
          // 실제 키 입력으로 맵 양쪽을 탐색한 뒤 서버가 게시한 살아 있는 handle만 사용한다.
          const search = await first.evaluate(() => { const map = window.sirupSagaInspector.preview.maps.find(map => map.mapId === window.sirupSagaWorld.baseline.mapId); return [map.bounds.x + map.bounds.width / 4, map.bounds.x + map.bounds.width * 3 / 4]; });
          for (const x of search) {
            if (await first.evaluate(() => window.sirupSagaWorld.actors.some(actor => actor.kind === 3 && actor.hp > 0))) break;
            await moveTo(first, x);
          }
          await first.waitForFunction(() => window.sirupSagaWorld.actors.some(actor => actor.kind === 3 && actor.hp > 0), undefined, { timeout: 15000 });
          const mob = await first.evaluate(() => window.sirupSagaWorld.actors.find(actor => actor.kind === 3 && actor.hp > 0)); assert(mob, '공격 대상 몹이 없다.');
          await checkpoint('ability-job-' + character.job + '-attack-' + skill.skillId + '-approach');
          await moveTo(first, Math.max(-460, Math.min(1100, mob.x - 70))); const pose = (await state(first)).movement.authoritativeState;
          const target = await first.evaluate(() => window.sirupSagaWorld.actors.find(actor => actor.kind === 3)); assert(target, '공격 준비 중 실제 몹 handle이 사라졌다.');
          await first.selectOption('#ability-direction', pose.x / 256 > target.x ? '-1' : '1'); const reply = await cast(first, skill.skillId, [`${target.slot}:${target.generation}`], true); assert(reply.accepted, '직업별 실제 타격이 거절됐다: ' + skill.skillId + '/' + reply.code); verified.add(skill.skillId);
          if (skill.skillId === 4001344) {
            const before = await state(first), projectile = before.inventory.items.find(item => item.itemId === 2070000); assert(projectile, '럭키 세븐의 실제 표창 소비가 없다.');
            await first.click('[data-inventory-category="2"]'); await first.locator(`#inventory-grid [data-instance="${projectile.instanceId}"]`).click(); await first.fill('#inventory-quantity', String(projectile.quantity)); await first.click('#inventory-drop'); await settled(first);
            await first.waitForFunction(() => !window.sirupSagaAbility.snapshot.cooldowns.some(cooldown => cooldown.skillId === 4001344), undefined, { timeout: 5000 });
            const noBullets = await state(first), rejected = await cast(first, skill.skillId, []);
            assert(!rejected.accepted && (await state(first)).inventory.stats.mp === noBullets.inventory.stats.mp, '표창 부족 거절이 MP를 부분 소비했다.');
          }
        }
      }
    }
    assert(verified.size + guarded.size === 20 && guarded.size === definitions.filter(skill => skill.runtimeSupported === false).length, '대표 스킬 20개 실행 또는 명시적인 미지원 거절이 모두 관측되지 않았다.');
    await checkpoint('ability-first-and-second-job'); await leave(first); const beginner = players[0].credentials.characters.find(character => character.job === 0); await enter(first, beginner.characterId);
    const jobActor = await first.evaluate(() => window.sirupSagaWorld.actors.find(actor => actor.contentId === 'npc:1022000')); assert(jobActor, '원본 전직 NPC가 없다.'); await moveTo(first, 400); await first.selectOption('#npc-target', `${jobActor.slot}:${jobActor.generation}`); await first.click('#npc-open');
    const npcReady = () => first.waitForFunction(() => !window.sirupSagaNpc.loading && !window.sirupSagaNpc.ownPending && !window.sirupSagaInventory.npcPresentation && window.sirupSagaNpc.snapshot);
    await npcReady(); await first.locator('[data-npc-action="0"]').click(); await npcReady(); await first.locator('[data-npc-action="2"]').click(); await npcReady(); await settled(first); assert((await state(first)).inventory.stats.job === 100, '첫 전직의 원본 SetJob 효과가 화면에 수렴하지 않았다.');
    for (let step = 0; step < 3 && await first.locator('[data-npc-action="0"]').count(); step++) { await first.locator('[data-npc-action="0"]').click(); await npcReady(); }
    await first.selectOption('#npc-target', `${jobActor.slot}:${jobActor.generation}`); await first.click('#npc-open'); await npcReady(); await first.locator('[data-npc-action="0"]').click(); await npcReady(); await first.selectOption('#npc-choice', '3'); await first.locator('[data-npc-action="4"]').click(); await npcReady(); await first.selectOption('#npc-choice', '0'); await first.locator('[data-npc-action="4"]').click(); await npcReady(); await first.locator('[data-npc-action="2"]').click(); await npcReady(); await settled(first); assert((await state(first)).inventory.stats.job === 110, '두 번째 전직을 정상 선택하지 못했다.');
    for (let step = 0; step < 3 && await first.locator('[data-npc-action="0"]').count(); step++) { await first.locator('[data-npc-action="0"]').click(); await npcReady(); }
    await first.screenshot({ path: 'C:/github_dev/SirupSaga/.runtime/P08-job-stats.png', fullPage: true });
    await checkpoint('ability-pending-reconnect'); await leave(first); const primary = players[0].credentials.characters[0]; await enter(first, primary.characterId); await first.selectOption('#ability-stat', '1'); proxy.suppressNextUse = true; await first.click('#ability-ap');
    const deadline = Date.now() + 10000; while (!proxy.replies.some(result => result.operationId === proxy.lastUse?.intent.operationId && result.status === 'Committed') && Date.now() < deadline) await first.waitForTimeout(100);
    const operation = proxy.lastUse?.intent.operationId; assert(operation && proxy.replies.some(result => result.operationId === operation && result.status === 'Committed'), '미확정 AP 원래 작업의 실제 확정이 없다.');
    await proxy.disconnect(); await awaitReleased(first, primary.characterId); proxy.suppress = false; await enter(first, primary.characterId); assert(proxy.lastQuery?.intent.operationId === operation && (await state(first)).ability.lastResult.operationId === operation, '동일 캐릭터 재접속이 원래 AP 작업을 fresh fence로 조회하지 않았다.');
    await first.selectOption('#ability-skill', '1001003'); await first.click('#ability-bind'); await first.locator('.world-viewport').focus(); await first.keyboard.down('1'); await first.keyboard.down('1'); await first.keyboard.up('1'); await settled(first);
    assert((await state(first)).ability.snapshot.buffs.some(buff => buff.skillId === 1001003), '실제 모험 화면 숫자 단축키가 버프를 사용하지 못했다.');
    await first.screenshot({ path: 'C:/github_dev/SirupSaga/.runtime/P08-skill-window.png', fullPage: true });
    await cancelBuff(first, 1001003); await first.waitForFunction(() => window.sirupSagaAbility.snapshot.cooldowns.length === 0, undefined, { timeout: 5000 }); await settled(first);
    await leave(first); const durable = await first.evaluate(async id => (await (await fetch(`/api/characters/${id}/ability-state`)).json()), primary.characterId);
    await page.evaluate(saved => { window.__sirupAbilityRestart = saved; }, { ...players[0].credentials, characterId: primary.characterId, durable });
    await leave(second); for (const player of [first, second]) { await player.waitForFunction(() => !document.querySelector('#logout-account').disabled); await player.click('#logout-account'); await player.waitForFunction(() => document.querySelector('#world-controls').hidden); }
    assert(errors.length === 0, '실제 능력 UI에 오류가 있다: ' + errors.join(' | '));
    return { publicBoundary, movementBoundary, abilitiesRuleVersion: pack.ruleVersion, provisionalSkillsExecuted: [...verified].sort((a,b) => a-b), unsupportedSkillsGuarded: [...guarded], unsupportedSkillUiAndServerCostGuard: guarded.size > 0, dispelUnrestrictedCastCost, totalSkillCards: pack.skills.length, executableSkillCards: pack.skills.filter(skill => skill.runtimeSupported !== false && skill.evidenceStatus !== 'missing' && skill.levels.length === skill.maximumLevel).length, unsupportedSkillCards: pack.skills.filter(skill => skill.runtimeSupported === false).length, missingSkillCards: pack.skills.filter(skill => skill.evidenceStatus === 'missing').length, firstAndSecondJobUi: true, apSpSameId: true, fourRevisionAtomic: true, buffCancelAndExpiry: true, recoveryTick: true, hasteAck: true, summonMistActors: true, currentSessionQuery: true, hotkey: true, savedLeave: true };
  } catch (error) {
    const diagnostic = []; for (const player of players) diagnostic.push(await player.page.evaluate(() => ({ entry: document.querySelector('#entry-status')?.textContent, ability: { loading: window.sirupSagaAbility?.loading, ownPending: window.sirupSagaAbility?.ownPending, status: window.sirupSagaAbility?.lastResult?.status, code: window.sirupSagaAbility?.lastResult?.code, skill: window.sirupSagaAbility?.pending?.skillId, cooldowns: window.sirupSagaAbility?.snapshot?.cooldowns.map(cooldown => cooldown.skillId), selectedSkill: document.querySelector('#ability-skill')?.value, castDisabled: document.querySelector('#ability-cast')?.disabled, revisions: window.sirupSagaAbility?.snapshot && [String(window.sirupSagaAbility.snapshot.inventoryRevision), String(window.sirupSagaAbility.snapshot.statsRevision), String(window.sirupSagaAbility.snapshot.skillRevision), String(window.sirupSagaAbility.snapshot.effectRevision)] }, movement: window.sirupSagaMovement && { x: window.sirupSagaMovement.authoritativeState?.x, y: window.sirupSagaMovement.authoritativeState?.y, footholdId: window.sirupSagaMovement.authoritativeState?.footholdId, climbingId: window.sirupSagaMovement.authoritativeState?.climbingId, waitingAbility: window.sirupSagaMovement.waitingAbility, focused: document.hasFocus(), viewportFocused: document.activeElement?.classList.contains('world-viewport') }, mobs: window.sirupSagaWorld?.actors.filter(actor => actor.kind === 3).map(actor => ({ slot: actor.slot, generation: actor.generation, x: actor.x, y: actor.y, hp: actor.hp })), hp: window.sirupSagaInventory?.snapshot?.stats.hp })).catch(() => ({ unavailable: true })));
    const wire = players.map(player => { const intent = player.proxy.lastUse?.intent; const reply = player.proxy.replies.findLast(reply => reply.operationId === intent?.operationId); return intent ? { action: intent.action, skill: intent.skillId, expected: [String(intent.expectedInventoryRevision), String(intent.expectedStatsRevision), String(intent.expectedSkillRevision), String(intent.expectedEffectRevision)], reply: reply && { code: reply.code, status: reply.status, revisions: [String(reply.inventoryRevision), String(reply.statsRevision), String(reply.skillRevision), String(reply.effectRevision)] } } : {}; });
    throw new Error('P08_BROWSER_DIAGNOSTIC:' + JSON.stringify({ stage, error: error.message.split('\n')[0], pageErrors: errors, diagnostic, wire }));
  } finally { for (const player of players) await player.page.context().close(); }
}
