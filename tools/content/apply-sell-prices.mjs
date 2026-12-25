// 상점 되팔기 판매가(CL33)를 items.json에 적용한 후보를 만든다.
//
//   node tools/content/apply-sell-prices.mjs [--content content] [--out .runtime/sell-prices-candidate/<name>]
//   node tools/content/verify-content.mjs <후보>
//   node tools/content/apply-map-design.mjs --promote <후보>
//
// 정책(2026-10-06 사용자 결정 A안, 자체 결정·원본 수치 없음): 원본처럼 어느 상점에서나 판매한다(원본 channel/handlers_client.go
// NPC shop Sell은 상점 목록과 무관하게 NX Price를 지급한다). NX Price가 없으므로 판매가는 아래 자체 산식이다.
//   - 판매 불가: 캐시(5xxxxxx)·퀘스트(403xxxx)·파티 이벤트 진행(4001xxx)·거래 불가(canDrop=false) 물건
//   - 어느 상점에서든 파는 물건: 최저 구매가(0 제외)의 50% 내림, 최소 1
//   - 그 밖의 장비: 요구 레벨 × 20, 최소 10 / 소비: 10 / 설치·기타: 5
//   - 표창·탄환(207xxxx·233xxxx)은 묶음 전체를 한 번에 팔고 판매가는 묶음당 값이다(원본도 묶음 전체를 판다).
// 아이템 규칙·NPC 규칙 생성기를 다시 돌리면 이 도구도 다시 실행한다. 상점 행의 sellPrice는 쓰지 않으므로 지운다.
import { openContent, writeCandidate } from './content-candidate.mjs';

const SELL_POLICY = {
  status: 'Q03-self-authored',
  decidedAt: '2026-10-06',
  scope: 'any-npc-shop',
  notForSale: ['cash 5xxxxxx', 'quest 403xxxx', 'party-event 4001xxx', 'canDrop=false'],
  shopItem: 'floor(min(nonzero shop price) * 0.5), min 1',
  otherEquip: 'requirements.level * 20, min 10',
  otherUse: 10,
  otherSetupEtc: 5,
  rechargeable: 'whole stack per sale, price per stack'
};

function sellPriceOf(item, minShopPrice) {
  if (item.category === 5 || Math.floor(item.itemId / 10000) === 403 || Math.floor(item.itemId / 1000) === 4001 || !item.canDrop) return null;
  if (minShopPrice !== undefined) return Math.max(1, Math.floor(minShopPrice / 2));
  if (item.category === 1) return Math.max(10, item.requirements.level * 20);
  return item.category === 2 ? 10 : 5;
}

const content = await openContent(process.argv.slice(2), '.runtime/sell-prices-candidate');
const [items, npcs, preview] = await Promise.all(['rules/items.json', 'rules/npcs.json', 'preview.json'].map(content.readJson));
const minShopPrice = new Map();
for (const script of npcs.scripts) for (const row of script.shop) {
  delete row.sellPrice;
  if (row.price > 0) minShopPrice.set(row.itemId, Math.min(minShopPrice.get(row.itemId) ?? Infinity, row.price));
}
npcs.policies.shopSellPrice = 'items.json의 아이템 sellPrice(CL33 자체 산식, items.sellPolicy). 어느 상점에서나 판매하고 null은 판매를 거절한다.';
items.sellPolicy = SELL_POLICY;
const counts = { sellable: 0, notForSale: 0, fromShop: 0 };
for (const item of items.items) {
  item.sellPrice = sellPriceOf(item, minShopPrice.get(item.itemId));
  if (item.sellPrice === null) ++counts.notForSale; else { ++counts.sellable; if (minShopPrice.has(item.itemId)) ++counts.fromShop; }
}
const result = await writeCandidate(content, { 'rules/items.json': items, 'rules/npcs.json': npcs }, preview);
console.log(JSON.stringify({ status: 'SELL_PRICES_CANDIDATE', ...result, ...counts }));
