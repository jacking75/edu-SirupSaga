// 한 칸은 50ms, 크기 단위는 KiB다. 실제 소켓은 열지 않는다.
const capacity = Number(process.argv[2] ?? 12);
const drain = Number(process.argv[3] ?? 2);
if (![capacity, drain].every(n => Number.isSafeInteger(n) && n >= 0))
  throw Error("한도와 처리량은 0 이상의 정수로 적는다.");

for (const policy of ["줄 세우기", "전부 교체", "위치만 교체"]) {
  const queue = [];
  const delivered = [];
  let active;
  const used = () => (active?.left ?? 0) +
    queue.reduce((sum, p) => sum + p.left, 0);

  function add(id, length) {
    // 이미 일부를 보낸 메시지는 갈아 끼울 수 없다.
    if (policy === "전부 교체") queue.length = 0;
    if (policy === "위치만 교체" && id.startsWith("위치")) {
      const old = queue.findIndex(p => p.id.startsWith("위치"));
      if (old >= 0) queue.splice(old, 1);
    }
    if (used() + length > capacity) return false;
    queue.push({ id, left: length });
    return true;
  }

  function send(budget) {
    while (budget > 0 && (active || queue.length)) {
      active ??= queue.shift();
      const n = Math.min(active.left, budget);
      active.left -= n;
      budget -= n;
      if (!active.left) {
        delivered.push(active.id);
        active = undefined;
      }
    }
  }

  console.log("\n" + policy);
  let stopped = false;
  for (let tick = 1; tick <= 8; tick++) {
    send(drain);
    // 3틱에는 저장이 끝난 구매 영수증을 위치보다 먼저 넣는다.
    const ok = (tick !== 3 || add("구매37", 1)) && add("위치" + tick, 4);
    const waiting = queue.map(p => p.id).join(" ");
    console.log(tick, used(), active?.id ?? "-", waiting, ok ? "" : "연결 중단");
    if (!ok) { stopped = true; break; }
  }
  if (!stopped) send(Infinity);
  console.log("도착", delivered.join(" "));
  if (!delivered.includes("구매37"))
    console.log("구매 결과 미확인 → 요청 37 조회와 최신 가방 읽기");
}
