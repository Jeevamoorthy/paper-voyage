// Curates the Quaternius CC0 packs into public/assets/models.
// - copies selected .gltf/.bin
// - strips normal / ORM / roughness maps (base colour only, stylized look)
// - copies only referenced textures, flattened next to the gltf files
// Run: node tools/prepare-assets.mjs
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const srcRoot = path.resolve(root, '..', 'pv-assets-src');
const outRoot = path.resolve(root, 'public', 'assets', 'models');

const NATURE = [
  'Pine_1', 'Pine_4',
  'CommonTree_1', 'CommonTree_3', 'CommonTree_5',
  'TwistedTree_1', 'DeadTree_1',
  'Bush_Common', 'Bush_Common_Flowers',
  'Fern_1', 'Plant_1_Big',
  'Rock_Medium_1', 'Rock_Medium_3',
  'Mushroom_Common', 'Flower_3_Group',
  'Grass_Common_Tall',
];

const VILLAGE = [
  'Wall_Plaster_Straight', 'Wall_Plaster_WoodGrid',
  'Wall_Plaster_Door_Flat', 'Wall_Plaster_Window_Wide_Flat',
  'Wall_Plaster_Window_Wide_Flat2', 'Wall_UnevenBrick_Straight',
  'Corner_Exterior_Wood', 'Floor_Brick',
  'Roof_RoundTiles_4x6', 'Roof_RoundTiles_6x8',
  'Prop_Chimney', 'Prop_Chimney2',
  'Prop_Wagon', 'Prop_Crate', 'Prop_Support',
  'Prop_WoodenFence_Single', 'Prop_WoodenFence_Extension1', 'Prop_WoodenFence_Extension2',
  'Prop_Vine1', 'Prop_Vine2',
  'Stairs_Exterior_Straight', 'WindowShutters_Wide_Flat_Open',
];

// some packs reference a file name that differs from the shipped file
const ALIAS = {
  'T_VineLeaf_png.png': 'T_VineLeaf.png',
};

function prepare(name, srcDir, texDir, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const gltfPath = path.join(srcDir, name + '.gltf');
  const raw = JSON.parse(fs.readFileSync(gltfPath, 'utf8'));

  const usedImages = new Set();
  for (const mat of raw.materials || []) {
    delete mat.normalTexture;
    delete mat.occlusionTexture;
    delete mat.emissiveTexture;
    if (mat.pbrMetallicRoughness) {
      delete mat.pbrMetallicRoughness.metallicRoughnessTexture;
      mat.pbrMetallicRoughness.metallicFactor = 0;
      mat.pbrMetallicRoughness.roughnessFactor = 0.9;
    }
    const bt = mat.pbrMetallicRoughness?.baseColorTexture;
    if (bt) {
      const tex = raw.textures?.[bt.index];
      const img = tex && raw.images?.[tex.source];
      if (img?.uri) usedImages.add(img.uri);
    }
  }

  fs.writeFileSync(path.join(outDir, name + '.gltf'), JSON.stringify(raw));

  // .bin buffers
  for (const b of raw.buffers || []) {
    if (!b.uri || b.uri.startsWith('data:')) continue;
    fs.copyFileSync(path.join(srcDir, b.uri), path.join(outDir, b.uri));
  }

  // textures
  for (const uri of usedImages) {
    const file = ALIAS[uri] || uri;
    const src = path.join(texDir, file);
    if (!fs.existsSync(src)) {
      console.warn(`missing texture ${file} for ${name}`);
      continue;
    }
    fs.copyFileSync(src, path.join(outDir, uri));
  }
  return usedImages.size;
}

for (const [name, dir] of [
  ['nature', path.join(srcRoot, 'nature', 'glTF')],
]) {
  const tex = path.join(srcRoot, 'nature', 'Textures');
  const out = path.join(outRoot, name);
  let n = 0;
  for (const m of NATURE) n += prepare(m, dir, tex, out);
  console.log(`nature: ${NATURE.length} models, ${n} texture refs`);
}

{
  const base = path.join(srcRoot, 'medieval', 'Medieval Village MegaKit[Standard]');
  const out = path.join(outRoot, 'village');
  let n = 0;
  for (const m of VILLAGE) n += prepare(m, path.join(base, 'glTF'), path.join(base, 'Textures'), out);
  console.log(`village: ${VILLAGE.length} models, ${n} texture refs`);
}
