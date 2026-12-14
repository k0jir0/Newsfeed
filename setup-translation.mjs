import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";

const revision = "16bc5ff0482f9f1c0d35bdef950721ce58640789";
const origin = `https://huggingface.co/mijuanlo/nllb-200-distilled-600M-ct2-int8/resolve/${revision}/`;
const files = {
  "config.json": "bf8ade7c3f1683e5f13001bab18b04a1ccd1a6801208efd227ed13b2ff6f15e7",
  "shared_vocabulary.json": "af53bfd0e6f726209e7325e45b87ab3b14e5856f7d42d7b9be91de3287c45267",
  "sentencepiece.bpe.model": "14bb8dfb35c0ffdea7bc01e56cea38b9e3d5efcdcb9c251d6b40538e1aab555a",
  "model.bin": "398726640cc2a02cc6a35277fa3cf2159ce8a1a66b48aa1b6c8837a47e3dd00c"
};

async function checksum(file) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

const windows = process.platform === "win32";
const python = join(".venv", windows ? "Scripts" : "bin", windows ? "python.exe" : "python");
if (!existsSync(python)) execFileSync(windows ? "python" : "python3", ["-m", "venv", ".venv"], { stdio: "inherit" });
execFileSync(python, ["-m", "pip", "install", "--only-binary=:all:", "-r", "requirements.txt"], { stdio: "inherit" });

console.log("NLLB-200 distilled 600M, Meta / mijuanlo INT8 conversion, CC BY-NC 4.0. Personal research only.");
const directory = join(".cache", "nllb");
await mkdir(directory, { recursive: true });
for (const [name, digest] of Object.entries(files)) {
  const file = join(directory, name);
  if (existsSync(file) && await checksum(file) === digest) continue;
  console.log(`Downloading ${name}`);
  const response = await fetch(origin + name, { signal: AbortSignal.timeout(15 * 60 * 1000) });
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
  const temporary = `${file}.${process.pid}.part`;
  try {
    await pipeline(response.body, createWriteStream(temporary));
    if (await checksum(temporary) !== digest) throw new Error(`${name}: checksum mismatch`);
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}
console.log("Verified all four translation files.");
