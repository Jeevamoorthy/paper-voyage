"""
Converts & decimates downloaded Poly Haven 1k .gltf models into game-ready .glb
files in public/assets/models/polyhaven/.

Run:
  "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --python tools/convert_polyhaven.py
"""
import os
import bpy

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
RAW_DIR = os.path.join(ROOT, "assets_raw", "polyhaven")
OUT_DIR = os.path.join(ROOT, "public", "assets", "models", "polyhaven")
os.makedirs(OUT_DIR, exist_ok=True)

MAX_FACES = 4500

for asset_id in sorted(os.listdir(RAW_DIR)):
    gltf_path = os.path.join(RAW_DIR, asset_id, f"{asset_id}_1k.gltf")
    out_glb = os.path.join(OUT_DIR, f"{asset_id}.glb")
    if not os.path.isfile(gltf_path):
        continue
    if os.path.isfile(out_glb):
        print(f"[skip] {asset_id}.glb")
        continue

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=gltf_path)

    for obj in bpy.context.scene.objects:
        if obj.type != "MESH":
            continue
        for p in obj.data.polygons:
            p.use_smooth = True
        faces = len(obj.data.polygons)
        if faces > MAX_FACES:
            ratio = MAX_FACES / float(faces)
            mod = obj.modifiers.new("Decimate", "DECIMATE")
            mod.ratio = max(0.03, ratio)
            bpy.context.view_layer.objects.active = obj
            bpy.ops.object.modifier_apply(modifier=mod.name)

    bpy.ops.export_scene.gltf(
        filepath=out_glb,
        export_format="GLB",
        export_apply=True,
        export_yup=True,
        export_materials="EXPORT",
    )
    print(f"[done] {asset_id}.glb")
