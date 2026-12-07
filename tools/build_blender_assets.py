"""
Blender 5.3 procedural & batch-conversion asset pipeline for Paper Voyage.
Generates stylized origami vehicles, diverse biome flora/geology, and
articulated wildlife .glb files into public/assets/models/.

Run:
  "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background --python tools/build_blender_assets.py
"""
import math
import os
import sys
import bpy
import bmesh
from mathutils import Vector, Euler

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT_VEHICLES = os.path.join(ROOT, "public", "assets", "models", "vehicles")
OUT_NATURE = os.path.join(ROOT, "public", "assets", "models", "nature_extra")
OUT_WILDLIFE = os.path.join(ROOT, "public", "assets", "models", "wildlife")
FAB_RAW = os.path.join(ROOT, "assets_raw", "fab")
OUT_FAB = os.path.join(ROOT, "public", "assets", "models", "fab")

for d in (OUT_VEHICLES, OUT_NATURE, OUT_WILDLIFE):
    os.makedirs(d, exist_ok=True)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, color, roughness=0.75, metallic=0.0, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color[:3], 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission is not None and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (*emission[:3], 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def export_glb(filepath, selected_only=False):
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format="GLB",
        use_selection=selected_only,
        export_apply=True,
        export_yup=True,
        export_materials="EXPORT",
    )
    print(f"[blender-pipeline] Exported {os.path.relpath(filepath, ROOT)}")


def new_mesh_obj(name, verts, faces, mat=None, parent=None, double_sided=False):
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm = bmesh.new()
    bm_verts = [bm.verts.new(v) for v in verts]
    for f in faces:
        try:
            bm.faces.new([bm_verts[i] for i in f])
        except ValueError:
            pass
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    if mat:
        obj.data.materials.append(mat)
    if parent:
        obj.parent = parent
    return obj


# ---------------------------------------------------------------------------
# 1. VEHICLES
# ---------------------------------------------------------------------------

def build_paper_plane():
    reset_scene()
    root = bpy.data.objects.new("PaperPlane", None)
    bpy.context.scene.collection.objects.link(root)

    paper_top = make_mat("PaperCream", (0.97, 0.95, 0.89), roughness=0.58)
    paper_fold = make_mat("PaperWarm", (0.90, 0.86, 0.77), roughness=0.65)
    trim_glow = make_mat("PaperTrimGlow", (1.0, 0.72, 0.28), roughness=0.3,
                         emission=(1.0, 0.68, 0.24), emission_strength=2.2)

    # Forward is +Z in Three.js (Y-up export). In Blender Z-up, +Y maps to -Z or +Z depending on export_yup;
    # we orient nose along +Y in Blender and verify/rotate so +Z is forward in Three.js.
    # Actually with export_yup=True: Blender (X, Y, Z) -> glTF (X, Z, -Y).
    # So Blender -Y -> glTF +Z (forward)! Let's point the nose toward -Y in Blender.
    nose = (0.0, -2.1, 0.05)
    tail_top = (0.0, 1.45, 0.16)
    keel_f = (0.0, -0.95, -0.34)
    keel_b = (0.0, 1.35, -0.26)
    fold_in_l = (-0.20, 1.40, 0.08)
    fold_in_r = (0.20, 1.40, 0.08)
    wing_l = (-1.65, 1.25, 0.24)
    wing_r = (1.65, 1.25, 0.24)
    winglet_l = (-1.82, 1.32, 0.52)
    winglet_r = (1.82, 1.32, 0.52)
    nose_l = (-0.12, -1.65, 0.03)
    nose_r = (0.12, -1.65, 0.03)

    verts = [
        nose, tail_top, keel_f, keel_b,
        fold_in_l, fold_in_r,
        wing_l, wing_r,
        winglet_l, winglet_r,
        nose_l, nose_r,
    ]
    # Center fuselage keel (both sides)
    keel_faces = [
        (0, 2, 1), (1, 2, 3),
        (0, 1, 2), (1, 3, 2),
        (0, 4, 1), (0, 1, 5),
    ]
    new_mesh_obj("Fuselage", verts, keel_faces, paper_fold, parent=root)

    # Left & right swept wings + winglets (separate objects so they can flex!)
    l_wing_faces = [
        (0, 10, 4), (10, 6, 4), (4, 6, 8), (10, 6, 8),
        (4, 10, 0), (4, 6, 10), (8, 6, 4), (8, 6, 10),
    ]
    r_wing_faces = [
        (0, 5, 11), (11, 5, 7), (5, 9, 7), (11, 9, 7),
        (5, 0, 11), (5, 11, 7), (7, 9, 5), (7, 9, 11),
    ]
    new_mesh_obj("Wing_L", verts, l_wing_faces, paper_top, parent=root)
    new_mesh_obj("Wing_R", verts, r_wing_faces, paper_top, parent=root)

    # Small glowing tail beacon
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.07, location=(0, 1.38, 0.06))
    beacon = bpy.context.active_object
    beacon.name = "TailBeacon"
    beacon.data.materials.append(trim_glow)
    beacon.parent = root

    export_glb(os.path.join(OUT_VEHICLES, "paper_plane.glb"))


