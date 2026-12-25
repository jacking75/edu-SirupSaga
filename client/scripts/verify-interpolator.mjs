// 원격 actor 보간(client/src/game/sim/Interpolator.ts)의 결함 검사다(CL10).
// 잡는 결함: 포탈·순간 이동을 미끄러지듯 보간, 멈춘 actor가 외삽한 위치(1 tick 앞)에 영구히 서 있음,
// 오래 서 있다 움직일 때 쉰 시간 동안 천천히 미끄러짐, 되돌아설 때 방향이 위치보다 먼저 바뀜(뒷걸음질).
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const source = await readFile(new URL("../src/game/sim/Interpolator.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const { Interpolator, INTERPOLATION_DELAY_TICKS, TELEPORT_DISTANCE } = await import("data:text/javascript;base64," + Buffer.from(javascript).toString("base64"));

assert.equal(INTERPOLATION_DELAY_TICKS, 2, "그리는 시점은 최신 tick − 2 tick(100ms)이다.");

// 순간 이동: 거리 > 200px이면 중간 위치를 그리지 않고 그 tick에 바로 옮긴다.
const portal = new Interpolator();
portal.push("a", 10, 0, 0);
portal.push("a", 11, TELEPORT_DISTANCE + 50, 0);
assert.equal(portal.sample("a", 10.5).x, 0, "순간 이동 구간을 보간하면 actor가 맵을 가로질러 미끄러진다.");
assert.equal(portal.sample("a", 11).x, TELEPORT_DISTANCE + 50);
portal.push("b", 10, 0, 0);
portal.push("b", 11, 10, 0, { teleport: true });
assert.equal(portal.sample("b", 10.5).x, 0, "포탈 표시가 있는 snapshot은 거리와 무관하게 보간하지 않는다.");

// 외삽은 최대 1 tick이고, 새 snapshot이 없으면 마지막 권위 위치로 돌아가 선다.
const stop = new Interpolator();
for (let tick = 0; tick <= 5; tick += 1) stop.push("m", tick, tick * 4, 0);
assert.equal(stop.sample("m", 6).x, 24, "1 tick 외삽");
for (let tick = 6; tick <= 9; tick += 0.25) assert.ok(stop.sample("m", tick).x <= 24, "외삽은 1 tick을 넘지 않는다.");
assert.equal(stop.sample("m", 9).x, 20, "멈춘 actor는 마지막 권위 위치에 서야 한다.");

// 오래 서 있다 움직이면 새 snapshot 1 tick 앞까지 제자리에 있다가 움직인다.
const idle = new Interpolator();
idle.push("i", 0, 0, 0);
idle.push("i", 40, 5, 0);
assert.equal(idle.sample("i", 38).x, 0, "쉰 시간 동안 천천히 미끄러지면 안 된다.");
assert.equal(idle.sample("i", 39.5).x, 2.5);

// 방향은 위치와 같은 시점 값이다.
const turn = new Interpolator();
turn.push("t", 0, 0, 0, { facing: 1 });
turn.push("t", 1, 5, 0, { facing: 1 });
turn.push("t", 2, 2, 0, { facing: -1 });
assert.equal(turn.sample("t", 1.5).facing, 1, "되돌아서기 전 구간에서 방향이 먼저 바뀌면 뒷걸음질로 보인다.");
assert.equal(turn.sample("t", 2).facing, -1);

// 수신 시각 tick: 한 프레임에 몰려 온 snapshot도 순서대로 연속 tick을 받는다.
const burst = new Interpolator();
assert.deepEqual([0, 4, 8].map(x => burst.pushReceived("r", 100.2, x, 0)), [100, 101, 102]);

console.log("interpolator checks passed");
