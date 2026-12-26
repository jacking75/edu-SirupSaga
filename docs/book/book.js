// 선택 기능이다. 이 파일이 없어도 모든 설명과 그림이 순서대로 보인다.
// .stepper의 목록을 한 단계씩 넘기고, 그림에서 같은 번호(data-step)의 부분을 강조한다.
for (const root of document.querySelectorAll(".stepper")) {
  const items = [...root.querySelectorAll(":scope > ol > li")];
  if (items.length < 2) continue;
  const marks = [...root.querySelectorAll("svg [data-step]")];
  const bar = document.createElement("div");
  bar.className = "stepper-bar";
  const button = (label, action) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    // disabled로 끄면 키보드 초점이 사라지므로 aria-disabled로 표시하고 누름만 무시한다.
    b.addEventListener("click", () => { if (b.getAttribute("aria-disabled") !== "true") action(); });
    bar.append(b);
    return b;
  };
  let current = 0; // 0은 전체 보기
  const show = step => {
    current = step;
    root.classList.toggle("stepping", step > 0);
    items.forEach((li, i) => li.classList.toggle("on", i + 1 === step));
    marks.forEach(m => m.classList.toggle("on", m.dataset.step.split(" ").includes(String(step))));
    status.textContent = step ? `${step} / ${items.length}` : "전체";
    previous.setAttribute("aria-disabled", String(step <= 1));
    next.setAttribute("aria-disabled", String(step === items.length));
    all.setAttribute("aria-disabled", String(step === 0));
    // 좁은 화면에서는 강조한 부분이 가로 스크롤 밖에 있을 수 있다.
    const wrap = root.querySelector(".diagram-wrap");
    const target = step > 0 && (wrap?.querySelector("[data-step].on text") ?? wrap?.querySelector("[data-step].on"));
    if (target) {
      const frame = wrap.getBoundingClientRect(), mark = target.getBoundingClientRect();
      wrap.scrollLeft += (mark.left + mark.right - frame.left - frame.right) / 2;
    }
  };
  const previous = button("◀ 이전", () => show(current - 1));
  const status = document.createElement("span");
  status.setAttribute("aria-live", "polite");
  bar.append(status);
  const next = button("다음 ▶", () => show(current + 1));
  const all = button("전체 보기", () => show(0));
  // figcaption은 figure의 처음이나 끝에 있어야 하므로 제목이 있으면 그 뒤에 넣는다.
  const caption = root.querySelector(":scope > figcaption");
  if (caption) caption.after(bar);
  else root.prepend(bar);
  show(0);
}
