import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { catalogs } from "./catalog.js";
import { age, count, duration, label, rtl, selectLanguage, t } from "./i18n.js";
import { HeadlineQueue, withTranslationTimeout } from "./translator.js";
import { targets } from "./local-translator.mjs";
import { groupReports, parseFeed } from "./feeds.mjs";
import { locate, findPlaces } from "./places.mjs";
import { createReader, refreshInterval } from "./reader.mjs";
import { createPublicReader, parseIndex } from "./public-reader.mjs";
import { sources } from "./sources.mjs";

const direct = { domain: "example.org", indexed: false };
const rss = items => `<rss><channel>${items}</channel></rss>`;

test("the default personal Render deployment refuses to start without a reader password", () => {
  const result = spawnSync(process.execPath, ["server.mjs"], {
    cwd: import.meta.dirname, encoding: "utf8", timeout: 15000, windowsHide: true,
    env: { ...process.env, RENDER: "true", PORT: "0", NEWSFEED_EDITION: "", NEWSFEED_PASSWORD: "" }
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /NEWSFEED_PASSWORD/);
});

async function hostedReader(context, edition, password) {
  const child = spawn(process.execPath, ["--input-type=module", "--eval", `
    import { gzipSync } from "node:zlib";
    const article = gzipSync(JSON.stringify({lang:"en", title:"Update in Toronto",
      url:"https://apnews.com/report", date:new Date().toISOString()}));
    globalThis.fetch = async feed => {
      if (new URL(feed).hostname === "data.gdeltproject.org") return new Response(article);
      if (process.env.NEWSFEED_EDITION === "public") throw new Error("Unexpected personal feed");
      return new Response("<rss><channel></channel></rss>");
    };
    await import("./server.mjs");
  `], {
    cwd: import.meta.dirname, windowsHide: true, stdio: ["ignore", "pipe", "inherit"],
    env: { ...process.env, RENDER: "true", PORT: "0", NEWSFEED_EDITION: edition, NEWSFEED_PASSWORD: password }
  });
  context.after(() => child.kill());
  const lines = createInterface({ input: child.stdout });
  const { value: ready } = await lines[Symbol.asyncIterator]().next();
  assert.match(ready, /http:\/\/0\.0\.0\.0:\d+/);
  return `http://127.0.0.1:${new URL(ready.split(" ")[1]).port}`;
}

test("the personal Render reader still protects the full collection", { timeout: 20000 }, async context => {
  const password = randomBytes(32).toString("base64url");
  const base = await hostedReader(context, "", password);
  const auth = value => ({ Authorization: `Basic ${Buffer.from(`newsfeed:${value}`).toString("base64")}` });
  const health = await fetch(`${base}/healthz`);
  assert.equal((await health.json()).status, "ok");
  for (const path of ["/", "/app.js", "/api/news", "/api/news?edition=public", "/world.json"]) {
    const response = await fetch(base + path);
    assert.equal(response.status, 401);
    assert.match(response.headers.get("www-authenticate"), /^Basic /);
  }
  assert.equal((await fetch(base, { headers: auth(password.slice(1) + "!") })).status, 401);
  const headers = auth(password);
  assert.equal((await fetch(base, { headers })).status, 200);
  const data = await (await fetch(`${base}/api/news`, { headers })).json();
  assert.equal(data.publicEdition, false);
  assert.deepEqual(data.status.map(s => s.domain), sources.map(s => s.domain));
  assert.equal((await fetch(`${base}/api/translate`, { method: "POST", headers })).status, 403);
});

test("public Render visitors can use the reader but cannot select personal feeds", { timeout: 20000 }, async context => {
  const base = await hostedReader(context, "public", "");
  for (const path of ["/", "/app.js", "/world.json", "/api/locale?lang=fr", "/api/news"]) {
    const response = await fetch(base + path);
    assert.equal(response.status, 200, path);
    assert.equal(response.headers.has("www-authenticate"), false);
    await response.body.cancel();
  }
  const data = await (await fetch(`${base}/api/news?edition=personal`)).json();
  assert.equal(data.publicEdition, true);
  assert.equal(data.localTranslation, false);
  const directory = ({ name, domain, benchmark }) => ({ name, domain, benchmark });
  assert.deepEqual(data.status.map(directory), sources.map(directory));
  assert.ok(data.status.every(s => !s.feed && !s.indexed));
  assert.deepEqual(data.reports.map(r => r.source), ["apnews.com"]);
  assert.equal(data.reports[0].place.name, "Toronto");
  assert.equal((await fetch(`${base}/api/translate`, { method: "POST" })).status, 403);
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
  }, () => now);
  await Promise.all([reader.refresh(), reader.refresh()]);
  const initial = requests;
  assert.equal(reader.data().reports.length, 1);
  now += refreshInterval;
  await reader.refresh();
  assert.ok(requests > initial && requests < initial * 2);
  assert.equal(reader.data().status.find(s => s.domain === "bbc.com").count, 2);
  now += 86400000;
  await reader.refresh();
  assert.deepEqual(reader.data().reports.map(r => r.url), ["https://bbc.com/new"]);
});

