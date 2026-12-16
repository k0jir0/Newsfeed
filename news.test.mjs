import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { catalogs } from "./catalog.js";
import { age, count, duration, label, rtl, selectLanguage, t } from "./i18n.js";
import { configureTranslation, fallbackTitles, HeadlineQueue, setHeadlinePage, translationOf, withTranslationTimeout } from "./translator.js";
import { groupReports } from "./feeds.mjs";
import { locate, findPlaces } from "./places.mjs";
import { createPublicReader, parseIndex, refreshInterval } from "./public-reader.mjs";
import { sources } from "./sources.mjs";
import { supplementalProviders } from "./providers.mjs";
import { rankReports } from "./ranking.js";

const rss = items => `<rss><channel><language>en</language>
  <description>As notícias podem ser reproduzidas desde que citada a fonte.</description>${items}</channel></rss>`;

async function hostedReader(context, hostname = "world-newsfeed.onrender.com") {
  const child = spawn(process.execPath, ["--input-type=module", "--eval", `
    import { gzipSync } from "node:zlib";
    const article = gzipSync(JSON.stringify({lang:"en", title:"Update in Toronto",
      url:"https://apnews.com/report", date:new Date().toISOString()}));
    globalThis.fetch = async feed => {
      if (new URL(feed).hostname === "data.gdeltproject.org") return new Response(article);
      if (new URL(feed).hostname === "agenciabrasil.ebc.com.br") return new Response(${JSON.stringify(rss(""))});
      throw new Error("Unexpected feed");
    };
    await import("./server.mjs");
  `], {
    cwd: import.meta.dirname, windowsHide: true, stdio: ["ignore", "pipe", "inherit"],
    env: { ...process.env, RENDER: "true", RENDER_EXTERNAL_HOSTNAME: hostname, PORT: "0",
      NEWSAPI_LICENSED_DOMAINS: "", CURRENTS_LICENSED_DOMAINS: "" }
  });
  context.after(() => child.kill());
  const lines = createInterface({ input: child.stdout });
  const { value: ready } = await lines[Symbol.asyncIterator]().next();
  assert.match(ready, /http:\/\/0\.0\.0\.0:\d+/);
  return `http://127.0.0.1:${new URL(ready.split(" ")[1]).port}`;
}

test("the previous Render address forwards bookmarks but retains its health check", async context => {
  const base = await hostedReader(context, "newsfeed-world.onrender.com");
  const response = await fetch(`${base}/newsfeed.txt?lang=en`, { redirect: "manual" });
  assert.equal(response.status, 308);
  assert.equal(response.headers.get("location"), "https://world-newsfeed.onrender.com/newsfeed.txt?lang=en");
  assert.equal((await fetch(`${base}/healthz`, { redirect: "manual" })).status, 200);
});

test("public Render visitors can use the reader but cannot select personal feeds", { timeout: 20000 }, async context => {
  const base = await hostedReader(context);
  const page = await (await fetch(base)).text();
  assert.doesNotMatch(page, /id="(?:connect|edition)"|127\.0\.0\.1/);
  assert.match(page, /id="translatePage"/);
  for (const path of ["/", "/app.js", "/ranking.js", "/world.json", "/api/locale?lang=fr", "/api/news"]) {
    const response = await fetch(base + path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.has("www-authenticate"), false);
    await response.body.cancel();
  }
  const data = await (await fetch(`${base}/api/news?edition=personal`)).json();
  assert.equal(data.status.length, 100);
  assert.equal(data.status[0].domain, "apnews.com");
  const directory = ({ name, domain, benchmark }) => ({ name, domain, benchmark });
  assert.deepEqual(data.status.map(directory), sources.map(directory));
  assert.ok(data.status.every(s => !s.feed && !s.indexed));
  assert.deepEqual(data.reports.map(r => r.source), ["apnews.com"]);
  assert.equal(data.reports[0].place.name, "Toronto");
  assert.equal((await fetch(`${base}/api/translate`, { method: "POST" })).status, 405);
});

test("regional ranking follows the story before the publisher and preserves international coverage", () => {
  const reports = ["IN", "US", "CA", "GB", "JP"].map((code, i) => ({
    source: code === "IN" ? "bbc.com" : "indiatimes.com", place: { code }, time: 8000000 - i
  }));
  const placeOf = report => report.place;
  const order = language => rankReports(reports, language, placeOf).map(r => r.place.code);
  assert.deepEqual(order("en"), ["US", "CA", "IN", "GB", "JP"]);
  assert.deepEqual(order("hi"), ["IN", "US", "CA", "GB", "JP"]);
  assert.deepEqual(order("fr"), ["IN", "US", "CA", "GB", "JP"]);
  const corrected = rankReports(reports, "hi", r => r === reports[4] ? { code: "IN" } : r.place);
  assert.equal(corrected[1], reports[4]);
});

