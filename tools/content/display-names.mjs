// 사용자에게 보이는 이름·문구의 원작 지명·고유명을 자체 한국어 이름으로 바꾸는 표(CL32).
// - 콘텐츠 생성기(build-*.mjs)와 운영 content 적용 도구(apply-display-names.mjs)가 같은 표를 쓴다.
// - verify-content.mjs는 ORIGINAL_NAME_PATTERNS로 표시 필드에 원작 이름이 남았는지 검사한다.
// - 내부 식별자(enum·protocol·DB 값·원본 경로·evidence id·GM 명령 별칭)는 바꾸지 않는다. 목록은 docs_working/verification/CL32.md.
// 이름은 모두 자체 결정이며 원본 근거가 없다. 지역 이름은 지역 세트(assets-src/maps/regions)의 areaName과 맞춘다.

/** 파티 이벤트 표시 이름(PartyEventKind 순서와 무관하게 kind 문자열로 찾는다). */
export const EVENT_NAMES = {
  Alley: '뒷골목 파티 퀘스트',
  ToyCastle: '장난감 성 파티 퀘스트',
  AbandonedMine: '폐광 시련',
  ShadowLordEasy: '그림자 마왕 원정'
};

/**
 * 이벤트 맵 표시 이름: `<자체 이벤트 이름> <단계>`(2026-10-06 사용자 결정, mapId·"임시 맵" 문구 없음).
 * 단계 맵은 N단계, 장난감 성 곁방은 "N단계 곁방 k", 보너스·보너스 출구, 순서만 있는 폐광은 N구역이다.
 */
export function eventMapName(event, mapId) {
  const name = EVENT_NAMES[event.kind];
  if (!name) throw new Error(`이벤트 표시 이름이 없다: ${event.kind}`);
  if (mapId === event.bonusMapId) return `${name} 보너스`;
  if (mapId === event.bonusExitMapId) return `${name} 보너스 출구`;
  const primary = event.primaryMaps ?? [];
  if (primary.length) {
    const stage = primary.indexOf(mapId);
    if (stage >= 0) return `${name} ${stage + 1}단계`;
    const parent = primary.indexOf(Math.floor(mapId / 100) * 100);
    if (parent < 0) throw new Error(`이벤트 곁방의 단계 맵이 없다: ${mapId}`);
    return `${name} ${parent + 1}단계 곁방 ${mapId % 100}`;
  }
  const index = event.maps.indexOf(mapId);
  if (index < 0) throw new Error(`이벤트 맵이 아니다: ${mapId}`);
  return event.kind === 'AbandonedMine' ? `${name} ${index + 1}구역` : `${name} ${index + 1}단계`;
}

/** GM 시험 맵·몹 이름의 원본 별칭(GM 명령 인자와 같은 소문자 별칭)을 표시 이름으로 바꾼다. */
export const GM_ALIAS_NAMES = {
  amherst: '새싹 마을', aqua: '바닷속 마을', balrog: '그림자 마왕', ellinia: '깊은 숲 마을', elnath: '눈 산 마을',
  ludi: '장난감 성', omega: '외계 기지', orbis: '구름 정원', pianus: '심해 거대어', sleepy: '동굴 마을',
  southperry: '남쪽 선착장', mushmom: '버섯 거인', zmushmom: '좀비 버섯 거인'
};
export const gmDisplayAlias = alias => GM_ALIAS_NAMES[alias] ?? alias;

/** 아이템 이름 고정 표(이벤트 아이템은 "<자체 이름> 임시 아이템"). */
export const ITEM_NAMES = {
  2010000: '테스트 길잡이의 사과',
  4001007: '뒷골목 쿠폰 임시 아이템', 4001008: '뒷골목 통행증 임시 아이템',
  4001015: '폐광 문서 임시 아이템', 4001016: '폐광 열쇠 임시 아이템',
  4001022: '장난감 성 통행증 임시 아이템', 4001023: '장난감 성 열쇠 임시 아이템'
};

/** 원문 전체를 바꾸는 문장(이름만 바꾸면 어색한 짧은 안내). */
const SENTENCES = {
  'Zakum is summoned by the force of Eye of Fire.': '불꽃의 눈의 힘으로 불꽃 거인이 깨어났다.'
};

