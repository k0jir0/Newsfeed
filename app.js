import { createAtlas, keyOf } from "./map.js";
import { language, t, count, label, age, metric, setupLanguages } from "./i18n.js";
import { attachTranslation, configureTranslation, prioritizeHeadlines, setHeadlinePage, translationOf } from "./translator.js";

const $ = id => document.getElementById(id);
const storageKey = "newsfeed.locations.v1";
let view = "map";
let kind = "all";
let limit = 30;
let data = { reports: [], status: [], running: true };
let sources = new Map();
let groups = new Map();
let overrides = new Map();
let selected = new Set();
let visible = [];
let query = "";
let editing;
let searchVersion = 0;
let searchUpdate;

function translated(titles) {
  if (!query || view === "sources" || searchUpdate) return;
  if (titles.some(title => translationOf(title)?.toLowerCase().includes(query))) {
    searchUpdate = setTimeout(() => {
      searchUpdate = undefined;
      if (query && view !== "sources") render(false);
    }, 400);
  }
}

await setupLanguages($("language"), () => {
  configureTranslation(data, translated);
  setViewText();
  updateStatus();
  render(false);
});
const atlas = createAtlas(choose);

function element(tag, content, className) {
  const el = document.createElement(tag);
  if (content !== undefined) el.textContent = content;
  if (className) el.className = className;
  return el;
}

function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const use = document.createElementNS(svg.namespaceURI, "use");
  use.setAttribute("href", `#${name}`);
  svg.setAttribute("aria-hidden", "true");
  svg.append(use);
  return svg;
}

function action(title, run, style) {
  const button = element("button", title, style);
  button.onclick = run;
  return button;
}

function link(title, url) {
  const anchor = element("a", title);
  anchor.href = url;
  anchor.target = "_blank";
  anchor.rel = "noopener noreferrer";
  return anchor;
}

function problem(message) {
  $("problem").hidden = false;
  $("problem").textContent = message;
}

try {
  const saved = new Map(JSON.parse(localStorage.getItem(storageKey) ?? "[]"));
  for (const [url, place] of saved) {
    if (typeof url !== "string" || (place !== null &&
      (typeof place.name !== "string" || !Number.isFinite(place.lat) || Math.abs(place.lat) > 90 ||
      !Number.isFinite(place.lon) || Math.abs(place.lon) > 180))) throw new Error("Invalid saved location");
  }
  overrides = saved;
} catch (error) {
  console.error(error);
  problem(`${t.edit}: ${t.unavailable} (${error.name})`);
  $("editor").dataset.readonly = "true";
}

function placeOf(report) {
  return overrides.has(report.url) ? overrides.get(report.url) : report.place;
}

function publisherOf(report) {
  const source = sources.get(report.source);
  const credit = report.author || report.publisher;
  return credit ? `${credit} · ${source.name}` : source.name;
}

function choose(entries) {
  selected = new Set(entries.map(e => keyOf(e.place)));
  kind = "all";
  if (view !== "map") changeView("map");
  render();
  atlas.focus(entries);
  if (entries.length) {
    if (matchMedia("(max-width: 900px)").matches || $("feed").getBoundingClientRect().top < 0) {
      $("feed").scrollIntoView({ block: "start" });
    }
    $("selection").focus({ preventScroll: true });
  }
}

function locateReport(report) {
  choose([{ place: placeOf(report) }]);
  $("atlas").scrollIntoView({ block: "nearest" });
}

function reportCard(report) {
  const row = element("article");
  const place = placeOf(report);
  const source = sources.get(report.source);
  const line = element("div", undefined, "byline");
  const name = element("span", publisherOf(report));
  name.dir = "auto";
  name.title = source.indexed ? "Google News RSS" : source.domain;
  const time = element("time", age(report.time));
  if (report.time) {
    time.dateTime = new Date(report.time).toISOString();
    time.title = new Date(report.time).toLocaleString(language);
  }
  line.append(name, time);
  if (source.license) line.append(link(source.license, source.terms));
  if (source.error) line.append(element("small", t.cached, "warn"));
  const heading = element("h3");
  const headline = link(report.title, report.url);
  headline.append(icon("external"));
  heading.append(headline);
  const footer = element("div", undefined, "metadata");
  const location = action(place ? label(place) : t.locate, () => place ? locateReport(report) : edit(report), "place");
  location.prepend(icon("pin"));
  if (place) {
    location.title = `${t.map}: ${place.type === "coordinates" ? t.coordinates : t.approximate}`;
    const editButton = action("", () => edit(report), "edit");
    editButton.setAttribute("aria-label", `${t.edit}: ${report.title}`);
    editButton.append(icon("edit"));
    const origin = overrides.has(report.url) ? t.local : place.type === "coordinates" ? t.coordinates : `~ ${t[place.type]}`;
    footer.append(location, element("small", origin), editButton);
  } else footer.append(location);
  row.append(line, heading);
  row.append(footer);
  attachTranslation(headline, row, report.title);
  const related = groups.get(report.group).filter(item => item !== report);
  if (related.length) {
    const details = element("details");
    details.append(element("summary", metric(t.related, related.length)));
    details.ontoggle = () => { if (details.open) prioritizeHeadlines(related); };
    for (const item of related) {
      const relatedLink = link("", item.url);
      const title = element("span", item.title);
      relatedLink.append(element("bdi", publisherOf(item)), " — ", title);
      details.append(relatedLink);
      attachTranslation(title, details, item.title);
    }
    row.append(details);
  }
  return row;
}

