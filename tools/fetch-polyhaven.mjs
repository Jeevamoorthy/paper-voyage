import fs from 'node:fs';
import path from 'node:path';

const ASSETS = [
  'fern_02',
  'moss_01',
  'grass_medium_01',
  'grass_medium_02',
  'flower_gazania',
  'flower_ursinia',
  'dead_tree_trunk',
  'dead_tree_trunk_02',
  'crystalline_iceplant',
  'coast_rocks_01',
];

const OUT_RAW = path.resolve('assets_raw/polyhaven');
fs.mkdirSync(OUT_RAW, { recursive: true });

async function downloadFile(url, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (fs.existsSync(dest)) return;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dest, buf);
}

for (const id of ASSETS) {
  const dir = path.join(OUT_RAW, id);
  const gltfDest = path.join(dir, `${id}_1k.gltf`);
  if (fs.existsSync(gltfDest)) {
    console.log(`[skip] ${id}`);
    continue;
  }
  console.log(`[fetch] ${id}...`);
  const info = await (await fetch(`https://api.polyhaven.com/files/${id}`)).json();
  const entry = info?.gltf?.['1k']?.gltf;
  if (!entry) {
    console.warn(`No 1k glTF for ${id}`);
    continue;
  }
  await downloadFile(entry.url, gltfDest);
  for (const [rel, meta] of Object.entries(entry.include || {})) {
    await downloadFile(meta.url, path.join(dir, rel));
  }
  console.log(`[done] ${id}`);
}
console.log('Poly Haven raw fetch complete.');