// 긴 이름을 먼저 둔다. 영문은 앞이 영문자가 아니거나(#b 같은 색 코드 뒤 포함) 뒤가 소문자가 아닐 때만 바꾼다.
const ENGLISH = [
  ['MapleStory Maple Physical Fitness Test', '시럽사가 체력 시험'], ['MapleStory Physical Fitness Test', '시럽사가 체력 시험'],
  ["MapleGlobal's", '운영팀의'], ['Maple Team', '운영팀'], ['MapleStory', '시럽사가'], ['Maple Island', '새싹 섬'],
  ['Maple World', '시럽 세계'], ['Maple', '시럽'], ['Victoria Island', '초록 대륙'], ['Florina Beach', '꽃바다 해변'],
  ['Kerning City', '뒷골목 도시'], ['Kerning city', '뒷골목 도시'], ['Kerning Square', '뒷골목 광장'], ['Kerning', '뒷골목'],
  ['Lith Harbor', '바닷가 항구'], ['Southperry', '남쪽 선착장'], ['Amherst', '새싹 마을'], ['Henesys', '숲 마을'], ['henesys', '숲 마을'],
  ['Ellinia', '깊은 숲 마을'], ['Perion', '바위 협곡 마을'], ['Sleepywood', '동굴 마을'], ['El Nath', '눈 산 마을'],
  ['Orbis Tower', '구름 탑'], ['Orbis', '구름 정원'], ['Eos Tower', '시계 탑'], ['Eos', '시계 탑'],
  ['Ludibrium', '장난감 성'], ['Ludi', '장난감 성'], ['New Leaf City', '새잎 도시'], ['New Leaf city', '새잎 도시'],
  ['Dances with Balrog', '전사 전직 교관'], ['Grendel the Really Old', '마법사 전직 교관'], ['Grendel The Really Old', '마법사 전직 교관'],
  ['Athena Pierce', '궁수 전직 교관'], ['Dark Lord', '도적 전직 교관'], ['Kyrin', '해적 전직 교관'],
  ['Zakum', '불꽃 거인'], ['Balrog', '그림자 마왕'], ['Pianus', '심해 거대어'], ['Papulatus', '시계 마왕'], ['Mushmom', '버섯 거인'],
  ['Master Manji', '늙은 검객'], ['Tristan', '옛 영웅'], ['Mar the Fairy', '요정 마루'],
  ['Lucas', '촌장 노을'], ['Shanks', '선장 갈매기'], ['Cloy', '조련사 보리'], ['Mimiana', '아기 용'], ['Neinheart', '기사단 참모'],
  ['Tia', '다온'], ['Mia', '나린'], ['Ria', '하람'], ['Showa Town', '동쪽 옛 마을'], ['Mushroom Shrine', '버섯 사당'], ['Herb Town', '약초 마을'],
  ['Furano', '소라'], ['Shinta', '하늘'], ['Perry', '뱃사공 길'], ['Spinel', '보석상 린'], ['Sami', '산'], ['Kami', '숲'], ['Umi', '바다'],
  ['Nautilus', '고래 잠수함'], ['Ola Ola', '사다리 오르기'], ['Ant Tunnel', '개미굴'], ['Yakuza Boss', '조직 두목'], ['Vikin', '선장 바다'],
  ['Sharp Unknown', '낯선 골목']
];
const KOREAN = [
  ['빅토리아 아일랜드', '초록 대륙'], ['헤네시스', '숲 마을'], ['엘리니아', '깊은 숲 마을'], ['페리온', '바위 협곡 마을'],
  ['커닝시티', '뒷골목 도시'], ['커닝 시티', '뒷골목 도시'], ['커닝', '뒷골목'], ['리스항구', '바닷가 항구'], ['리스 항구', '바닷가 항구'],
  ['슬리피우드', '동굴 마을'], ['엘나스', '눈 산 마을'], ['오르비스', '구름 정원'], ['루디브리엄', '장난감 성'], ['루디', '장난감 성'],
  ['자쿰', '불꽃 거인'], ['발록', '그림자 마왕'], ['파풀라투스', '시계 마왕'], ['피아누스', '심해 거대어'], ['머쉬맘', '버섯 거인'],
  ['메이플', '시럽'], ['로저', '초보 길잡이']
];
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const RULES = [
  ...ENGLISH.map(([from, to]) => [new RegExp(`(?:(?<![A-Za-z])|(?<=#[a-zA-Z]))${escape(from)}(?![a-z])`, 'g'), to]),
  ...KOREAN.map(([from, to]) => [new RegExp(escape(from), 'g'), to])
];

/** 표시 문자열 하나를 바꾼다. 같은 입력에 같은 출력이며 두 번 적용해도 결과가 같다. */
export function localizeText(text) {
  if (typeof text !== 'string' || text.length === 0) return text;
  let out = SENTENCES[text] ?? text;
  for (const [pattern, to] of RULES) out = out.replace(pattern, to);
  return out;
}

/** 표시 필드에 남으면 안 되는 원작 이름 패턴(artgen 프롬프트 금지 목록도 이 표를 쓴다). */
export const ORIGINAL_NAME_PATTERNS = [
  /maple/i, /nexon/i, /wizet/i, /henesys/i, /ellinia/i, /perion/i, /kerning/i, /lith harbor/i, /orbis/i,
  /ludibrium/i, /\bludi/i, /el ?nath/i, /leafre/i, /mu ?lung/i, /zakum/i, /balrog/i, /pink ?bean/i, /pianus/i, /papulatus/i,
  /mushmom/i, /orange mushroom/i, /horny mushroom/i, /ribbon pig/i, /victoria island/i, /sleepywood/i, /southperry/i,
  /amherst/i, /florina/i, /eos tower/i, /athena pierce/i, /grendel/i, /new leaf city/i, /showa/i,
  /메이플/, /넥슨/, /위젯/, /헤네시스/, /엘리니아/, /페리온/, /커닝/, /리스 ?항구/, /오르비스/, /루디/,
  /엘나스/, /리프레/, /무릉/, /자쿰/, /발록/, /핑크빈/, /머쉬맘/, /주황버섯/, /뿔버섯/, /빅토리아/, /슬리피우드/,
  /파풀라투스/, /피아누스/, /로저/
];
export const findOriginalName = text => ORIGINAL_NAME_PATTERNS.find(pattern => pattern.test(text)) ?? null;
