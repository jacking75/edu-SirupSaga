// 후보 비교 페이지 생성(계획 6.4.5 2단계): .runtime/artgen/review.html
// 각 후보의 원본과 후처리 결과를 게임풍 배경·흰 배경·검은 배경 위에 놓고 키 색 잔여·이음매 값과 기준점을 표시한다.
// 사용법: node tools/artgen/review.mjs [--runtime-dir <디렉토리>]
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { DEFAULT_RUNTIME_DIR, parseArgs } from './common.mjs';
import { listCandidates } from './candidates.mjs';

const opts = parseArgs(process.argv.slice(2), [], ['--runtime-dir']);
const runtimeDir = opts['runtime-dir'] ?? DEFAULT_RUNTIME_DIR;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const url = (path) => relative(runtimeDir, path).split(sep).map(encodeURIComponent).join('/');
const BACKGROUNDS = [['게임', 'bg-game'], ['흰색', 'bg-white'], ['검은색', 'bg-black']];
// 작은 sprite는 확대하고 큰 결과(지형 시트)는 줄여 한 화면에서 비교한다. 긴 변 360px 이하.
const zoomFor = (w, h) => { const z = Math.min(3, 360 / Math.max(w, h)); return z >= 1 ? Math.floor(z) : z; };

function markers(points, zoom) {
  return Object.entries(points ?? {})
    .filter(([, p]) => p)
    .map(([name, p]) => `<i class="mark${name === 'pivot' || name === 'foot' ? ' main' : ''}" title="${esc(name)}" style="left:${p.x * zoom}px;top:${p.y * zoom}px"></i>`)
    .join('');
}

function outputView(candidateDir, out) {
  const src = url(join(candidateDir, 'post', `${out.name}@2x.png`));
  const [w, h] = out.size2x;
  const ZOOM = zoomFor(w, h);
  const cells = BACKGROUNDS.map(([label, cls]) => `
      <figure class="${cls}"><div class="stage" style="width:${w * ZOOM}px;height:${h * ZOOM}px">
        <img src="${src}" width="${w * ZOOM}" height="${h * ZOOM}" alt="">${markers(out.points2x, ZOOM)}</div>
        <figcaption>${label} ×${+ZOOM.toFixed(2)}</figcaption></figure>`).join('');
  const actual = Math.max(w, h) > 360 ? '' : `<figure class="bg-game"><div class="stage"><img src="${src}" width="${w}" height="${h}" alt=""></div><figcaption>게임 크기(@2x)</figcaption></figure>`;
  return `<div class="output"><h4>${esc(out.name)} <small>${w}×${h}@2x · ${out.size1x.join('×')}@1x${out.bone ? ` · 뼈 ${esc(out.bone)}` : ''}</small></h4><div class="row">${actual}${cells}</div></div>`;
}

function candidateCard(m) {
  const post = m.post ?? {};
  const numbers = [
    ['실제 모델', m.realModel], ['비용', m.cost ? `${m.cost.costPoints ?? '?'} point $${m.cost.costUsd} (${m.cost.costSource})` : '-'],
    ['키 잔여(원본 크기)', post.keyResidue], ['키 잔여(@2x 출력)', post.outputResidue], ['잡티 제거 px', post.islandRemovedPx],
    ['이음매 전/후', post.seamBefore !== undefined ? `${post.seamBefore} → ${post.seamAfter} (축소 후 ${post.seamAfterResize})` : null],
    ['빈 칸', post.emptyCells?.length ? post.emptyCells.join(', ') : null], ['후처리 오류', post.error],
  ].filter(([, v]) => v !== null && v !== undefined && v !== '');
  const warn = (post.keyResidue > 0 || post.outputResidue > 0 || post.error || post.emptyCells?.length) ? ' warn' : '';
  const outputs = Array.isArray(post.outputs) ? post.outputs : [];
  const postDir = join(m.dir, 'post');
  const hasPost = existsSync(postDir) && readdirSync(postDir).some((f) => f.endsWith('.png'));
  return `
  <section class="card${warn}">
    <h3>후보 ${m.candidate} <code>node tools/artgen/approve.mjs ${esc(m.jobId)} ${m.candidate}</code></h3>
    <table>${numbers.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table>
    <figure class="bg-checker original"><img src="${url(join(m.dir, 'original.png'))}" alt=""><figcaption>원본 ${esc(post.sourceSize?.join('×'))}</figcaption></figure>
    ${hasPost ? outputs.map((o) => outputView(m.dir, o)).join('') : '<p>후처리 결과 없음</p>'}
  </section>`;
}