test("every documented locale has the same complete interface and can format reader data", () => {
  const paper = readFileSync(new URL("./newsfeed.txt", import.meta.url), "utf8");
  const documented = [...paper.matchAll(/^  ([a-z]{2,3}(?:-Han[st])?) +\|/gm)].map(match => match[1]);
  assert.equal(documented.length, 12);
  assert.deepEqual(documented.sort(), [...catalogs.keys()].sort());
  assert.deepEqual([...targets.keys()].sort(), documented.filter(code => code !== "en"));
  const keys = Object.keys(catalogs.get("en"));
  for (const code of documented) {
    selectLanguage(code);
    assert.deepEqual(Object.keys(t), keys);
    assert.ok(Object.values(t).every(value => value.trim()));
    assert.ok(t.consent.includes("MyMemory"));
    assert.equal(age(null), t.undated);
    assert.notEqual(duration(6), duration(168));
    assert.equal(rtl(code), ["ar", "ur"].includes(code));
  }
  assert.throws(() => selectLanguage("zh-Hant"), RangeError);
  assert.throws(() => selectLanguage("not-supported"), RangeError);
  selectLanguage("en");
});

test("translation covers unseen titles, prioritizes the selected view and reuses duplicate and cached results", async () => {
  const reports = Array.from({ length: 73 }, (_, i) => ({ title: `Item ${i}` }));
  const cache = new Map([["Item 0", "Article 0"]]);
  const queue = new HeadlineQueue(cache);
  queue.replace([...reports, { title: "Item 2" }]);
  queue.prioritize([reports.at(-1).title]);
  const requested = [];
  const translated = [];
  await queue.drain(async titles => {
    requested.push(...titles);
    return titles.map(title => title.replace("Item", "Article"));
  }, new AbortController().signal, titles => translated.push(...titles));
  assert.equal(requested[0], "Item 72");
  assert.equal(requested.length, 72);
  assert.deepEqual(translated, requested);
  assert.ok(reports.every(({ title }, i) => title === `Item ${i}` && cache.get(title) === `Article ${i}`));
});

test("the last displayed headlines finish before a slow background batch starts", async () => {
  const shown = Array.from({ length: 6 }, (_, i) => `Report ${i}`);
  const queue = new HeadlineQueue(new Map());
  queue.replace(["Off screen", ...shown].map(title => ({ title })));
  queue.setPage(shown);
  const published = [];
  await queue.drain(async titles => {
    if (titles.includes("Off screen")) assert.deepEqual(published, shown);
    return titles.map(title => `Translated ${title}`);
  }, new AbortController().signal, titles => published.push(...titles));
  assert.deepEqual(published, [...shown, "Off screen"]);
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
  queue.replace([current, { title: "Removed" }]);
  const requested = [];
  await queue.drain(async titles => {
    requested.push(...titles);
    if (titles.includes(current.title)) {
      queue.replace([current, { title: "New" }, { title: "No result" }]);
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
  queue.replace(Array.from({ length: 40 }, (_, i) => ({ title: `News ${i}` })));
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

test("personal AP results keep the actual result URL and reject wrong origins", () => {
  const item = domain => `<item>
    <source url="https://${domain}">AP News</source>
    <title>Rain &amp; snow in Boston - AP News</title>
    <link>https://news.google.com/rss/articles/${domain}?v=1&amp;lang=en</link>
    <pubDate>Tue, 03 Mar 2026 14:00:00 GMT</pubDate>
  </item>`;
  const rows = parseFeed(rss(item("apnews.com") + item("notapnews.com")), sources[0]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].url, "https://news.google.com/rss/articles/apnews.com?v=1&lang=en");
  assert.equal(rows[0].title, "Rain & snow in Boston");
  assert.equal(rows[0].place.code, "US");
  assert.equal(rows[0].time, Date.UTC(2026, 2, 3, 14));
});

test("RSS deduplicates tracking links, ignores unsafe schemes and prefers feed coordinates", () => {
  const item = link => `<item><title><![CDATA[Update in Toronto]]></title>
    <link>${link}</link><georss:point>48.7 -75.1</georss:point></item>`;
  const rows = parseFeed(rss(item("https://example.org/a?utm_source=rss") +
    item("https://example.org/a") + item("javascript:alert(1)")), direct);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].place.lat, 48.7);
  assert.equal(rows[0].place.lon, -75.1);
  assert.equal(rows[0].time, null);
  assert.throws(() => parseFeed("<html>temporary error</html>", direct), /Not an RSS/);
});

test("Atom alternate links and RDF feeds support dated articles without storing the summary", () => {
  const [item] = parseFeed(`<feed><entry><title>Concert begins</title>
    <link rel="self" href="https://example.org/api"/><link href="https://example.org/concert"/>
    <published>2026-03-03T14:00:00Z</published><summary>Festival opens in Tokyo.</summary>
    <georss:point>99 190</georss:point></entry></feed>`, direct);
  assert.equal(item.url, "https://example.org/concert");
  assert.equal(item.place.name, "Tokyo");
  assert.equal(item.place.basis, "summary");
  assert.equal(item.summary, undefined);
  const [rdf] = parseFeed(`<rdf:RDF><item><title>Concert begins</title>
    <link>https://example.org/concert</link><dc:date>2026-03-03T14:00:00Z</dc:date></item></rdf:RDF>`, direct);
  assert.equal(rdf.time, item.time);
  assert.equal(rdf.place, null);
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

test("refresh coalesces concurrent requests, reports partial failures and expires stale results", async () => {
  let time = 100000000;
  let requests = 0;
  const reader = createReader([direct, { domain: "empty.org" }], async source => {
    requests++;
    if (source !== direct || requests > 2) throw new Error("Unavailable");
    return [{ title: "A new story" }];
  }, () => time);
  await Promise.all([reader.refresh(), reader.refresh()]);
  await reader.refresh();
  assert.equal(requests, 2);
  assert.equal(reader.data().status[1].error, "Unavailable");
  time += refreshInterval;
  await reader.refresh();
  assert.equal(reader.data().reports.length, 1);
  assert.equal(reader.data().status[0].error, "Unavailable");
  time += 86400000;
  await reader.refresh();
  assert.equal(reader.data().reports.length, 0);
});
