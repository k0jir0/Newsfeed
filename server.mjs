import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";
import { geoEquirectangular } from "d3-geo";
import { geoProject } from "d3-geo-projection";
import { feature } from "topojson-client";
import world from "world-atlas/countries-50m.json" with { type: "json" };
import countries from "world-countries";
import { sources } from "./sources.mjs";
import { createReader } from "./reader.mjs";
import { createPublicReader } from "./public-reader.mjs";
import { findPlaces } from "./places.mjs";
import { catalogs } from "./catalog.js";
import { installed, targets, translateTitles } from "./local-translator.mjs";

const hosted = process.env.RENDER === "true";
const publicEdition = hosted && process.env.NEWSFEED_EDITION === "public";
const host = hosted ? "0.0.0.0" : "127.0.0.1";
const port = Number(process.env.PORT ?? (hosted ? 10000 : 48490));
let access;
if (hosted && !publicEdition) {
  const password = process.env.NEWSFEED_PASSWORD;
  if (!password || password.trim().length < 24) {
    throw new Error("Personal Render deployments require a generated NEWSFEED_PASSWORD of at least 24 characters");
  }
  access = Buffer.from(`newsfeed:${password}`);
}
const reader = publicEdition ? createPublicReader() : createReader(sources);
// Split rings at the date line before Leaflet connects the two ends across the map.
const projection = geoEquirectangular().translate([0, 0]).scale(180 / Math.PI).precision(0);
const land = JSON.stringify(geoProject(feature(world, world.objects.countries), projection));
const assets = new Map(Object.entries({
  "/": "index.html",
  "/style.css": "style.css",
  "/app.js": "app.js",
  "/map.js": "map.js",
  "/catalog.js": "catalog.js",
  "/i18n.js": "i18n.js",
  "/translator.js": "translator.js",
  "/leaflet.css": "node_modules/leaflet/dist/leaflet.css",
  "/leaflet.js": "node_modules/leaflet/dist/leaflet.js",
  "/sans.woff2": "node_modules/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2",
  "/serif.woff2": "node_modules/@fontsource-variable/source-serif-4/files/source-serif-4-latin-wght-normal.woff2",
  "/newsfeed.txt": "newsfeed.txt"
}));
const types = {
  ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json",
  ".woff2": "font/woff2", ".txt": "text/plain"
};

// Some browsers ship a smaller set of Intl locales than Node.
function localeData(code) {
  const regions = new Intl.DisplayNames(code, { type: "region" });
  const relative = new Intl.RelativeTimeFormat(code, { numeric: "auto", style: "short" });
  const unit = name => new Intl.NumberFormat(code, { style: "unit", unit: name, unitDisplay: "long" });
  const hours = unit("hour");
  return {
    name: new Intl.DisplayNames(code, { type: "language" }).of(code),
    countries: Object.fromEntries(countries.map(({ cca2 }) => [cca2, regions.of(cca2)])),
    periods: { 6: hours.format(6), 24: hours.format(24), 48: hours.format(48), 168: unit("day").format(7) },
    minutes: Array.from({ length: 60 }, (_, i) => relative.format(-i, i ? "minute" : "second")),
    hours: Array.from({ length: 24 }, (_, i) => relative.format(-i, "hour"))
  };
}

async function translate(req, res, send) {
  if (hosted) return send(403, "text/plain", "Server-side translation is disabled on Render");
  if (!installed) return send(503, "text/plain", "Run npm run setup-translation and restart Newsfeed");
  if (req.headers["content-type"] !== "application/json") return send(415, "text/plain", "Expected JSON");
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 65536) return send(413, "text/plain", "Translation batch too large");
    chunks.push(chunk);
  }
  let request;
  try {
    request = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch (error) {
    if (error instanceof SyntaxError) return send(400, "text/plain", "Invalid JSON");
    throw error;
  }
  const { language, titles } = request ?? {};
  if (!targets.has(language) || !Array.isArray(titles) || !titles.length || titles.length > 32 ||
      titles.some(title => typeof title !== "string" || !title)) {
    return send(400, "text/plain", "Expected a target language and 1 to 32 headlines");
  }
  // A feed refresh can remove titles while the previous snapshot is being translated.
  const current = new Set(reader.data().reports.map(report => report.title));
  const active = titles.filter(title => current.has(title));
  const results = await translateTitles(language, active, () => res.destroyed);
  if (res.destroyed) return;
  let index = 0;
  return send(200, "application/json", JSON.stringify(titles.map(title => current.has(title) ? results[index++] : null)));
}

const server = createServer(async (req, res) => {
  res.setHeader("Content-Security-Policy", "default-src 'self'; connect-src 'self' https://api.mymemory.translated.net; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cache-Control", "no-store");
  const send = (status, type, content) => {
    res.writeHead(status, { "Content-Type": `${type}; charset=utf-8` });
    res.end(content);
  };
  if (!hosted && ![`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host)) {
    return send(403, "text/plain", "This is a personal, local reader.");
  }
  if (req.method === "GET" && req.url === "/healthz") {
    return send(200, "application/json", JSON.stringify({ status: "ok", revision: process.env.RENDER_GIT_COMMIT }));
  }
  if (access) {
    const token = /^Basic (\S+)$/i.exec(req.headers.authorization ?? "");
    const supplied = Buffer.from(token?.[1] ?? "", "base64");
    if (supplied.length !== access.length || !timingSafeEqual(supplied, access)) {
      res.setHeader("WWW-Authenticate", 'Basic realm="Newsfeed", charset="UTF-8"');
      return send(401, "text/plain", "Personal reader sign-in required.");
    }
  }
  try {
    const { pathname, searchParams } = new URL(req.url, "http://localhost");
    if (pathname === "/api/translate" && req.method === "POST") return await translate(req, res, send);
    if (req.method !== "GET") return send(405, "text/plain", "GET only");
    if (pathname === "/world.json") return send(200, "application/json", land);
    if (pathname === "/api/news") {
      void reader.refresh();
      return send(200, "application/json", JSON.stringify({
        ...reader.data(), hosted, publicEdition, localTranslation: !hosted && installed
      }));
    }
    if (pathname === "/api/places" || pathname === "/api/locale") {
      const language = searchParams.get("lang") ?? "en";
      if (!catalogs.has(language)) return send(400, "text/plain", "Unsupported language");
      if (pathname === "/api/locale") return send(200, "application/json", JSON.stringify(localeData(language)));
      const query = searchParams.get("q") ?? "";
      return send(200, "application/json", JSON.stringify(findPlaces(query, language)));
    }
    if (!assets.has(pathname)) return send(404, "text/plain", "Not found");
    const file = assets.get(pathname);
    const contents = await readFile(new URL(file, import.meta.url));
    return send(200, types[extname(file)], contents);
  } catch (error) {
    console.error(error);
    send(500, "text/plain", "Reader error. Check the server log.");
  }
});

server.listen(port, host, () => console.log(`Newsfeed: http://${host}:${server.address().port}/`));
