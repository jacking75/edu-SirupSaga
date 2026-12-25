// NPC 대사·선택지와 리액터 안내의 자체 한국어 문장 표(CL38).
// - 표(assets-src/content/npc-dialogue-ko.json)의 키는 CL32 이름 표(localizeText)를 거친 현재 영문 문장이고 값은 자체 한국어 문장이다.
//   같은 문장이 여러 NPC에 반복되므로 노드 key가 아니라 문장 단위로 둔다.
// - 문장은 원문 번역이 아니라 같은 분기·선택지·표기 토큰(#b·#k·#L0#·#m…#·#t…#·#p…# 등)과 줄바꿈 수를 지키는 자체 문장이다.
// - apply-display-names.mjs가 표시 필드에 적용하고, verify-content.mjs가 표시 필드의 영문 문장 잔존을 검사한다.
import { readFile } from 'node:fs/promises';

export const DIALOGUE_TABLE = new URL('../../assets-src/content/npc-dialogue-ko.json', import.meta.url);

// 앞에서부터 차례로 자른다. "#L0#Please"는 #L0#만 토큰이고, 색·굵기 토큰은 소문자 한 글자다.
const TOKEN = /#L\d+#|#[mtpoviMTPOVI]\d+#|#f[^#\r\n]+#|#[bkrengdl]/g;
export const dialogueTokens = text => text.match(TOKEN) ?? [];
const choiceOrder = text => dialogueTokens(text).filter(token => token.startsWith('#L')).join('');
const lineBreaks = text => (text.match(/\n/g) ?? []).length;

// 한국어 화면에서 그대로 쓰는 약어. 그 밖의 두 글자 이상 영문 단어는 영문 문장이 남은 것으로 본다.
const ALLOWED_WORDS = new Set(['HP', 'MP', 'EXP', 'AP', 'SP', 'GM', 'NPC', 'PQ', 'Lv', 'VIP']);
/** 토큰을 뺀 문장에 남은 허용되지 않은 영문 단어 목록. */
export const englishWords = text => (text.replace(TOKEN, ' ').match(/[A-Za-z]{2,}/g) ?? []).filter(word => !ALLOWED_WORDS.has(word));

/** 표 항목 하나의 문제 목록(빈 배열이면 통과). */
export function entryProblems(source, ko) {
  const problems = [];
  if (typeof ko !== 'string' || !ko.trim()) return ['빈 문장'];
  if (JSON.stringify(dialogueTokens(source).sort()) !== JSON.stringify(dialogueTokens(ko).sort())) problems.push(`토큰 불일치 ${dialogueTokens(source).join('')} → ${dialogueTokens(ko).join('')}`);
  if (choiceOrder(source) !== choiceOrder(ko)) problems.push('선택지 순서 불일치');
  if (lineBreaks(source) !== lineBreaks(ko)) problems.push(`줄바꿈 수 불일치 ${lineBreaks(source)} → ${lineBreaks(ko)}`);
  const words = englishWords(ko);
  if (words.length) problems.push(`영문 단어 ${words.join(',')}`);
  return problems;
}

/** 표를 읽고 모든 항목을 검사한다. 문제가 있으면 던진다. */
export async function loadDialogueTable(path = DIALOGUE_TABLE) {
  const table = JSON.parse(await readFile(path, 'utf8'));
  if (table.schemaVersion !== 1 || !table.entries || typeof table.entries !== 'object') throw new Error('NPC 대사 표 형식이 잘못되었다.');
  const bad = Object.entries(table.entries).map(([source, ko]) => ({ source, problems: entryProblems(source, ko) })).filter(row => row.problems.length);
  if (bad.length) throw new Error(`NPC 대사 표 항목 ${bad.length}개가 잘못되었다: ${JSON.stringify(bad.slice(0, 5))}`);
  return new Map(Object.entries(table.entries));
}