def build_paper_boat():
    reset_scene()
    root = bpy.data.objects.new("PaperBoat", None)
    bpy.context.scene.collection.objects.link(root)

    paper_main = make_mat("BoatPaper", (0.96, 0.94, 0.87), roughness=0.62)
    paper_accent = make_mat("BoatTrim", (0.82, 0.34, 0.25), roughness=0.68)
    lantern_mat = make_mat("BoatLantern", (1.0, 0.82, 0.48), roughness=0.25,
                           emission=(1.0, 0.72, 0.28), emission_strength=2.6)

    # Bow toward -Y (glTF +Z)
    bow = (0.0, -1.75, 0.65)
    stern = (0.0, 1.50, 0.58)
    port = (-0.98, 0.05, 0.48)
    stbd = (0.98, 0.05, 0.48)
    keel_f = (0.0, -0.95, -0.22)
    keel_b = (0.0, 0.85, -0.18)
    deck_l = (-0.42, 0.10, 0.32)
    deck_r = (0.42, 0.10, 0.32)

    verts = [bow, stern, port, stbd, keel_f, keel_b, deck_l, deck_r]
    faces = [
        (0, 2, 4), (2, 5, 4), (2, 1, 5),
        (0, 4, 3), (3, 4, 5), (3, 5, 1),
        (1, 2, 5), (1, 5, 3),
        (0, 6, 2), (2, 6, 1), (0, 3, 7), (3, 1, 7),
        (0, 7, 6), (6, 7, 1),
    ]
    new_mesh_obj("Hull", verts, faces, paper_main, parent=root)

    # Double-folded origami sail
    sail_v = [
        (0.0, 0.0, 1.95), (-0.62, 0.35, 0.52), (0.62, 0.35, 0.52),
        (0.0, -0.25, 0.52), (0.0, 0.0, 1.95),
    ]
    sail_f = [(0, 1, 3), (0, 3, 2), (0, 2, 1), (1, 2, 3)]
    new_mesh_obj("Sail", sail_v, sail_f, paper_main, parent=root)

    # Pennant flag
    flag_v = [(0.0, 0.0, 1.95), (0.0, 0.55, 1.82), (0.0, 0.0, 1.70)]
    new_mesh_obj("Pennant", flag_v, [(0, 1, 2), (0, 2, 1)], paper_accent, parent=root)

    # Lantern
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.11, location=(0.0, 1.15, 0.66))
    lan = bpy.context.active_object
    lan.name = "Lantern"
    lan.data.materials.append(lantern_mat)
    lan.parent = root

    export_glb(os.path.join(OUT_VEHICLES, "paper_boat.glb"))


