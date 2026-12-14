import { XMLParser } from "fast-xml-parser";
import { decode } from "html-entities";
import { locate } from "./places.mjs";

const parser = new XMLParser({ ignoreAttributes: false, parseTagValue: false, processEntities: false });
const list = value => value == null ? [] : Array.isArray(value) ? value : [value];
const text = value => decode(String(value?.["#text"] ?? (typeof value === "string" ? value : "")))
  .replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

function linkFor(item) {
  const link = list(item.link).find(l => !l["@_rel"] || l["@_rel"] === "alternate");
  const value = decode(link?.["@_href"] ?? link?.["#text"] ?? (typeof link === "string" ? link : ""), { scope: "strict" });
  if (!URL.canParse(value)) return null;
  const url = new URL(value);
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return null;
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
  }
  return url.href;
}

function matchesPublisher(url, domain) {
  if (!URL.canParse(url)) return false;
  const host = new URL(url).hostname;
  return host === domain || host.endsWith(`.${domain}`);
}

function pointFor(item) {
  const point = text(item["georss:point"]).split(/\s+/);
  const pair = point.length === 2 ? point : [text(item["geo:lat"]), text(item["geo:long"])];
  if (pair.some(v => !v)) return null;
  const [lat, lon] = pair.map(Number);
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180) || (!lat && !lon)) return null;
  return { name: `${lat.toFixed(2)}, ${lon.toFixed(2)}`, type: "coordinates", lat, lon };
}

export function parseFeed(xml, source) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("Unsupported XML declaration");
  const doc = parser.parse(xml);
  const items = list(doc.rss?.channel?.item ?? doc.feed?.entry ?? doc["rdf:RDF"]?.item);
  if (!items.length && !(doc.rss?.channel || doc.feed || doc["rdf:RDF"])) {
    throw new Error("Not an RSS or Atom feed");
  }
  const reports = new Map();
  for (const item of items) {
    const url = linkFor(item);
    if (!url || (source.publisherLinksOnly && !matchesPublisher(url, source.domain))) continue;
    let title = text(item.title);
    const publisher = text(item.source);
    if (source.indexed) {
      if (source.domain !== "news.google.com" && !matchesPublisher(item.source?.["@_url"], source.domain)) continue;
      if (publisher && title.endsWith(` - ${publisher}`)) title = title.slice(0, -publisher.length - 3);
    }
    if (!title || reports.has(url)) continue;
    const author = source.requireAuthor ? list(item["dc:creator"]).map(text).filter(Boolean).join(", ") : "";
    if (source.requireAuthor && !author) continue;
    const time = Date.parse(text(item.pubDate ?? item.published ?? item["dc:date"] ?? item.updated));
    const lead = source.indexed ? "" : text(item.summary ?? item.description).slice(0, 300);
    reports.set(url, {
      title, url, source: source.domain, publisher: source.domain === "news.google.com" ? publisher : "",
      ...(author && { author }),
      time: Number.isFinite(time) ? time : null, place: pointFor(item) ?? locate(title, lead)
    });
  }
  if (items.length && !reports.size) throw new Error("No usable article links");
  return [...reports.values()];
}

export async function readFeed(source) {
  const response = await fetch(source.feed, {
    signal: AbortSignal.timeout(12000),
    headers: { Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml" }
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`HTTP ${response.status}`);
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.length;
    if (bytes > 5 * 1024 * 1024) throw new Error("Feed exceeds 5 MiB");
    chunks.push(chunk);
  }
  return parseFeed(Buffer.concat(chunks).toString("utf8"), source);
}

// Keep the newest headline as the anchor: a chain of partial matches is not one event.
export function groupReports(reports) {
  const sorted = reports.map(r => ({ ...r })).sort((a, b) => b.time - a.time);
  const index = new Map();
  for (const [id, report] of sorted.entries()) {
    const terms = new Set(report.title.toLowerCase().match(/[\p{L}\d]{3,}/gu)
      ?.filter(w => !/^(?:the|and|with|from|for|this|that|how|after|says|news|live|updates)$/.test(w)));
    report.group = id;
    if (!report.time || terms.size < 4) continue;
    const matches = new Map();
    for (const term of terms) {
      for (const anchor of index.get(term) ?? []) {
        if (anchor.time - report.time > 86400000) continue;
        if (anchor.place && report.place && anchor.place.name !== report.place.name) continue;
        matches.set(anchor, (matches.get(anchor) ?? 0) + 1);
      }
    }
    for (const [anchor, shared] of matches) {
      if (shared >= 4 && shared / (anchor.size + terms.size - shared) >= 0.6) {
        report.group = anchor.id;
        break;
      }
    }
    if (report.group !== id) continue;
    const anchor = { id, time: report.time, size: terms.size, place: report.place };
    for (const term of terms) {
      if (!index.has(term)) index.set(term, []);
      index.get(term).push(anchor);
    }
  }
  return sorted;
}
