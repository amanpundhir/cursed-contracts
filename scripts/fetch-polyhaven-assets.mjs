// Downloads the CC0 Poly Haven assets Fine Print Manor uses, once, into
// public/ so the game never loads anything from another origin at runtime.
//
//   node scripts/fetch-polyhaven-assets.mjs          # fetch what is missing
//   node scripts/fetch-polyhaven-assets.mjs --force  # fetch everything again
//
// For each id it reads the file manifest from https://api.polyhaven.com/files/<id>:
// - Textures: the 1K Diffuse, nor_gl and Rough .jpg go to public/textures/<id>/.
// - Models: <id>_1k.gltf and every file in gltf["1k"].gltf.include go to
//   public/models/<id>/, keeping their relative paths (textures/…, *.bin).
// Every file is checked against the manifest's MD5 and size. A file that is
// already on disk with the right MD5 is skipped.
//
// Licence: every Poly Haven asset is CC0 1.0 (https://polyhaven.com/license).
// ASSETS-LICENSES.md lists each id with its https://polyhaven.com/a/<id> page.
// No dependencies: Node 18+ (global fetch) and node:crypto.

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const TEXTURE_IDS = [
  "old_wood_floor",
  "dark_wooden_planks",
  "decrepit_wallpaper",
  "dirty_carpet",
  "damaged_plaster",
  "old_stone_wall",
  "dark_brick_wall",
];

export const MODEL_IDS = [
  "vintage_flashlight",
  "large_castle_door",
  "industrial_wall_sconce",
  "vintage_grandfather_clock_01",
  "gothic_statue",
  "dining_table",
  "ArmChair_01",
  "lantern_chandelier_01",
  "wooden_candlestick",
  "brass_goblets",
  "Barrel_01",
  "caged_hanging_light",
  "fancy_picture_frame_01",
  "wooden_bookshelf_worn",
  "book_encyclopedia_set_01",
  "GothicBed_01",
  "alarm_clock_01",
  "ClassicNightstand_01",
];

/** The texture maps to keep, as named in the Poly Haven manifest. */
const TEXTURE_MAPS = ["Diffuse", "nor_gl", "Rough"];
const RESOLUTION = "1k";
const API = "https://api.polyhaven.com/files/";
const HEADERS = { "User-Agent": "cursed-contracts-asset-fetch (github.com, CC0 asset mirror)" };

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC = join(ROOT, "public");
const force = process.argv.includes("--force");

function md5(buffer) {
  return createHash("md5").update(buffer).digest("hex");
}

/** Refuses any manifest path that would leave the asset folder. */
function safeJoin(folder, relative) {
  const target = normalize(join(folder, relative));
  if (!target.startsWith(folder + sep)) throw new Error(`unsafe path in manifest: ${relative}`);
  return target;
}

async function onDiskMatches(path, expectedMd5) {
  try {
    return md5(await readFile(path)) === expectedMd5;
  } catch {
    return false;
  }
}

async function download(entry, path) {
  if (!force && (await onDiskMatches(path, entry.md5))) return "kept";
  const res = await fetch(entry.url, { headers: HEADERS });
  if (!res.ok) throw new Error(`${entry.url}: HTTP ${res.status}`);
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length !== entry.size) throw new Error(`${entry.url}: size ${buffer.length}, expected ${entry.size}`);
  if (md5(buffer) !== entry.md5) throw new Error(`${entry.url}: MD5 mismatch`);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, buffer);
  return "fetched";
}

async function manifest(id) {
  const res = await fetch(API + encodeURIComponent(id), { headers: HEADERS });
  if (!res.ok) throw new Error(`${API}${id}: HTTP ${res.status}`);
  return res.json();
}

async function fetchTexture(id) {
  const files = await manifest(id);
  const folder = join(PUBLIC, "textures", id);
  const results = [];
  for (const map of TEXTURE_MAPS) {
    const entry = files[map]?.[RESOLUTION]?.jpg;
    if (!entry) throw new Error(`${id}: no ${RESOLUTION} ${map} jpg`);
    const name = decodeURIComponent(new URL(entry.url).pathname.split("/").pop());
    results.push([name, await download(entry, safeJoin(folder, name))]);
  }
  return results;
}

async function fetchModel(id) {
  const files = await manifest(id);
  const gltf = files.gltf?.[RESOLUTION]?.gltf;
  if (!gltf) throw new Error(`${id}: no ${RESOLUTION} glTF`);
  const folder = join(PUBLIC, "models", id);
  const results = [[`${id}_${RESOLUTION}.gltf`, await download(gltf, safeJoin(folder, `${id}_${RESOLUTION}.gltf`))]];
  for (const [relative, entry] of Object.entries(gltf.include ?? {})) {
    results.push([relative, await download(entry, safeJoin(folder, relative))]);
  }
  return results;
}

async function main() {
  let fetched = 0;
  let kept = 0;
  for (const [kind, ids, run] of [
    ["texture", TEXTURE_IDS, fetchTexture],
    ["model", MODEL_IDS, fetchModel],
  ]) {
    for (const id of ids) {
      const results = await run(id);
      for (const [, state] of results) {
        if (state === "fetched") fetched++;
        else kept++;
      }
      console.log(`${kind.padEnd(7)} ${id.padEnd(30)} ${results.map(([n, s]) => `${n} (${s})`).join(", ")}`);
    }
  }
  console.log(`done: ${fetched} fetched, ${kept} already up to date`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
