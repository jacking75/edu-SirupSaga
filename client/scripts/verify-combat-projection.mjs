import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";
const source = await readFile(new URL("../src/features/world/combatProjection.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const { CombatProjection } = await import("data:text/javascript;base64," + Buffer.from(javascript).toString("base64"));
const changes = [], recoveries = [], inventoryRecoveries = [], committed = [], abilityRecoveries = [];
const projection = new CombatProjection((snapshot, loading) => changes.push({ snapshot, loading }), () => recoveries.push(true),
  () => inventoryRecoveries.push(true), part => committed.push(part), () => abilityRecoveries.push(true));
const key = { skillRevision: 0n, effectRevision: 0n, worldId: 1, channelId: 2, mapId: 100000000, instanceId: "instance", baselineId: 1n, ownerEpoch: 4n };
const baseline = { ...key, selfSlot: 1, selfGeneration: 1, contentHash: "content", serverTick: 10n, snapshotId: "actors", chunkCount: 1 };
const stats = { level: 1, job: 0, exp: 9007199254740993n, expToNext: 9007199254741993n, mesos: 9007199254742993n,
  hp: 50, mp: 50, maxHp: 50, maxMp: 50, ap: 0, sp: 0, strength: 12, dexterity: 5, intelligence: 4, luck: 4, statsRevision: 5n };
const part = { ...key, sessionGeneration: 6n, characterId: "self", contentHash: "content", serverTick: 11n,
  inventoryRevision: 2n, operationId: "reward", reason: "kill", stats, dropSnapshotId: "drops", dropChunkIndex: 0, dropChunkCount: 2,
  drops: [{ dropId: "d1", ownerCharacterId: "self", isMesos: true, itemId: 0, quantity: 9007199254740993n, x: -10, y: 300, ownerUntil: 1000n, expiresAt: 2000n }] };
projection.session(6n, "self"); projection.project(baseline, false);
projection.inventory(2n);
projection.full(part);
assert.equal(changes.at(-1).snapshot, undefined, "반쪽 드롭 snapshot에서 성장 보상도 미리 표시하면 안 된다.");
assert.equal(changes.at(-1).loading, true);
assert.throws(() => projection.full({ ...part, dropChunkIndex: 1, stats: { ...stats, mesos: stats.mesos + 1n } }), /chunk마다/);
projection.full({ ...part, dropChunkIndex: 1, drops: [{ ...part.drops[0], dropId: "d2" }] });
const installed = changes.at(-1).snapshot;
assert.equal(changes.at(-1).loading, false);
assert.equal(installed.drops.length, 2);
assert.equal(installed.stats.exp, 9007199254740993n, "성장 int64를 Number로 바꾸면 안 된다.");
assert.equal(installed.drops[0].quantity, 9007199254740993n);
const installedChangeCount = changes.length;
for (const rejected of [
  { ...part, sessionGeneration: 5n }, { ...part, ownerEpoch: 3n }, { ...part, contentHash: "old" },
  { ...part, characterId: "other" }, { ...part, dropSnapshotId: "old-stats", stats: { ...stats, statsRevision: 4n } },
  { ...part, dropSnapshotId: "old-tick", serverTick: 10n }
]) projection.full(rejected);
assert.equal(changes.length, installedChangeCount, "과거 세션·콘텐츠·epoch·보상 revision이 확정 상태를 덮으면 안 된다.");
const future = { ...part, inventoryRevision: 3n, dropSnapshotId: "gear-change", dropChunkCount: 1,
  serverTick: 12n, stats: { ...stats, maxHp: 60, strength: 16, statsRevision: 6n } };
projection.full(future);
assert.equal(changes.at(-1).snapshot, installed, "미래 자산 CombatFull이 이전 장비와 새 스탯을 섞으면 안 된다.");
assert.equal(committed.length, 1);
assert.equal(inventoryRecoveries.length, 1, "미래 inventory revision은 InventoryFull을 요청해야 한다.");
projection.inventory(3n);
assert.equal(changes.at(-1).snapshot.inventoryRevision, 3n);
assert.equal(changes.at(-1).snapshot.stats.strength, 16);
assert.equal(committed.length, 2, "같은 자산 revision의 전체 상태가 설치된 뒤 성장 overlay를 확정해야 한다.");
const beforeOldInventory = changes.length;
projection.full({ ...part, dropSnapshotId: "late-previous-inventory", serverTick: 20n });
assert.equal(changes.length, beforeOldInventory, "이전 자산 revision의 늦은 CombatFull을 다시 표시하면 안 된다.");
const beforeEffect = changes.at(-1).snapshot;
projection.full({ ...future, dropSnapshotId: "future-buff", effectRevision: 1n, serverTick: 13n, stats: { ...future.stats, maxHp: 80, statsRevision: 7n } });
assert.equal(changes.at(-1).snapshot, beforeEffect, "같은 inventory revision이어도 미래 버프 최대 HP를 옛 능력 목록과 섞으면 안 된다.");
assert.equal(abilityRecoveries.length, 1);
projection.inventory(3n, 0n, 1n);
assert.equal(changes.at(-1).snapshot.stats.maxHp, 80, "같은 효과 revision이 설치된 뒤만 버프 성장·드롭을 확정해야 한다.");
projection.project({ ...baseline, mapId: 100000001, baselineId: 2n }, false);
projection.inventory(2n);
projection.full({ ...part, dropChunkCount: 1 });
assert.equal(changes.at(-1).snapshot, undefined, "포탈 이전 맵의 늦은 보상을 새 맵에 설치하면 안 된다.");
projection.full({ ...part, mapId: 100000001, baselineId: 2n, dropSnapshotId: "missing", dropChunkCount: 2 });
await new Promise(resolve => setTimeout(resolve, 1500));
projection.full({ ...part, mapId: 100000001, baselineId: 2n, dropSnapshotId: "missing-newer-tick", serverTick: 12n, dropChunkCount: 2 });
await new Promise(resolve => setTimeout(resolve, 1600));
assert.equal(recoveries.length, 1, "누락된 드롭 chunk를 baseline 재요청으로 복구해야 한다.");
projection.clear();
console.log(JSON.stringify({ atomicGrowthAndDropInstall: true, chunkStatsConflictRejected: true,
  bigintGrowthPreserved: true, oldSessionEpochContentRevisionTickRejected: true, oldMapRewardRejected: true, missingChunkRecovery: true,
  futureInventoryGrowthDeferred: true, sameInventoryRevisionCommitsGrowthAndDrops: true, pastInventoryRevisionIgnored: true }));
