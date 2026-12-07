"""
Renders studio preview PNGs of all wildlife .glb models using Blender 5.3 EEVEE
so the user can inspect every animal model visually.
"""
import math
import os
import bpy
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
WILD_DIR = os.path.join(ROOT, "public", "assets", "models", "wildlife")
OUT_DIR = r"C:\Users\jeeva\.gemini\antigravity\brain\f3654b39-07d9-4156-836e-fdd8536acdb7"
os.makedirs(OUT_DIR, exist_ok=True)


def render_model(name):
    glb_path = os.path.join(WILD_DIR, f"{name}.glb")
    out_png = os.path.join(OUT_DIR, f"preview_{name}.png")
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=glb_path)

    # Compute bounding box of all meshes
    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    min_v = Vector((1e9, 1e9, 1e9))
    max_v = Vector((-1e9, -1e9, -1e9))
    for m in meshes:
        for corner in m.bound_box:
            wc = m.matrix_world @ Vector(corner)
            min_v.x = min(min_v.x, wc.x); min_v.y = min(min_v.y, wc.y); min_v.z = min(min_v.z, wc.z)
            max_v.x = max(max_v.x, wc.x); max_v.y = max(max_v.y, wc.y); max_v.z = max(max_v.z, wc.z)
    center = (min_v + max_v) * 0.5
    size = (max_v - min_v).length

    # Studio floor
    bpy.ops.mesh.primitive_plane_add(size=size * 4, location=(center.x, center.y, min_v.z - 0.02))
    floor = bpy.context.active_object
    fmat = bpy.data.materials.new("StudioFloor")
    fmat.use_nodes = True
    fmat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.14, 0.16, 0.19, 1)
    fmat.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.85
    floor.data.materials.append(fmat)

    # Studio 3-point lighting
    world = bpy.data.worlds.new("World")
    bpy.context.scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.16, 0.20, 0.25, 1)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.2

    for lname, energy, loc in [
        ("Key", 1200, (center.x + size * 1.4, center.y - size * 1.5, center.z + size * 1.4)),
        ("Fill", 450, (center.x - size * 1.6, center.y - size * 1.0, center.z + size * 0.8)),
        ("Rim", 800, (center.x, center.y + size * 1.8, center.z + size * 1.2)),
    ]:
        ldata = bpy.data.lights.new(lname, type="AREA")
        ldata.energy = energy
        ldata.size = size * 0.8
        lobj = bpy.data.objects.new(lname, ldata)
        lobj.location = loc
        direction = center - lobj.location
        lobj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        bpy.context.scene.collection.objects.link(lobj)

    # Camera 3/4 view
    cam_data = bpy.data.cameras.new("Cam")
    cam = bpy.data.objects.new("Cam", cam_data)
    bpy.context.scene.collection.objects.link(cam)
    cam.location = (center.x + size * 1.15, center.y - size * 1.25, center.z + size * 0.55)
    cam.rotation_euler = (center - cam.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam

    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items.keys() else "BLENDER_EEVEE"
    scene.render.resolution_x = 640
    scene.render.resolution_y = 480
    scene.render.filepath = out_png
    bpy.ops.render.render(write_still=True)
    print(f"[preview] Rendered {out_png}")


if __name__ == "__main__":
    for n in ("stag", "eagle", "dolphin", "whale"):
        render_model(n)