def build_rally_car():
    reset_scene()
    root = bpy.data.objects.new("RallyCar", None)
    bpy.context.scene.collection.objects.link(root)

    paint_red = make_mat("CarPaint", (0.85, 0.22, 0.16), roughness=0.26, metallic=0.35)
    trim_cream = make_mat("CarTrim", (0.95, 0.92, 0.85), roughness=0.45)
    dark_chassis = make_mat("CarChassis", (0.14, 0.16, 0.19), roughness=0.65, metallic=0.25)
    glass_mat = make_mat("CarGlass", (0.45, 0.78, 0.88), roughness=0.12, metallic=0.45)
    tire_mat = make_mat("CarTire", (0.10, 0.11, 0.12), roughness=0.92)
    rim_mat = make_mat("CarRim", (0.82, 0.79, 0.73), roughness=0.32, metallic=0.75)
    head_mat = make_mat("CarHeadlight", (1.0, 0.95, 0.78), roughness=0.15,
                        emission=(1.0, 0.92, 0.72), emission_strength=3.0)
    tail_mat = make_mat("CarTaillight", (0.95, 0.18, 0.12), roughness=0.2,
                        emission=(0.95, 0.18, 0.12), emission_strength=2.2)

    def add_box(name, size, loc, mat, rot=(0, 0, 0), bevel=0.04):
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
        o = bpy.context.active_object
        o.name = name
        o.scale = size
        bpy.ops.object.transform_apply(scale=True)
        if bevel > 0:
            bmod = o.modifiers.new("Bevel", "BEVEL")
            bmod.width = bevel
            bmod.segments = 2
        o.data.materials.append(mat)
        o.parent = root
        return o

    # Forward is -Y in Blender -> +Z in glTF
    add_box("Chassis", (1.42, 2.75, 0.36), (0, 0, 0.54), paint_red, bevel=0.06)
    add_box("HoodSlope", (1.28, 0.95, 0.24), (0, -0.78, 0.68), paint_red, rot=(0.14, 0, 0), bevel=0.04)
    add_box("SkidPlate", (1.46, 2.45, 0.18), (0, 0, 0.33), dark_chassis, bevel=0.02)
    add_box("Cabin", (1.14, 1.24, 0.48), (0, 0.16, 0.92), trim_cream, bevel=0.06)
    add_box("Windshield", (1.02, 0.08, 0.38), (0, -0.44, 0.92), glass_mat, rot=(-0.38, 0, 0), bevel=0.01)
    add_box("RearWindow", (0.96, 0.08, 0.34), (0, 0.76, 0.92), glass_mat, rot=(0.35, 0, 0), bevel=0.01)
    add_box("SpoilerWing", (1.32, 0.24, 0.06), (0, 1.24, 1.02), dark_chassis, rot=(-0.12, 0, 0), bevel=0.01)

    for sx in (-1, 1):
        add_box(f"Headlight_{sx}", (0.24, 0.08, 0.14), (sx * 0.46, -1.36, 0.58), head_mat, bevel=0.02)
        add_box(f"Taillight_{sx}", (0.28, 0.06, 0.12), (sx * 0.46, 1.36, 0.60), tail_mat, bevel=0.02)

    # 4 independent wheels
    wheel_specs = [
        ("Wheel_FL", (-0.78, -0.88, 0.30)),
        ("Wheel_FR", (0.78, -0.88, 0.30)),
        ("Wheel_RL", (-0.78, 0.88, 0.30)),
        ("Wheel_RR", (0.78, 0.88, 0.30)),
    ]
    for wname, loc in wheel_specs:
        bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.30, depth=0.22,
                                            location=loc, rotation=(0, math.pi / 2, 0))
        w = bpy.context.active_object
        w.name = wname
        w.data.materials.append(tire_mat)
        w.parent = root

        bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.16, depth=0.24,
                                            location=loc, rotation=(0, math.pi / 2, 0))
        rim = bpy.context.active_object
        rim.name = wname + "_Rim"
        rim.data.materials.append(rim_mat)
        rim.parent = w

    export_glb(os.path.join(OUT_VEHICLES, "rally_car.glb"))


# ---------------------------------------------------------------------------
# 2. BIOME FLORA & GEOLOGY (Avatar / No Man's Sky / Forza variety)
# ---------------------------------------------------------------------------

