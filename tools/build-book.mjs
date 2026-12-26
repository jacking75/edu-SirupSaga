// docs/book/src의 본문 조각을 공통 지면으로 감싸 docs/book/*.html을 만든다.
// 코드 발췌는 저장소 파일에서 직접 읽고, 내부 링크·그림·발췌 기준이 없으면 실패한다.
//   node tools/build-book.mjs          생성
//   node tools/build-book.mjs --check  생성물이 최신인지 검사(쓰지 않는다)
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const bookDir = join(root, "docs", "book");
const sourceDir = join(bookDir, "src");
const check = process.argv.includes("--check");
const meta = JSON.parse(readFileSync(join(sourceDir, "book.json"), "utf8"));
const problems = [];
const excerpted = new Set();

const escape = text => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const keywords = {
  cs: "abstract as async await base bool break byte case catch checked class const continue decimal default do double else enum event false finally fixed float for foreach goto if in int interface internal is lock long namespace new not null object out override partial params private protected public readonly record ref return sealed short static string struct switch this throw true try typeof uint ulong unchecked using var virtual void volatile when while with yield",
  ts: "abstract as async await boolean break case catch class const continue default do else enum export extends false finally for from function if implements import in instanceof interface let new null number of private protected public readonly return static string super switch this throw true try type typeof undefined var void while yield",
  ps: "foreach if else function param try catch finally return"
};

function highlight(code, language) {
  const words = new Set((keywords[language] ?? "").split(" "));
  const pattern = language === "ps"
    ? /(#[^\n]*)|("(?:[^"`\n]|`.)*"|'[^'\n]*')|\b([A-Za-z_]\w*)\b/g
    : /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\b([A-Za-z_]\w*)\b/g;
  let out = "", last = 0;
  for (const match of code.matchAll(pattern)) {
    out += escape(code.slice(last, match.index));
    const [whole, comment, string, word] = match;
    if (comment) out += `<span class="c">${escape(whole)}</span>`;
    else if (string) out += `<span class="s">${escape(whole)}</span>`;
    else if (words.has(word)) out += `<span class="k">${whole}</span>`;
    else out += escape(whole);
    last = match.index + whole.length;
  }
  return out + escape(code.slice(last));
}

const circled = ["❶", "❷", "❸", "❹", "❺", "❻", "❼", "❽", "❾", "❿"];

// <excerpt src="경로" from="시작 줄에 있는 문자열" lines="12" omit="생략 설명">
//   <note at="해설할 줄에 있는 문자열">그 줄의 해설(HTML)</note>
// </excerpt>
function excerpt(attributes, inner, page) {
  const get = name => new RegExp(`${name}="([^"]*)"`).exec(attributes)?.[1];
  const src = get("src"), from = get("from")?.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">"), count = Number(get("lines") ?? 0);
  const path = src && join(root, src);
  if (!path || !existsSync(path)) { problems.push(`${page}: 발췌 파일이 없다: ${src}`); return ""; }
  const revision = get("start") !== undefined;
  if (!revision) excerpted.add(src);
  const lines = readFileSync(path, "utf8").replace(/^﻿/, "").split(/\r?\n/);
  const start = revision ? Number(get("start")) - 1 : lines.findIndex(line => line.includes(from));
  if (start < 0 || !count) { problems.push(`${page}: 발췌 기준이 없다: ${src} "${from}"`); return ""; }
  const selected = lines.slice(start, start + count);
  // 개정판은 기준 커밋에 없는 실습과 변경한 게임 파일도 인용한다.
  if (revision && (selected.length !== count ||
      createHash("sha256").update(selected.join("\n")).digest("hex").slice(0, 16) !== get("digest")))
    problems.push(`${page}: 개정판 발췌와 해설을 다시 확인한다: ${src} ${start + 1}행`);
  const indent = Math.min(...selected.filter(l => l.trim()).map(l => l.length - l.trimStart().length));
  const code = selected.map(l => l.slice(indent)).join("\n");
  const language = src.endsWith(".cs") ? "cs" : /\.(tsx?|mjs)$/.test(src) ? "ts" : src.endsWith(".ps1") ? "ps" : "text";
  const omit = get("omit") ? ` · 생략: ${escape(get("omit"))}` : "";
  const notes = [...inner.matchAll(/<note at="([^"]*)">([\s\S]*?)<\/note>/g)].map(([, at, text]) => {
    const needle = at.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
    const line = selected.findIndex(l => l.includes(needle));
    if (line < 0) problems.push(`${page}: 해설할 줄이 발췌 안에 없다: ${src} "${at}"`);
    return { line, text };
  }).sort((a, b) => a.line - b.line);
  // 여러 줄 주석·문자열의 span이 줄 경계를 넘으면 줄마다 닫고 다시 연다.
  let open = [];
  const rows = highlight(code, language).split("\n").map((html, i) => {
    const prefix = open.join("");
    for (const [tag] of html.matchAll(/<span[^>]*>|<\/span>/g)) tag === "</span>" ? open.pop() : open.push(tag);
    const marked = notes.flatMap((n, k) => n.line === i ? [k] : []);
    const gutter = marked.length ? `${marked.map(k => circled[k]).join("")} ${start + i + 1}` : `${start + i + 1}`;
    return `<span class="line${marked.length ? " noted" : ""}"${marked.map(k => ` data-n${k + 1}`).join("")} data-ln="${gutter}">${prefix}${html}${"</span>".repeat(open.length)}</span>`;
  }).join("\n");
  const explained = notes.length ? `<ol class="notes">${notes.map((n, k) => `<li data-n="${k + 1}"><b class="mark" aria-hidden="true">${circled[k]}</b> ${n.text}</li>`).join("")}</ol>` : "";
  return `<figure class="code"><figcaption><span class="tag">실제 코드</span> <a href="../../${src}">${src}</a> ${selected.length === 1 ? start + 1 : `${start + 1}–${start + selected.length}`}행 · ${revision ? "개정판" : `기준 <code>${meta.baseCommit}</code>`}${omit}</figcaption><pre tabindex="0"><code>${rows}</code></pre>${explained}</figure>`;
}

