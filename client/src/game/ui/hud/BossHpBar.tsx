// 보스 HP 바(CL21 3번). 같은 맵에 보스(combat rule pack isBoss)가 있으면 상단에 아이콘 + 긴 HP 바를 그린다.
// 값은 서버 actor HP(ActorDelta Hp/MaxHp)다. 보스가 여럿이면 HP 비율이 낮은 순으로 두 개까지 보인다.
// 아이콘은 보스 몹의 정식 전신 그림(visual index actor set)을 원형 배지에 맞춰 넣는다. atlas를 아직 받지 않았으면 이름 첫 글자를 쓴다.
import type { App } from "../../app/App";
import { Gauge } from "../core/Gauge";
import { useUi } from "../core/GameRoot";
import { useStore } from "../useStore";

const MAX_BARS = 2;

export function BossHpBar({ app }: { app: App }) {
  const world = useStore(app.client.state.world);
  const ui = useUi();
  useStore(ui.iconsVersion);
  const mobs = app.client.content.loadedRules<{ mobs?: { mobId: number; isBoss?: boolean; name?: string }[] }>("combat")?.mobs;
  const bossIds = new Set((mobs ?? []).filter(mob => mob.isBoss).map(mob => mob.mobId));
  const bosses = world.actors
    .filter(actor => actor.kind === 3 && bossIds.has(Number(actor.contentId.split(":")[1])) && typeof actor.hp === "number" && typeof actor.maxHp === "number" && actor.maxHp > 0)
    .sort((a, b) => a.hp! / a.maxHp! - b.hp! / b.maxHp!)
    .slice(0, MAX_BARS);
  if (bosses.length === 0) return null;
  return (
    <div class="hud-boss" data-testid="boss-hp">
      {bosses.map(boss => (
        <div key={`${boss.slot}:${boss.generation}`} class="boss-row" data-testid="boss-hp-row">
          <BossPortrait contentId={boss.contentId} name={boss.name} />
          <div class="boss-body">
            <div class="boss-name">{boss.name}</div>
            <Gauge kind="hp" value={boss.hp!} max={boss.maxHp!} label={`${Math.ceil(boss.hp! / boss.maxHp! * 100)}%`} height={12} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** 보스 초상 배지: 몹 전신 frame을 26px 칸에 맞춘다 */
function BossPortrait({ contentId, name }: { contentId: string; name: string }) {
  const ui = useUi();
  const icons = ui.icons;
  const style = icons ? icons.style(icons.index.actor(contentId).set.name, 26) : undefined;
  return <span class="boss-icon" aria-hidden="true">{style ? <i class="boss-portrait" style={style} /> : name.slice(0, 1)}</span>;
}
