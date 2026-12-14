import { catalogs } from "./catalog.js";

export let language;
export let t;
let numbers, dates, relative, regions, hours, days;
const supplemental = new Map();

export function selectLanguage(code) {
  if (!catalogs.has(code)) throw new RangeError(`Unsupported language: ${code}`);
  language = code;
  t = catalogs.get(code);
  numbers = new Intl.NumberFormat(code);
  dates = new Intl.DateTimeFormat(code, { dateStyle: supplemental.has(code) ? "short" : "medium" });
  relative = new Intl.RelativeTimeFormat(code, { numeric: "auto", style: "short" });
  regions = new Intl.DisplayNames(code, { type: "region" });
  const unit = name => new Intl.NumberFormat(code, { style: "unit", unit: name, unitDisplay: "long" });
  hours = unit("hour");
  days = unit("day");
}

selectLanguage("en");

export const rtl = code => ["ar", "fa", "he", "ur"].includes(code);
export const count = n => numbers.format(n);
export const duration = h => supplemental.get(language)?.periods[h] ?? (h >= 168 ? days.format(h / 24) : hours.format(h));
export const metric = (name, value) => `${name}: ${count(value)}`;

export function age(time) {
  if (!time) return t.undated;
  const minutes = Math.floor((Date.now() - time) / 60000);
  if (minutes < -5 || minutes >= 1440) return dates.format(time);
  const extra = supplemental.get(language);
  if (extra) return minutes < 60 ? extra.minutes[Math.max(0, minutes)] : extra.hours[Math.floor(minutes / 60)];
  if (minutes < 1) return relative.format(0, "second");
  return minutes < 60 ? relative.format(-minutes, "minute") : relative.format(-Math.floor(minutes / 60), "hour");
}

export function label(place) {
  if (!place.code || language === "en") return place.country ? `${place.name}, ${place.country}` : place.name;
  const region = supplemental.get(language)?.countries[place.code] ?? regions.of(place.code);
  return place.type === "country" ? region : `${place.name}, ${region}`;
}

export function localize() {
  const html = document.documentElement;
  html.lang = language;
  html.dir = rtl(language) ? "rtl" : "ltr";
  for (const node of document.querySelectorAll("[data-text]")) node.textContent = t[node.dataset.text];
  for (const node of document.querySelectorAll("[data-aria]")) node.setAttribute("aria-label", t[node.dataset.aria]);
  for (const option of document.querySelectorAll("#period option")) {
    option.textContent = Number(option.value) ? duration(Number(option.value)) : t.allDates;
  }
  const month = supplemental.has(language) ? "numeric" : "long";
  const benchmark = new Intl.DateTimeFormat(language, { month, year: "numeric" }).format(new Date(2026, 10, 1));
  document.querySelector("#sourceNote").textContent =
    `Associated Press · ${t.top} ${count(50)} (${benchmark}) + ${metric(t.international, 50)}`;
}

export async function setupLanguages(select, onChange) {
  const codes = [...catalogs.keys()];
  const supported = new Set(Intl.DisplayNames.supportedLocalesOf(codes));
  const missing = codes.filter(code => !supported.has(code));
  const results = await Promise.allSettled(missing.map(async code => {
    const response = await fetch(`/api/locale?lang=${code}`);
    if (!response.ok) throw new Error(`Locale ${code}: HTTP ${response.status}`);
    supplemental.set(code, await response.json());
  }));
  const choices = codes.map(code => {
    const name = supplemental.get(code)?.name ?? new Intl.DisplayNames(code, { type: "language" }).of(code);
    const option = new Option(name, code);
    option.lang = code;
    option.dir = rtl(code) ? "rtl" : "ltr";
    return option;
  });
  choices.sort((a, b) => a.text.localeCompare(b.text, "en"));
  select.append(...choices);
  let saved;
  try {
    saved = localStorage.getItem("newsfeed.locale");
  } catch (error) {
    console.warn("Cannot read language preference", error);
  }
  select.value = catalogs.has(saved) ? saved : "en";
  selectLanguage(select.value);
  localize();
  for (const [i, result] of results.entries()) {
    if (result.status === "rejected") {
      console.error(result.reason);
      document.querySelector("#localeError").append(`${t.language}: ${missing[i]} · ${t.unavailable} `);
    }
  }
  select.onchange = () => {
    selectLanguage(select.value);
    localize();
    onChange();
    try {
      localStorage.setItem("newsfeed.locale", language);
    } catch (error) {
      console.warn("Cannot save language preference", error);
      document.querySelector("#localeError").textContent = `${t.language}: ${t.error} (${error.name})`;
    }
  };
}
