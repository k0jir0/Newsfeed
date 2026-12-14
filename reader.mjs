import { setTimeout as wait } from "node:timers/promises";
import { groupReports, readFeed } from "./feeds.mjs";

export const refreshInterval = 30 * 60 * 1000;

export function createReader(sources, read = readFeed, now = Date.now) {
  const feeds = sources.map(source => ({ source, reports: [], checked: null, error: null }));
  let running = false;
  let nextCheck = 0;
  let revision = 0;
  let snapshot;

  async function worker(queue, slow) {
    while (queue.length) {
      const feed = queue.shift();
      try {
        feed.reports = await read(feed.source);
        feed.checked = now();
        feed.error = null;
      } catch (error) {
        feed.error = error.cause?.code ?? error.message;
        if (now() - feed.checked > 86400000) feed.reports = [];
      }
      feed.pending = false;
      revision++;
      if (slow && queue.length) await wait(1000);
    }
  }

  async function refresh() {
    if (running || now() < nextCheck) return;
    running = true;
    revision++;
    for (const feed of feeds) feed.pending = true;
    const direct = feeds.filter(f => !f.source.indexed);
    const indexed = feeds.filter(f => f.source.indexed);
    await Promise.all([worker(indexed, true), ...Array.from({ length: 6 }, () => worker(direct, false))]);
    nextCheck = now() + refreshInterval;
    running = false;
    revision++;
  }

  function data() {
    if (snapshot?.revision === revision) return snapshot;
    const status = feeds.map(({ source, reports, pending, checked, error }) => ({
      ...source, pending, checked, error, count: reports.length
    }));
    snapshot = { status, running, nextCheck, revision, reports: groupReports(feeds.flatMap(f => f.reports)) };
    return snapshot;
  }

  return { refresh, data };
}
