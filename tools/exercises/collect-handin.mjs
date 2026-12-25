// 종합 실습 해설: 제작 NPC(1022004)에게 "달팽이 껍질 2개 → 빨간 포션" 반납 조합식을 더한 콘텐츠 후보를 만든다.
// 운영 content는 바꾸지 않는다. 새 메시지나 서버 코드 없이 규칙 데이터만 늘린다.
//
//   node tools/exercises/collect-handin.mjs --out .runtime/exercise/collect
//   node tools/content/verify-content.mjs .runtime/exercise/collect
//   powershell -File tools/start-local.ps1 -ContentRoot .runtime/exercise/collect
import { openContent, writeCandidate } from '../content/content-candidate.mjs';

const context = await openContent(process.argv.slice(2), '.runtime/exercise');
const npcs = await context.readJson('rules/npcs.json');
const preview = await context.readJson('preview.json');

// group 2는 수량을 고르는 조합식 묶음이다. index는 같은 group 안에서 겹치지 않아야 한다.
const recipe = {
  group: 2, index: 3, itemId: 2000000, outputQuantity: 1, price: 0,
  materials: [{ itemId: 4000019, quantity: 2 }],
  minimumQuantity: 1, maximumQuantity: 10, evidenceStatus: 'exercise',
};
if (npcs.crafts.some(value => value.group === recipe.group && value.index === recipe.index)) throw new Error('이미 같은 group·index의 조합식이 있다.');
npcs.crafts.push(recipe);

console.log(JSON.stringify(await writeCandidate(context, { 'rules/npcs.json': npcs }, preview)));