def build_bio_mushrooms():
    reset_scene()
    stem_mat = make_mat("BioStem", (0.72, 0.80, 0.78), roughness=0.65)
    cap_cyan = make_mat("BioCapCyan", (0.16, 0.82, 0.95), roughness=0.35,
                        emission=(0.12, 0.88, 1.0), emission_strength=2.4)
    cap_mag = make_mat("BioCapMagenta", (0.86, 0.25, 0.88), roughness=0.35,
                       emission=(0.90, 0.24, 0.95), emission_strength=2.2)

    specs = [
        (0.0, 0.0, 1.4, 0.65, cap_cyan, 0.1),
        (-0.55, 0.35, 0.95, 0.42, cap_mag, -0.2),
        (0.52, -0.28, 0.78, 0.35, cap_cyan, 0.25),
        (-0.22, -0.52, 0.55, 0.26, cap_mag, -0.15),
    ]
    for i, (x, y, h, r, cmat, tilt) in enumerate(specs):
        bpy.ops.mesh.primitive_cylinder_add(vertices=7, radius=r * 0.22, depth=h,
                                            location=(x, y, h * 0.5), rotation=(tilt, tilt * 0.5, 0))
        st = bpy.context.active_object
        st.data.materials.append(stem_mat)
        bpy.ops.mesh.primitive_cone_add(vertices=9, radius1=r, radius2=r * 0.15, depth=r * 0.55,
                                        location=(x, y, h), rotation=(tilt, tilt * 0.5, 0))
        cap = bpy.context.active_object
        cap.data.materials.append(cmat)

    export_glb(os.path.join(OUT_NATURE, "BioMushroom_Cluster.glb"))


def build_bio_fern():
    reset_scene()
    leaf_mat = make_mat("BioFernLeaf", (0.14, 0.55, 0.48), roughness=0.55,
                        emission=(0.10, 0.85, 0.72), emission_strength=1.1)
    for i in range(7):
        ang = (i / 7.0) * math.pi * 2.0
        bpy.ops.mesh.primitive_cone_add(vertices=4, radius1=0.28, radius2=0.02, depth=1.6,
                                        location=(math.cos(ang) * 0.45, math.sin(ang) * 0.45, 0.55),
                                        rotation=(0.85, 0, ang + math.pi / 2))
        f = bpy.context.active_object
        f.scale = (1.0, 0.22, 1.0)
        f.data.materials.append(leaf_mat)
    export_glb(os.path.join(OUT_NATURE, "BioFern_Glow.glb"))


def build_bamboo_cluster():
    reset_scene()
    stalk_mat = make_mat("BambooStalk", (0.36, 0.62, 0.24), roughness=0.55)
    leaf_mat = make_mat("BambooLeaf", (0.28, 0.58, 0.20), roughness=0.75)
    for i in range(6):
        ang = i * 1.08
        rad = 0.18 + (i % 3) * 0.15
        x, y = math.cos(ang) * rad, math.sin(ang) * rad
        h = 4.2 + (i % 3) * 1.1
        bpy.ops.mesh.primitive_cylinder_add(vertices=7, radius=0.075, depth=h,
                                            location=(x, y, h * 0.5),
                                            rotation=((i % 2 - 0.5) * 0.08, 0.05, 0))
        s = bpy.context.active_object
        s.data.materials.append(stalk_mat)
        for k in range(3):
            bpy.ops.mesh.primitive_cone_add(vertices=4, radius1=0.35, radius2=0.02, depth=0.7,
                                            location=(x + 0.15, y, h * (0.65 + k * 0.15)),
                                            rotation=(0.7, 0, ang + k))
            lf = bpy.context.active_object
            lf.scale = (1.0, 0.15, 1.0)
            lf.data.materials.append(leaf_mat)
    export_glb(os.path.join(OUT_NATURE, "Bamboo_Cluster.glb"))


def build_baobab():
    reset_scene()
    bark = make_mat("BaobabBark", (0.36, 0.25, 0.16), roughness=0.92)
    leaf = make_mat("BaobabLeaf", (0.24, 0.48, 0.18), roughness=0.84)
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.85, depth=5.5, location=(0, 0, 2.75))
    tr = bpy.context.active_object
    tr.data.materials.append(bark)
    for p in tr.data.polygons:
        p.use_smooth = True
    for i in range(6):
        ang = (i / 6.0) * math.pi * 2.0
        bx, by = math.cos(ang) * 1.8, math.sin(ang) * 1.8
        bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.26, depth=3.0,
                                            location=(bx * 0.55, by * 0.55, 5.6),
                                            rotation=(0.65, 0, ang + math.pi / 2))
        br = bpy.context.active_object
        br.data.materials.append(bark)
        for p in br.data.polygons:
            p.use_smooth = True
        bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=1.55, location=(bx, by, 6.7))
        cn = bpy.context.active_object
        cn.scale = (1.35, 1.35, 0.48)
        cn.data.materials.append(leaf)
        for p in cn.data.polygons:
            p.use_smooth = True
    export_glb(os.path.join(OUT_NATURE, "Baobab_Tree.glb"))