test("English spreads high-volume publishers across pages without losing stories or changing Hindi", () => {
  const publishers = ["indiatimes.com", "thehindu.com", "hindustantimes.com"];
  const reports = Array.from({ length: 75 }, (_, i) => ({
    source: i >= 15 ? "abc.net.au" : publishers[i % publishers.length],
    time: 9000000 - i
  }));
  const placeOf = () => null;
  const ranked = rankReports(reports, "en", placeOf, 30);
  for (const source of publishers) {
    const fromSource = r => r.source === source;
    assert.equal(ranked.slice(0, 30).filter(fromSource).length, 1);
    assert.equal(ranked.slice(30, 60).filter(fromSource).length, 1);
    assert.deepEqual(ranked.filter(fromSource), reports.filter(fromSource));
  }
  assert.equal(ranked.length, reports.length);
  assert.deepEqual(new Set(ranked), new Set(reports));
  assert.deepEqual(rankReports(reports, "en", placeOf, null), reports);
  assert.deepEqual(rankReports(reports, "hi", placeOf, 30), rankReports(reports, "hi", placeOf));
});

test("unplaced reports use publisher origin without displacing more recent hours", () => {
  const uk = { source: "bbc.com", time: 9000000 };
  const india = { source: "thehindu.com", time: 8999999 };
  const older = { source: "cbc.ca", time: 5400000, place: locate("Snow in Ontario") };
  assert.equal(older.place.code, "CA");
  const reports = [uk, india, older];
  assert.deepEqual(rankReports(reports, "hi", r => r.place), [india, uk, older]);
  assert.deepEqual(rankReports(reports, "en", r => r.place), [uk, india, older]);
});

test("public index uses original publisher identities and keeps only English link metadata", () => {
  const row = (url, lang = "en") => JSON.stringify({ url, lang, date: "2026-03-03T14:00:00Z",
    title: "Rain &amp; snow in Toronto", img: "not for display", desc: "not for display" });
  const rows = parseIndex([row("https://www.bbc.co.uk/news/1?utm_source=test"),
    row("https://edition.cnn.com/news"), row("https://notcnn.com/fake"),
    row("https://cnn.com.example.net"), row("https://www.dw.com/de", "de"), row("javascript:alert(1)")].join("\n"));
  assert.deepEqual(rows.map(r => r.source), ["bbc.com", "cnn.com"]);
  assert.equal(rows[0].url, "https://www.bbc.co.uk/news/1");
  assert.equal(rows[0].title, "Rain & snow in Toronto");
  assert.ok(!("img" in rows[0]) && !("desc" in rows[0]));
});

test("public updates share work, deduplicate across batches and expire old coverage", async () => {
  let now = Date.UTC(2026, 2, 3, 12, 10);
  let requests = 0;
  const start = now;
  const reader = createPublicReader(async stamp => {
    requests++;
    return [{ source: "bbc.com", title: "Weather update", time: stamp,
      url: stamp < start ? "https://bbc.com/old" : "https://bbc.com/new" }];
  }, () => now, []);
  await Promise.all([reader.refresh(), reader.refresh()]);
  const initial = requests;
  assert.equal(reader.data().reports.length, 1);
  now += refreshInterval;
  await reader.refresh();
  assert.ok(requests > initial && requests < initial * 2);
  assert.equal(reader.data().status.find(s => s.domain === "bbc.com").count, 2);
  now += 7 * 86400000;
  await reader.refresh();
  assert.deepEqual(reader.data().reports.map(r => r.url), ["https://bbc.com/new"]);
});

test("sparse older samples restore publishers without replaying the full week", async () => {
  const now = Date.UTC(2026, 2, 3, 12, 10);
  const day = 86400000;
  const requests = [];
  const reader = createPublicReader(async stamp => {
    requests.push(stamp);
    if (stamp > now - day) return null;
    return [{ source: "pbs.org", title: "Earlier report", time: stamp, url: "https://pbs.org/report" }];
  }, () => now, []);
  await reader.refresh();
  assert.equal(requests.filter(t => t < now - day).length, 48);
  assert.ok(requests.every(t => t > now - 7 * day));
  assert.equal(reader.data().status.find(s => s.domain === "pbs.org").count, 1);
  assert.ok(reader.data().reports[0].time < now - day);
});

