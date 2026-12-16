import { SaxesParser } from "saxes";
import { sources } from "./sources.mjs";

const brasil = "agenciabrasil.ebc.com.br";
const feed = `https://${brasil}/en/rss/ultimasnoticias/feed.xml`;

async function download(url, headers) {
  const response = await fetch(url, { headers, redirect: "error", signal: AbortSignal.timeout(12000) });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`HTTP ${response.status}`);
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 2 * 1024 * 1024) throw new Error("Supplement exceeds 2 MiB");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function readBrasil() {
  const xml = await download(feed);
  const parser = new SaxesParser();
  const path = [];
  const items = [];
  let item, field, language, rights;
  parser.on("doctype", () => { throw new Error("Unexpected RSS doctype"); });
  parser.on("opentag", ({ name }) => {
    path.push(name);
    if (path.join("/") === "rss/channel/item") item = {};
    field = "";
  });
  const append = text => { field += text; };
  parser.on("text", append);
  parser.on("cdata", append);
  parser.on("closetag", ({ name }) => {
    if (path.join("/") === "rss/channel/language") language = field.trim();
    if (path.join("/") === "rss/channel/description") rights = field;
    if (item && path.length === 4 && ["title", "link", "pubDate", "dc:creator"].includes(name)) item[name] = field.trim();
    if (item && path.length === 3) {
      items.push({ title: item.title, url: item.link, date: item.pubDate, author: item["dc:creator"] });
      item = null;
    }
    path.pop();
  });
  parser.write(xml).close();
  // Stop publishing if the feed no longer grants reproduction with attribution.
  if (language !== "en" || !rights?.includes("As notícias podem ser reproduzidas desde que citada a fonte.")) {
    throw new Error("Review Agência Brasil language and reuse terms");
  }
  return items;
}

async function readAPI(name, domain, key) {
  const currents = name === "Currents";
  const url = new URL(currents ? "https://api.currentsapi.services/v1/search" : "https://newsapi.org/v2/everything");
  url.searchParams.set("language", "en");
  url.searchParams.set(currents ? "domain" : "domains", domain);
  const body = JSON.parse(await download(url, currents ? { Authorization: `Bearer ${key}` } : { "X-Api-Key": key }));
  const rows = currents ? body.news : body.articles;
  if (body.status !== "ok" || !Array.isArray(rows)) throw new Error("Invalid API response");
  return rows.filter(row => !row.language || row.language === "en").map(row => ({
    title: row.title, url: row.url, date: currents ? row.published : row.publishedAt, author: row.author
  }));
}

export function supplementalProviders(env = process.env) {
  const providers = [{ name: "RSS", domain: brasil, read: readBrasil }];
  for (const [name, prefix] of [["NewsAPI", "NEWSAPI"], ["Currents", "CURRENTS"]]) {
    const allowed = env[`${prefix}_LICENSED_DOMAINS`]?.trim();
    if (!allowed) continue;
    const key = env[`${prefix}_KEY`]?.trim();
    if (!key) throw new Error(`Missing ${prefix}_KEY for licensed domains`);
    for (const domain of new Set(allowed.split(",").map(value => value.trim()))) {
      if (!sources.some(source => source.domain === domain)) throw new Error(`Invalid ${prefix} publisher: ${domain}`);
      providers.push({ name, domain, read: () => readAPI(name, domain, key) });
    }
  }
  return providers;
}
