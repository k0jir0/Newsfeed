import cities from "all-the-cities";
import countries from "world-countries";

const names = new Map();
const byCode = new Map();
const fold = text => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
  .replace(/[.']/g, "").replace(/[^\p{L}\d]+/gu, " ").trim();

function add(place, ...aliases) {
  for (const label of [place.name, ...aliases]) {
    const key = fold(label);
    if (!names.has(key)) names.set(key, []);
    if (!names.get(key).includes(place)) names.get(key).push(place);
  }
}

const aliases = {
  US: ["US", "USA", "United States of America"], GB: ["UK", "Britain", "Great Britain"],
  AE: ["UAE"], TR: ["Turkey"], CD: ["DRC", "Democratic Republic of the Congo"],
  CZ: ["Czech Republic"], CI: ["Cote d'Ivoire"], MM: ["Burma"], NZ: ["NZ"],
  KR: ["Republic of Korea"], KP: ["DPRK"], RU: ["Russian Federation"]
};
for (const { name, cca2, latlng } of countries) {
  const [lat, lon] = latlng;
  const place = { name: name.common, code: cca2, lat, lon, type: "country" };
  byCode.set(cca2, place);
  add(place, ...(aliases[cca2] ?? []));
}

const variants = {
  "New York City": ["NYC"], "Washington, D.C.": ["Washington DC"], Kyiv: ["Kiev"],
  "Genève": ["Geneva"], "München": ["Munich"], "Köln": ["Cologne"], "Kraków": ["Cracow"],
  "Zürich": ["Zurich"], "Bruxelles": ["Brussels"], "Firenze": ["Florence"]
};
for (const { country, name, population, featureCode, loc } of cities) {
  if (population < 100000 && featureCode !== "PPLC") continue;
  const nation = byCode.get(country);
  if (!nation || fold(name) === fold(nation.name)) continue;
  const [lon, lat] = loc.coordinates;
  const place = { name, code: country, country: nation.name, lat, lon, type: "city" };
  add(place, ...(variants[name] ?? []));
}

for (const [name, lat, lon, code] of [
  ["Gaza Strip", 31.42, 34.36], ["West Bank", 31.95, 35.25], ["Crimea", 45.3, 34],
  ["Strait of Hormuz", 26.55, 56.25], ["Red Sea", 20, 38], ["South China Sea", 13, 114],
  ["Scotland", 56.8, -4.2, "GB"], ["England", 52.6, -1.6, "GB"], ["Wales", 52.3, -3.7, "GB"],
  ["Northern Ireland", 54.6, -6.7, "GB"], ["California", 37.2, -119.7, "US"], ["Texas", 31, -99, "US"],
  ["Florida", 28.6, -81.7, "US"], ["New York", 43, -75.5, "US"], ["Alaska", 64, -152, "US"],
  ["Hawaii", 20.8, -156.4, "US"], ["Quebec", 52, -71.8, "CA"], ["Ontario", 50.5, -85.5, "CA"],
  ["British Columbia", 54, -125, "CA"], ["New South Wales", -32, 147], ["Queensland", -22, 144]
]) add({ name, lat, lon, code, type: "region" });

// Unqualified place names that also commonly denote people, teams or ordinary words.
const ambiguous = new Set("georgia jordan chad nice reading mobile orange manchester portland victoria warren sterling richmond jackson washington springfield columbia independence phoenix vladimir brits tyre".split(" "));
const acronyms = new Set(["us", "usa", "uk", "uae", "drc", "nz", "nyc", "dprk"]);
const locative = /\b(?:in|near|at|outside|across|off|around|hits?|strikes?|rocks?|floods?|shakes?) (?:the )?(?:(?:north|south|east|west)(?:ern)? |central |coastal )?$/i;

export function locate(title, summary = "", requireCue = false) {
  const words = [...title.matchAll(/[\p{L}\d.]+(?:['-][\p{L}\d.]+)*/gu)];
  const hits = [];
  for (let i = 0; i < words.length; i++) {
    const start = words[i].index;
    if (!/^\p{Lu}/u.test(words[i][0])) continue;
    const prefix = title.slice(0, start);
    const nearby = locative.test(prefix) || (hits.at(-1)?.nearby && /(?:\band\b|&) $/i.test(prefix));
    for (let n = Math.min(words.length - i, 5); n; n--) {
      const last = words[i + n - 1];
      const phrase = title.slice(start, last.index + last[0].length).replace(/'s$/, "");
      const name = fold(phrase);
      const options = names.get(name);
      if (!options || (acronyms.has(name) && phrase !== phrase.toUpperCase())) continue;
      if (name === "georgia" || (!nearby && ambiguous.has(name))) break;
      if (name === "gaza" && !title.includes("Gaza City")) {
        hits.push({ options: names.get("gaza strip"), nearby });
        break;
      }
      hits.push({ options, nearby });
      i += n - 1;
      break;
    }
  }
  if (!hits.length && summary) {
    const match = locate(summary, "", true);
    return match ? { ...match, basis: "summary" } : null;
  }
  const countriesMentioned = hits.flatMap(h => h.options.filter(p => p.type === "country"));
  const candidates = [];
  for (const { options, nearby } of hits) {
    if (requireCue && !nearby) continue;
    const matching = options.filter(p => countriesMentioned.some(c => c.code === p.code));
    let pool = matching.length ? matching : options;
    if (pool.length > 1 && pool.some(p => p.type !== "city")) pool = pool.filter(p => p.type !== "city");
    if (pool.length !== 1) {
      if (nearby) return null;
      continue;
    }
    const place = pool[0];
    if (!nearby && place.type === "city" && !matching.length) continue;
    candidates.push({ place, score: (nearby ? 4 : 0) + (place.type === "city" ? 2 : 1) });
  }
  candidates.sort((a, b) => b.score - a.score);
  const first = candidates[0];
  if (!first || candidates.some(c => c.score === first.score && c.place !== first.place)) return null;
  return first.place;
}

export function findPlaces(query, language = "en") {
  const prefix = fold(query);
  if (!prefix) return [];
  const results = new Set(names.get(prefix));
  if (language !== "en") {
    const regions = new Intl.DisplayNames(language, { type: "region" });
    for (const place of byCode.values()) {
      if (fold(regions.of(place.code)).startsWith(prefix)) results.add(place);
    }
  }
  for (const [name, options] of names) {
    if (name.startsWith(prefix)) for (const place of options) results.add(place);
    if (results.size >= 25) break;
  }
  return [...results].slice(0, 25);
}
