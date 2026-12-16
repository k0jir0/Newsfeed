import { gunzipSync } from "node:zlib";
import { decode } from "html-entities";
import { articleURL, groupReports } from "./feeds.mjs";
import { locate } from "./places.mjs";
import { sources } from "./sources.mjs";
import { supplementalProviders } from "./providers.mjs";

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

function metadata(item, provider, domain) {
  if (typeof item.title !== "string" || typeof item.url !== "string" || typeof item.date !== "string") return;
  const url = articleURL(item.url);
  if (!url) return;
  const source = publisher(url.hostname);
  if (!source || (domain && source !== domain)) return;
  const title = decode(item.title).replace(/\s+/g, " ").trim();
  const time = Date.parse(item.date);
  if (!title || !Number.isFinite(time)) return;
  const report = { title, url: url.href, source, time, place: locate(title), provider };
  if (domain && typeof item.author === "string") report.author = item.author;
  return report;
}

export function parseIndex(content) {
  const reports = [];
  for (const line of content.split("\n")) {
    if (!line.trim()) continue;
    const item = JSON.parse(line);
    if (item.lang !== "en") continue;
    const report = metadata(item, "GDELT");
    if (report) reports.push(report);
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

export function createPublicReader(read = readIndex, now = Date.now, providers = supplementalProviders()) {
  const batches = new Map();
  const supplements = providers.map(provider => ({ ...provider, rows: [], checked: null, error: null }));
  const lastRetrieved = new Map();
  let indexAvailable = false;
  let started = null;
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
    started = now();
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
    // A GDELT retry must not consume extra licensed API requests.
    const extra = supplements.filter(p => p.checked === null || started - p.checked >= refreshInterval);
    progress = { done: 0, total: queue.length + extra.length };
    let failures = 0;
    let received = 0;
    async function worker() {
      while (queue.length && failures < 4) {
        const stamp = queue.shift();
        try {
          const rows = await read(stamp);
          batches.set(stamp, rows);
          if (rows) {
            received++;
            const retrieved = now();
            for (const row of rows) {
              if (row.time > retrieved - 7 * day && row.time <= retrieved) lastRetrieved.set(row.source, retrieved);
            }
          }
        } catch (cause) {
          failures++;
          error = cause.message;
          console.error("GDELT update failed", stamp, cause);
        }
        progress.done++;
        revision++;
      }
    }
    async function supplementWorker() {
      while (extra.length) {
        const provider = extra.shift();
        try {
          const items = await provider.read();
          const retrieved = now();
          const valid = items.map(item => metadata(item, provider.name, provider.domain)).filter(Boolean);
          if (items.length && !valid.length) throw new Error("No valid publisher metadata");
          provider.rows = valid.filter(row => row.time <= retrieved && row.time > retrieved - 7 * day);
          if (provider.rows.length) lastRetrieved.set(provider.domain, retrieved);
          provider.error = null;
        } catch (cause) {
          provider.rows = [];
          provider.error = provider.name;
          console.error(provider.name, provider.domain, "supplement failed", cause.name,
            cause instanceof SyntaxError ? "Invalid JSON" : cause.message);
        }
        provider.checked = now();
        progress.done++;
        revision++;
      }
    }
    await Promise.all([...Array.from({ length: 4 }, worker), ...Array.from({ length: 2 }, supplementWorker)]);
    checked = now();
    indexAvailable = received > 0;
    if (!received && !error) error = "GDELT: no current index";
    running = false;
    nextCheck = now() + (error ? 5 * minute : refreshInterval);
    revision++;
  }

  function data() {
    if (snapshot?.revision === revision) return snapshot;
    const unique = new Map();
    const current = now();
    const cutoff = current - 7 * day;
    const indexed = new Set();
    for (const rows of batches.values()) {
      for (const report of rows ?? []) {
        if (report.time <= cutoff || report.time > current) continue;
        indexed.add(report.source);
        const key = report.url.split("#", 1)[0];
        const prior = unique.get(key);
        if (!prior || report.time > prior.time) unique.set(key, report);
      }
    }
    for (const provider of supplements) {
      for (const report of provider.rows) {
        const key = report.url.split("#", 1)[0];
        if (report.time > cutoff && !unique.has(key)) unique.set(key, report);
      }
    }
    const counts = new Map();
    for (const { source } of unique.values()) counts.set(source, (counts.get(source) ?? 0) + 1);
    const status = sources.map(source => {
      const domain = source.domain;
      const count = counts.get(domain) ?? 0;
      const direct = supplements.filter(p => p.domain === domain);
      const retrieved = lastRetrieved.get(domain) ?? null;
      const pending = (running || checked === null) && (retrieved === null || retrieved < started);
      const active = count && (running || (indexAvailable && indexed.has(domain)) ||
        direct.some(p => p.rows.some(row => row.time > cutoff)));
      const failure = direct.find(p => p.error)?.error ?? (!indexAvailable && !direct.length ? error : null);
      const health = pending ? "fetching" : active ? "active" : failure ? "unavailable" : "noCoverage";
      return { ...source, count, checked, pending, health, lastRetrieved: retrieved,
        providers: [{ name: "GDELT", checked, error }, ...direct.map(({ name, checked, error }) => ({ name, checked, error }))],
        error: health === "unavailable" ? failure : null };
    });
    snapshot = { status, running, nextCheck, revision, progress: { ...progress }, error,
      credit: "GDELT Project · https://www.gdeltproject.org/",
      reports: groupReports([...unique.values()]) };
    return snapshot;
  }
  return { refresh, data };
}