test("attributed RSS and approved APIs fill gaps without duplicating or replacing GDELT", async context => {
  const now = Date.UTC(2026, 2, 3, 12, 10);
  const date = new Date(now - 60000).toISOString();
  const url = "https://agenciabrasil.ebc.com.br/en/example";
  const providers = supplementalProviders({ NEWSAPI_LICENSED_DOMAINS: "bbc.com", NEWSAPI_KEY: "test-news",
    CURRENTS_LICENSED_DOMAINS: "cnn.com", CURRENTS_KEY: "test-currents" });
  context.mock.method(globalThis, "fetch", async (input, { headers }) => {
    const request = new URL(input);
    if (request.hostname === "agenciabrasil.ebc.com.br") {
      return new Response(rss(`<item><title>Other title</title><link>${url}?utm_source=rss#here</link><pubDate>${date}</pubDate></item>
        <item><title>Rain &amp; snow in Toronto</title><link>${url}2</link><pubDate>${date}</pubDate><description>private body</description></item>`));
    }
    if (request.hostname === "newsapi.org") {
      assert.equal(headers["X-Api-Key"], "test-news");
      assert.equal(request.searchParams.get("domains"), "bbc.com");
      return Response.json({ status: "ok", articles: [
        { title: "London", url: "https://bbc.com/a", publishedAt: date, content: "private body" },
        { title: "Unapproved", url: "https://apnews.com/a", publishedAt: date }
      ] });
    }
    assert.equal(headers.Authorization, "Bearer test-currents");
    assert.equal(request.searchParams.get("domain"), "cnn.com");
    return Response.json({ status: "ok", news: [{ title: "Toronto", url: "https://cnn.com/a", published: date }] });
  });
  const reader = createPublicReader(async () => parseIndex(JSON.stringify({ title: "Primary", url, date, lang: "en" })),
    () => now, providers);
  await reader.refresh();
  const snapshot = reader.data();
  assert.deepEqual(snapshot.reports.map(r => r.provider).sort(), ["Currents", "GDELT", "NewsAPI", "RSS"]);
  assert.equal(snapshot.reports.find(r => r.url === url).title, "Primary");
  assert.equal(snapshot.reports.find(r => r.provider === "RSS").title, "Rain & snow in Toronto");
  assert.doesNotMatch(JSON.stringify(snapshot), /private body|test-news|test-currents|Unapproved/);
});

test("publisher health isolates failures, tracks retrieval rather than checks, and recovers", async context => {
  let now = Date.UTC(2026, 2, 3);
  const first = now;
  const provider = { name: "RSS", domain: "bbc.com", read: async () => [
    { title: "London", url: "https://bbc.com/one", date: new Date(first - 60000).toISOString() }
  ] };
  const reader = createPublicReader(async () => [], () => now, [provider]);
  const site = domain => reader.data().status.find(s => s.domain === domain);
  const initial = reader.refresh();
  assert.equal(site("bbc.com").health, "fetching");
  await initial;
  assert.equal(site("bbc.com").health, "active");
  assert.equal(site("bbc.com").lastRetrieved, first);
  assert.equal(site("cnn.com").health, "noCoverage");
  assert.equal(site("cnn.com").lastRetrieved, null);
  now += 8 * 86400000;
  await reader.refresh();
  assert.equal(site("bbc.com").health, "noCoverage");
  assert.equal(site("bbc.com").lastRetrieved, first);
  assert.equal(site("bbc.com").checked, now);
  const log = context.mock.method(console, "error", () => {});
  let xml = "<rss><channel><language>en</language></channel></rss>";
  context.mock.method(globalThis, "fetch", async () => new Response(xml));
  const mixed = createPublicReader(async () => [], () => now, supplementalProviders({}));
  await mixed.refresh();
  const brasil = () => mixed.data().status.find(s => s.domain === "agenciabrasil.ebc.com.br");
  assert.equal(brasil().health, "unavailable");
  assert.equal(log.mock.callCount(), 1);
  assert.equal(mixed.data().status[0].health, "noCoverage");
  now += refreshInterval;
  xml = rss("");
  await mixed.refresh();
  assert.equal(brasil().health, "noCoverage");
});