function showArticles(start = 0) {
  if (!start) $("articles").replaceChildren();
  const page = visible.slice(start, limit);
  setHeadlinePage(page, start > 0);
  for (const item of page) $("articles").append(reportCard(item));
  $("more").hidden = visible.length <= limit;
  if (!visible.length) {
    const empty = data.running ? `${t.checking}…` :
      !data.reports.length ? `${t.sources}: ${t.unavailable}` : t.empty;
    $("articles").append(element("p", empty, "empty"));
  }
}

function drawLocations(entries) {
  $("locationTitle").textContent = selected.size ? t.selected : t.popular;
  const top = selected.size ? entries.filter(e => selected.has(keyOf(e.place))) : entries.slice(0, 5);
  $("locations").replaceChildren();
  for (const entry of top) {
    const button = action("", () => choose([entry]));
    button.title = label(entry.place);
    const bar = element("span", undefined, "bar");
    bar.style.width = `${100 * entry.count / top[0].count}%`;
    button.append(element("span", label(entry.place)), element("b", count(entry.count)), bar);
    $("locations").append(button);
  }
  if (!top.length) $("locations").append(element("p", metric(t.mapped, 0)));
}

function clearFilters() {
  $("searchBox").value = "";
  $("publisher").value = "";
  $("period").value = "0";
  selected.clear();
  kind = "all";
  atlas.reset();
}

function directory() {
  const matching = data.status.filter(s => `${s.name} ${s.domain}`.toLowerCase().includes(query));
  const failed = data.status.filter(s => s.error);
  $("sourceStats").textContent = `${metric(t.sources, matching.length)}/${count(data.status.length)} · ${metric(t.unavailable, failed.length)}`;
  $("sites").replaceChildren();
  for (const site of matching) {
    const row = element("article");
    const button = action(site.name, () => {
      clearFilters();
      $("publisher").value = site.domain;
      changeView("map");
      window.scrollTo(0, 0);
    });
    const route = site.indexed ? "Google News RSS" : site.domain === "drudgereport.com" ? "FeedPress RSS" :
      site.feed.endsWith(".atom") ? "Atom" : "RSS";
    const info = site.error ? `${t.error}: ${site.error}${site.count ? ` · ${metric(t.cached, site.count)}` : ""}` :
      site.pending ? `${t.checking}…` : metric(t.reports, site.count);
    const status = element("small", info, site.error || (!site.count && !site.pending) ? "warn" : "ok");
    if (site.checked) status.title = `${t.checked}: ${new Date(site.checked).toLocaleString(language)}`;
    const links = element("div");
    links.append(link(site.domain, `https://${site.domain}`), link(route, site.feed));
    if (site.terms) links.append(link(site.license ?? t.research, site.terms));
    const category = site.benchmark ? `${t.top} ${count(50)}` : t.international;
    row.append(element("small", data.publicEdition ? t.publicEdition : category), button, status, links);
    $("sites").append(row);
  }
}