const jobs = listCandidates(runtimeDir);
const body = jobs.map(({ jobId, current, olderCount }) => {
  const m0 = current[0];
  return `
<article>
  <h2>${esc(m0.title ?? jobId)} <small>${esc(jobId)} · ${esc(m0.kind)} · ${esc(m0.model)} · ${esc(m0.aspectRatio)} · 키 ${esc(m0.keyColor ?? '없음')}</small></h2>
  <p class="meta">prompt ${esc(m0.promptHash.slice(0, 12))} · 참조 ${m0.refs.length}장${m0.refs.map((r) => ` ${esc(r.path)}`).join(',')}${olderCount ? ` · 이전 프롬프트 후보 ${olderCount}개는 숨김` : ''}</p>
  <details><summary>프롬프트</summary><pre>${esc(m0.prompt)}</pre></details>
  <div class="cards">${current.map(candidateCard).join('')}</div>
</article>`;
}).join('');

const html = `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>artgen 후보 검토</title>
<style>
  :root { color-scheme: light; font-family: system-ui, 'Malgun Gothic', sans-serif; }
  body { margin: 16px; background: #f4f4f2; color: #222; }
  h1 { font-size: 20px; } h2 { font-size: 17px; margin-top: 32px; } h2 small, h4 small { color: #666; font-weight: normal; }
  .meta { color: #555; font-size: 13px; } pre { white-space: pre-wrap; background: #fff; padding: 8px; font-size: 12px; }
  .cards { display: flex; flex-direction: column; gap: 16px; }
  .card { background: #fff; border: 1px solid #ccc; border-radius: 8px; padding: 12px; overflow-x: auto; }
  .card.warn { border-color: #d9480f; box-shadow: 0 0 0 2px #ffd8a8; }
  .card h3 { font-size: 15px; margin: 0 0 8px; } code { background: #eef; padding: 2px 6px; font-size: 12px; }
  table { font-size: 12px; border-collapse: collapse; margin-bottom: 8px; } th { text-align: left; padding: 2px 10px 2px 0; color: #555; font-weight: normal; }
  .row { display: flex; gap: 10px; flex-wrap: wrap; align-items: flex-end; }
  figure { margin: 0; padding: 8px; border-radius: 6px; display: inline-block; vertical-align: bottom; } figcaption { font-size: 11px; margin-top: 4px; opacity: .8; }
  .original img { max-width: 360px; max-height: 360px; display: block; }
  .stage { position: relative; } .stage img { display: block; }
  .bg-game { background: linear-gradient(#9fd3ff 0%, #d9f0ff 55%, #7cc56b 55%, #5a9c47 100%); color: #123; }
  .bg-white { background: #fff; border: 1px solid #ddd; } .bg-black { background: #000; color: #eee; }
  .bg-checker { background: repeating-conic-gradient(#ddd 0 25%, #fff 0 50%) 0 0 / 16px 16px; }
  .mark { position: absolute; width: 7px; height: 7px; margin: -4px 0 0 -4px; border: 1px solid #fff; background: #1e63d6; border-radius: 50%; }
  .mark.main { background: #e53935; width: 9px; height: 9px; margin: -5px 0 0 -5px; }
</style></head>
<body>
<h1>artgen 후보 검토 <small>(${new Date().toISOString()})</small></h1>
<p class="meta">빨간 점은 pivot·발 기준점, 파란 점은 자식 뼈 joint다. 주황 테두리 카드는 키 잔여·빈 칸·후처리 오류가 있는 후보다. 승인 기준은 assets-src/art/style/style-guide.md를 따른다.</p>
${body || '<p>후보가 없다. node tools/artgen/run.mjs로 먼저 생성한다.</p>'}
</body></html>
`;
const out = join(runtimeDir, 'review.html');
writeFileSync(out, html);
console.log(`검토 페이지: ${out} (작업 ${jobs.length}개, 후보 ${jobs.reduce((s, j) => s + j.current.length, 0)}개)`);