def build_crystals():
    reset_scene()
    crys = make_mat("SkyCrystal", (0.42, 0.82, 0.96), roughness=0.18, metallic=0.1,
                    emission=(0.25, 0.72, 0.98), emission_strength=1.4)
    for i in range(5):
        ang = i * 1.25
        h = 1.1 + (i % 3) * 0.65
        bpy.ops.mesh.primitive_cone_add(vertices=6, radius1=0.28, radius2=0.01, depth=h,
                                        location=(math.cos(ang) * 0.25, math.sin(ang) * 0.25, h * 0.45),
                                        rotation=(0.25, -0.15, ang))
        c = bpy.context.active_object
        c.data.materials.append(crys)
    export_glb(os.path.join(OUT_NATURE, "Crystal_Cluster.glb"))


def build_coral():
    reset_scene()
    coral_mat = make_mat("CoralPink", (0.94, 0.42, 0.48), roughness=0.72,
                         emission=(0.85, 0.28, 0.42), emission_strength=0.45)
    for i in range(6):
        ang = (i / 6.0) * math.pi * 2.0
        bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.12, depth=1.1,
                                            location=(math.cos(ang) * 0.25, math.sin(ang) * 0.25, 0.5),
                                            rotation=(0.35, 0, ang))
        b = bpy.context.active_object
        b.data.materials.append(coral_mat)
    export_glb(os.path.join(OUT_NATURE, "Coral_Cluster.glb"))


def build_iceberg():
    reset_scene()
    ice = make_mat("GlacialIce", (0.78, 0.91, 0.98), roughness=0.22, metallic=0.05)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=2.2, location=(0, 0, 0.6))
    m = bpy.context.active_object
    m.scale = (1.3, 1.1, 0.85)
    m.data.materials.append(ice)
    bpy.ops.mesh.primitive_cone_add(vertices=5, radius1=1.2, radius2=0.1, depth=2.6, location=(0.6, -0.3, 1.4))
    p = bpy.context.active_object
    p.data.materials.append(ice)
    export_glb(os.path.join(OUT_NATURE, "Ice_Berg.glb"))


def build_sea_arch():
    reset_scene()
    rock = make_mat("SeaArchRock", (0.42, 0.40, 0.37), roughness=0.92)
    bpy.ops.mesh.primitive_torus_add(major_radius=3.5, minor_radius=1.1,
                                     major_segments=14, minor_segments=7,
                                     location=(0, 0, 1.2), rotation=(math.pi / 2, 0, 0))
    t = bpy.context.active_object
    t.scale = (1.1, 0.8, 1.3)
    t.data.materials.append(rock)
    export_glb(os.path.join(OUT_NATURE, "SeaStack_Arch.glb"))


# ---------------------------------------------------------------------------
# 3. ARTICULATED WILDLIFE
# ---------------------------------------------------------------------------

