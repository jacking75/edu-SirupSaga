import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { validUuid } from "./collector.mjs";

const week = 7 * 86_400_000;
const pairWindow = 60_000;

function first(rows, event, after = 0, before = Infinity) {
  return rows.find(row => row.event === event && row.at >= after && row.at <= before);
}

function pairProgress(rows, openings, ownerId, shared) {
  const owner = rows.get(ownerId);
  const invited = [...openings.entries()].filter(([id, opened]) =>
    id !== ownerId && opened.incoming === shared.token && opened.at >= shared.at);
  let joined = false;
  let bridged = false;
  for (const [friendId, opened] of invited) {
    const friend = rows.get(friendId);
    for (const join of friend.filter(row => row.event === "friend_joined" && row.token === shared.token && row.at >= opened.at)) {
      const otherJoin = owner.find(row => row.event === "friend_joined" && row.token === shared.token &&
        row.proof === join.proof && Math.abs(row.at - join.at) <= pairWindow);
      if (!otherJoin) continue;
      joined = true;
      const bridge = friend.find(row => row.event === "friend_bridge" && row.at >= join.at &&
        row.token === shared.token && row.proof === join.proof);
      if (!bridge) continue;
      bridged ||= owner.some(row => row.event === "friend_bridge" && row.at >= otherJoin.at &&
        row.token === shared.token && row.proof === bridge.proof && Math.abs(row.at - bridge.at) <= pairWindow);
    }
  }
  return { joined, bridged };
}

export function summarizePlaytest(records, asOf = Date.now()) {
  const rows = new Map();
  const seen = new Set();
  for (const row of records) {
    if (row.receivedAt > asOf || row.at > asOf || seen.has(row.id)) continue;
    seen.add(row.id);
    if (!rows.has(row.participant)) rows.set(row.participant, []);
    rows.get(row.participant).push(row);
  }
  for (const values of rows.values()) values.sort((a, b) => a.at - b.at || a.receivedAt - b.receivedAt);
  const openings = new Map();
  for (const [participant, values] of rows) {
    const opened = first(values, "link_opened");
    if (opened) openings.set(participant, opened);
  }

  const cohorts = new Map();
  for (const [participant, opened] of openings) {
    const values = rows.get(participant);
    const clicked = first(values, "game_clicked", opened.at);
    const video = first(values, "video_started", opened.at);
    const videoToClick = video && first(values, "game_clicked", video.at);
    const channel = clicked && first(values, "channel_selected", clicked.at);
    const field = channel && first(values, "field_entered", channel.at);
    const bridge = field && first(values, "first_bridge", field.at);
    const returned = bridge && first(values, "first_return", bridge.at);
    const replay = bridge && first(values, "replay", bridge.at);
    const returnedAndReplayed = returned && first(values, "replay", returned.at);
    const mature = returned && returned.at + week <= asOf;
    const sessionEntries = new Map();
    for (const row of values) {
      if (row.event === "field_entered" && validUuid(row.session) && !sessionEntries.has(row.session)) {
        sessionEntries.set(row.session, row);
      }
    }
    const d7Eligible = mature && sessionEntries.has(returned.session);
    const revisited = d7Eligible && [...sessionEntries.values()].some(entry => entry.session !== returned.session &&
      entry.at > returned.at && entry.at <= returned.at + week);
    const shared = returned && first(values, "friend_shared", returned.at);
    const party = shared && pairProgress(rows, openings, participant, shared);

    if (!cohorts.has(opened.source)) cohorts.set(opened.source, {
      link_opened: 0, video_started: 0, video_to_game_clicked: 0, game_clicked: 0, channel_selected: 0, field_entered: 0,
      first_bridge: 0, first_bridge_within_3m: 0, first_return: 0, replay: 0,
      first_return_and_replay: 0, d7_eligible: 0, d7_return: 0, d7_unobservable: 0,
      friend_shared: 0, friend_joined: 0, friend_joined_and_first_bridge: 0
    });
    const count = cohorts.get(opened.source);
    count.link_opened++;
    if (video) count.video_started++;
    if (videoToClick) count.video_to_game_clicked++;
    if (clicked) count.game_clicked++;
    if (channel) count.channel_selected++;
    if (field) count.field_entered++;
    if (bridge) {
      count.first_bridge++;
      if (bridge.at - field.at <= 180_000) count.first_bridge_within_3m++;
    }
    if (returned) count.first_return++;
    if (replay) count.replay++;
    if (returnedAndReplayed) count.first_return_and_replay++;
    if (d7Eligible) count.d7_eligible++;
    else if (mature) count.d7_unobservable++;
    if (revisited) count.d7_return++;
    if (shared) count.friend_shared++;
    if (party?.joined) count.friend_joined++;
    if (party?.bridged) count.friend_joined_and_first_bridge++;
  }

  const fraction = (reached, eligible) => ({ reached, eligible, rate: eligible ? reached / eligible : null });
  return [...cohorts].sort(([a], [b]) => a.localeCompare(b)).map(([source, count]) => ({
    source,
    ...count,
    rates: {
      game_clicked_per_link: fraction(count.game_clicked, count.link_opened),
      game_clicked_per_video_viewer: fraction(count.video_to_game_clicked, count.video_started),
      channel_selected_per_click: fraction(count.channel_selected, count.game_clicked),
      field_entered_per_channel: fraction(count.field_entered, count.channel_selected),
      first_bridge_per_field: fraction(count.first_bridge, count.field_entered),
      first_bridge_within_3m_per_field: fraction(count.first_bridge_within_3m, count.field_entered),
      first_return_per_bridge: fraction(count.first_return, count.first_bridge),
      replay_per_bridge: fraction(count.replay, count.first_bridge),
      replay_per_first_return: fraction(count.first_return_and_replay, count.first_return),
      first_return_and_replay_per_bridge: fraction(count.first_return_and_replay, count.first_bridge),
      d7_return_per_eligible_first_return: fraction(count.d7_return, count.d7_eligible),
      friend_joined_per_sharer: fraction(count.friend_joined, count.friend_shared),
      friend_joined_and_first_bridge_per_sharer: fraction(count.friend_joined_and_first_bridge, count.friend_shared)
    }
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = process.argv.slice(2);
  if (!files.length) {
    console.error("사용법: node tools/playtest/report.mjs .runtime/playtest/events.ndjson [추가 이벤트 파일...]");
    process.exitCode = 1;
  } else {
    const records = files.flatMap(file => readFileSync(file, "utf8").split("\n").flatMap((line, index) => {
      if (!line.trim()) return [];
      try { return [JSON.parse(line)]; }
      catch { throw new Error(`${file}:${index + 1}에 읽을 수 없는 이벤트가 있다.`); }
    }));
    const asOf = Date.now();
    console.log(JSON.stringify({ asOf: new Date(asOf).toISOString(), cohorts: summarizePlaytest(records, asOf) }, null, 2));
  }
}
