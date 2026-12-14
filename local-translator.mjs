import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { catalogs } from "./catalog.js";

export const targets = new Map(Object.entries({
  am: "amh_Ethi", ar: "arb_Arab", bg: "bul_Cyrl", bn: "ben_Beng", cs: "ces_Latn",
  da: "dan_Latn", de: "deu_Latn", el: "ell_Grek", es: "spa_Latn", fa: "pes_Arab",
  fi: "fin_Latn", fil: "tgl_Latn", fr: "fra_Latn", gu: "guj_Gujr", ha: "hau_Latn",
  he: "heb_Hebr", hi: "hin_Deva", hr: "hrv_Latn", hu: "hun_Latn", id: "ind_Latn",
  it: "ita_Latn", ja: "jpn_Jpan", kn: "kan_Knda", ko: "kor_Hang", lt: "lit_Latn",
  mr: "mar_Deva", ms: "zsm_Latn", nb: "nob_Latn", ne: "npi_Deva", nl: "nld_Latn",
  pa: "pan_Guru", pl: "pol_Latn", pt: "por_Latn", ro: "ron_Latn", ru: "rus_Cyrl",
  sk: "slk_Latn", sl: "slv_Latn", sv: "swe_Latn", sw: "swh_Latn", ta: "tam_Taml",
  te: "tel_Telu", th: "tha_Thai", tr: "tur_Latn", uk: "ukr_Cyrl", ur: "urd_Arab",
  vi: "vie_Latn", yo: "yor_Latn", "zh-Hans": "zho_Hans", "zh-Hant": "zho_Hant"
}).filter(([code]) => catalogs.has(code)));

const windows = process.platform === "win32";
const python = join(import.meta.dirname, ".venv", windows ? "Scripts" : "bin", windows ? "python.exe" : "python");
export const installed = existsSync(python) && existsSync(join(import.meta.dirname, ".cache", "nllb", "model.bin"));
const cache = new Map();
let worker;
let idle;
let tail = Promise.resolve();

function start() {
  const child = spawn(python, ["-I", "translate.py"], {
    cwd: import.meta.dirname, windowsHide: true, stdio: ["pipe", "pipe", "inherit"],
    env: { ...process.env, CT2_PACKED_GEMM: "0" }
  });
  child.on("error", error => console.error("Translator process", error));
  child.stdin.on("error", error => console.error("Translator input", error));
  child.on("close", () => {
    if (worker?.child === child) worker = undefined;
  });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  return { child, lines };
}

async function infer(target, titles) {
  clearTimeout(idle);
  worker ??= start();
  const { child, lines } = worker;
  const timeout = setTimeout(() => child.kill(), 90000);
  try {
    await new Promise((resolve, reject) => {
      child.stdin.write(JSON.stringify({ target, titles }) + "\n", error => error ? reject(error) : resolve());
    });
    const line = await lines.next();
    if (line.done) throw new Error("Translation worker closed without a result");
    const results = JSON.parse(line.value);
    if (!Array.isArray(results) || results.length !== titles.length ||
        results.some(value => value !== null && typeof value !== "string")) {
      throw new Error("Invalid translation batch");
    }
    return results;
  } finally {
    clearTimeout(timeout);
    idle = setTimeout(() => {
      if (worker?.child === child) {
        worker = undefined;
        child.stdin.end();
      }
    }, 60000);
  }
}

// One model for all tabs. Check the cache after earlier batches finish.
export function translateTitles(language, titles, cancelled) {
  const target = targets.get(language);
  if (!target) throw new RangeError("Unsupported translation language");
  const task = tail.then(async () => {
    if (cancelled()) return;
    const key = title => `${language}\n${title}`;
    const missing = [...new Set(titles)].filter(title => !cache.has(key(title)));
    if (missing.length) {
      const results = await infer(target, missing);
      missing.forEach((title, index) => {
        const result = results[index];
        if (result && result !== title) cache.set(key(title), result);
      });
      while (cache.size > 30000) cache.delete(cache.keys().next().value);
    }
    return titles.map(title => cache.get(key(title)) ?? null);
  });
  tail = task.catch(error => console.error("Local translation failed", error));
  return task;
}