def build_stag():
    reset_scene()
    root = bpy.data.objects.new("Stag", None)
    bpy.context.scene.collection.objects.link(root)
    fur = make_mat("StagFur", (0.55, 0.36, 0.22), roughness=0.85)
    dark = make_mat("StagDark", (0.28, 0.19, 0.13), roughness=0.9)
    antler_mat = make_mat("StagAntler", (0.86, 0.80, 0.68), roughness=0.75)

    def box(name, s, loc, mat, rot=(0, 0, 0), parent=root):
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
        o = bpy.context.active_object
        o.name = name
        o.scale = s
        bpy.ops.object.transform_apply(scale=True)
        sub = o.modifiers.new("Subsurf", "SUBSURF")
        sub.levels = 2
        sub.render_levels = 2
        for p in o.data.polygons:
            p.use_smooth = True
        o.data.materials.append(mat)
        o.parent = parent
        return o

    body = box("Body", (0.62, 1.45, 0.64), (0, 0, 1.05), fur)
    neck = box("Neck", (0.28, 0.32, 0.72), (0, -0.62, 1.48), fur, rot=(0.35, 0, 0), parent=body)
    head = box("Head", (0.28, 0.56, 0.26), (0, -0.18, 0.38), fur, rot=(-0.2, 0, 0), parent=neck)
    for sx in (-1, 1):
        box(f"Antler_{sx}", (0.04, 0.04, 0.55), (sx * 0.16, 0.05, 0.32), antler_mat,
            rot=(-0.3, sx * 0.45, 0), parent=head)
    for name, lx, ly in [("Leg_FL", -0.22, -0.52), ("Leg_FR", 0.22, -0.52),
                         ("Leg_RL", -0.22, 0.52), ("Leg_RR", 0.22, 0.52)]:
        box(name, (0.14, 0.14, 0.88), (lx, ly, 0.44), dark, parent=root)

    export_glb(os.path.join(OUT_WILDLIFE, "stag.glb"))


def build_eagle():
    reset_scene()
    root = bpy.data.objects.new("Eagle", None)
    bpy.context.scene.collection.objects.link(root)
    feather = make_mat("EagleBody", (0.28, 0.21, 0.16), roughness=0.82)
    head_mat = make_mat("EagleHead", (0.94, 0.92, 0.88), roughness=0.75)
    beak_mat = make_mat("EagleBeak", (0.92, 0.72, 0.22), roughness=0.45)

    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.26, location=(0, 0, 0))
    body = bpy.context.active_object
    body.name = "Body"
    body.scale = (0.75, 1.8, 0.7)
    body.data.materials.append(feather)
    body.parent = root

    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.16, location=(0, -0.52, 0.08))
    hd = bpy.context.active_object
    hd.name = "Head"
    hd.data.materials.append(head_mat)
    hd.parent = root

    bpy.ops.mesh.primitive_cone_add(vertices=5, radius1=0.07, radius2=0.01, depth=0.22,
                                    location=(0, -0.72, 0.04), rotation=(math.pi / 2, 0, 0))
    bk = bpy.context.active_object
    bk.name = "Beak"
    bk.data.materials.append(beak_mat)
    bk.parent = root

    wing_v = [(0, -0.22, 0), (1.45, 0.05, 0.06), (1.15, 0.35, 0.02), (0, 0.25, 0)]
    new_mesh_obj("Wing_R", wing_v, [(0, 1, 2), (0, 2, 3), (0, 2, 1), (0, 3, 2)], feather, parent=root)
    wing_vl = [(0, -0.22, 0), (-1.45, 0.05, 0.06), (-1.15, 0.35, 0.02), (0, 0.25, 0)]
    new_mesh_obj("Wing_L", wing_vl, [(0, 2, 1), (0, 3, 2), (0, 1, 2), (0, 2, 3)], feather, parent=root)

    export_glb(os.path.join(OUT_WILDLIFE, "eagle.glb"))


def build_dolphin():
    reset_scene()
    root = bpy.data.objects.new("Dolphin", None)
    bpy.context.scene.collection.objects.link(root)
    skin = make_mat("DolphinSkin", (0.28, 0.46, 0.58), roughness=0.28, metallic=0.05)
    belly = make_mat("DolphinBelly", (0.85, 0.90, 0.92), roughness=0.35)

    def smooth_part(name, r, scale, loc, mat, rot=(0, 0, 0), parent=root):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=r, location=loc, rotation=rot)
        o = bpy.context.active_object
        o.name = name
        o.scale = scale
        bpy.ops.object.transform_apply(scale=True)
        for p in o.data.polygons:
            p.use_smooth = True
        o.data.materials.append(mat)
        o.parent = parent
        return o

    smooth_part("Body", 0.48, (0.85, 2.5, 0.92), (0, 0, 0), skin)
    smooth_part("Belly", 0.42, (0.72, 2.0, 0.55), (0, -0.05, -0.18), belly)
    smooth_part("Snout", 0.16, (0.75, 1.8, 0.65), (0, -1.15, -0.02), skin)
    smooth_part("DorsalFin", 0.22, (0.25, 0.9, 1.4), (0, 0.12, 0.46), skin, rot=(0.45, 0, 0))
    for sx in (-1, 1):
        smooth_part(f"PecFin_{sx}", 0.24, (1.4, 0.6, 0.15), (sx * 0.42, -0.35, -0.14), skin, rot=(0, sx * 0.35, sx * 0.4))
    tail = bpy.data.objects.new("Tail", None)
    bpy.context.scene.collection.objects.link(tail)
    tail.parent = root
    tail.location = (0, 1.15, 0)
    smooth_part("Fluke", 0.38, (1.8, 0.65, 0.12), (0, 0.22, 0), skin, parent=tail)
    export_glb(os.path.join(OUT_WILDLIFE, "dolphin.glb"))


