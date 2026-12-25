import type { SyrupView } from "../../../generated/protocol/SyrupView";
import { SYRUP_MAP_ID, SYRUP_TOWN_ID } from "./route";

export type EpisodeAction = "choose" | "practice" | "return" | "errand";
export type EpisodeRoute = 1 | 2;
export const EPISODE_TITLE = "마지막 한 병";
export const EPISODE_ROUTES = {
  1: {
    name: "우편배달부", destination: "편지 길", cargo: "편지 자루", reason: "비가 오면 잉크부터 번져.",
    arrival: "편지 한 장이 빈 의자에 도착했다.", keepsake: "의자 위에 놓인 편지",
    homeX: 410, errandX: 110, offer: "아이가 쓴 답장을 건네받기",
    errand: "답장 전하기", completed: "답장이 우편배달부에게 닿았다."
  },
  2: {
    name: "뱃사공", destination: "등불 길", cargo: "등유통", reason: "기름이 없으면 밤배가 불빛을 못 찾아.",
    arrival: "어두웠던 선착장에 불이 켜졌다.", keepsake: "선착장 등잔의 심지",
    homeX: 540, errandX: 690, offer: "승객이 돌려준 빈 등유통 받기",
    errand: "빈 등유통 돌려주기", completed: "등유통이 뱃사공에게 돌아왔다."
  }
} as const;

export const EPISODE_RESULT_TEXT: Readonly<Record<string, string>> = {
  syrup_tutorial_required: "광장의 작은 시럽 다리를 먼저 건너자.",
  syrup_course_too_far: "두 홈 가까이에서 도울 주민을 고른다.",
  syrup_party_loading: "파티 상태를 확인하고 있다.",
  syrup_party_size: "한 명이나 두 명으로 이 길을 시작할 수 있다.",
  syrup_partner_required: "파티원도 광장의 작은 다리를 건넌 뒤 같은 물길로 와야 한다.",
  syrup_partner_busy: "파티원이 다른 물길을 돕고 있다.",
  syrup_partner_left: "파티원이 물길을 떠나 개인 연습으로 돌아왔다.",
  syrup_party_changed: "파티가 바뀌었다. 두 사람이 다시 같은 길을 고른다.",
  syrup_save_failed: "배달 기록을 남기지 못했다. 물길을 다시 시작할 수 있다."
};

export function episodeRoute(id: number): EpisodeRoute | undefined {
  return id === 1 || id === 2 ? id : undefined;
}

export function nearEpisodeFork(position: { x: number; y: number }): boolean {
  return position.x >= -635 && position.x <= -160 && position.y >= 80 && position.y <= 310;
}

export function visibleInEpisode(view: SyrupView | undefined, actor: { x: number; name: string }): boolean {
  return view?.mapId !== SYRUP_MAP_ID || view.mode !== "episode" ||
    actor.x < -685 || actor.x > -140 || Boolean(view.memberNames?.includes(actor.name));
}

export function villageTask(view: SyrupView, position?: { x: number; y: number }) {
  const routeId = episodeRoute(view.firstRouteId);
  if (view.mapId !== SYRUP_TOWN_ID || !routeId) return undefined;
  const route = EPISODE_ROUTES[routeId];
  const stage = view.visitStage;
  const x = stage === 2 ? route.errandX : route.homeX;
  const near = Boolean(position && Math.abs(position.x - x) <= 48 && Math.abs(position.y - 300) <= 30);
  const action: EpisodeAction | undefined = stage === 0 ? "return" : stage === 1 && view.canRevisit || stage === 2 ? "errand" : undefined;
  const prompt = stage === 0 ? "귀환 장면 보기" : stage === 1 ? route.offer : route.errand;
  return { routeId, x, y: 300, near, action, prompt };
}