// <sequence title="그림 제목" actors="브라우저|Gateway|GameNode">
//   1>2 | 화살표 위의 짧은 말 | 이 단계의 해설(HTML)
// </sequence>
// 1부터 세는 참여자 번호다. 같은 번호끼리는 그 안에서의 처리, "-->"는 응답·통지(점선)다.
let sequences = 0;
function sequence(attributes, inner, page) {
  const get = name => new RegExp(`${name}="([^"]*)"`).exec(attributes)?.[1] ?? "";
  const actors = get("actors").split("|");
  const steps = inner.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(line => {
    const match = /^(\d+)\s*(-{0,2}>)\s*(\d+)\s*\|([^|]*)\|([\s\S]*)$/.exec(line);
    if (!match || actors[match[1] - 1] === undefined || actors[match[3] - 1] === undefined) {
      problems.push(`${page}: sequence 줄을 읽을 수 없다: ${line}`);
      return null;
    }
    return { from: +match[1], reply: match[2] === "-->", to: +match[3], label: match[4].trim(), text: match[5].trim() };
  }).filter(Boolean);
  const column = actors.length >= 5 ? 168 : 190, width = column * actors.length, top = 52, row = 52;
  const height = top + row * steps.length + 16;
  const x = i => column * (i - .5);
  const id = `seq-${++sequences}`;
  const head = actors.map((a, i) => `<rect class="box" x="${x(i + 1) - (column - 24) / 2}" y="6" width="${column - 24}" height="32" rx="6"/><text x="${x(i + 1)}" y="27" text-anchor="middle">${escape(a)}</text><line class="life" x1="${x(i + 1)}" y1="38" x2="${x(i + 1)}" y2="${height - 6}"/>`).join("");
  const arrows = steps.map((s, i) => {
    const y = top + row * i + 34, a = x(s.from), b = x(s.to), self = s.from === s.to;
    const side = self && s.from === actors.length ? -1 : 1;
    const path = self ? `M${a} ${y - 14} h${36 * side} v18 h${-30 * side}` : `M${a} ${y} H${b + (b > a ? -6 : 6)}`;
    const tipX = self ? a : b, tipY = self ? y + 4 : y, dir = self ? -side : Math.sign(b - a);
    const tx = self ? a + 46 * side : (a + b) / 2, ty = self ? y - 3 : y - 8;
    const anchor = self ? (side > 0 ? "start" : "end") : "middle";
    return `<g data-step="${i + 1}"><path class="arrow${s.reply ? " reply" : ""}" d="${path}"/><path class="tip" d="M${tipX} ${tipY} l${-10 * dir} -5 v10 z"/><text class="label" x="${tx}" y="${ty}" text-anchor="${anchor}">${i + 1}. ${escape(s.label)}</text></g>`;
  }).join("");
  const title = escape(get("title"));
  return `<figure class="stepper"><figcaption data-figure>${title}</figcaption><div class="diagram-wrap" tabindex="0"><svg class="diagram" viewBox="0 0 ${width} ${height}" style="min-width:${Math.min(700, Math.round(width * .8))}px;max-width:${width}px" role="img" aria-labelledby="${id}"><title id="${id}">${title}. 순서는 아래 목록과 같다.</title>${head}${arrows}</svg></div><ol>${steps.map(s => `<li><strong>${escape(s.from === s.to ? actors[s.from - 1] : `${actors[s.from - 1]} → ${actors[s.to - 1]}`)}: ${escape(s.label)}.</strong> ${s.text}</li>`).join("")}</ol></figure>`;
}

