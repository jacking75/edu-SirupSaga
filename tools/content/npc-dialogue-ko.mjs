// NPC 대사·선택지와 리액터 안내의 자체 한국어 문장 표(CL38).
// - 표(assets-src/content/npc-dialogue-ko.json)의 키는 CL32 이름 표(localizeText)를 거친 원본 영문 문장의 SHA-256이다. 원작 문장은
//   저장소에 두지 않는다. 값은 자체 한국어 문장(ko)과 원문에서 뽑은 표기 서명(토큰·선택지 순서·줄바꿈 수)이다.
//   같은 문장이 여러 NPC에 반복되므로 노드 key가 아니라 문장 단위로 둔다.
// - 문장은 원문 번역이 아니라 같은 분기·선택지·표기 토큰(#b·#k·#L0#·#m…#·#t…#·#p…# 등)과 줄바꿈 수를 지키는 자체 문장이다.
// - apply-display-names.mjs가 표시 필드에 적용하고, verify-content.mjs가 표시 필드의 영문 문장 잔존을 검사한다.
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

export const DIALOGUE_TABLE = new URL('../../assets-src/content/npc-dialogue-ko.json', import.meta.url);

// 앞에서부터 차례로 자른다. "#L0#Please"는 #L0#만 토큰이고, 색·굵기 토큰은 소문자 한 글자다.
const TOKEN = /#L\d+#|#[mtpoviMTPOVI]\d+#|#f[^#\r\n]+#|#[bkrengdl]|\{[a-z]+\}/g;
export const dialogueTokens = text => text.match(TOKEN) ?? [];
const choiceOrder = text => dialogueTokens(text).filter(token => token.startsWith('#L')).join('');
const lineBreaks = text => (text.match(/\n/g) ?? []).length;

// 한국어 화면에서 그대로 쓰는 약어. 그 밖의 두 글자 이상 영문 단어는 영문 문장이 남은 것으로 본다.
const ALLOWED_WORDS = new Set(['HP', 'MP', 'EXP', 'AP', 'SP', 'GM', 'NPC', 'PQ', 'Lv', 'VIP']);
/** 토큰을 뺀 문장에 남은 허용되지 않은 영문 단어 목록. */
export const englishWords = text => (text.replace(TOKEN, ' ').match(/[A-Za-z]{2,}/g) ?? []).filter(word => !ALLOWED_WORDS.has(word));

/** 표의 키. 원문 대신 저장한다. */
export const sourceKey = source => createHash('sha256').update(source, 'utf8').digest('hex');
/** 번역문이 지켜야 하는 원문의 표기 서명. */
export const signatureOf = source => ({ tokens: dialogueTokens(source).sort().join(''), choices: choiceOrder(source), lines: lineBreaks(source) });

/** 표 항목 하나의 문제 목록(빈 배열이면 통과). */
export function entryProblems({ ko, tokens, choices, lines }) {
  const problems = [];
  if (typeof ko !== 'string' || !ko.trim()) return ['빈 문장'];
  const actual = signatureOf(ko);
  if (actual.tokens !== tokens) problems.push(`토큰 불일치 ${tokens} → ${actual.tokens}`);
  if (actual.choices !== choices) problems.push('선택지 순서 불일치');
  if (actual.lines !== lines) problems.push(`줄바꿈 수 불일치 ${lines} → ${actual.lines}`);
  const words = englishWords(ko);
  if (words.length) problems.push(`영문 단어 ${words.join(',')}`);
  return problems;
}

/** 표를 읽고 모든 항목을 검사한다. 문제가 있으면 던진다. 반환값의 get(원문)은 자체 한국어 문장 또는 undefined다. */
export async function loadDialogueTable(path = DIALOGUE_TABLE) {
  const table = JSON.parse(await readFile(path, 'utf8'));
  if (table.schemaVersion !== 2 || !table.entries || typeof table.entries !== 'object') throw new Error('NPC 대사 표 형식이 잘못되었다.');
  const bad = Object.entries(table.entries).map(([key, entry]) => ({ key, problems: entryProblems(entry) })).filter(row => row.problems.length);
  if (bad.length) throw new Error(`NPC 대사 표 항목 ${bad.length}개가 잘못되었다: ${JSON.stringify(bad.slice(0, 5))}`);
  return { get: source => table.entries[sourceKey(source)]?.ko };
}