function render(reset = true) {
  query = $("searchBox").value.trim().toLowerCase();
  if (view === "sources") return directory();
  if (reset) limit = 30;
  const domain = $("publisher").value;
  const hours = Number($("period").value);
  const now = Date.now();
  const locations = new Map();
  const matches = data.reports.filter(report => {
    if (domain && report.source !== domain) return false;
    if (hours && (!report.time || report.time < now - hours * 3600000 || report.time > now)) return false;
    const place = placeOf(report);
    if (query && !`${report.title} ${translationOf(report.title) ?? ""} ${publisherOf(report)} ${report.source} ${place ? label(place) : ""} ${place?.name ?? ""} ${place?.country ?? ""}`.toLowerCase().includes(query)) return false;
    if (place) {
      const key = keyOf(place);
      if (!locations.has(key)) locations.set(key, { place, count: 0 });
      locations.get(key).count++;
    }
    return true;
  });
  const entries = [...locations.values()].sort((a, b) => b.count - a.count);
  for (const key of selected) if (!locations.has(key)) selected.delete(key);
  const mapped = entries.reduce((n, e) => n + e.count, 0);
  $("mapCount").textContent = count(mapped);
  $("placeCount").textContent = metric(t.locations, entries.length);
  if (view === "map") {
    atlas.show(entries, selected);
    drawLocations(entries);
  }
  visible = matches.filter(report => {
    const place = placeOf(report);
    if (selected.size) return place && selected.has(keyOf(place));
    return kind === "all" || (kind === "mapped" ? Boolean(place) : !place);
  });
  $("reportCount").textContent = count(visible.length);
  $("selection").hidden = !selected.size;
  if (selected.size) {
    const where = selected.size > 1 ? metric(t.locations, selected.size) : label(locations.get([...selected][0]).place);
    $("selection").textContent = `${where}  ×`;
    $("selection").setAttribute("aria-label", `${t.clear}: ${where}`);
  }
  $("clear").hidden = !(domain || hours || query || selected.size || kind !== "all");
  for (const button of document.querySelectorAll("[data-kind]")) {
    button.setAttribute("aria-pressed", String(button.dataset.kind === kind));
  }
  showArticles();
}

function setViewText() {
  const title = { map: t.briefing, list: t.headlines, sources: t.directory }[view];
  $("title").textContent = title;
  document.title = `Newsfeed | ${title}`;
  $("searchBox").placeholder = view === "sources" ? t.sources : t.search;
  $("searchBox").setAttribute("aria-label", $("searchBox").placeholder);
  $("translation").hidden = language === "en" || view === "sources";
  document.querySelector("nav").setAttribute("aria-label", "Newsfeed");
  if (!$("mapError").hidden) $("mapError").textContent = `${t.map}: ${t.unavailable}`;
}

function changeView(next) {
  if (view === "sources" || next === "sources") $("searchBox").value = "";
  view = next;
  setViewText();
  for (const button of document.querySelectorAll("[data-view]")) {
    button.setAttribute("aria-pressed", String(button.dataset.view === next));
  }
  $("desk").hidden = $("filters").hidden = next === "sources";
  $("directory").hidden = next !== "sources";
  $("atlas").hidden = next !== "map";
  $("desk").classList.toggle("list", next === "list");
  if (next === "map") atlas.reset();
  render();
}

function edit(report) {
  editing = report;
  const title = element("span", report.title);
  $("reportTitle").replaceChildren(title);
  attachTranslation(title, $("reportTitle"), report.title);
  prioritizeHeadlines([report]);
  const place = report.place;
  $("evidence").textContent = !place ? t.unplaced :
    place.type === "coordinates" ? `${t.coordinates}: ${place.name}` :
    `${t.approximate} · ${place.basis === "summary" ? t.summary : t.headline}: ${label(place)} (${t[place.type]})`;
  $("original").disabled = !overrides.has(report.url);
  $("lookup").value = $("editorError").textContent = "";
  $("choices").replaceChildren();
  $("editor").showModal();
}

function save(place) {
  if ($("editor").dataset.readonly) {
    $("editorError").textContent = `${t.edit}: ${t.unavailable}`;
    return;
  }
  const changes = new Map(overrides);
  if (place === undefined) changes.delete(editing.url);
  else changes.set(editing.url, place);
  try {
    localStorage.setItem(storageKey, JSON.stringify([...changes]));
  } catch (error) {
    console.error(error);
    $("editorError").textContent = `${t.error}: ${error.name}`;
    return;
  }
  overrides = changes;
  $("editor").close();
  clearFilters();
  const current = placeOf(editing);
  if (current) choose([{ place: current }]);
  else { kind = "unplaced"; render(); }
}

