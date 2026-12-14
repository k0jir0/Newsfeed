import { gunzipSync } from "node:zlib";
import { decode } from "html-entities";
import { articleURL, groupReports } from "./feeds.mjs";
import { locate } from "./places.mjs";
import { sources } from "./sources.mjs";

const minute = 60000;
const quarter = 15 * minute;
const day = 24 * 60 * minute;
export const refreshInterval = 30 * minute;
const domains = new Set(sources.map(s => s.domain));
const aliases = new Map([["bbc.co.uk", "bbc.com"], ["abcnews.go.com", "abcnews.com"], ["dailymail.co.uk", "dailymail.com"]]);

function publisher(host) {
  while (host.includes(".")) {
    if (domains.has(host)) return host;
    if (aliases.has(host)) return aliases.get(host);
    host = host.slice(host.indexOf(".") + 1);
  }
}

export function parseIndex(content) {
  const reports = [];
  for (const line of content.split("\n")) {
    if (!line.trim()) continue;
    const item = JSON.parse(line);
    if (item.lang !== "en" || typeof item.title !== "string" || typeof item.url !== "string") continue;
    const url = articleURL(item.url);
    if (!url) continue;
    const source = publisher(url.hostname);
    if (!source) continue;
    const title = decode(item.title).replace(/\s+/g, " ").trim();
    const time = Date.parse(item.date);
    if (!title || !Number.isFinite(time)) continue;
    reports.push({ title, url: url.href, source, time, place: locate(title) });
  }
  return reports;
}

async function readIndex(stamp) {
  const date = new Date(stamp).toISOString().replace(/\D/g, "").slice(0, 14);
  const response = await fetch(`https://data.gdeltproject.org/gdeltv5/weblegacy/ngrams/${date}.toc.json.gz`,
    { signal: AbortSignal.timeout(12000) });
  if (!response.ok) {
    await response.body?.cancel();
    // GDELT only writes files for minutes with records.
    if (response.status === 404) return null;
    throw new Error(`GDELT HTTP ${response.status}`);
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.length;
    if (bytes > 8 * 1024 * 1024) throw new Error("GDELT index exceeds 8 MiB");
    chunks.push(chunk);
  }
  const data = Buffer.concat(chunks);
  const content = data[0] === 0x1f && data[1] === 0x8b
    ? gunzipSync(data, { maxOutputLength: 16 * 1024 * 1024 }) : data;
  return parseIndex(content.toString("utf8"));
}

export function createPublicReader(read = readIndex, now = Date.now) {
  const batches = new Map();
  let nextCheck = 0;
  let checked = null;
  let running = false;
  let revision = 0;
  let snapshot;
  let progress;
  let error;

  async function refresh() {
    if (running || now() < nextCheck) return;
    running = true;
    error = null;
    revision++;
    // Read the two main publication minutes per quarter, newest first.
    const end = Math.floor((now() - 7 * minute) / quarter) * quarter;
    const wanted = new Set();
    for (let t = end; t > end - day; t -= quarter) {
      wanted.add(t + minute);
      wanted.add(t + 2 * minute);
    }
    // Anchor the older sample to UTC so refreshes reuse the same files.
    const stride = 3 * 60 * minute;
    for (let t = Math.floor((end - day) / stride) * stride; t > end - 7 * day; t -= stride) {
      wanted.add(t + minute);
    }
    for (const stamp of batches.keys()) if (!wanted.has(stamp)) batches.delete(stamp);
    const queue = [...wanted].filter(stamp =>
      !batches.has(stamp) || (stamp > end - 2 * quarter && !batches.get(stamp)));
    progress = { done: 0, total: queue.length };
    let failures = 0;
    let received = 0;
    async function worker() {
      while (queue.length && failures < 4) {
        const stamp = queue.shift();
        try {
          const rows = await read(stamp);
          batches.set(stamp, rows);
          if (rows) received++;
        } catch (cause) {
          failures++;
          error = cause.message;
          console.error("GDELT update failed", stamp, cause);
        }
        progress.done++;
        revision++;
      }
    }
    await Promise.all(Array.from({ length: 4 }, worker));
    if (received) checked = now();
    else if (!error) error = "GDELT: no current index";
    running = false;
    nextCheck = now() + (error ? 5 * minute : refreshInterval);
    revision++;
  }

  function data() {
    if (snapshot?.revision === revision) return snapshot;
    const unique = new Map();
    for (const rows of batches.values()) {
      for (const report of rows ?? []) {
        const prior = unique.get(report.url);
        if (!prior || report.time > prior.time) unique.set(report.url, report);
      }
    }
    const counts = new Map();
    for (const { source } of unique.values()) counts.set(source, (counts.get(source) ?? 0) + 1);
    const status = sources.map(source => ({
      ...source, count: counts.get(source.domain) ?? 0, checked, pending: running, error: error && !unique.size ? error : null
    }));
    snapshot = { status, running, nextCheck, revision, progress: { ...progress }, error,
      credit: "GDELT Project · https://www.gdeltproject.org/",
      reports: groupReports([...unique.values()]) };
    return snapshot;
  }
  return { refresh, data };
}
