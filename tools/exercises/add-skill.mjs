// 6장 실습: 초보자가 쓰는 근접 공격 스킬 1901 "PebbleStrike"(고정 피해 5, 재사용 3초, MP 2)를 더한 콘텐츠 후보를 만든다.
// 운영 content는 바꾸지 않는다. 새 메시지나 서버 코드 없이 규칙 데이터만 늘린다.
//
//   node tools/exercises/add-skill.mjs --out .runtime/exercise/skill
//   node tools/content/verify-content.mjs .runtime/exercise/skill
//   powershell -File tools/start-local.ps1 -ContentRoot .runtime/exercise/skill
//   dotnet run --project tools/SirupSaga.PracticeClient -- skill
import { createHash } from 'node:crypto';
import { openContent, writeCandidate } from '../content/content-candidate.mjs';

const context = await openContent(process.argv.slice(2), '.runtime/exercise');
const abilities = await context.readJson('rules/abilities.json');
const preview = await context.readJson('preview.json');
if (abilities.skills.some(skill => skill.skillId === 1901)) throw new Error('이미 스킬 1901이 있다.');

// 같은 직업(초보자)의 기존 스킬을 틀로 삼고, 공격에 필요한 값만 바꾼다.
const template = abilities.skills.find(skill => skill.skillId === 1002);
const level = template.levels[0];
abilities.skills.push({
  ...template,
  skillId: 1901, name: 'PebbleStrike', effect: 1, stackGroup: 'skill:1901', effectContract: 'exercise-attack', maximumLevel: 1,
  levels: [{
    ...level, level: 1, hpCost: 0, mpCost: 2, cooldownMs: 3000, durationMs: 0, rangeX: 120, rangeY: 60,
    maximumTargets: 1, attackCount: 1, damagePercent: 100, fixedDamage: 5,
    bonuses: Object.fromEntries(Object.keys(level.bonuses).map(key => [key, 0])),
  }],
  // 원본에 없는 자체 실습 스킬이다. verify-content는 .runtime 아래 후보에서만 이 origin을 받는다.
  origin: 'exercise', missing: ['6장 실습용 자체 스킬이다.'],
});

// 규칙 버전은 ruleVersion을 뺀 pack 전체의 SHA-256이다(build-ability-rules.mjs와 같다).
const { ruleVersion, ...body } = abilities;
abilities.ruleVersion = createHash('sha256').update(JSON.stringify(body)).digest('hex');

console.log(JSON.stringify(await writeCandidate(context, { 'rules/abilities.json': abilities }, preview)));
