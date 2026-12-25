// 직업 ID(abilities rule pack jobLineage) → 화면 이름. 원작 직업 이름을 쓰지 않는 자체 이름이다(계획 CL15 1번 "자체 한글명 표").
// 계열 이름 + 단계(1차는 계열 이름, 3차 "상급", 4차 "최상급")로 짓는다. 500대(GM·운영 계열)는 "운영자"다.
const FAMILY: Record<number, string> = {
  100: "전사", 110: "검사", 120: "기사", 130: "창술사",
  200: "마법사", 210: "불꽃 마법사", 220: "번개 마법사", 230: "치유 마법사",
  300: "궁수", 310: "활 궁수", 320: "석궁 궁수",
  400: "도적", 410: "표창 도적", 420: "단검 도적",
  500: "운영자", 510: "운영자"
};

export function jobName(job: number): string {
  if (job === 0) return "초보자";
  const branch = Math.floor(job / 10) * 10;
  const tier = job % 10;
  const base = FAMILY[branch] ?? FAMILY[Math.floor(job / 100) * 100] ?? `직업 ${job}`;
  return tier === 1 ? `상급 ${base}` : tier >= 2 ? `최상급 ${base}` : base;
}