test("a GDELT outage leaves direct coverage active and retries only the index", async context => {
  let now = Date.UTC(2026, 2, 3);
  const read = context.mock.fn(async () => [{ title: "New report", url: "https://bbc.com/a", date: new Date(now).toISOString() }]);
  const reader = createPublicReader(async () => null, () => now, [{ name: "RSS", domain: "bbc.com", read }]);
  await reader.refresh();
  const first = reader.data();
  assert.equal(first.status.find(s => s.domain === "bbc.com").health, "active");
  assert.equal(first.status.find(s => s.domain === "cnn.com").health, "unavailable");
  now = first.nextCheck;
  await reader.refresh();
  assert.equal(read.mock.callCount(), 1);
  assert.equal(reader.data().reports.length, 1);
});

test("licensed providers require explicit publisher scope and credentials", () => {
  assert.deepEqual(supplementalProviders({ NEWSAPI_KEY: "unused" }).map(p => p.name), ["RSS"]);
  assert.throws(() => supplementalProviders({ NEWSAPI_LICENSED_DOMAINS: "bbc.com" }), /NEWSAPI_KEY/);
  assert.throws(() => supplementalProviders({ CURRENTS_LICENSED_DOMAINS: "*", CURRENTS_KEY: "unused" }), /Invalid/);
});

test("external translation offers only untranslated displayed titles within request limits", () => {
  const queue = new HeadlineQueue(new Map([["cached", "done"]]));
  const shown = ["cached", "é".repeat(251), ...Array.from({ length: 35 }, (_, i) => `Title ${i}`)];
  queue.setPage(shown);
  assert.deepEqual(fallbackTitles(queue, false), []);
  assert.deepEqual(fallbackTitles(queue, true), shown.slice(2, 30));
  queue.failed.add("Title 3");
  assert.deepEqual(fallbackTitles(queue, false), ["Title 3"]);
  const long = shown.slice(2).map(title => title.padEnd(500));
  queue.setPage(long);
  assert.equal(fallbackTitles(queue, true).length, 10);
});

test("every documented locale has the same complete interface and can format reader data", () => {
  const paper = readFileSync(new URL("./newsfeed.txt", import.meta.url), "utf8");
  const documented = [...paper.matchAll(/^  ([a-z]{2,3}(?:-Han[st])?) +\|/gm)].map(match => match[1]);
  assert.equal(documented.length, 12);
  assert.deepEqual(documented.sort(), [...catalogs.keys()].sort());
  const keys = Object.keys(catalogs.get("en"));
  for (const code of documented) {
    selectLanguage(code);
    assert.deepEqual(Object.keys(t), keys);
    assert.ok(Object.values(t).every(value => value.trim()));
    assert.ok(t.consent.includes("MyMemory"));
    assert.ok(t.pageConsent.includes("MyMemory"));
    assert.equal(age(null), t.undated);
    assert.notEqual(duration(6), duration(168));
    assert.equal(rtl(code), ["ar", "ur"].includes(code));
  }
  assert.throws(() => selectLanguage("zh-Hant"), RangeError);
  assert.throws(() => selectLanguage("not-supported"), RangeError);
  selectLanguage("en");
});

test("browser translates only 30 of 7000 headlines and resumes on the next page", async context => {
  const reports = Array.from({ length: 7000 }, (_, i) => ({ title: `Report ${i}` }));
  const requests = [];
  const status = {};
  globalThis.document = {
    querySelector: selector => selector === "#translationStatus" ? status : { setAttribute() {} },
    querySelectorAll: () => []
  };
  globalThis.Translator = {
    availability: async () => "available",
    create: async () => ({
      translate: async title => { requests.push(title); return `Translated ${title}`; },
      destroy() {}
    })
  };
  context.after(() => {
    selectLanguage("en");
    configureTranslation(() => {});
    delete globalThis.Translator;
    delete globalThis.document;
  });
  selectLanguage("fr");
  configureTranslation(() => {});
  setHeadlinePage(reports);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(requests, reports.slice(0, 30).map(r => r.title));
  assert.match(status.textContent, /30\/30/);
  assert.ok(requests.every(title => translationOf(title) === `Translated ${title}`));
  setHeadlinePage(reports.slice(30));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(requests, reports.slice(0, 60).map(r => r.title));
});

test("translation prioritizes selected titles and reuses duplicate and cached results", async () => {
  const reports = Array.from({ length: 10 }, (_, i) => ({ title: `Item ${i}` }));
  const cache = new Map([["Item 0", "Article 0"]]);
  const queue = new HeadlineQueue(cache);
  queue.setPage([...reports.map(r => r.title), "Item 2"]);
  queue.prioritize([reports.at(-1).title]);
  const requested = [];
  const translated = [];
  await queue.drain(async titles => {
    requested.push(...titles);
    return titles.map(title => title.replace("Item", "Article"));
  }, new AbortController().signal, titles => translated.push(...titles));
  assert.equal(requested[0], "Item 9");
  assert.equal(requested.length, 9);
  assert.deepEqual(translated, requested);
  assert.ok(reports.every(({ title }, i) => title === `Item ${i}` && cache.get(title) === `Article ${i}`));
});

