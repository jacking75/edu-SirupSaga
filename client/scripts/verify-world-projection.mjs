import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const source = await readFile(new URL("../src/features/world/projection.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const { WorldProjection } = await import("data:text/javascript;base64," + Buffer.from(javascript).toString("base64"));
const hash = "projection-regression-contract";
let rendered;
const publications = [];
const requested = [];
const projection = new WorldProjection({ worldId: 1, channelId: 1, ownerEpoch: 2n, contentHash: hash },
  (baseline, actors, loading) => { rendered = { baseline, actors, loading }; publications.push(rendered); }, baseline => requested.push(baseline));
const first = { worldId: 1, channelId: 1, mapId: 100000000, instanceId: "first", baselineId: 1n, ownerEpoch: 2n, selfSlot: 1, selfGeneration: 1, contentHash: hash, serverTick: 10n, snapshotId: "first-snapshot", chunkCount: 2 };
const self = { slot: 1, generation: 1, kind: 1, contentId: "character:character", name: "자기 actor", x: -100, y: 300, revision: 1n };
const other = { ...self, slot: 2, name: "다른 actor", x: 100 };
projection.enter(first);
projection.snapshot({ ...first, chunkIndex: 0, actors: [self] });
assert.equal(rendered.loading, true, "누락된 chunk가 있는 월드를 설치하면 안 된다.");
assert.equal(rendered.actors.length, 0, "반쪽 snapshot의 actor를 표시하면 안 된다.");
projection.snapshot({ ...first, chunkIndex: 1, actors: [other] });
assert.equal(rendered.loading, false);
assert.equal(rendered.actors.length, 2);

projection.despawn({ ...first, slot: 2, generation: 1, reason: 1 });
projection.spawn(first, { ...other, revision: 3n });
assert.equal(rendered.actors.length, 2, "같은 generation의 살아 있는 actor가 AOI에 돌아오면 표시해야 한다.");
projection.delta({ ...first, slot: 2, generation: 1, x: 200, y: 300, fromRevision: 1n, toRevision: 2n });
assert.equal(rendered.actors.find(actor => actor.slot === 2).x, 100, "AOI 복귀 이전 delta가 현재 actor를 덮으면 안 된다.");
projection.despawn({ ...first, slot: 2, generation: 1, reason: 2 });
projection.spawn(first, { ...other, generation: 2, x: 500, revision: 1n });
projection.spawn(first, { ...other, generation: 1, x: 900, revision: 20n });
projection.delta({ ...first, slot: 2, generation: 1, x: 900, y: 300, fromRevision: 1n, toRevision: 30n });
assert.equal(rendered.actors.find(actor => actor.slot === 2).generation, 2);
assert.equal(rendered.actors.find(actor => actor.slot === 2).x, 500, "재사용한 slot의 과거 generation 이벤트가 새 actor를 바꾸면 안 된다.");
projection.delta({ ...first, slot: 2, generation: 2, x: 600, y: 300, fromRevision: 9n, toRevision: 10n });
assert.deepEqual(requested, [1n], "revision이 불연속이면 현재 baseline full 복구를 요청해야 한다.");

const replacement = { ...first, mapId: 100000001, instanceId: "second", baselineId: 2n, snapshotId: "second-snapshot", chunkCount: 1 };
const beforeReplacement = publications.length;
projection.enter(replacement);
assert.equal(publications.length - beforeReplacement, 1, "baseline 교체는 중간 undefined를 게시하여 입력을 지우면 안 된다.");
assert.deepEqual(rendered.baseline, replacement);
assert.equal(rendered.loading, true);
assert.equal(rendered.actors.length, 0);
projection.snapshot({ ...replacement, chunkIndex: 0, actors: [{ ...self, x: -300 }] });
projection.delta({ ...first, slot: 1, generation: 1, x: 999, y: 300, fromRevision: 1n, toRevision: 2n });
projection.snapshot({ ...first, chunkIndex: 0, actors: [other] });
projection.delta({ ...replacement, ownerEpoch: 1n, slot: 1, generation: 1, x: 999, y: 300, fromRevision: 1n, toRevision: 2n });
assert.equal(rendered.actors.length, 1);
assert.equal(rendered.actors[0].x, -300, "맵·baseline·owner epoch가 다른 지연 이벤트를 적용하면 안 된다.");
const appearance = { skin: 0, face: 20000, hair: 30020, gender: 0, revision: 2n };
projection.delta({ ...replacement, slot: 1, generation: 1, x: -300, y: 300, fromRevision: 1n, toRevision: 2n, appearance });
assert.equal(rendered.actors[0].appearance.hair, 30020);
projection.delta({ ...replacement, slot: 1, generation: 1, x: -200, y: 300, fromRevision: 2n, toRevision: 3n, appearance: { ...appearance, hair: 30000, revision: 1n } });
assert.equal(rendered.actors[0].appearance.hair, 30020, "외형 revision 역행이 원격 머리를 되돌리면 안 된다.");
assert.equal(rendered.actors[0].x, -300, "잘못된 외형을 포함한 delta를 부분 설치하면 안 된다.");
projection.clear();
assert.equal(rendered.baseline, undefined, "명시 clear는 이전 binding과 입력을 모두 해제해야 한다.");
const batchRecoveries=[];
const batched=new WorldProjection({worldId:1,channelId:1,ownerEpoch:2n,contentHash:hash},
  (baseline,actors,loading)=>{rendered={baseline,actors,loading};publications.push(rendered);},baseline=>batchRecoveries.push(baseline));
batched.enter({...replacement,chunkCount:1});
batched.snapshot({...replacement,chunkCount:1,chunkIndex:0,actors:[self,{...other,generation:2}]});
const beforeBatch=publications.length;
const change={...replacement,slot:1,generation:1,x:10,y:300,fromRevision:1n,toRevision:2n};
batched.deltaBatch([
  {...change,ownerEpoch:1n,x:999},
  {...change,slot:2,generation:1,x:999},
  change,
  {...change,x:20,fromRevision:2n,toRevision:3n},
  {...change,slot:2,generation:2,fromRevision:7n,toRevision:8n}
]);
assert.equal(publications.length-beforeBatch,1,"한 묶음의 연속 델타가 화면을 반복 갱신하면 안 된다.");
assert.equal(rendered.actors.find(actor=>actor.slot===1).x,20);
assert.equal(rendered.actors.find(actor=>actor.slot===2).x,100,"묶음에서도 이전 세대와 revision 공백을 설치하면 안 된다.");
assert.deepEqual(batchRecoveries,[2n],"묶음 안의 공백은 해당 baseline 복구를 요청해야 한다.");
assert.throws(()=>batched.deltaBatch([]));
assert.throws(()=>batched.deltaBatch(Array(17).fill(change)));
assert.throws(()=>batched.delta({...change,fromRevision:3n,toRevision:4n,hp:-1,maxHp:10}));
batched.delta({...change,x:30,fromRevision:3n,toRevision:4n});
assert.equal(rendered.actors.find(actor=>actor.slot===1).x,30,"거절한 잘못된 델타가 내부 revision을 진행시키면 안 된다.");
batched.clear();
console.log(JSON.stringify({ snapshotAtomicInstall: true, aoiSameGenerationReturn: true, reusedSlotStaleGenerationRejected: true, revisionRecovery: true, oldMapBaselineEpochRejected: true, negativeCoordinate: true, replacementPublishesLoadingOnce: true, explicitClearUnbinds: true }));
