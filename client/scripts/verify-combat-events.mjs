// packet → 일회성 연출 이벤트 변환(client/src/game/state/eventsFromPackets.ts)의 중복 연출 검사다(CL12, 계획 10.3).
// 잡는 결함: 같은 공격의 피해 숫자가 AttackResult와 S2로 두 번 나옴, 성장 Full 재설치·줍기 결과 재조회로 같은 획득 메시지가
// 다시 나옴(사용자가 보상 중복으로 오해한다), 이전 맵·baseline packet의 연출, 자기 레벨업 이중 연출, 예측으로 이미 재생한
// 자기 공격 자세의 재재생.
// 사용: node client/scripts/verify-combat-events.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const source = await readFile(new URL("../src/game/state/eventsFromPackets.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const { PresentationEvents } = await import("data:text/javascript;base64," + Buffer.from(javascript).toString("base64"));

const key = { worldId: 1, channelId: 1, mapId: 100010000, instanceId: "00000000-0000-0000-0000-000000000000", baselineId: 7n, ownerEpoch: 3n };
const baseline = { ...key, selfSlot: 0, selfGeneration: 1, contentHash: "h", serverTick: 0n, snapshotId: "s", chunkCount: 1 };
const setup = () => {
  const events = [];
  const bus = { emit: event => events.push(event) };
  let now = 1000;
  const presentation = new PresentationEvents(bus, () => baseline, () => now);
  return { events, presentation, advance: ms => { now += ms; } };
};
const of = (events, kind) => events.filter(event => event.kind === kind);
const attackId = "11111111-1111-4111-8111-111111111111";
const result = (extra = {}) => ({ ...key, attackId, accepted: true, kind: 0, serverTick: 50n, sourceSlot: 0, sourceGeneration: 1, targetSlot: 5, targetGeneration: 2, damage: 31, critical: false, miss: false, ...extra });
const basic = (extra = {}) => ({ attackId, sourceSlot: 0, sourceGeneration: 1, kind: 1, stance: 0, direction: 1, skillId: 0, value: 0, serverTick: 50n,
  targets: [{ slot: 5, generation: 2, damages: [31], criticalMask: 0, miss: false }], ...extra });
const batch = (...effects) => ({ ...key, serverTick: 50n, effects });

// 1) 같은 기본 공격이 AttackResult와 S2로 모두 와도 대상별 피해 숫자는 하나다(도착 순서 무관).
{
  const { events, presentation } = setup();
  presentation.attackResult(result());
  presentation.effects(batch(basic()));
  assert.equal(of(events, "damage").length, 1, "AttackResult 뒤 S2: 피해 숫자 중복");
  assert.equal(of(events, "damage")[0].byLocal, true);
}
{
  const { events, presentation } = setup();
  presentation.effects(batch(basic()));
  presentation.attackResult(result());
  presentation.effects(batch(basic()));
  assert.equal(of(events, "damage").length, 1, "S2 뒤 AttackResult·S2 재전송: 피해 숫자 중복");
}

// 2) 예측으로 이미 재생한 자기 공격 자세는 S2로 다시 재생하지 않는다. 다른 사람 공격은 재생한다.
{
  const { events, presentation } = setup();
  presentation.markLocalAttack(attackId);
  presentation.effects(batch(basic(), basic({ attackId: "22222222-2222-4222-8222-222222222222", sourceSlot: 9, sourceGeneration: 1, targets: [] })));
  const attacks = of(events, "attack");
  assert.equal(attacks.length, 1, "자기 공격 자세 재재생 또는 다른 사람 공격 누락");
  assert.equal(attacks[0].source.slot, 9);
}

// 3) 스킬 지속 피해는 같은 OperationId라도 tick마다 따로, 같은 tick 재전송은 한 번.
{
  const { events, presentation } = setup();
  const skill = tick => ({ ...basic(), kind: 2, skillId: 2001004, serverTick: tick, targets: [{ slot: 5, generation: 2, damages: [10, 12], criticalMask: 0b10, miss: false }] });
  presentation.effects({ ...batch(skill(60n)), serverTick: 60n });
  presentation.effects({ ...batch(skill(60n)), serverTick: 60n });
  presentation.effects({ ...batch(skill(61n)), serverTick: 61n });
  const damages = of(events, "damage");
  assert.equal(damages.length, 2, "스킬 tick별 피해 숫자 수가 다르다");
  assert.deepEqual(damages[0].lines.map(line => line.critical), [false, true], "criticalMask 비트가 줄과 맞지 않는다");
}