test("a stalled translator times out without cancelling the fallback or waiting for cooperation", async context => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const job = new AbortController();
  let attempt;
  const stalled = withTranslationTimeout(job.signal, 100, signal => {
    attempt = signal;
    return new Promise(() => {});
  });
  const timeout = assert.rejects(stalled, { name: "TimeoutError" });
  context.mock.timers.tick(100);
  await timeout;
  assert.ok(attempt.aborted);
  const fallback = await withTranslationTimeout(job.signal, 100, async () => "Un reportage");
  assert.equal(fallback, "Un reportage");
});

test("changing language releases a stalled request immediately", async () => {
  const job = new AbortController();
  const stalled = withTranslationTimeout(job.signal, 30000, () => new Promise(() => {}));
  job.abort();
  await assert.rejects(stalled, { name: "AbortError" });
});

test("in-flight refreshes drop removed reports, add newcomers and keep failed titles out of the cache", async () => {
  const cache = new Map();
  const queue = new HeadlineQueue(cache);
  const current = { title: "City news" };
  queue.setPage([current.title, "Removed"]);
  const requested = [];
  await queue.drain(async titles => {
    requested.push(...titles);
    if (titles.includes(current.title)) {
      queue.setPage([current.title, "New", "No result"]);
      return ["Actualités locales", "Obsolète"];
    }
    return ["New", null];
  }, new AbortController().signal, () => {});
  assert.deepEqual(requested, ["City news", "Removed", "New", "No result"]);
  assert.deepEqual([...cache], [["City news", "Actualités locales"]]);
  assert.deepEqual([...queue.failed], ["New", "No result"]);
});

test("a cancelled translation cannot publish late results or continue the previous language", async () => {
  const queue = new HeadlineQueue(new Map());
  const controller = new AbortController();
  queue.setPage(Array.from({ length: 40 }, (_, i) => `News ${i}`));
  let batches = 0;
  await queue.drain(async titles => {
    batches++;
    controller.abort();
    return titles.map(title => `Ancien ${title}`);
  }, controller.signal, () => assert.fail("Unexpected stale update"));
  assert.equal(batches, 1);
  assert.equal(queue.cache.size, 0);
});

test("localized country matches retain the original geographic identity across language changes", () => {
  const canada = findPlaces("Canada")[0];
  for (const [code, name] of [["ar", "كندا"], ["zh-Hans", "加拿大"], ["hi", "कनाडा"]]) {
    selectLanguage(code);
    assert.equal(label(canada), name);
    assert.ok(findPlaces(name, code).includes(canada));
    assert.ok(findPlaces("Canada", code).includes(canada));
  }
  selectLanguage("bn");
  assert.equal(count(123), "১২৩");
  selectLanguage("en");
  assert.equal(label(canada), "Canada");
});

test("locations distinguish cities, countries, ambiguous mentions and explicit reader choices", () => {
  assert.equal(locate("Canada and Japan sign agreement in Paris, France").name, "Paris");
  assert.equal(locate("Snow in Montreal").code, "CA");
  assert.equal(locate("Cyclone hits New Zealand").type, "country");
  assert.equal(locate("Officials in London, UK").code, "GB");
  assert.equal(locate("Offices open in London"), null);
  assert.equal(locate("Talks in Paris and Berlin"), null);
  assert.equal(locate("China and India discuss trade", "A third party in Tokyo commented."), null);
  assert.equal(locate("Help us understand the new rules"), null);
  assert.deepEqual(findPlaces("London").map(p => p.code).sort(), ["CA", "GB"]);
});

test("similar reports remain readable and cannot link conflicting locations or remote dates", () => {
  const story = { title: "City opens new river crossing in Tokyo", place: locate("in Tokyo"), time: 200000000 };
  const rows = groupReports([story, { ...story, title: "City opens new river crossing in Tokyo today" },
    { ...story, place: locate("in Paris") }, { ...story, time: 1000000 }]);
  assert.equal(rows.length, 4);
  assert.equal(rows[0].group, rows[1].group);
  assert.notEqual(rows[0].group, rows[2].group);
  assert.notEqual(rows[0].group, rows[3].group);
});
