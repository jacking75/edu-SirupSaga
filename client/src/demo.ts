import "./demo.css";
import {
  disablePlaytest, enablePlaytest, flushPlaytest, playtestEnrolled, playtestInvite, playtestPath,
  playtestSource, recordPlaytestClick, recordPlaytestVideo
} from "./game/playtest";

const params = new URLSearchParams(location.search);
const incoming = playtestInvite(params.get("invite"));
const source = incoming ? "friend" : playtestSource(params.get("source"));
const consent = document.querySelector<HTMLInputElement>("#consent")!;
document.querySelector("#play")!.addEventListener("click", recordPlaytestClick);
document.querySelector("video")!.addEventListener("playing", recordPlaytestVideo);
void fetch(playtestPath, { method: "HEAD", credentials: "omit" }).then(response => {
  if (response.status !== 204) return;
  document.querySelector<HTMLElement>("#measurement")!.hidden = false;
  consent.checked = playtestEnrolled();
  consent.addEventListener("change", () => {
    if (consent.checked) enablePlaytest(source, incoming);
    else disablePlaytest();
    consent.checked = playtestEnrolled();
  });
  flushPlaytest();
}).catch(() => undefined);
