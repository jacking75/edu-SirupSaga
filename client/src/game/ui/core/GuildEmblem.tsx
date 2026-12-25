// 길드 문장(CL19 4번). 서버 값(EconomyGuildView emblemBackground 0~255, emblemSymbol 0~255, emblemColor 0~15)을 자체 규칙으로 그린다.
// 배경 = 모양(값 % 4: 원·방패·둥근 사각·마름모) + 색(값 ÷ 4의 16색 색상환), 무늬 = 16가지 도형(값 % 16), 무늬 색 = 16색 팔레트.
// 원작 문장 그림을 쓰지 않는 자체 디자인이며 SVG라 크기와 무관하게 선명하다.
export const EMBLEM_SHAPES = 4;
export const EMBLEM_SYMBOLS = 16;
export const EMBLEM_COLORS = 16;
export const EMBLEM_BACKGROUND_COLORS = 16;

const PALETTE = ["#ffffff", "#ffd76a", "#ff9a2a", "#ff5a5a", "#ff7ac8", "#c48cff", "#7a8cff", "#5ab8ff", "#3fd6c9", "#6ee07a", "#b7e04a", "#c8a06a", "#8a6038", "#a9b6d3", "#5a6680", "#1d2a44"];

const SYMBOLS: string[] = [
  "M16 6 L18.9 12.5 L26 13 L20.5 17.6 L22.2 24.5 L16 20.8 L9.8 24.5 L11.5 17.6 L6 13 L13.1 12.5 Z", // 별
  "M16 25 C6 18 7 9 12 9 C14.5 9 16 11 16 12.5 C16 11 17.5 9 20 9 C25 9 26 18 16 25 Z", // 하트
  "M16 6 C24 9 25 19 16 26 C7 19 8 9 16 6 Z M16 9 L16 24", // 잎
  "M15 5 L17 5 L17.5 19 L21 19 L21 21 L17.5 21 L17.5 25 L14.5 25 L14.5 21 L11 21 L11 19 L14.5 19 Z", // 검
  "M7 22 L9 11 L13 16 L16 9 L19 16 L23 11 L25 22 Z", // 왕관
  "M19 7 C12 7 9 12 9 16 C9 21 13 25 18 25 C14 23 12 20 12 16 C12 11 15 8 19 7 Z", // 달
  "M16 10 A6 6 0 1 1 15.99 10 Z M16 4 L16 7 M16 25 L16 28 M4 16 L7 16 M25 16 L28 16 M7.5 7.5 L9.6 9.6 M22.4 22.4 L24.5 24.5 M24.5 7.5 L22.4 9.6 M9.6 22.4 L7.5 24.5", // 해
  "M16 8 A3.5 3.5 0 1 1 16 15 A3.5 3.5 0 1 1 16 8 Z M10 13 A3.5 3.5 0 1 1 13 19 Z M22 13 A3.5 3.5 0 1 0 19 19 Z M12 21 A3.5 3.5 0 1 0 20 21 Z", // 꽃
  "M12 9 A2.5 2.5 0 1 1 11.99 9 Z M20 9 A2.5 2.5 0 1 1 19.99 9 Z M8 15 A2.3 2.3 0 1 1 7.99 15 Z M24 15 A2.3 2.3 0 1 1 23.99 15 Z M16 15 C21 15 23 22 19 24 C17 25 15 25 13 24 C9 22 11 15 16 15 Z", // 발자국
  "M6 20 C8 10 16 8 26 9 C21 11 19 13 18 15 C22 15 24 16 25 17 C20 18 16 20 14 24 C11 22 8 21 6 20 Z", // 날개
  "M8 7 L24 7 L24 15 C24 21 20 24 16 26 C12 24 8 21 8 15 Z M16 10 L16 22 M11 15 L21 15", // 방패 십자
  "M16 5 L26 16 L16 27 L6 16 Z M16 10 L21 16 L16 22 L11 16 Z", // 겹 마름모
  "M20 6 L20 20 A3.5 3.5 0 1 1 17 17 L17 11 L12 12 L12 22 A3.5 3.5 0 1 1 9 19 L9 9 Z", // 음표
  "M16 5 A2.5 2.5 0 1 1 15.99 5 Z M15 9 L17 9 L17 23 C20 23 23 21 24 18 L22 18 L25 15 L26 19 L25 18 C24 23 20 26 16 26 C12 26 8 23 7 18 L6 19 L7 15 L10 18 L8 18 C9 21 12 23 15 23 Z", // 닻
  "M16 5 C20 11 23 15 23 19 A7 7 0 1 1 9 19 C9 15 12 11 16 5 Z", // 물방울
  "M18 4 L9 18 L15 18 L13 28 L23 13 L17 13 Z" // 번개
];

function backgroundPath(shape: number): string {
  switch (shape) {
    case 0: return "M16 2 A14 14 0 1 1 15.99 2 Z";
    case 1: return "M4 3 L28 3 L28 15 C28 23 22 28 16 30 C10 28 4 23 4 15 Z";
    case 2: return "M8 2 L24 2 Q30 2 30 8 L30 24 Q30 30 24 30 L8 30 Q2 30 2 24 L2 8 Q2 2 8 2 Z";
    default: return "M16 1 L31 16 L16 31 L1 16 Z";
  }
}

export function emblemBackgroundColor(background: number): string {
  return `hsl(${(Math.floor(background / EMBLEM_SHAPES) % EMBLEM_BACKGROUND_COLORS) * (360 / EMBLEM_BACKGROUND_COLORS)} 52% 34%)`;
}

export function GuildEmblem({ background, symbol, color, size = 32 }: { background: number; symbol: number; color: number; size?: number }) {
  const fill = PALETTE[((color % EMBLEM_COLORS) + EMBLEM_COLORS) % EMBLEM_COLORS];
  return (
    <svg class="guild-emblem" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <path d={backgroundPath(background % EMBLEM_SHAPES)} fill={emblemBackgroundColor(background)} stroke="#f4e3b0" stroke-width="1.2" />
      <path d={SYMBOLS[symbol % EMBLEM_SYMBOLS]} fill={fill} stroke="#1a1208" stroke-width="0.8" stroke-linejoin="round" />
    </svg>
  );
}
