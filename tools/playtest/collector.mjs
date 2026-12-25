import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const events = new Set([
  "link_opened", "video_started", "game_clicked", "channel_selected", "field_entered", "first_bridge",
  "first_return", "replay", "friend_shared", "friend_joined", "friend_bridge"
]);
const maxBodyBytes = 8_192;
const maxBufferedAge = 7 * 86_400_000;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const sourcePattern = /^[a-z0-9][a-z0-9-]{0,31}$/;

export const validUuid = value => typeof value === "string" && uuid.test(value);
const validProof = value => typeof value === "string" && /^[0-9a-f]{64}$/.test(value);

function acceptedBatch(body, receivedAt) {
  if (!body || !validUuid(body.participant) || typeof body.source !== "string" ||
      !sourcePattern.test(body.source) || (body.incoming !== undefined && !validUuid(body.incoming)) ||
      !Array.isArray(body.entries) || body.entries.length < 1 || body.entries.length > 20) return;
  const rows = [];
  for (const entry of body.entries) {
    if (!entry || !events.has(entry.event) || !validUuid(entry.id) || !Number.isSafeInteger(entry.at) ||
        entry.at < receivedAt - maxBufferedAge || entry.at > receivedAt + 120_000) return;
    const row = {
      id: entry.id, participant: body.participant, source: body.source, incoming: body.incoming,
      event: entry.event, at: Math.min(entry.at, receivedAt), receivedAt
    };
    if ((entry.event === "field_entered" || entry.event === "first_return") && entry.session !== undefined) {
      if (!validUuid(entry.session)) return;
      row.session = entry.session;
    }
    if (entry.event === "friend_shared" || entry.event === "friend_joined" || entry.event === "friend_bridge") {
      if (!validUuid(entry.token)) return;
      row.token = entry.token;
      if (entry.event !== "friend_shared") {
        if (!validProof(entry.proof)) return;
        row.proof = entry.proof;
      }
    }
    rows.push(row);
  }
  return rows;
}

export function createCollector(file) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  return async function collect(req, res) {
    const end = status => {
      res.statusCode = status;
      res.setHeader("Cache-Control", "no-store");
      res.end();
    };
    const host = req.headers.host ?? "";
    if (!/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(host) ||
        !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress)) return end(403);
    if (req.method === "HEAD") return end(204);
    if (req.method !== "POST") return end(405);
    if (req.headers.origin !== `http://${host}` || req.headers["content-type"] !== "application/json") return end(403);

    let chunks = [], length = 0;
    try {
      for await (const chunk of req) {
        length += chunk.length;
        if (length <= maxBodyBytes) chunks.push(chunk);
        else chunks = [];
      }
    } catch {
      return end(400);
    }
    if (length > maxBodyBytes) return end(413);

    let rows;
    try { rows = acceptedBatch(JSON.parse(Buffer.concat(chunks).toString("utf8")), Date.now()); }
    catch { return end(400); }
    if (!rows) return end(422);

    try {
      appendFileSync(file, rows.map(row => JSON.stringify(row)).join("\n") + "\n", { mode: 0o600 });
      return end(204);
    } catch {
      return end(503);
    }
  };
}
