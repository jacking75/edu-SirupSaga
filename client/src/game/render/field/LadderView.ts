// 사다리·로프 그림 조각(CL08). content `ladders[]`의 x, y1~y2에 세로 반복 재료를 놓는다. 순수 계산이다.
//
// - 사다리: `<material>/ladder`(32×32, origin 위 가운데, 세로 반복)를 y1 − ladderTop부터 y2까지 늘인다.
//   위 발판 위로 조금 올라와야 잡는 곳으로 보인다.
// - 로프: `<material>/rope`(16×32)를 y1부터 y2 − ropeBottomGap까지 늘인다. 아래 끝은 땅에 닿지 않고 매달린다.
// - 판정(잡기 범위 ±12px, y1−4~y2+4)은 physics.ts가 content 값으로 하며 그림 크기를 쓰지 않는다.
// - 무늬는 위 끝에서 시작한다. 모르는 kind는 missing을 표시한 조각을 내고 check-terrain이 실패로 보고한다.
// IslandTerrain이 지형 mesh 끝(가장 앞)에 합쳐 한 draw call로 그린다.
import type { LadderLike, PieceMetrics, TerrainQuad, TerrainStyle } from "./terrainLayout.ts";

const PIECE_BY_KIND: Record<string, string> = { ladder: "ladder", rope: "rope" };

export function layoutLadders(ladders: readonly LadderLike[], style: TerrainStyle, metrics: (piece: string) => PieceMetrics | undefined): TerrainQuad[] {
  const out: TerrainQuad[] = [];
  for (const ladder of ladders) {
    const piece = PIECE_BY_KIND[ladder.kind];
    const role = ladder.kind === "rope" ? "rope" : "ladder";
    const m = piece ? metrics(piece) : undefined;
    const top = ladder.y1 - (role === "ladder" ? style.ladderTop : 0);
    const bottom = ladder.y2 - (role === "rope" ? style.ropeBottomGap : 0);
    const width = m?.width ?? 16;
    const left = ladder.x - (m ? m.origin[0] : width / 2);
    const repeat = (bottom - top) / (m?.height ?? 32);
    const quad: TerrainQuad = {
      piece: piece ?? `?${ladder.kind}`, role, chain: -1,
      p: [left, top, left + width, top, left + width, bottom, left, bottom],
      t: [0, 0, 1, 0, 1, repeat, 0, repeat],
      rect: [0, 0, width, m?.height ?? 32], wrapU: false, wrapV: true
    };
    if (!piece) quad.missing = `kind '${ladder.kind}'의 재료가 없다`;
    else if (!m) quad.missing = `재료 ${piece}가 없다`;
    out.push(quad);
  }
  return out;
}
