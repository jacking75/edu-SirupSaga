// 공격·스킬 대상과 줍기 선택(client/src/game/sim/Targeting.ts)의 결함 검사다(CL11, 계획 10.3).
// 잡는 결함: 서버가 거절할 대상을 골라 같은 거절이 반복됨 — 방향 반대편 몹, 사거리·세로 범위 밖 몹, 죽은 몹,
// slot 재사용 뒤 과거 generation 몹, 다른 캐릭터 소유 보호 중·만료된 드롭.
// 기준값은 서버 판정과 같다: 기본 공격 CombatSystem.Attack(등 뒤 12px 허용), 스킬 FrameAbility.DirectRange(등 뒤 불가).
// 사용: node client/scripts/verify-targeting.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const source = await readFile(new URL("../src/game/sim/Targeting.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const t = await import("data:text/javascript;base64," + Buffer.from(javascript).toString("base64"));

const self = { x: 1000, y: 300 };
const melee = { horizontal: 96, vertical: 64, behind: t.BASIC_ATTACK_BEHIND };
const mob = (slot, x, extra = {}) => ({ slot, generation: 1, kind: 3, x, y: 300, hp: 10, ...extra });
const pick = (candidates, direction = 1, range = melee) => t.pickAttackTarget(self, direction, candidates, range);

assert.equal(t.BASIC_ATTACK_BEHIND, 12, "서버 기본 공격은 등 뒤 12px까지 허용한다(CombatSystem.Attack).");

// 방향: 오른쪽을 볼 때 왼쪽 몹(13px 이상 뒤)은 서버가 OutOfRange로 거절한다.
assert.equal(pick([mob(1, 1000 - 40)]), undefined, "등 뒤 몹을 고르면 서버가 거절한다.");
assert.equal(pick([mob(1, 1000 - 13)]), undefined, "등 뒤 13px은 서버 허용(12px) 밖이다.");
assert.deepEqual(pick([mob(1, 1000 - 12)]), { slot: 1, generation: 1 }, "등 뒤 12px은 서버가 허용한다.");
assert.deepEqual(pick([mob(1, 1000 - 40)], -1), { slot: 1, generation: 1 }, "왼쪽을 보면 왼쪽 몹을 고른다.");

// 사거리·세로 범위
assert.equal(pick([mob(1, 1000 + 97)]), undefined, "사거리 밖 몹");
assert.deepEqual(pick([mob(1, 1000 + 96)]), { slot: 1, generation: 1 }, "사거리 끝은 서버가 허용한다(|dx| ≤ range).");
assert.equal(pick([mob(1, 1050, { y: 300 - 65 })]), undefined, "세로 범위 밖 몹(위 발판)");
assert.deepEqual(pick([mob(1, 1050, { y: 300 + 64 })]), { slot: 1, generation: 1 });

// 죽은 몹·몹이 아닌 actor
assert.equal(pick([mob(1, 1030, { hp: 0 })]), undefined, "HP 0 몹은 TargetDead로 거절된다.");
assert.equal(pick([{ slot: 2, generation: 1, kind: 2, x: 1030, y: 300 }]), undefined, "NPC는 공격 대상이 아니다.");
assert.equal(pick([{ slot: 3, generation: 1, kind: 1, x: 1030, y: 300 }]), undefined, "다른 캐릭터는 공격 대상이 아니다.");

// slot 재사용: 같은 slot의 과거 generation(사망 연출 중 남은 이전 view 등)이 더 가까워도 최신 generation만 후보다.
assert.deepEqual(pick([mob(5, 1010, { generation: 1 }), mob(5, 1080, { generation: 2 })]), { slot: 5, generation: 2 },
  "과거 generation을 고르면 서버가 StaleTarget으로 거절한다.");
assert.equal(pick([mob(5, 1010, { generation: 2, hp: 0 }), mob(5, 1020, { generation: 1 })]), undefined,
  "최신 generation이 죽었으면 과거 generation으로 돌아가지 않는다.");

// 가장 가까운 몹
assert.deepEqual(pick([mob(1, 1090), mob(2, 1030), mob(3, 1060)]), { slot: 2, generation: 1 });

// 원거리 사거리
assert.deepEqual(pick([mob(1, 1170)], 1, { horizontal: 180, vertical: 64, behind: 12 }), { slot: 1, generation: 1 });

// 스킬: 등 뒤 0px도 허용하지 않고(서버 DirectRange: dx·방향 ≥ 0), 최대 대상 수를 지킨다.
const skill = (candidates, direction = 1) => t.pickSkillTargets(self, direction, candidates, 160, 80, 3);
assert.deepEqual(skill([mob(1, 999)]), [], "스킬은 1px 뒤도 서버가 ability_target_out_of_range로 거절한다.");
assert.deepEqual(skill([mob(1, 1000)]).map(target => target.slot), [1], "같은 x는 허용한다.");
assert.deepEqual(skill([mob(1, 1150), mob(2, 1010), mob(3, 1100), mob(4, 1050), mob(6, 1161)]).map(target => target.slot), [2, 4, 3],
  "가까운 순으로 최대 대상 수만큼 고르고 사거리 밖(161px)은 뺀다.");

// 줍기: 소유 보호·만료·범위
const me = "11111111-2222-3333-4444-555555555555";
const other = "99999999-8888-7777-6666-555555555555";
const now = 1_700_000_000_000;
const drop = (id, x, extra = {}) => ({ dropId: id, ownerCharacterId: other, x, y: 300, ownerUntil: BigInt(now + 10_000), expiresAt: BigInt(now + 60_000), ...extra });
assert.equal(t.pickDrop(self, [drop("a", 1010)], me, now), undefined, "다른 캐릭터 소유 보호 중인 드롭은 서버가 drop_owner로 거절한다.");
assert.equal(t.pickDrop(self, [drop("a", 1010, { ownerUntil: BigInt(now - 1) })], me, now)?.dropId, "a", "보호 시간이 지나면 누구나 줍는다.");
assert.equal(t.pickDrop(self, [drop("a", 1010, { ownerCharacterId: me.toUpperCase() })], me, now)?.dropId, "a", "내 드롭은 보호 중에도 줍는다(GUID 대소문자 무관).");
assert.equal(t.pickDrop(self, [drop("a", 1010, { ownerCharacterId: "00000000-0000-0000-0000-000000000000" })], me, now)?.dropId, "a", "소유자 없는 드롭");
assert.equal(t.pickDrop(self, [drop("a", 1010, { ownerCharacterId: me, expiresAt: BigInt(now) })], me, now), undefined, "만료된 드롭");
assert.equal(t.pickDrop(self, [drop("a", 1041, { ownerCharacterId: me })], me, now), undefined, "줍기 범위(±40px) 밖");
assert.equal(t.pickDrop(self, [drop("a", 1010, { ownerCharacterId: me, y: 331 })], me, now), undefined, "줍기 범위(±30px) 밖");
assert.equal(t.pickDrop(self, [drop("far", 1030, { ownerCharacterId: me }), drop("near", 995, { ownerCharacterId: me })], me, now)?.dropId, "near", "가장 가까운 드롭");
assert.ok(t.PICKUP_RANGE.x <= 48 && t.PICKUP_RANGE.y <= 72, "클라이언트 줍기 범위는 서버 범위(48×72) 안이어야 한다.");

console.log("targeting checks passed");