$("lookup").oninput = async () => {
  const version = ++searchVersion;
  const q = $("lookup").value.trim();
  $("choices").replaceChildren();
  $("editorError").textContent = "";
  if (!q) return;
  if (/^[+-]?\d+(\.\d+)?\s*,\s*[+-]?\d+(\.\d+)?$/.test(q)) {
    const [lat, lon] = q.split(",").map(Number);
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      $("editorError").textContent = `${t.invalid} (±90, ±180)`;
    } else {
      $("choices").append(action(`${t.locate}: ${lat}, ${lon}`, () => save({ lat, lon, name: `${lat}, ${lon}`, type: "coordinates" })));
    }
    return;
  }
  try {
    const res = await fetch(`/api/places?lang=${language}&q=${encodeURIComponent(q)}`);
    if (!res.ok) throw new Error(`${t.error} (${res.status})`);
    const options = await res.json();
    if (version !== searchVersion) return;
    for (const place of options) $("choices").append(action(`${label(place)} · ${t[place.type]}`, () => save(place)));
    if (!options.length) $("choices").textContent = `${t.locations}: ${t.unavailable}`;
  } catch (error) {
    if (version === searchVersion) $("editorError").textContent = error.message;
  }
};

function updateStatus() {
  const pending = data.status.filter(s => s.pending).length;
  const failed = data.status.filter(s => s.error).length;
  const loaded = data.status.filter(s => s.count && !s.error).length;
  if (sources.size) {
    $("edition").textContent = data.publicEdition ? t.publicEdition : t.personal;
    $("sourceNote").hidden = $("googleCredit").hidden = data.publicEdition;
  }
  $("siteCount").textContent = count(sources.size);
  $("health").textContent = `${metric(t.sources, loaded)}/${count(sources.size)}${failed ? ` · ${metric(t.error, failed)}` : ""}`;
  $("signal").className = data.running ? "checking" : loaded ? "ready" : "";
  const stamp = new Date(Math.max(...data.status.map(s => s.checked))).toLocaleTimeString(language, {
    hour: "2-digit", minute: "2-digit", timeZone: "UTC"
  });
  $("update").textContent = data.running ? `${t.checking} · ${count(sources.size - pending)}/${count(sources.size)}` :
    loaded ? `${metric(t.sources, loaded)} · ${t.checked} ${stamp} UTC` : `${t.sources}: ${t.unavailable}`;
}

async function sync() {
  let delay = 1500;
  try {
    const response = await fetch("/api/news");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const next = await response.json();
    if (!sources.size) {
      for (const s of next.status) $("publisher").add(new Option(s.name, s.domain));
    }
    data = next;
    sources = new Map(data.status.map(s => [s.domain, s]));
    groups = new Map();
    for (const report of data.reports) {
      if (!groups.has(report.group)) groups.set(report.group, []);
      groups.get(report.group).push(report);
    }
    updateStatus();
    configureTranslation(data, translated);
    if (!data.running) delay = Math.max(1000, data.nextCheck - Date.now());
    if ($("problem").dataset.network) $("problem").hidden = true;
    render(false);
  } catch (error) {
    $("signal").className = "";
    $("update").textContent = `${t.sources}: ${t.unavailable}`;
    $("problem").dataset.network = "1";
    console.error(error);
    problem(`${t.error}: ${error.message}. ${t.retry}: ${count(30)} s.`);
    delay = 30000;
  }
  setTimeout(sync, delay);
}

for (const button of document.querySelectorAll("[data-view]")) button.onclick = () => changeView(button.dataset.view);
for (const button of document.querySelectorAll("[data-kind]")) {
  button.onclick = () => { kind = button.dataset.kind; selected.clear(); render(); };
}
$("clear").onclick = () => { clearFilters(); render(); };
$("selection").onclick = $("resetMap").onclick = () => { selected.clear(); atlas.reset(); render(); };
$("more").onclick = () => { limit += 30; showArticles(limit - 30); };
$("health").onclick = event => { event.preventDefault(); changeView("sources"); window.scrollTo(0, 0); };
$("closeEditor").onclick = () => $("editor").close();
$("removePlace").onclick = () => save(null);
$("original").onclick = () => save(undefined);
$("editor").onclose = () => {
  searchVersion++;
  $("reportTitle").replaceChildren();
};
$("searchBox").oninput = $("publisher").onchange = $("period").onchange = () => {
  selected.clear();
  if (view === "map") atlas.reset();
  render();
};
document.addEventListener("keydown", event => {
  if (event.key === "/" && !$("editor").open && document.activeElement !== $("searchBox")) {
    event.preventDefault();
    $("searchBox").focus();
  }
});
setViewText();
$("update").textContent = `${t.checking}…`;
configureTranslation(data, translated);
sync();
setInterval(() => {
  for (const time of document.querySelectorAll("time[datetime]")) time.textContent = age(Date.parse(time.dateTime));
}, 60000);
