// procart 렌더 페이지 진입점.
// - 기본: 실행기(render.mjs)가 window.procart.render(job)을 불러 shot마다 2x premultiplied RGBA를 받는다.
// - ?gallery: 렌더 결과(.runtime/procart)를 분류별로 게임풍·흰색·검은색 배경에 보여 준다.
import { renderShot } from "./core/render.ts";
import { Rng } from "./core/rng.ts";
import { paletteSnapshot, withRampRemap, type RampRemap } from "./core/toon.ts";
import type { Job, ShotResult } from "./core/types.ts";
import { RECIPES } from "./recipes/index.ts";

declare global {
  interface Window {
    procart?: {
      recipes(): { id: string; version: number; category: string }[];
      palette(): unknown;
      render(job: Job): ShotResult[];
    };
  }
}

function render(job: Job): ShotResult[] {
  const recipe = RECIPES.get(job.recipe);
  if (!recipe) throw new Error(`없는 레시피다: ${job.recipe}`);
  const rng = new Rng(`${job.recipe}@${recipe.version}|${job.seed}`);
  // 지역 팔레트(params.remap)는 plan 단계 색 조회와 layers 생성(renderShot) 모두에 적용한다.
  return withRampRemap(job.params.remap as RampRemap | undefined, () => recipe.plan(job, { rng }).map(renderShot));
}

const query = new URLSearchParams(location.search);
if (query.has("gallery")) {
  void import("./gallery.ts").then(module => module.showGallery(document.getElementById("app")!));
} else {
  window.procart = {
    recipes: () => [...RECIPES.values()].map(r => ({ id: r.id, version: r.version, category: r.category })),
    palette: paletteSnapshot,
    render
  };
  document.title = "procart ready";
}
