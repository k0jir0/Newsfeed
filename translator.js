import { language, t, count } from "./i18n.js";

const caches = new Map();
const notes = new WeakMap();
let active;

export const translationOf = title => caches.get(language)?.get(title);
const usable = (text, title) => typeof text === "string" && text.trim() && text.trim() !== title.trim();

export class HeadlineQueue {
  pending = new Set();
  failed = new Set();
  page = new Set();
  running = false;
  total = 0;

  constructor(cache) {
    this.cache = cache;
  }

  replace(reports) {
    const titles = new Set(reports.map(report => report.title));
    this.total = titles.size;
    for (const title of this.failed) if (!titles.has(title)) this.failed.delete(title);
    this.pending = new Set([...titles].filter(title => !this.cache.has(title) && !this.failed.has(title)));
  }

  prioritize(titles) {
    this.pending = new Set([...titles.filter(title => this.pending.has(title)), ...this.pending]);
  }

  setPage(titles, append = false) {
    if (!append) this.page.clear();
    for (const title of titles) this.page.add(title);
    this.prioritize(titles);
  }

  async drain(translate, signal, publish) {
    if (this.running) return;
    this.running = true;
    try {
      let size = 4;
      while (this.pending.size && !signal.aborted) {
        const batch = [];
        for (const title of this.pending) {
          // Never hold the last visible headlines for unrelated work in the same batch.
          if (batch.length && this.page.has(title) !== this.page.has(batch[0])) break;
          batch.push(title);
          if (batch.length === size) break;
        }
        const results = await translate(batch);
        if (signal.aborted) return;
        if (!Array.isArray(results) || results.length !== batch.length) throw new Error("Invalid translation batch");
        const changed = [];
        batch.forEach((title, i) => {
          // The feed or the on-screen priority can change while a batch runs.
          if (!this.pending.delete(title)) return;
          const text = results[i];
          if (usable(text, title)) this.cache.set(title, text.trim());
          else this.failed.add(title);
          changed.push(title);
        });
        publish(changed);
        size = 16;
      }
    } finally {
      this.running = false;
    }
  }
}

export async function withTranslationTimeout(signal, ms, request) {
  const timeout = new AbortController();
  const bounded = AbortSignal.any([signal, timeout.signal]);
  bounded.throwIfAborted();
  // Availability has no signal parameter, and a stalled engine may ignore cancellation.
  let cancel;
  const cancelled = new Promise((_, reject) => {
    cancel = () => reject(bounded.reason);
    bounded.addEventListener("abort", cancel, { once: true });
  });
  const timer = setTimeout(() => timeout.abort(new DOMException(t.timedOut, "TimeoutError")), ms);
  try {
    return await Promise.race([cancelled, request(bounded)]);
  } finally {
    clearTimeout(timer);
    bounded.removeEventListener("abort", cancel);
  }
}