def build_whale():
    reset_scene()
    root = bpy.data.objects.new("Whale", None)
    bpy.context.scene.collection.objects.link(root)
    skin = make_mat("WhaleSkin", (0.18, 0.28, 0.36), roughness=0.45)
    belly = make_mat("WhaleBelly", (0.78, 0.84, 0.82), roughness=0.58)

    def smooth_part(name, r, scale, loc, mat, rot=(0, 0, 0), parent=root):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=16, radius=r, location=loc, rotation=rot)
        o = bpy.context.active_object
        o.name = name
        o.scale = scale
        bpy.ops.object.transform_apply(scale=True)
        for p in o.data.polygons:
            p.use_smooth = True
        o.data.materials.append(mat)
        o.parent = parent
        return o

    smooth_part("Body", 1.8, (1.2, 4.6, 1.05), (0, 0, 0.5), skin)
    smooth_part("Belly", 1.5, (1.05, 3.8, 0.65), (0, -0.2, -0.2), belly)
    smooth_part("Head", 1.4, (1.1, 1.9, 0.95), (0, -4.1, 0.4), skin)
    for sx in (-1, 1):
        smooth_part(f"Fin_{sx}", 1.1, (2.2, 0.7, 0.16), (sx * 2.1, -1.2, -0.1), skin, rot=(0.2, sx * 0.3, sx * 0.5))
    tail = bpy.data.objects.new("Tail", None)
    bpy.context.scene.collection.objects.link(tail)
    tail.parent = root
    tail.location = (0, 6.2, 0.5)
    smooth_part("Fluke", 1.5, (2.4, 0.9, 0.18), (0, 0.8, 0), skin, parent=tail)
    export_glb(os.path.join(OUT_WILDLIFE, "whale.glb"))


# ---------------------------------------------------------------------------
# 4. OPTIONAL FAB.COM DROP-IN CONVERTER
# ---------------------------------------------------------------------------

def convert_fab_packs():
    if not os.path.isdir(FAB_RAW):
        return
    for fn in os.listdir(FAB_RAW):
        ext = os.path.splitext(fn)[1].lower()
        if ext not in (".fbx", ".gltf", ".glb", ".obj", ".blend"):
            continue
        src = os.path.join(FAB_RAW, fn)
        reset_scene()
        if ext == ".fbx":
            bpy.ops.import_scene.fbx(filepath=src)
        elif ext in (".gltf", ".glb"):
            bpy.ops.import_scene.gltf(filepath=src)
        elif ext == ".obj":
            bpy.ops.wm.obj_import(filepath=src)
        elif ext == ".blend":
            bpy.ops.wm.open_mainfile(filepath=src)
        out = os.path.join(OUT_FAB, os.path.splitext(fn)[0] + ".glb")
        export_glb(out)


if __name__ == "__main__":
    build_paper_plane()
    build_paper_boat()
    build_rally_car()
    build_bio_mushrooms()
    build_bio_fern()
    build_bamboo_cluster()
    build_baobab()
    build_crystals()
    build_coral()
    build_iceberg()
    build_sea_arch()
    build_stag()
    build_eagle()
    build_dolphin()
    build_whale()
    convert_fab_packs()
    print("[blender-pipeline] All assets generated successfully.")
