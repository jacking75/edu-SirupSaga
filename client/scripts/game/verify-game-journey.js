// 정식 클라이언트 E2E 여정(CL28 작성, CL30 실행). playwright-cli `run-code`로 실행하는 page 함수다(DbTool `verify-<db>-game-runtime`).
// 전제: `vite --mode verification`(window.sirupSagaGame·data-testid), 로컬 API/Gateway/GameNode, 빈 격리 DB.
//
// 흐름(플레이어 A, 파티·교환은 두 번째 브라우저 문맥의 플레이어 B와):
//   신규 계정 → 캐릭터 생성 → 채널 1 선택 → 입장(숲 마을) → 동쪽 포탈로 사냥터 → 사냥·줍기 → 레벨업 → 장비 벗기·다시 입기 →
//   마을로 돌아와 NPC 퀘스트(로저 퀘스트 2 시작) → 상점 구매 → 파티(만들기·초대·수락) → 교환(메소 1 올리기·잠금·확정) →
//   채널 2로 변경 → 새로고침 후 재접속(레벨·장비·퀘스트 유지)
// 각 단계는 화면 조작(클릭·키)으로 행동하고 서버 확정 결과(window.sirupSagaGame snapshot)와 화면 요소를 함께 확인한다.
// 시각 회귀(CL28 3번): 대표 장면을 `.runtime/visual/current/<이름>.png`로 저장한다. 비교는 compare-visual.mjs가 한다.
// 실패하면 GAME_JOURNEY_FAILED:{단계, 오류, 상태 요약} JSON으로 던진다. 비밀번호·ticket은 출력하지 않는다.
async page => {
  // run-code 환경에는 URL·setTimeout 전역이 없다. 주소는 문자열로, 대기는 page.waitForTimeout으로 한다.
  const origin = page.url().match(/^https?:\/\/[^/]+/)[0];
  const runId = Date.now().toString(36).slice(-6);
  const stamp = () => new Date().toISOString();
  const results = [];
  let stage = 'start';
  const pass = (name, detail = {}) => results.push({ stage: name, ok: true, at: stamp(), ...detail });
  const sleep = ms => page.waitForTimeout(ms);
  const shotDir = '.runtime/visual/current';
  const shot = async (p, name) => { await p.screenshot({ path: `${shotDir}/${name}.png` }); };
  const G = (p, key) => p.evaluate(k => window.sirupSagaGame?.[k], key);
  const scene = p => p.evaluate(() => window.sirupSagaGame?.scene);
  const waitScene = (p, name, timeout = 60000) => p.waitForFunction(n => window.sirupSagaGame?.scene === n, name, { timeout });
  const tid = id => `[data-testid="${id}"]`;
  const click = (p, id) => p.click(tid(id));
  const level = async p => (await G(p, 'combat'))?.stats?.level ?? 0;
  const mesos = async p => BigInt((await G(p, 'combat'))?.stats?.mesos ?? '0');
  const mapId = async p => (await G(p, 'world'))?.baseline?.mapId;
  const pose = async p => (await G(p, 'self'))?.pose;
  const preview = await page.evaluate(() => fetch('/api/content/preview').then(r => r.json()));
  const mapOf = id => preview.maps.find(m => m.mapId === id);

  // 키를 누르고 있다가 목표 x에 들면 뗀다(서버 이동 tick 50ms, 걷기 125px/s)
  async function moveTo(p, x, tolerance = 14, timeout = 20000) {
    const end = Date.now() + timeout;
    let held;
    try {
      while (Date.now() < end) {
        const current = await pose(p);
        if (!current) { await sleep(100); continue; }
        const dx = x - current.x;
        if (Math.abs(dx) <= tolerance) return current;
        const key = dx > 0 ? 'ArrowRight' : 'ArrowLeft';
        if (held !== key) { if (held) await p.keyboard.up(held); await p.keyboard.down(key); held = key; }
        await sleep(40);
      }
      throw new Error(`moveTo ${x} timeout`);
    } finally { if (held) await p.keyboard.up(held); }
  }

  async function usePortal(p, toMapId) {
    const from = await mapId(p);
    const map = mapOf(from);
    const portal = map.portals.find(value => value.targetMapId === toMapId && value.kind !== 'spawn');
    if (!portal) throw new Error(`map ${from} has no portal to ${toMapId}`);
    await moveTo(p, portal.x, 10);
    for (let attempt = 0; attempt < 5 && (await mapId(p)) === from; attempt++) {
      await p.keyboard.press('ArrowUp');
      await sleep(1500);
    }
    await p.waitForFunction(id => window.sirupSagaGame?.world?.baseline?.mapId === id && !window.sirupSagaGame.world.loading, toMapId, { timeout: 30000 });
    await waitScene(p, 'field');
  }

  // 사다리를 타고 y(위쪽 발판)까지 오른다
  async function climb(p, ladderX, targetY) {
    await moveTo(p, ladderX, 6);
    await p.keyboard.down('ArrowUp');
    try { await p.waitForFunction(y => (window.sirupSagaGame?.self?.pose?.y ?? 1e9) <= y + 1 && window.sirupSagaGame.self.pose.grounded, targetY, { timeout: 15000 }); }
    finally { await p.keyboard.up('ArrowUp'); }
  }


  // 쓰러졌으면 사망 확인 창의 확인으로 부활한다(마을로 간다). 부활했으면 true
  async function reviveIfDead(p) {
    const stats = await p.evaluate(() => window.sirupSagaGame?.combat?.stats);
    if (!stats || stats.hp !== 0) return false;
    await p.waitForSelector(tid('death-prompt'), { timeout: 15000 });
    const confirm = p.locator(`${tid('death-prompt')} button`).first();
    for (let i = 0; i < 40; i++) { if (await confirm.isEnabled().catch(() => false)) { await confirm.click(); break; } await sleep(500); }
    await p.waitForFunction(() => (window.sirupSagaGame?.combat?.stats?.hp ?? 0) > 0 && window.sirupSagaGame.scene === 'field' && !window.sirupSagaGame.world.loading, undefined, { timeout: 60000 });
    await sleep(800);
    return true;
  }
  // 열린 창·시스템 메뉴를 닫는다(Esc는 창이 없으면 시스템 메뉴를 연다)
  async function closeOverlays(p) {
    for (let i = 0; i < 6; i++) {
      const open = await p.evaluate(() => document.querySelectorAll('[data-testid^="window-"], [data-testid="system-menu"], [data-testid="npc-dialog"], [data-testid="npc-shop"]').length);
      if (!open) return;
      await p.keyboard.press('Escape'); await sleep(200);
    }
  }
  // 마을 NPC 단계는 마을 달팽이(NPC 발판 출현)에 쓰러질 수 있다. 쓰러지거나 실패하면 부활·창 닫기 뒤 단계를 다시 한다(최대 3번).
  async function retryStage(p, run) {
    for (let attempt = 1; ; attempt++) {
      try { return await run(); }
      catch (error) {
        const revived = await reviveIfDead(p).catch(() => false);
        await closeOverlays(p).catch(() => undefined);
        if (attempt >= 3) throw error;
        results.push({ stage, retry: attempt, revived, error: String(error?.message ?? error).split(String.fromCharCode(10))[0].slice(0, 200) });
      }
    }
  }

  async function enterAccount(p, username, characterName, { create }) {
    await p.goto(`${origin}/`);
    await p.waitForFunction(() => window.sirupSagaGame && document.querySelector('[data-testid="title-start"]'), undefined, { timeout: 60000 });
    await click(p, 'title-start');
    await waitScene(p, 'login');
    if (create) {
      await p.getByRole('button', { name: '계정 만들기' }).click();
      await p.fill(tid('login-id'), username);
      await p.fill(tid('login-password'), `Pw-${runId}-verify`);
      await p.check('form input[type="checkbox"]');
      await p.getByRole('button', { name: '만들기', exact: true }).click();
      await p.waitForSelector(tid('login-submit'), { timeout: 15000 });
    }
    await p.fill(tid('login-id'), username);
    await p.fill(tid('login-password'), `Pw-${runId}-verify`);
    if (create && p === page) await shot(p, 'login');
    await click(p, 'login-submit');
    await waitScene(p, 'world');
    await p.click('[data-testid^="world-"]:not([disabled])');
    await waitScene(p, 'channel');
    if (create && p === page) await shot(p, 'channel');
    await click(p, 'channel-1');
    await p.waitForFunction(() => window.sirupSagaGame?.session?.channelId === 1, undefined, { timeout: 15000 });
    await click(p, 'channel-next');
    await waitScene(p, 'character');
    if (create) {
      await p.getByRole('button', { name: '캐릭터 만들기' }).click();
      await waitScene(p, 'create');
      if (p === page) await shot(p, 'create');
      await p.fill(tid('create-name'), characterName);
      await click(p, 'create-submit');
      await waitScene(p, 'character');
    }
    await click(p, `character-${characterName}`);
    await p.waitForFunction(() => window.sirupSagaGame?.session?.characterId, undefined, { timeout: 15000 });
    if (create && p === page) await shot(p, 'character-select');
    await click(p, 'start-game');
    await waitScene(p, 'field', 90000);
    await p.waitForFunction(() => window.sirupSagaGame?.world?.baseline && !window.sirupSagaGame.world.loading && window.sirupSagaGame.self?.pose, undefined, { timeout: 30000 });
  }

  const nameA = `jA${runId}`, nameB = `jB${runId}`;
  let second;
  try {
    // ---- 1. 신규 계정·캐릭터·채널·입장 ----
    stage = 'register-create-enter';
    // 시각 회귀 스크린샷 크기를 고정한다(창 크기를 따르면 실행마다 크기가 달라 비교가 FAIL이 된다). B 문맥과 같은 1366×768이다.
    await page.setViewportSize({ width: 1366, height: 768 });
    await enterAccount(page, `ga${runId}`, nameA, { create: true });
    const startMap = await mapId(page);
    pass(stage, { mapId: startMap, channel: (await G(page, 'session')).channelId });
    await sleep(1500);
    await shot(page, 'town');

    // ---- 2. 사냥터로 이동·사냥·줍기·레벨업 ----
    stage = 'hunt-levelup';
    const town = 100000000, field = 100010000;
    if (startMap !== field) {
      if (startMap !== town) throw new Error(`unexpected start map ${startMap}`);
      await usePortal(page, field);
    }
    await sleep(1500);
    await shot(page, 'hunting');
    const level0 = await level(page);
    const mesos0 = await mesos(page);
    // 레벨 1 캐릭터는 약하다(공격 2, HP 50). 가장 약한 몹(mob:100100, HP 8·EXP 3)만 노리고, HP가 낮으면 퀵슬롯 HP 포션(Del)을 쓰고,
    // 쓰러지면 사망 확인 창(확인 → 부활)으로 살아나 사냥터로 돌아온다. 레벨 2까지 EXP 15(달팽이 5마리)다.
    const huntEnd = Date.now() + 1200000;
    const huntLog = [];
    let deaths = 0;
    // 상점 구매(최저가 50)와 교환(1)에 쓸 메소도 모은다(판매 단계 전에 살 수 있도록 사냥으로 모은다).
    const NEED_MESOS = 51n;
    let apLevel = level0;
    const apSpent = [];
    while ((await level(page)) <= level0 || (await mesos(page)) < NEED_MESOS) {
      // 레벨이 오르면 능력치 창(S)에서 AP를 모두 STR에 올린다(처치가 빨라진다. 능력치 창 조작 확인을 겸한다).
      const nowLevel = await level(page);
      if (nowLevel > apLevel && ((await G(page, 'combat'))?.stats?.hp ?? 0) > 0) {
        apLevel = nowLevel;
        await closeOverlays(page);
        await page.keyboard.press('s');
        await page.waitForSelector(tid('ap-strength'), { timeout: 10000 });
        const apOf = async () => Number(/(\d+)/.exec((await page.textContent(tid('stats-ap'))) ?? '')?.[1] ?? 0);
        for (let i = 0; i < 20 && (await apOf()) > 0; i++) {
          const left = await apOf();
          await page.click(tid('ap-strength'));
          await page.waitForFunction(([sel, n]) => Number(/(\d+)/.exec(document.querySelector(sel)?.textContent ?? '')?.[1] ?? 0) < n, [tid('stats-ap'), left], { timeout: 10000 });
        }
        apSpent.push({ level: nowLevel, ap: await apOf() });
        await closeOverlays(page);
      }
      if (Date.now() > huntEnd) throw new Error(`hunt goal not met in 1200s (level ${await level(page)}, mesos ${await mesos(page)}, deaths ${deaths}) ${JSON.stringify(huntLog.slice(-4))}`);
      const stats = (await G(page, 'combat'))?.stats;
      if (stats && stats.hp === 0) {
        deaths += 1;
        await reviveIfDead(page);
        if ((await mapId(page)) !== field) await usePortal(page, field);
        continue;
      }
      if (stats && stats.hp < stats.maxHp * 0.5) { await page.keyboard.press('Delete'); await sleep(300); }
      // 서버에 자연 HP 회복이 없어(CL30 확인) 쉬어도 소용이 없다. 쓰러지면 부활해 다시 사냥한다.
      const world = await G(page, 'world');
      const me = await pose(page);
      const mobs = world.actors.filter(a => a.kind === 3 && a.contentId === 'mob:100100' && a.hp > 0 && Math.abs(a.y - me.y) < 40);
      if (mobs.length === 0) {
        // 서쪽 연습길에서 입장·부활하면 동쪽으로 걸어 달팽이를 AOI 안에 둔다.
        if (me.x < -150) await moveTo(page, -130, 18, 15000).catch(() => undefined);
        else await sleep(500);
        continue;
      }
      const target = mobs.reduce((a, b) => (Math.abs(a.x - me.x) < Math.abs(b.x - me.x) ? a : b));
      const side = target.x > me.x ? -1 : 1;
      await moveTo(page, target.x + side * 46, 14, 8000).catch(() => undefined);
      await page.keyboard.press(target.x > (await pose(page)).x ? 'ArrowRight' : 'ArrowLeft');
      for (let i = 0; i < 4; i++) { await page.keyboard.press('Control'); await sleep(450); }
      for (let i = 0; i < 2; i++) { await page.keyboard.press('z'); await sleep(250); }
      const after = await page.evaluate(() => { const g = window.sirupSagaGame; return { pose: g.self?.pose, exp: g.combat?.stats?.exp, hp: g.combat?.stats?.hp, last: g.combat?.lastAttack, attacking: g.combat?.attacking }; });
      huntLog.push({ target: { slot: target.slot, x: target.x, y: target.y, hp: target.hp }, ...after });
    }
    pass(stage, { level: await level(page), deaths, apSpent, mesosGained: String((await mesos(page)) - mesos0) });

    // ---- 3. 장비 벗기·다시 입기 ----
    stage = 'equip';
    // 사냥터에 선 채로 착용을 바꾸면 그 사이 쓰러질 수 있다. 마을로 간 뒤 다른 단계처럼 실패하면 부활하고 다시 한다.
    let gear, moved;
    await retryStage(page, async () => {
    await reviveIfDead(page);
    if ((await mapId(page)) !== town) await usePortal(page, town);
    const equipped = (await G(page, 'inventory')).snapshot.items.filter(item => item.slot < 0);
    if (equipped.length === 0) throw new Error('no equipped item to toggle');
    gear = equipped.find(item => item.slot === -5) ?? equipped[0];
    await page.keyboard.press('e');
    await page.waitForSelector(tid(`equip-${-gear.slot}`), { timeout: 10000 });
    await page.dblclick(tid(`equip-${-gear.slot}`));
    await page.waitForFunction(id => window.sirupSagaGame.inventory.snapshot.items.find(i => i.instanceId === id)?.slot > 0, gear.instanceId, { timeout: 15000 });
    moved = (await G(page, 'inventory')).snapshot.items.find(item => item.instanceId === gear.instanceId);
    await page.keyboard.press('i');
    await page.waitForSelector(tid('bag-grid'), { timeout: 10000 });
    await shot(page, 'inventory');
    await page.dblclick(tid(`bag-${moved.category}-${moved.slot}`));
    await page.waitForFunction(id => (window.sirupSagaGame.inventory.snapshot.items.find(i => i.instanceId === id)?.slot ?? 1) < 0, gear.instanceId, { timeout: 15000 });
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    });
    pass(stage, { itemId: gear.itemId, slot: gear.slot });

    // ---- 4. 마을 NPC 퀘스트(로저, 퀘스트 2 시작) ----
    stage = 'npc-quest';
    const townMap = mapOf(town);
    await retryStage(page, async () => {
    if ((await mapId(page)) !== town) await usePortal(page, town);
    const roger = townMap.spawns.find(s => s.contentId === 'npc:2000');
    const ladder = townMap.ladders.find(l => l.y1 <= roger.y && l.y2 >= townMap.footholds[0].y1 && l.kind === 'ladder');
    await climb(page, ladder.x, roger.y);
    await moveTo(page, roger.x - 30, 10);
    const rogerActor = (await G(page, 'world')).actors.find(a => a.contentId === 'npc:2000');
    const point = await page.evaluate(([x, y]) => window.sirupSagaGame.clientPoint(x, y - 25), [rogerActor.x, rogerActor.y]);
    await page.mouse.dblclick(point.x, point.y);
    await page.waitForSelector(tid('npc-dialog'), { timeout: 15000 });
    await shot(page, 'npc-dialog');
    for (let step = 0; step < 12; step++) {
      const quests = (await G(page, 'npc'))?.quests?.quests ?? [];
      if (quests.some(q => q.questId === 2 && q.status >= 1)) break;
      if (!(await page.$(tid('npc-dialog')))) break;
      const choice = await page.$('[data-testid^="npc-choice-"]:not([disabled])');
      if (choice) { await choice.click(); await sleep(700); continue; }
      const action = await page.$('[data-testid^="npc-action-"]:not([disabled])');
      if (!action) { await sleep(500); continue; }
      const buttons = await page.$$('[data-testid^="npc-action-"]:not([disabled])');
      const labels = await Promise.all(buttons.map(b => b.textContent()));
      const preferred = ['수락', '예', '다음', '완료', '확인'].map(label => labels.findIndex(l => l?.trim() === label)).find(i => i >= 0) ?? 0;
      await buttons[preferred].click();
      await sleep(700);
    }
    await page.waitForFunction(() => (window.sirupSagaGame.npc?.quests?.quests ?? []).some(q => q.questId === 2 && q.status >= 1), undefined, { timeout: 15000 });
    });
    pass(stage, { questId: 2 });
    await closeOverlays(page);

    // ---- 5. 상점 판매·구매(상점 주인) ----
    stage = 'shop';
    const shopNpc = townMap.spawns.find(s => s.contentId === 'npc:1001000');
    let before, sold = null, afterSell, bought;
    await retryStage(page, async () => {
    if ((await mapId(page)) !== town) await usePortal(page, town);
    if ((await pose(page)).y > shopNpc.y + 5) { const up = townMap.ladders.find(l => l.y1 <= shopNpc.y && l.kind === 'ladder'); await climb(page, up.x, shopNpc.y); }
    await moveTo(page, shopNpc.x + 30, 10);
    const shopActor = (await G(page, 'world')).actors.find(a => a.contentId === 'npc:1001000');
    const shopPoint = await page.evaluate(([x, y]) => window.sirupSagaGame.clientPoint(x, y - 25), [shopActor.x, shopActor.y]);
    await page.mouse.dblclick(shopPoint.x, shopPoint.y);
    await page.waitForSelector(tid('npc-shop'), { timeout: 15000 });
    await shot(page, 'shop');
    before = await mesos(page);
    // 판매(CL33): 아이템 판매가로 어느 상점에서나 판다. 기타(사냥 전리품) → 소비 순으로 판매 가능한 첫 물건 1개를 팔고,
    // 메소가 행에 보인 개당 판매가만큼 늘었는지 확인한다(한 번만).
    if (!sold) {
      for (const tab of ['기타', '소비']) {
        await page.locator(tid('npc-shop')).getByRole('tab', { name: tab, exact: true }).first().click({ timeout: 3000 });
        await sleep(300);
        const sellButton = page.locator('[data-testid^="bag-sell-"]:not([disabled])').first();
        if (!(await sellButton.count())) continue;
        const rowText = await sellButton.locator('xpath=ancestor::div[contains(@class,"shop-row")][1]').textContent();
        const unit = BigInt((/개당\s*([\d,]+)\s*메소/.exec(rowText ?? '')?.[1] ?? '0').replace(/,/g, ''));
        if (unit <= 0n) continue;
        await sellButton.click({ timeout: 3000 });
        const sellPrompt = await page.waitForSelector(tid('number-input'), { timeout: 1500 }).catch(() => undefined);
        if (sellPrompt) { await sellPrompt.fill('1'); await page.keyboard.press('Enter'); }
        await page.waitForFunction(m => BigInt(window.sirupSagaGame.combat.stats.mesos) > BigInt(m), String(before), { timeout: 15000 });
        const gained = (await mesos(page)) - before;
        if (gained !== unit) throw new Error(`sale paid ${gained}, expected ${unit}`);
        sold = { tab, unit: String(unit), gained: String(gained) };
        break;
      }
      if (!sold) throw new Error('no sellable item in etc/use tabs');
    }
    afterSell = await mesos(page);
    // 구매: 가진 메소로 살 수 있는 가장 위 상품(구매 단추). 메소가 줄거나 가방이 늘어야 한다.
    const rows = await page.$$eval('[data-testid^="shop-"]', elements => elements.map(element => ({ id: element.getAttribute('data-testid'), text: element.textContent })));
    const affordable = rows.map(row => ({ ...row, price: Number((/([\d,]+)\s*메소/.exec(row.text ?? '')?.[1] ?? '').replace(/,/g, '')) })).find(row => row.price > 0 && BigInt(row.price) <= afterSell);
    bought = null;
    if (!affordable) throw new Error(`no affordable item with ${afterSell} mesos`);
    {
      const count = (await G(page, 'inventory')).snapshot.items.length;
      await page.locator(tid(affordable.id)).getByRole('button', { name: '구매' }).click();
      const buyPrompt = await page.waitForSelector(tid('number-input'), { timeout: 3000 }).catch(() => undefined);
      if (buyPrompt) { await buyPrompt.fill('1'); await page.keyboard.press('Enter'); }
      await page.waitForFunction(([m, n]) => BigInt(window.sirupSagaGame.combat.stats.mesos) < BigInt(m) || window.sirupSagaGame.inventory.snapshot.items.length > n, [String(afterSell), count], { timeout: 15000 });
      bought = { row: affordable.id, price: affordable.price };
    }
    });
    pass(stage, { mesosBefore: String(before), sold, afterSell: String(afterSell), bought, mesosAfter: String(await mesos(page)) });
    await closeOverlays(page);

    // ---- 6. 플레이어 B 입장(같은 맵), 파티 ----
    stage = 'party';
    const context = await page.context().browser().newContext({ viewport: { width: 1366, height: 768 } });
    second = await context.newPage();
    await second.goto(`${origin}/dev/`);
    await enterAccount(second, `gb${runId}`, nameB, { create: true });
    if ((await mapId(second)) !== town) await usePortal(second, town);
    await page.keyboard.press('p');
    await page.getByRole('button', { name: '만들기' }).first().click();
    await page.waitForFunction(() => (window.sirupSagaGame.social?.full?.partyId ?? '00000000-0000-0000-0000-000000000000') !== '00000000-0000-0000-0000-000000000000', undefined, { timeout: 15000 });
    await page.keyboard.press('Escape');
    await page.waitForFunction(name => window.sirupSagaGame.world.actors.some(a => a.kind === 1 && a.name === name), nameB, { timeout: 20000 });
    const openMenuOnB = async () => {
      const b = (await G(page, 'world')).actors.find(a => a.kind === 1 && a.name === nameB);
      const at = await page.evaluate(([x, y]) => window.sirupSagaGame.clientPoint(x, y - 25), [b.x, b.y]);
      await page.mouse.click(at.x, at.y, { button: 'right' });
    };
    await openMenuOnB();
    await page.getByRole('menuitem', { name: '파티 초대' }).or(page.getByRole('button', { name: '파티 초대' })).first().click();
    await second.waitForSelector(tid('invite-popup'), { timeout: 15000 });
    await second.locator(tid('invite-popup')).getByRole('button', { name: '수락' }).click();
    await page.waitForFunction(name => (window.sirupSagaGame.social?.full?.partyMembers ?? []).some(m => m?.name === name), nameB, { timeout: 15000 });
    pass(stage, { members: ((await G(page, 'social')).full?.partyMembers ?? []).filter(Boolean).length });

    // ---- 7. 교환(메소 1) ----
    stage = 'trade';
    const aBefore = await mesos(page), bBefore = await mesos(second);
    if (aBefore < 1n) throw new Error('player A has no mesos to trade');
    await openMenuOnB();
    await page.getByRole('menuitem', { name: '교환 신청' }).or(page.getByRole('button', { name: '교환 신청' })).first().click();
    // 초대 상태에서는 교환 창(window-trade)이 저절로 열리고 수락/거절만 보인다. 수락 뒤 제시 화면(trade-window)이 된다.
    await second.waitForSelector(tid('window-trade'), { timeout: 15000 });
    await second.locator(tid('window-trade')).getByRole('button', { name: '수락' }).click();
    await second.waitForSelector(tid('trade-window'), { timeout: 15000 });
    await page.waitForSelector(`${tid('trade-window')} input`, { timeout: 15000 });
    // 메소 올리기도 리비전 충돌이 나면 다시 누른다(최대 5번).
    for (let attempt = 0; attempt < 5; attempt++) {
      await page.fill(`${tid('trade-window')} input`, '1');
      await page.locator(tid('trade-window')).getByRole('button', { name: '메소 올리기' }).click();
      const offered = await page.waitForFunction(() => (window.sirupSagaGame.economy?.full?.trades ?? []).some(t => t && (t.offers ?? []).some(o => o && BigInt(o.mesos ?? 0) > 0n)), undefined, { timeout: 5000 }).then(() => true, () => false);
      if (offered) break;
      if (attempt === 4) throw new Error('trade mesos offer not applied');
      await sleep(700);
    }
    await sleep(500);
    await shot(page, 'trade');
    // 경제 충돌은 작업 대상 기준이다(CL35). 잠금·교환은 본 뒤 거래 제안이 바뀐 때만 economy_revision_conflict
    // ("상태가 바뀌었습니다. 다시 시도하세요.")가 오고, 사용자는 다시 누른다. 여정도 같은 안내를 받으면 다시 누른다(최대 5번).
    // tradeLog의 각 단계가 ['ok'] 한 번이면 재시도가 없었던 것이다(CL35 확인 항목).
    const tradeStep = async (who, p, name, done, arg) => {
      const tried = [];
      for (let attempt = 0; attempt < 5; attempt++) {
        const before = await p.evaluate(() => window.sirupSagaGame.economy?.lastResult?.operationId ?? '');
        await p.locator(tid('trade-window')).getByRole('button', { name, exact: true }).click({ timeout: 10000 });
        const outcome = await p.waitForFunction(([prev, need]) => {
          const e = window.sirupSagaGame.economy;
          const t = (e?.full?.trades ?? []).find(v => v && v.offers && ['Open', 'Locked', 'Committed'].includes(v.state));
          if (need === 'lock1' && (t?.offers ?? []).filter(o => o?.locked).length >= 1) return 'ok';
          if (need === 'lock2' && (t?.offers ?? []).filter(o => o?.locked).length >= 2) return 'ok';
          if (need === 'confirm' && e?.lastResult && e.lastResult.operationId !== prev && e.lastResult.accepted) return 'ok';
          if (e?.lastResult && e.lastResult.operationId !== prev && !e.lastResult.accepted) return e.lastResult.code || 'rejected';
          return false;
        }, [before, done], { timeout: 10000 }).then(handle => handle.jsonValue(), () => 'timeout');
        tried.push(outcome);
        if (outcome === 'ok') return tried;
        if (outcome !== 'economy_revision_conflict') break;
        await sleep(700);
      }
      throw new Error(`trade ${name} ${who}: ${JSON.stringify(tried)}`);
    };
    const tradeLog = {};
    tradeLog.lockA = await tradeStep('a', page, '잠금', 'lock1');
    tradeLog.lockB = await tradeStep('b', second, '잠금', 'lock2');
    tradeLog.confirmA = await tradeStep('a', page, '교환', 'confirm');
    tradeLog.confirmB = await tradeStep('b', second, '교환', 'confirm');
    await page.waitForFunction(m => BigInt(window.sirupSagaGame.combat.stats.mesos) === BigInt(m) - 1n, String(aBefore), { timeout: 15000 });
    await second.waitForFunction(m => BigInt(window.sirupSagaGame.combat.stats.mesos) === BigInt(m) + 1n, String(bBefore), { timeout: 15000 });
    pass(stage, { a: String(await mesos(page)), b: String(await mesos(second)), tradeLog });

    // ---- 8. 캐시샵 장면(들어갔다 나오기) ----
    stage = 'cashshop';
    await closeOverlays(page);
    await page.locator(tid('hud-menu')).getByRole('button', { name: /캐시/ }).first().click();
    await waitScene(page, 'cashShop', 30000);
    await page.waitForSelector(tid('cash-products'), { timeout: 20000 });
    await shot(page, 'cashshop');
    await click(page, 'cashshop-exit');
    await waitScene(page, 'field', 60000);
    pass(stage);

    // ---- 9. 채널 변경(1 → 2) ----
    stage = 'channel-change';
    await closeOverlays(page);
    // Esc는 시스템 메뉴를 여닫는 토글이다. 메뉴가 보일 때까지 누른다.
    for (let i = 0; i < 4 && !(await page.$(tid('system-menu'))); i++) { await page.keyboard.press('Escape'); await sleep(600); }
    await page.waitForSelector(tid('system-menu'), { timeout: 10000 });
    await click(page, 'sys-channel');
    await click(page, 'change-channel-2');
    await click(page, 'channel-change-go');
    // 채널 이동을 지원하지 않는 서버(단일 GameNode)는 "저장하고 채널 선택으로 이동" 확인 창을 띄운다.
    // 확인 → 채널 선택(2채널) → 캐릭터 선택 → 게임 시작 경로를 따른다. 지원하는 서버는 바로 2채널 필드가 된다.
    const route = await page.waitForFunction(() => {
      const g = window.sirupSagaGame;
      if (g.session?.channelId === 2 && g.scene === 'field' && !g.world.loading) return 'direct';
      return [...document.querySelectorAll('.modal-layer')].some(m => m.textContent.includes('채널 선택으로')) ? 'reselect' : false;
    }, undefined, { timeout: 30000 }).then(handle => handle.jsonValue());
    if (route === 'reselect') {
      await page.locator('.modal-layer').getByRole('button', { name: '확인', exact: true }).click();
      await waitScene(page, 'channel', 60000);
      await click(page, 'channel-2');
      await page.waitForFunction(() => window.sirupSagaGame?.session?.channelId === 2, undefined, { timeout: 15000 });
      await click(page, 'channel-next');
      await waitScene(page, 'character');
      await click(page, `character-${nameA}`);
      await click(page, 'start-game');
      await waitScene(page, 'field', 90000);
    }
    await page.waitForFunction(() => window.sirupSagaGame.session?.channelId === 2 && window.sirupSagaGame.scene === 'field' && !window.sirupSagaGame.world.loading, undefined, { timeout: 60000 });
    pass(stage, { channel: 2, route, mapId: await mapId(page) });

    // ---- 10. 재접속(새로고침 → 로그인 → 채널 → 캐릭터) ----
    stage = 'reconnect';
    const levelBefore = await level(page);
    const equipBefore = (await G(page, 'inventory')).snapshot.items.filter(item => item.slot < 0).map(item => item.instanceId).sort();
    // 필드에서 새로고침하면 게임이 떠나기 확인(beforeunload)을 띄우고, playwright-cli는 그 확인 창을 modal state로 보고 실행을 끝낸다.
    // 그래서 시스템 메뉴 "게임 종료"(저장 → 월드 선택)로 필드를 떠난 뒤 페이지를 다시 열어(enterAccount의 goto) 로그인부터 다시 들어간다.
    await closeOverlays(page);
    for (let i = 0; i < 4 && !(await page.$(tid('system-menu'))); i++) { await page.keyboard.press('Escape'); await sleep(600); }
    await click(page, 'sys-exit');
    await page.locator('.modal-layer').getByRole('button', { name: '확인', exact: true }).click();
    await waitScene(page, 'world', 60000);
    await enterAccount(page, `ga${runId}`, nameA, { create: false });
    const levelAfter = await level(page);
    const equipAfter = (await G(page, 'inventory')).snapshot.items.filter(item => item.slot < 0).map(item => item.instanceId).sort();
    const questAfter = ((await G(page, 'npc'))?.quests?.quests ?? []).find(q => q.questId === 2);
    if (levelAfter !== levelBefore) throw new Error(`level ${levelBefore} -> ${levelAfter}`);
    if (JSON.stringify(equipAfter) !== JSON.stringify(equipBefore)) throw new Error('equipment changed across reconnect');
    if (!questAfter || questAfter.status < 1) throw new Error('quest 2 lost across reconnect');
    pass(stage, { level: levelAfter, equipped: equipAfter.length });

    return { result: 'PASS', runId, results };
  } catch (error) {
    await page.screenshot({ path: '.runtime/cl30/journey-fail.png' }).catch(() => undefined);
    if (second) await second.screenshot({ path: '.runtime/cl30/journey-fail-b.png' }).catch(() => undefined);
    const summary = {};
    for (const [name, p] of [['a', page], ['b', second]]) {
      if (!p) continue;
      summary[name] = await p.evaluate(() => {
        const g = window.sirupSagaGame;
        return g ? { scene: g.scene, map: g.world?.baseline?.mapId, loading: g.world?.loading, channel: g.session?.channelId, level: g.combat?.stats?.level, status: g.status } : { url: location.href };
      }).catch(() => ({ unavailable: true }));
    }
    throw new Error('GAME_JOURNEY_FAILED:' + JSON.stringify({ stage, error: String(error?.message ?? error).split('\n').filter((line, i) => i === 0 || /intercepts|not enabled|not visible/.test(line)).slice(0, 3).join(' | ').replace(/\u001b\[\d+m/g, ''), passed: results.filter(r => !r.retry).map(r => r.stage), retries: results.filter(r => r.retry), summary }));
  } finally {
    await second?.context().close().catch(() => undefined);
  }
}