async function online(title, code, signal) {
  if (new TextEncoder().encode(title).length > 500) throw new Error("500 B");
  const url = new URL("https://api.mymemory.translated.net/get");
  const target = { "zh-Hans": "zh-CN", "zh-Hant": "zh-TW", fil: "tl", nb: "no" }[code] ?? code;
  url.searchParams.set("q", title);
  url.searchParams.set("langpair", `en|${target}`);
  const res = await fetch(url, {
    credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.any([signal, AbortSignal.timeout(15000)])
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = await res.json();
  if (Number(body.responseStatus) !== 200 || body.quotaFinished) throw new Error(`MyMemory ${body.responseStatus}`);
  return body.responseData?.translatedText;
}

async function translateOne(job, title) {
  job.manual.add(title);
  publish(job, [title]);
  try {
    const result = await online(title, job.code, job.controller.signal);
    if (job !== active) return;
    if (!usable(result, title)) {
      job.errors.set(title, `${t.machine}: ${t.unavailable}`);
      return true;
    }
    job.queue.cache.set(title, result.trim());
    job.queue.pending.delete(title);
    job.queue.failed.delete(title);
    job.errors.delete(title);
    return true;
  } catch (error) {
    if (job !== active) return;
    console.warn("Headline translation failed", error);
    job.errors.set(title, `${t.error}: ${error.message}`);
    return false;
  } finally {
    job.manual.delete(title);
    if (job === active) publish(job, [title]);
  }
}

export function fallbackTitles(queue, unavailable) {
  const titles = [];
  let remaining = 5000;
  for (const title of queue.page) {
    if (!queue.failed.has(title) && !(unavailable && queue.pending.has(title))) continue;
    if (new TextEncoder().encode(title).length > 500 || title.length > remaining) continue;
    titles.push(title);
    remaining -= title.length;
    if (titles.length === 30) break;
  }
  return titles;
}

async function translatePage(job, titles) {
  if (!confirm(`${t.pageConsent}\n\n${titles.join("\n")}`)) return;
  job.sending = true;
  job.pageError = "";
  try {
    for (const title of titles) {
      if (job !== active || !job.queue.page.has(title)) break;
      if (job.manual.has(title) || job.queue.cache.has(title)) continue;
      if (!await translateOne(job, title)) {
        job.pageError = job.errors.get(title);
        break;
      }
    }
  } finally {
    job.sending = false;
    publish(job);
  }
}

function paint(node) {
  const title = node.dataset.headline;
  const note = notes.get(node);
  const text = translationOf(title);
  if (text) {
    node.firstChild.nodeValue = text;
    node.lang = language;
    const edit = node.matches("h3 > a") && node.closest("article").querySelector(".edit");
    if (edit) edit.setAttribute("aria-label", `${t.edit}: ${text}`);
    const original = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = `${t.machine} · ${t.original}`;
    const source = document.createElement("span");
    source.lang = "en";
    source.dir = "auto";
    source.textContent = title;
    original.append(summary, source);
    note.replaceChildren(original);
  } else if (active.manual.has(title)) {
    note.textContent = `${t.machine}…`;
  } else if (active.error || active.queue.failed.has(title)) {
    const button = document.createElement("button");
    button.textContent = `${t.translate} · MyMemory`;
    button.onclick = () => {
      if (confirm(`${t.consent}\n\n${title}`)) void translateOne(active, title);
    };
    note.replaceChildren(active.errors.get(title) ?? `${t.machine}: ${t.unavailable}`, button);
  } else {
    note.textContent = `${t.original} · ${t.machine}…`;
  }
}

export function attachTranslation(node, row, title) {
  node.lang = "en";
  node.dir = "auto";
  if (language === "en") return;
  node.dataset.headline = title;
  const note = document.createElement("div");
  note.className = "translationNote";
  row.append(note);
  notes.set(node, note);
  paint(node);
}

export function prioritizeHeadlines(reports) {
  active?.queue.prioritize(reports.map(report => report.title));
}

export function setHeadlinePage(reports, append) {
  if (!active) return;
  active.queue.setPage(reports.map(report => report.title), append);
  publish(active);
}

function publish(job, changed) {
  if (job !== active) return;
  const { total, pending, failed, page } = job.queue;
  let pagePending = 0;
  let pageFailed = false;
  for (const title of page) {
    if (pending.has(title)) pagePending++;
    if (failed.has(title)) pageFailed = true;
  }
  const remaining = page.size ? pagePending : pending.size;
  const status = document.querySelector("#translationStatus");
  const progress = document.querySelector("#translationProgress");
  const retry = document.querySelector("#translate");
  const fallback = document.querySelector("#translatePage");
  const titles = job.error || pageFailed ? fallbackTitles(job.queue, job.error) : [];
  fallback.hidden = !titles.length;
  fallback.disabled = job.sending || job.manual.size > 0;
  fallback.textContent = `${t.translate} · MyMemory (${count(titles.length)})`;
  fallback.onclick = () => translatePage(job, titles);
  progress.hidden = !remaining || Boolean(job.error);
  progress.max = page.size || total || 1;
  progress.value = (page.size || total) - remaining;
  progress.setAttribute("aria-label", `${t.translate} · ${page.size ? t.onPage : t.fullFeed}`);
  retry.hidden = !globalThis.Translator || !(pageFailed || (job.error && remaining) || (!pending.size && failed.size));
  retry.textContent = job.error?.name === "NotAllowedError" ? `${t.translate} ↓` : t.retry;
  retry.onclick = () => configureTranslation(job.data, job.onChange, true);
  status.textContent = [
    t.machine,
    page.size && `${t.onPage}: ${count(page.size - pagePending)}/${count(page.size)}`,
    total > page.size && `${t.fullFeed}: ${count(total - pending.size)}/${count(total)}`,
    job.engine,
    job.pageError || (job.error && remaining ? `${t.unavailable} (${job.error.message})` :
      failed.size ? `${t.unavailable}: ${count(failed.size)}` : "")
  ].filter(Boolean).join(" · ");
  if (!changed) return;
  const affected = new Set(changed);
  for (const node of document.querySelectorAll("[data-headline]")) {
    if (affected.has(node.dataset.headline)) paint(node);
  }
  job.onChange(changed);
}

async function browserEngine(job) {
  const pair = { sourceLanguage: "en", targetLanguage: { "zh-Hans": "zh", nb: "no" }[job.code] ?? job.code };
  const support = await withTranslationTimeout(job.controller.signal, 3000, () => Translator.availability(pair));
  const downloading = support === "downloadable" || support === "downloading";
  if (job !== active || (support !== "available" && !downloading)) return;
  job.engine = `Translator API${downloading ? " ↓" : ""}`;
  publish(job);
  return withTranslationTimeout(job.controller.signal, downloading ? 120000 : 10000, async signal => {
    const translator = await Translator.create({
      ...pair, signal,
      monitor(monitor) {
        monitor.addEventListener("downloadprogress", event => {
          if (signal.aborted || job !== active || !downloading) return;
          job.engine = `Translator API ↓ ${count(Math.round(event.loaded * 100))}%`;
          publish(job);
        });
      }
    });
    if (signal.aborted) return translator.destroy();
    return translator;
  });
}

async function translateBatch(job, batch) {
  const signal = job.controller.signal;
  const results = Array(batch.length).fill(null);
  for (const [i, title] of batch.entries()) {
    signal.throwIfAborted();
    try {
      results[i] = await withTranslationTimeout(signal, 10000, bounded => job.native.translate(title, { signal: bounded }));
    } catch (error) {
      if (signal.aborted || error.name !== "QuotaExceededError") throw error;
    }
    return results;
  }
}

async function run(job) {
  if (job.busy || job.error || !job.queue.pending.size) return;
  job.busy = true;
  try {
    if (!job.native && globalThis.Translator) job.native = await browserEngine(job);
    if (job !== active) return;
    if (!job.native) throw new Error("Translator API");
    job.engine = "Translator API";
    publish(job);
    await job.queue.drain(batch => translateBatch(job, batch), job.controller.signal, changed => publish(job, changed));
  } catch (error) {
    if (job !== active) return;
    console.warn("Automatic translation unavailable", error);
    job.engine = "";
    job.error = error;
    publish(job, [...job.queue.pending]);
  } finally {
    job.busy = false;
  }
}

export function configureTranslation(data, onChange, retry = false) {
  const retryPage = retry && active ? [...active.queue.page] : null;
  if (retry || active?.code !== language) {
    active?.controller.abort();
    active?.native?.destroy();
    active = null;
    if (language === "en") return;
    if (!caches.has(language)) caches.set(language, new Map());
    active = {
      code: language, queue: new HeadlineQueue(caches.get(language)), controller: new AbortController(),
      manual: new Set(), errors: new Map(), onChange
    };
  }
  active.data = data;
  active.queue.replace(data.reports);
  if (retryPage) active.queue.setPage(retryPage);
  publish(active, retry ? [...active.queue.pending] : null);
  const job = active;
  queueMicrotask(() => {
    if (job === active) void run(job);
  });
}
