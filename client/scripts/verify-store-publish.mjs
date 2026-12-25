// StoreBase 재진입 발행 순서(CL30). 구독자 처리 중 같은 store가 다시 발행하면, 다른 구독자가 마지막으로 받는 값은 최신 상태여야 한다.
// 이 검증이 없으면: 인벤토리 store 발행 → NPC store → 인벤토리 재발행 경로에서 능력 store가 옛 stats revision을 마지막에 받아
// 서버가 ability_revision_conflict로 거절한 결함(CL30 verify-ability 직업 130 스킬)이 다시 생겨도 모른다.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";
const source = await readFile(new URL("../src/game/state/Store.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const { StoreBase } = await import("data:text/javascript;base64," + Buffer.from(javascript).toString("base64"));

class Counter extends StoreBase { set(value) { this.publish({ value }); } }
const store = new Counter({ value: 0 });
const lastSeen = [];
// 첫 구독자가 1을 받으면 같은 store를 2로 다시 바꾼다(다른 store를 거친 재진입을 흉내).
store.subscribe(state => { if (state.value === 1) store.set(2); });
// 둘째 구독자가 마지막으로 받은 값이 사본이다.
store.subscribe(state => lastSeen.push(state.value));
store.set(1);
assert.equal(store.get().value, 2);
assert.equal(lastSeen.at(-1), 2, "재진입 발행 뒤 다른 구독자의 마지막 값이 옛 상태다.");
assert.deepEqual(lastSeen, [1, 2], "재진입 발행은 지금 알림이 끝난 뒤 최신 상태로 한 번 더 알려야 한다.");
console.log("verify-store-publish PASS");
