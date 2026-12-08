// Quaternius CC0 model loading (Stylized Nature + Medieval Village MegaKits).
// Models are normalized so the origin sits at the base, then merged per material
// so instancing / village assembly only costs a few draw calls.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';

const loader = new GLTFLoader();
const KEEP = new Set(['position', 'normal', 'uv']);

// Textures are decoded once per unique image URL and shared between materials.
const sharedTextures = new Map();
// Materials that share a name also share the same base-colour map, so reuse the
// already-decoded texture instead of uploading one copy per model.
const sharedMaps = new Map();

function dedupeTexture(tex) {
  if (!tex || !tex.image) return tex;
  const key = tex.image.src || tex.image.currentSrc;
  if (!key) return tex;
  if (!sharedTextures.has(key)) {
    sharedTextures.set(key, tex);
    return tex;
  }
  return sharedTextures.get(key);
}

function tidyGeometry(src, matrixWorld) {
  let geo = src.clone();
  if (matrixWorld) geo.applyMatrix4(matrixWorld);
  for (const key of Object.keys(geo.attributes)) {
    if (!KEEP.has(key)) geo.deleteAttribute(key);
  }
  if (!geo.attributes.normal) geo.computeVertexNormals();
  if (!geo.attributes.uv) {
    const n = geo.attributes.position.count;
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  }
  return geo;
}

function buildModel(scene, { normalize = true } = {}) {
  scene.updateMatrixWorld(true);
  const groups = new Map();
  const box = new THREE.Box3();
  const tmp = new THREE.Box3();

  scene.traverse((o) => {
    if (!o.isMesh) return;
    const geo = tidyGeometry(o.geometry, o.matrixWorld);
    const key = o.material.name || o.material.uuid;
    if (!groups.has(key)) groups.set(key, { material: o.material, geos: [] });
    groups.get(key).geos.push(geo);
    geo.computeBoundingBox();
    box.union(geo.boundingBox);
    tmp.copy(geo.boundingBox);
  });

  const center = box.getCenter(new THREE.Vector3());
  const height = Math.max(0.001, box.max.y - box.min.y);
  const radius = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) * 0.5;

  const parts = [];
  for (const { material, geos } of groups.values()) {
    const mixed = geos.some((g) => !g.index) && geos.some((g) => g.index);
    const list = mixed ? geos.map((g) => (g.index ? g.toNonIndexed() : g)) : geos;
    let geo = list.length > 1 ? mergeGeometries(list, false) : list[0];
    if (!geo) {
      geo = list[0];
    }
    if (normalize) geo.translate(-center.x, -box.min.y, -center.z);
    geo.computeBoundingSphere();

    const mat = material.clone();
    // GLTFLoader enables vertexColors when the mesh has COLOR_0, but we strip
    // every attribute except position/normal/uv, which would render black.
    mat.vertexColors = false;
    if (mat.map) {
      mat.map = dedupeTexture(mat.map);
      mat.map.colorSpace = THREE.SRGBColorSpace;
      const mkey = mat.name || 'default';
      if (sharedMaps.has(mkey)) {
        mat.map = sharedMaps.get(mkey);
      } else {
        sharedMaps.set(mkey, mat.map);
      }
    }
    // Preserve emissive glow for bioluminescent & crystal assets
    if (mat.emissiveIntensity > 0 || /bio|crystal|coral|glow/i.test(mat.name || '')) {
      mat.userData.isBioluminescent = true;
      mat.userData.baseEmissiveIntensity = mat.emissiveIntensity || 1.2;
    } else {
      mat.metalness = 0;
      mat.roughness = 0.9;
    }
    // leaf cards need alpha cut-out
    if (mat.alphaTest > 0 || /leaf|leaves|grass|flower|fern|vine|plant/i.test(mat.name || '')) {
      mat.alphaTest = Math.max(mat.alphaTest, 0.45);
      mat.transparent = false;
      mat.side = THREE.DoubleSide;
    }
    parts.push({ geo, mat, name: mat.name || key });
  }

  return { parts, height, radius, box };
}

async function loadOne(base, name, opts, ext = 'gltf') {
  const gltf = await loader.loadAsync(`${base}/${name}.${ext}`);
  return buildModel(gltf.scene, opts);
}