const pages = meta.pages;
const chapters = pages.filter(p => p.chapter);
const [title, subtitle] = meta.title.split(" — ");
const index = new Map(); // 찾아보기: 용어 -> [page, id]

function render(page) {
  let body = readFileSync(join(sourceDir, page.file), "utf8").replace(/^﻿/, "");
  // 짧은 명령은 한 지면에 두고 긴 예제는 다음 쪽으로 이어진다.
  body = body.replace(/<pre tabindex="0"><code>([\s\S]*?)<\/code><\/pre>/g, (block, code) =>
    code.split("\n").length <= 5 ? block.replace("<pre ", '<pre class="short-code" ') : block);
  body = body.replace(/<excerpt\s([^>]*)>([\s\S]*?)<\/excerpt>/g, (_, a, inner) => excerpt(a, inner, page.file));
  body = body.replace(/<sequence\s([^>]*)>([\s\S]*?)<\/sequence>/g, (_, a, inner) => sequence(a, inner, page.file));
  let figure = 0;
  body = body.replace(/<figcaption data-figure>/g, () => `<figcaption><span class="tag">그림 ${page.chapter ?? "부록"}-${++figure}</span> `);
  let term = 0, section = 0;
  body = body.replace(/<h2 id="[^"]+">|<dfn>([^<]+)<\/dfn>/g, (markup, name) => {
    if (!name) {
      section++;
      return page.chapter ? `${markup}<span class="section-no">${page.chapter}.${section}</span> ` : markup;
    }
    const id = `term-${++term}`;
    if (!index.has(name)) index.set(name, []);
    index.get(name).push({ page, id, section });
    return `<dfn id="${id}">${name}</dfn>`;
  });
  // 화면 낭독기가 제목 칸의 방향을 알도록, 값 칸이 없는 줄은 열 제목, 있는 줄은 행 제목으로 표시한다.
  body = body.replace(/<tr>([\s\S]*?)<\/tr>/g, (_, cells) => `<tr>${cells.replace(/<th>/g, `<th scope="${/<td[\s>]/.test(cells) ? "row" : "col"}">`)}</tr>`);
  // 좁은 화면에서 가로로 넘치는 표는 키보드로 스크롤한다. 화면 낭독기가 구분하도록 영역에 표 제목이나 순번을 붙인다.
  let table = 0;
  body = body.replace(/<table>[\s\S]*?<\/table>/g, markup => {
    const caption = /<caption>([\s\S]*?)<\/caption>/.exec(markup)?.[1].replace(/<[^>]+>/g, "").replace(/"/g, "&quot;");
    table += 1;
    return `<div class="table-wrap" role="region" tabindex="0" aria-label="${caption ?? `표 ${table}`}">${markup}</div>`;
  });

  const lead = page.chapter ? /^<p class="lead">.*?<\/p>/.exec(body)?.[0] ?? "" : "";
  body = body.slice(lead.length);
  const previous = chapters[chapters.indexOf(page) - 1] ?? (page.chapter === 1 ? pages[0] : undefined);
  // 용어집·정오표 같은 부록에는 "다음 장"이 없다.
  const next = page.file === "index.html" ? chapters[0] : page.chapter ? chapters[chapters.indexOf(page) + 1] : undefined;
  const link = (p, label, rel) => p ? `<a rel="${rel}" href="${p.file}">${label}: ${escape(p.title)}</a>` : "<span></span>";
  const contents = [...body.matchAll(/<h2 id="([^"]+)">([\s\S]*?)<\/h2>/g)]
    .map(([, id, text]) => `<li><a href="#${id}">${text.replace(/^<span class="section-no">.*?<\/span> /, "").replace(/<[^>]+>/g, "")}</a></li>`).join("");
  const heading = page.chapter ? `${page.chapter}장. ${page.title}` : page.title;
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(heading)} · ${escape(meta.title)}</title>
<link rel="stylesheet" href="book.css">
<script src="book.js" defer></script>
</head>
<body>
<a class="skip" href="#main">본문으로 건너뛰기</a>
<header>
<a href="index.html">${escape(meta.title)}</a>
<nav aria-label="장 목록"><ol>${chapters.map(c => `<li><a href="${c.file}"${c === page ? ' aria-current="page"' : ""} title="${escape(c.title)}" aria-label="${c.chapter}장 ${escape(c.title)}">${c.chapter}</a></li>`).join("")}</ol></nav>
</header>
<main id="main">
<h1>${page.file === "index.html" ? escape(title) + (subtitle ? `<small>${escape(subtitle)}</small>` : "") : escape(heading)}</h1>
${page.minutes ? `<p class="meta">예상 ${page.minutes}분 · <a href="index.html#toc">시간 산정 기준</a> · ${page.chapter >= 10 ? "2부 · 개정판 실습" : `1부 · 기준 <code>${meta.baseCommit}</code>`}</p>` : ""}
${lead ? lead + "\n" : ""}${contents && page.chapter ? `<nav class="toc" aria-label="이 장의 차례"><b>이 장의 차례</b><ol>${contents}</ol></nav>` : ""}
${body}
</main>
<footer>
<nav aria-label="이전·다음">${link(previous, "이전", "prev")}${link(next, "다음", "next")}</nav>
<p><a href="index.html">목차</a> · <a href="design-guide.html">설계 참고서</a> · <a href="glossary.html">용어집</a> · <a href="keyword-index.html">찾아보기</a> · <a href="errata.html">정오표</a> · <a href="notices.html">고지</a></p>
</footer>
</body>
</html>
`;
}

const outputs = new Map();
for (const page of pages.filter(p => p.file !== "keyword-index.html")) outputs.set(page.file, render(page));

const indexPage = pages.find(p => p.file === "keyword-index.html");
if (indexPage) {
  const items = [...index.entries()].sort((a, b) => a[0].localeCompare(b[0], "ko"))
    .map(([name, hits]) => `<li>${escape(name)}　${hits.map(h => `<a href="${h.page.file}#${h.id}">${h.page.chapter ? h.page.chapter + "장 " + h.section + "절" : escape(h.page.title)}</a>`).join(", ")}</li>`);
  // 다른 쪽에서 모은 용어를 본문의 <!--index--> 자리에 넣는다.
  const template = render(indexPage);
  outputs.set(indexPage.file, template.replace("<!--index-->", `<ul class="terms">${items.join("")}</ul>`));
}

// 발췌 파일이 기준 커밋과 같아야 줄 번호와 "기준 커밋" 표시가 참이다. git 정보가 없는 배포 묶음에서는 건너뛰고 결과에 적는다.
let skipped = "";
if (!existsSync(join(root, ".git"))) skipped = ` (git 정보가 없어 발췌 파일과 기준 커밋 ${meta.baseCommit}의 대조는 건너뛰었다)`;
else if (excerpted.size) {
  try {
    const changed = execFileSync("git", ["diff", "--name-only", meta.baseCommit, "--", ...excerpted], { cwd: root, encoding: "utf8" }).trim();
    if (changed) problems.push(`기준 커밋 ${meta.baseCommit} 뒤에 바뀐 발췌 파일: ${changed.split("\n").join(", ")}`);
  } catch (error) {
    problems.push(`기준 커밋 ${meta.baseCommit}을 확인할 수 없다: ${error.message.split("\n")[0]}`);
  }
}

// 내부 링크와 그림 검사
const ids = new Map([...outputs].map(([file, html]) => [file, new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]))]));
for (const [file, html] of outputs) {
  for (const [, url] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    if (/^https?:/.test(url)) continue;
    const [path, anchor] = url.split("#");
    const target = path || file;
    if (!outputs.has(target) && !existsSync(join(bookDir, target))) problems.push(`${file}: 없는 링크 ${url}`);
    else if (anchor && ids.has(target) && !ids.get(target).has(anchor)) problems.push(`${file}: 없는 위치 ${url}`);
  }
  for (const [img] of html.matchAll(/<img\s[^>]*>/g)) if (!/\salt="[^"]+"/.test(img)) problems.push(`${file}: 대체 설명 없는 그림`);
}

for (const [file, html] of outputs) {
  const path = join(bookDir, file);
  if (check) {
    if (!existsSync(path) || readFileSync(path, "utf8").replace(/\r\n/g, "\n") !== html.replace(/\r\n/g, "\n")) problems.push(`${file}: 생성물이 최신이 아니다`);
  } else writeFileSync(path, html);
}
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
console.log(`book ${check ? "check" : "build"} PASS: ${outputs.size}쪽${skipped}`);
