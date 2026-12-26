// docs/book/src의 본문 조각을 공통 지면으로 감싸 docs/book/*.html을 만든다.
// 코드 발췌는 저장소 파일에서 직접 읽고, 내부 링크·그림·발췌 기준이 없으면 실패한다.
//   node tools/build-book.mjs          생성
//   node tools/build-book.mjs --check  생성물이 최신인지 검사(쓰지 않는다)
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

// <excerpt src="경로" from="시작 줄에 있는 문자열" lines="12" omit="생략 설명"></excerpt>
function excerpt(attributes, page) {
  const get = name => new RegExp(`${name}="([^"]*)"`).exec(attributes)?.[1];
  const src = get("src"), from = get("from")?.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">"), count = Number(get("lines") ?? 0);
  const path = src && join(root, src);
  if (!path || !existsSync(path)) { problems.push(`${page}: 발췌 파일이 없다: ${src}`); return ""; }
  excerpted.add(src);
  const lines = readFileSync(path, "utf8").replace(/^﻿/, "").split(/\r?\n/);
  const start = lines.findIndex(line => line.includes(from));
  if (start < 0 || !count) { problems.push(`${page}: 발췌 기준이 없다: ${src} "${from}"`); return ""; }
  const selected = lines.slice(start, start + count);
  const indent = Math.min(...selected.filter(l => l.trim()).map(l => l.length - l.trimStart().length));
  const code = selected.map(l => l.slice(indent)).join("\n");
  const language = src.endsWith(".cs") ? "cs" : /\.(ts|mjs)$/.test(src) ? "ts" : src.endsWith(".ps1") ? "ps" : "text";
  const omit = get("omit") ? ` · 생략: ${escape(get("omit"))}` : "";
  return `<figure class="code"><figcaption><span class="tag">실제 코드</span> <a href="../../${src}">${src}</a> ${selected.length === 1 ? start + 1 : `${start + 1}–${start + selected.length}`}행 · 기준 <code>${meta.baseCommit}</code>${omit}</figcaption><pre tabindex="0"><code>${highlight(code, language)}</code></pre></figure>`;
}

const pages = meta.pages;
const chapters = pages.filter(p => p.chapter);
const index = new Map(); // 찾아보기: 용어 -> [page, id]

function render(page, position) {
  let body = readFileSync(join(sourceDir, page.file), "utf8").replace(/^﻿/, "");
  body = body.replace(/<excerpt\s([^>]*)><\/excerpt>/g, (_, a) => excerpt(a, page.file));
  let figure = 0;
  body = body.replace(/<figcaption data-figure>/g, () => `<figcaption><span class="tag">그림 ${page.chapter ?? "부록"}-${++figure}</span> `);
  let term = 0;
  body = body.replace(/<dfn>([^<]+)<\/dfn>/g, (_, name) => {
    const id = `term-${++term}`;
    if (!index.has(name)) index.set(name, []);
    index.get(name).push({ page, id });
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

  const order = pages.indexOf(page);
  const previous = chapters[chapters.indexOf(page) - 1] ?? (page.chapter === 1 ? pages[0] : undefined);
  // 용어집·정오표 같은 부록에는 "다음 장"이 없다.
  const next = page.file === "index.html" ? chapters[0] : page.chapter ? chapters[chapters.indexOf(page) + 1] : undefined;
  const link = (p, label, rel) => p ? `<a rel="${rel}" href="${p.file}">${label}: ${escape(p.title)}</a>` : "<span></span>";
  const contents = [...body.matchAll(/<h2 id="([^"]+)">([\s\S]*?)<\/h2>/g)]
    .map(([, id, text]) => `<li><a href="#${id}">${text.replace(/<[^>]+>/g, "")}</a></li>`).join("");
  const heading = page.chapter ? `${page.chapter}장. ${page.title}` : page.title;
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(heading)} · ${escape(meta.title)}</title>
<link rel="stylesheet" href="book.css">
</head>
<body>
<a class="skip" href="#main">본문으로 건너뛰기</a>
<header>
<a href="index.html">${escape(meta.title)}</a>
<nav aria-label="장 목록"><ol>${chapters.map(c => `<li><a href="${c.file}"${c === page ? ' aria-current="page"' : ""} title="${escape(c.title)}" aria-label="${c.chapter}장 ${escape(c.title)}">${c.chapter}</a></li>`).join("")}</ol></nav>
</header>
<main id="main">
<h1>${escape(heading)}</h1>
${page.minutes ? `<p class="meta">예상 시간 ${page.minutes}분(추정, 사람의 소요 시간은 재지 않았다) · 기준 커밋 <code>${meta.baseCommit}</code></p>` : ""}
${contents && page.chapter ? `<nav class="toc" aria-label="이 장의 차례"><ol>${contents}</ol></nav>` : ""}
${body}
</main>
<footer>
<nav aria-label="이전·다음">${link(previous, "이전", "prev")}${link(next, "다음", "next")}</nav>
<p><a href="index.html">목차</a> · <a href="glossary.html">용어집</a> · <a href="keyword-index.html">찾아보기</a> · <a href="errata.html">정오표</a> · <a href="notices.html">고지</a></p>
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
    .map(([name, hits]) => `<li>${escape(name)}: ${hits.map(h => `<a href="${h.page.file}#${h.id}">${h.page.chapter ? h.page.chapter + "장" : escape(h.page.title)}</a>`).join(", ")}</li>`);
  // 다른 쪽에서 모은 용어를 본문의 <!--index--> 자리에 넣는다.
  const template = render(indexPage);
  outputs.set(indexPage.file, template.replace("<!--index-->", `<ul>${items.join("")}</ul>`));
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
