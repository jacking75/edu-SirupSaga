import type { SyrupView } from "../../../generated/protocol/SyrupView";
import type { Store } from "../Store";
import { playtestEnrolled, recordPlaytest, recordPlaytestParty } from "../../playtest";

function recordSyrupProgress(previous: SyrupView | undefined, current: SyrupView, partyId: string | undefined): void {
  if (!playtestEnrolled()) return;
  const sameEntry = current.baselineId === previous?.baselineId && current.mapId === previous.mapId &&
    current.ownerEpoch === previous.ownerEpoch && current.sessionGeneration === previous.sessionGeneration;
  const formed = sameEntry && !previous.activeSlotId && Boolean(current.activeSlotId);
  if (formed) {
    if (current.mode === "tutorial") recordPlaytest("first_bridge");
    if (current.mode === "practice" && current.visitStage >= 1 && current.firstRouteId !== 0 &&
        current.activeSlotId !== current.firstRouteId) recordPlaytest("replay");
  }
  if (sameEntry && current.mode === "village" && previous.visitStage === 0 && current.visitStage === 1) {
    recordPlaytest("first_return");
  }
  if (partyId && current.mode === "episode" && current.memberNames?.length === 2) {
    if (!sameEntry || previous.mode !== "episode" || previous.memberNames?.length !== 2) recordPlaytestParty("friend_joined", partyId);
    if (formed) recordPlaytestParty("friend_bridge", partyId);
  }
}

export function bindSyrupPlaytest(store: Store<SyrupView | undefined>, partyId: () => string | undefined): () => void {
  let previous = store.get();
  if (previous) recordSyrupProgress(undefined, previous, partyId());
  return store.subscribe(view => {
    if (view) recordSyrupProgress(previous, view, partyId());
    previous = view;
  });
}