// 4) 성장: 첫 값은 기준점, 같은 revision 재설치는 무시, revision이 커질 때만 경험치·레벨업.
{
  const { events, presentation } = setup();
  const stats = (extra = {}) => ({ level: 8, job: 0, exp: 30n, expToNext: 840n, mesos: 0n, hp: 1, mp: 1, maxHp: 1, maxMp: 1, ap: 0, sp: 0, strength: 4, dexterity: 4, intelligence: 4, luck: 4, statsRevision: 10n, ...extra });
  presentation.growth(stats());
  presentation.growth(stats());
  assert.equal(events.length, 0, "기준점 설치·같은 revision 재설치가 연출을 냈다");
  presentation.growth(stats({ exp: 45n, statsRevision: 11n }));
  presentation.growth(stats({ exp: 45n, statsRevision: 11n }));
  assert.deepEqual(of(events, "gain").map(event => event.amount), [15n], "같은 경험치 메시지가 다시 나왔다");
  presentation.growth(stats({ level: 9, exp: 5n, expToNext: 1242n, statsRevision: 12n }));
  assert.deepEqual(of(events, "gain").map(event => event.amount), [15n, 800n], "레벨업을 넘는 경험치 계산이 틀렸다(840 − 45 + 5)");
  assert.equal(of(events, "effect").filter(event => event.effect === "levelUp").length, 1);
  presentation.growth(stats({ level: 9, exp: 5n, expToNext: 1242n, statsRevision: 12n }));
  presentation.growth(stats({ exp: 45n, statsRevision: 11n }));
  // 과거 revision(늦게 온 Full)을 기준점으로 삼으면 다음 재설치에서 같은 레벨업 경험치가 다시 나온다.
  presentation.growth(stats({ level: 9, exp: 5n, expToNext: 1242n, statsRevision: 12n }));
  assert.equal(of(events, "gain").length, 2, "재설치·과거 revision이 메시지를 냈다");
  // 자기 레벨업 S2는 성장 차이와 겹치므로 버린다. 다른 사람 레벨업은 같은 묶음이 다시 와도 한 번.
  const levelUp = slot => ({ ...basic(), kind: 3, sourceSlot: slot, value: 9, targets: [] });
  presentation.effects(batch(levelUp(0), levelUp(9)));
  presentation.effects(batch(levelUp(9)));
  const levelUps = of(events, "effect").filter(event => event.effect === "levelUp");
  assert.deepEqual(levelUps.map(event => event.source.slot), [0, 9], "자기 S2 레벨업 이중 연출 또는 다른 사람 레벨업 중복");
}

// 5) 줍기: 같은 OperationId 결과가 조회로 다시 와도 한 번만 획득 메시지.
{
  const { events, presentation } = setup();
  const pickup = { ...key, operationId: "33333333-3333-4333-8333-333333333333", accepted: true, status: "Committed", isMesos: false, itemId: 2000000, quantity: 1n };
  presentation.pickup(pickup);
  presentation.pickup(pickup);
  presentation.pickup({ ...pickup, operationId: "44444444-4444-4444-8444-444444444444", accepted: false, status: "Rejected" });
  assert.equal(of(events, "gain").length, 1, "줍기 획득 메시지 중복 또는 거절 결과의 메시지");
}

// 6) 접촉 피해는 같은 tick·출처 한 번, 다른 맵·baseline packet은 버린다.
{
  const { events, presentation } = setup();
  const contact = { ...result(), attackId: "00000000-0000-0000-0000-000000000000", kind: 2, sourceSlot: 5, sourceGeneration: 2, targetSlot: 0, targetGeneration: 1, damage: 40, serverTick: 90n };
  presentation.attackResult(contact);
  presentation.attackResult(contact);
  assert.equal(of(events, "damage").length, 1, "같은 접촉 피해 중복");
  assert.equal(of(events, "damage")[0].toLocal, true);
  presentation.attackResult({ ...result(), baselineId: 6n, attackId: "55555555-5555-4555-8555-555555555555" });
  presentation.effects({ ...batch(basic({ attackId: "66666666-6666-4666-8666-666666666666" })), mapId: 100000000 });
  presentation.dropEvents({ ...key, ownerEpoch: 2n, serverTick: 1n, events: [{ dropId: "d", phase: 1, fromX: 0, fromY: 0, x: 0, y: 0, pickerSlot: 0, pickerGeneration: 0 }] });
  assert.equal(events.length, 1, "이전 baseline·다른 맵·이전 owner의 packet이 연출을 냈다");
}

console.log("combat event checks passed");