export async function loadNatureModels() {
  const names = [
    'Pine_1', 'Pine_4',
    'CommonTree_1', 'CommonTree_3', 'CommonTree_5',
    'TwistedTree_1', 'DeadTree_1',
    'Bush_Common', 'Bush_Common_Flowers',
    'Fern_1', 'Plant_1_Big',
    'Rock_Medium_1', 'Rock_Medium_3',
    'Mushroom_Common', 'Flower_3_Group',
    'Grass_Common_Tall',
  ];
  const extraNames = [
    'BioMushroom_Cluster', 'BioFern_Glow',
    'Bamboo_Cluster', 'Baobab_Tree',
    'Crystal_Cluster', 'Coral_Cluster',
    'Ice_Berg', 'SeaStack_Arch',
  ];
  const polyhavenNames = [
    'fern_02', 'moss_01',
    'grass_medium_01', 'grass_medium_02',
    'flower_gazania', 'flower_ursinia',
    'dead_tree_trunk', 'dead_tree_trunk_02',
    'crystalline_iceplant', 'coast_rocks_01',
  ];
  const out = {};
  await Promise.all([
    ...names.map(async (n) => {
      try { out[n] = await loadOne('/assets/models/nature', n, {}, 'gltf'); } catch { /* fallback */ }
    }),
    ...extraNames.map(async (n) => {
      try { out[n] = await loadOne('/assets/models/nature_extra', n, {}, 'glb'); } catch { /* fallback */ }
    }),
    ...polyhavenNames.map(async (n) => {
      try { out[n] = await loadOne('/assets/models/polyhaven', n, {}, 'glb'); } catch { /* fallback */ }
    }),
  ]);
  return out;
}

export async function loadVehicleModels() {
  const names = ['paper_plane', 'paper_boat', 'rally_car'];
  const out = {};
  await Promise.all(names.map(async (n) => {
    try {
      const gltf = await loader.loadAsync(`/assets/models/vehicles/${n}.glb`);
      gltf.scene.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });
      out[n] = gltf.scene;
    } catch { /* fallback to procedural */ }
  }));
  return out;
}

export async function loadWildlifeModels({ lite = false } = {}) {
  const names = lite
    ? ['stag', 'eagle', 'dolphin']
    : ['stag', 'deer', 'wolf', 'fox', 'horse', 'eagle', 'dolphin', 'whale', 'fish_tang', 'fish_clown'];
  const out = {};
  await Promise.all(names.map(async (n) => {
    try {
      const gltf = await loader.loadAsync(`/assets/models/wildlife/${n}.glb`);
      gltf.scene.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });
      out[n] = { scene: gltf.scene, animations: gltf.animations || [] };
    } catch { /* fallback */ }
  }));
  return out;
}

export function cloneRiggedModel(entry) {
  if (!entry || !entry.scene) return null;
  return cloneSkeleton(entry.scene);
}

export async function loadVillageKit() {
  const names = [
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
  const out = {};
  await Promise.all(names.map(async (n) => {
    out[n] = await loadOne('/assets/models/village', n, { normalize: false });
  }));
  return out;
}

const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _mat = new THREE.Matrix4();
const _yAxis = new THREE.Vector3(0, 1, 0);

// Merges kit pieces placed in local space into one geometry per material.
export function buildKit(kit, placements) {
  const groups = new Map();
  for (const pl of placements) {
    const model = kit[pl.name];
    if (!model) continue;
    _pos.set(pl.x || 0, pl.y || 0, pl.z || 0);
    _quat.setFromAxisAngle(_yAxis, pl.ry || 0);
    _scale.setScalar(pl.s || 1);
    _mat.compose(_pos, _quat, _scale);
    for (const part of model.parts) {
      const key = part.name;
      if (!groups.has(key)) groups.set(key, { mat: part.mat, geos: [] });
      groups.get(key).geos.push(part.geo.clone().applyMatrix4(_mat));
    }
  }
  const out = [];
  for (const { mat, geos } of groups.values()) {
    const merged = geos.length > 1 ? mergeGeometries(geos, false) : geos[0];
    if (!merged) continue;
    merged.computeBoundingSphere();
    out.push({ geo: merged, mat });
  }
  return out;
}
