import math
import os
import sys
import time
import bpy

ASSETS_DIR = r"E:\Projects\FoodVision\blender_simulation\assets"
OUTPUT_DIR = r"E:\Projects\FoodVision\blender_simulation\output"
VIDEO_OUT = r"E:\Projects\FoodVision\videos\restaurant_cctv_full_cycle.mp4"
os.makedirs(OUTPUT_DIR, exist_ok=True)
os.makedirs(os.path.dirname(VIDEO_OUT), exist_ok=True)

PREVIEW_ONLY = "--preview-only" in sys.argv

# -------------------------------------------------------------------------
# 1. SCENE & RENDER SETTINGS
# -------------------------------------------------------------------------
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 25
scene.render.resolution_x = 1920
scene.render.resolution_y = 1080
scene.render.resolution_percentage = 100
scene.frame_start = 1
scene.frame_end = 3375  # 135 seconds @ 25 FPS

scene.render.engine = "BLENDER_EEVEE"
if hasattr(scene.eevee, "taa_render_samples"):
    scene.eevee.taa_render_samples = 16

scene.view_settings.view_transform = "Filmic"
scene.view_settings.look = "Medium High Contrast"

# CCTV Timestamp / Metadata Stamp
scene.render.use_stamp = True
scene.render.use_stamp_date = True
scene.render.use_stamp_time = True
scene.render.use_stamp_frame = True
scene.render.use_stamp_note = True
scene.render.stamp_note_text = "CAM-01 | TABLE-01 | RESTAURANT MAIN HALL"
scene.render.stamp_font_size = 20
scene.render.stamp_foreground = (1.0, 1.0, 1.0, 1.0)
scene.render.stamp_background = (0.0, 0.0, 0.0, 0.65)


def create_mat(name, base_color, roughness=0.4, metallic=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = base_color
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
    return mat


mat_floor = create_mat("Floor_Wood", (0.28, 0.19, 0.12, 1.0), roughness=0.35)
mat_wall = create_mat("Wall_Beige", (0.84, 0.81, 0.75, 1.0), roughness=0.8)
mat_door_frame = create_mat("Door_Dark", (0.14, 0.09, 0.06, 1.0), roughness=0.5)
mat_table = create_mat("Table_Walnut", (0.22, 0.13, 0.08, 1.0), roughness=0.25)
mat_chair = create_mat("Chair_Leather", (0.15, 0.10, 0.08, 1.0), roughness=0.45)
mat_plate = create_mat("Plate_Ceramic", (0.96, 0.96, 0.96, 1.0), roughness=0.1)
mat_food = create_mat("Food_Steak", (0.58, 0.28, 0.12, 1.0), roughness=0.6)
mat_glass = create_mat("Drink_Amber", (0.85, 0.55, 0.12, 1.0), roughness=0.1)
mat_tray = create_mat("Waiter_Tray_Mat", (0.12, 0.12, 0.13, 1.0), roughness=0.35, metallic=0.2)
mat_guest_hoody = create_mat("Guest_Blue_Hoody", (0.18, 0.42, 0.72, 1.0), roughness=0.85)


# -------------------------------------------------------------------------
# 2. ROOM GEOMETRY (Open doorway at X=-4.0, Y=-0.7..+0.7)
# -------------------------------------------------------------------------
bpy.ops.mesh.primitive_plane_add(size=1.0, location=(0, 0, 0))
floor = bpy.context.active_object
floor.name = "Floor"
floor.scale = (16.0, 14.0, 1.0)
floor.data.materials.append(mat_floor)

bpy.ops.mesh.primitive_plane_add(size=1.0, location=(0, 3.0, 1.6), rotation=(math.radians(90), 0, 0))
back_wall = bpy.context.active_object
back_wall.name = "Back_Wall"
back_wall.scale = (12.0, 3.2, 1.0)
back_wall.data.materials.append(mat_wall)

# Left Wall segments around open doorway
for name, loc, scl in [
    ("Left_Wall_Top", (-4.0, 0.0, 2.75), (0.2, 7.0, 1.1)),
    ("Left_Wall_Back", (-4.0, 2.1, 1.1), (0.2, 2.8, 2.2)),
    ("Left_Wall_Front", (-4.0, -2.1, 1.1), (0.2, 2.8, 2.2)),
]:
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scl
    obj.data.materials.append(mat_wall)

# Open Door Frame (left jamb, right jamb, top lintel)
for name, loc, scl in [
    ("DoorJamb_L", (-3.95, -0.72, 1.1), (0.24, 0.08, 2.2)),
    ("DoorJamb_R", (-3.95, 0.72, 1.1), (0.24, 0.08, 2.2)),
    ("DoorLintel", (-3.95, 0.0, 2.22), (0.24, 1.52, 0.08)),
]:
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scl
    obj.data.materials.append(mat_door_frame)


# -------------------------------------------------------------------------
# 3. TABLE & CHAIRS (Center at 0, 0)
# -------------------------------------------------------------------------
bpy.ops.mesh.primitive_cylinder_add(radius=0.65, depth=0.05, location=(0, 0, 0.75))
table_top = bpy.context.active_object
table_top.name = "Table_Top"
table_top.data.materials.append(mat_table)

bpy.ops.mesh.primitive_cylinder_add(radius=0.08, depth=0.72, location=(0, 0, 0.36))
table_leg = bpy.context.active_object
table_leg.name = "Table_Leg"
table_leg.data.materials.append(mat_table)

bpy.ops.mesh.primitive_cylinder_add(radius=0.35, depth=0.03, location=(0, 0, 0.015))
table_base = bpy.context.active_object
table_base.name = "Table_Base"
table_base.data.materials.append(mat_table)


def build_chair(prefix, cx, back_x):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(cx, 0, 0.45))
    seat = bpy.context.active_object
    seat.name = f"{prefix}_Seat"
    seat.scale = (0.42, 0.42, 0.05)
    seat.data.materials.append(mat_chair)

    bpy.ops.mesh.primitive_cube_add(size=1.0, location=(back_x, 0, 0.72))
    back = bpy.context.active_object
    back.name = f"{prefix}_Back"
    back.scale = (0.05, 0.42, 0.50)
    back.data.materials.append(mat_chair)

    for dx, dy in [(-0.18, -0.18), (-0.18, 0.18), (0.18, -0.18), (0.18, 0.18)]:
        bpy.ops.mesh.primitive_cylinder_add(radius=0.02, depth=0.45, location=(cx + dx, dy, 0.225))
        leg = bpy.context.active_object
        leg.data.materials.append(mat_chair)


build_chair("Chair1", -0.72, -0.92)
build_chair("Chair2", 0.72, 0.92)

# Table Props (initially scaled to 0)
bpy.ops.mesh.primitive_cylinder_add(radius=0.16, depth=0.02, location=(-0.28, 0.0, 0.785))
table_plate = bpy.context.active_object
table_plate.name = "Table_Plate"
table_plate.data.materials.append(mat_plate)

bpy.ops.mesh.primitive_cylinder_add(radius=0.09, depth=0.025, location=(-0.28, 0.0, 0.80))
table_food = bpy.context.active_object
table_food.name = "Table_Food"
table_food.data.materials.append(mat_food)

bpy.ops.mesh.primitive_cylinder_add(radius=0.04, depth=0.12, location=(-0.20, 0.18, 0.835))
table_glass = bpy.context.active_object
table_glass.name = "Table_Glass"
table_glass.data.materials.append(mat_glass)


# -------------------------------------------------------------------------
# 4. LIGHTING & STATIC CCTV CAMERA
# -------------------------------------------------------------------------
bpy.ops.object.light_add(type="AREA", location=(0, 0, 3.2))
light_main = bpy.context.active_object
light_main.data.energy = 380
light_main.data.size = 4.5
light_main.data.color = (1.0, 0.96, 0.90)

bpy.ops.object.light_add(type="SPOT", location=(0, 0, 2.5))
light_spot = bpy.context.active_object
light_spot.data.energy = 200
light_spot.data.spot_size = math.radians(60)
light_spot.data.spot_blend = 0.4
light_spot.data.color = (1.0, 0.93, 0.82)

bpy.ops.object.light_add(type="POINT", location=(-4.9, 0, 2.2))
light_hall = bpy.context.active_object
light_hall.data.energy = 90
light_hall.data.color = (0.9, 0.95, 1.0)

bpy.ops.object.camera_add(location=(2.6, -3.2, 3.2))
cam = bpy.context.active_object
cam.name = "CCTV_Camera"
scene.camera = cam

bpy.ops.object.empty_add(type="PLAIN_AXES", location=(-0.4, 0.05, 0.65))
cam_target = bpy.context.active_object
cam_target.name = "Cam_Target"

track_con = cam.constraints.new(type="TRACK_TO")
track_con.target = cam_target
track_con.track_axis = "TRACK_NEGATIVE_Z"
track_con.up_axis = "UP_Y"
cam.data.lens = 22.0
cam.data.clip_start = 0.1
cam.data.clip_end = 50.0


# -------------------------------------------------------------------------
# 5. LOAD ANIMATION ACTIONS
# -------------------------------------------------------------------------
def load_action(fbx_name, make_inplace=False, upper_only=False):
    bpy.ops.import_scene.fbx(filepath=os.path.join(ASSETS_DIR, f"{fbx_name}.fbx"))
    arm = [o for o in bpy.context.selected_objects if o.type == "ARMATURE"][0]
    act = arm.animation_data.action.copy()
    act.name = f"act_{fbx_name}" + ("_upper" if upper_only else "")

    upper_bones = (
        "Spine", "Neck", "Head", "Shoulder", "Arm", "Hand",
        "Thumb", "Index", "Middle", "Ring", "Pinky",
    )
    for l in act.layers:
        for s in l.strips:
            for cb in s.channelbags:
                for fc in list(cb.fcurves):
                    if upper_only and not any(b in fc.data_path for b in upper_bones):
                        cb.fcurves.remove(fc)
                        continue
                    if make_inplace and "Hips" in fc.data_path and "location" in fc.data_path and fc.array_index == 2:
                        base = fc.keyframe_points[0].co[1]
                        for k in fc.keyframe_points:
                            k.co[1] = base

    bpy.ops.object.delete()
    return act


act_walk = load_action("walk", make_inplace=True)
act_stand_to_sit = load_action("stand_to_sit")
act_sitting = load_action("sitting_talking")
act_sit_to_stand = load_action("sit_to_stand")
act_talking = load_action("talking")
act_carrying_upper = load_action("carrying", upper_only=True)


def set_scale_vis(obj, frame, visible):
    obj.scale = (1.0, 1.0, 1.0) if visible else (0.0, 0.0, 0.0)
    obj.keyframe_insert("scale", frame=frame)


def set_step_scale(obj, frame, visible):
    set_scale_vis(obj, frame - 1, not visible)
    set_scale_vis(obj, frame, visible)


def set_meshes_hide(meshes, frame, hidden):
    for m in meshes:
        m.hide_render = hidden
        m.keyframe_insert("hide_render", frame=frame)


def heading_z(dx, dy):
    # Mixamo rest-pose animation forward is -Y at rotZ=0
    return math.atan2(dx, -dy)


def add_nla_strip(track, name, f_start, f_end, action, repeat_fit=True):
    st = track.strips.new(name, int(f_start), action)
    if repeat_fit:
        dur = action.frame_range[1] - action.frame_range[0]
        if dur > 0:
            st.repeat = max(0.01, (f_end - f_start) / dur)
    st.extrapolation = "NOTHING"
    return st


# -------------------------------------------------------------------------
# 6. GUEST SETUP (David)
# -------------------------------------------------------------------------
bpy.ops.import_scene.fbx(filepath=os.path.join(ASSETS_DIR, "david.fbx"))
guest = [o for o in bpy.context.selected_objects if o.type == "ARMATURE"][0]
guest.name = "Guest_Armature"
guest_meshes = [o for o in guest.children if o.type == "MESH"]

for b in guest.data.bones:
    if "mixamorig" in b.name and not b.name.startswith("mixamorig:"):
        b.name = b.name.replace(b.name.split(":")[0] + ":", "mixamorig:")

for m in guest_meshes:
    if "Hoody" in m.name and len(m.data.materials) > 0:
        m.data.materials[0] = mat_guest_hoody

if not guest.animation_data:
    guest.animation_data_create()
guest.animation_data.action = None  # Clear T-pose action so NLA evaluates!

g_track = guest.animation_data.nla_tracks.new()
g_track.name = "Guest_Pose_Track"

# Guest Timeline:
# 00:00 - 00:06 (f 1..150): hidden offstage
# 00:06 - 00:12 (f 150..300): walk from door (-4.6, 0) to pre-chair (-0.25, 0)
# 00:12 - 00:14.7 (f 300..368): stand_to_sit (68f) -> sits back to (-0.72, 0)
# 00:14.7 - 01:42 (f 368..2550): sitting_talking
# 01:42 - 01:44.7 (f 2550..2619): sit_to_stand (69f) -> stands to (-0.24, 0)
# 01:44.7 - 01:51 (f 2619..2775): turn & walk out to (-4.6, 0), then hidden
add_nla_strip(g_track, "G_Walk_In", 150, 300, act_walk, repeat_fit=True)
add_nla_strip(g_track, "G_Sit_Down", 300, 368, act_stand_to_sit, repeat_fit=False)
add_nla_strip(g_track, "G_Seated", 368, 2550, act_sitting, repeat_fit=True)
add_nla_strip(g_track, "G_Stand_Up", 2550, 2619, act_sit_to_stand, repeat_fit=False)
add_nla_strip(g_track, "G_Walk_Out", 2619, 2775, act_walk, repeat_fit=True)

rot_plus_x = (math.radians(90), 0.0, heading_z(1.0, 0.0))
rot_minus_x = (math.radians(90), 0.0, heading_z(-1.0, 0.0))

# Guest visibility & root transform keyframes
set_meshes_hide(guest_meshes, 1, True)
set_meshes_hide(guest_meshes, 149, True)
set_meshes_hide(guest_meshes, 150, False)

guest.location = (-4.6, 0.0, 0.0)
guest.rotation_euler = rot_plus_x
guest.keyframe_insert("location", frame=1)
guest.keyframe_insert("location", frame=150)
guest.keyframe_insert("rotation_euler", frame=150)

guest.location = (-0.25, 0.0, 0.0)
guest.keyframe_insert("location", frame=300)
guest.keyframe_insert("location", frame=367)
guest.keyframe_insert("rotation_euler", frame=367)

# Seamless snap at f=368 for sitting_talking origin
guest.location = (-0.72, 0.0, 0.0)
guest.rotation_euler = rot_plus_x
guest.keyframe_insert("location", frame=368)
guest.keyframe_insert("location", frame=2618)
guest.keyframe_insert("rotation_euler", frame=2618)

# Seamless snap at f=2619 after sit_to_stand finishes at (-0.24, 0, 0)
guest.location = (-0.24, 0.0, 0.0)
guest.rotation_euler = rot_plus_x
guest.keyframe_insert("location", frame=2619)
guest.keyframe_insert("rotation_euler", frame=2619)

# Turn around over 8 frames, then walk to door
guest.location = (-0.24, 0.0, 0.0)
guest.rotation_euler = rot_minus_x
guest.keyframe_insert("location", frame=2627)
guest.keyframe_insert("rotation_euler", frame=2627)

guest.location = (-4.6, 0.0, 0.0)
guest.rotation_euler = rot_minus_x
guest.keyframe_insert("location", frame=2775)
guest.keyframe_insert("rotation_euler", frame=2775)

set_meshes_hide(guest_meshes, 2774, False)
set_meshes_hide(guest_meshes, 2775, True)


# -------------------------------------------------------------------------
# 7. WAITER SETUP + TRAY
# -------------------------------------------------------------------------
bpy.ops.import_scene.fbx(filepath=os.path.join(ASSETS_DIR, "waiter.fbx"))
waiter = [o for o in bpy.context.selected_objects if o.type == "ARMATURE"][0]
waiter.name = "Waiter_Armature"
waiter_meshes = [o for o in waiter.children if o.type == "MESH"]

# Tray parented to Waiter_Armature (local Y=up, Z=forward in 0.01 scale)
bpy.ops.mesh.primitive_cylinder_add(radius=22.0, depth=2.0)
tray = bpy.context.active_object
tray.name = "Waiter_Tray"
tray.data.materials.append(mat_tray)
tray.parent = waiter
tray.location = (0.0, 113.0, 24.0)
tray.rotation_euler = (math.radians(90), 0.0, 0.0)

bpy.ops.mesh.primitive_cylinder_add(radius=14.0, depth=2.0)
tray_plate = bpy.context.active_object
tray_plate.name = "Tray_Plate"
tray_plate.data.materials.append(mat_plate)
tray_plate.parent = waiter
tray_plate.location = (0.0, 115.0, 24.0)
tray_plate.rotation_euler = (math.radians(90), 0.0, 0.0)

bpy.ops.mesh.primitive_cylinder_add(radius=4.0, depth=12.0)
tray_glass = bpy.context.active_object
tray_glass.name = "Tray_Glass"
tray_glass.data.materials.append(mat_glass)
tray_glass.parent = waiter
tray_glass.location = (8.0, 120.0, 24.0)
tray_glass.rotation_euler = (math.radians(90), 0.0, 0.0)

if not waiter.animation_data:
    waiter.animation_data_create()
waiter.animation_data.action = None

w_base_track = waiter.animation_data.nla_tracks.new()
w_base_track.name = "Waiter_Base_Track"

w_upper_track = waiter.animation_data.nla_tracks.new()
w_upper_track.name = "Waiter_Upper_Carry_Track"

DOOR_POS = (-4.6, 0.0, 0.0)
SERVE_POS = (0.0, 0.85, 0.0)
rot_in = (math.radians(90), 0.0, heading_z(SERVE_POS[0] - DOOR_POS[0], SERVE_POS[1] - DOOR_POS[1]))
rot_out = (math.radians(90), 0.0, heading_z(DOOR_POS[0] - SERVE_POS[0], DOOR_POS[1] - SERVE_POS[1]))
rot_face_guest = (math.radians(90), 0.0, heading_z(-0.35, -0.85))
rot_face_table = (math.radians(90), 0.0, heading_z(0.0, -0.85))

# Initialize hidden at frame 1
waiter.location = (-5.0, 1.8, 0.0)
waiter.rotation_euler = rot_in
waiter.keyframe_insert("location", frame=1)
waiter.keyframe_insert("rotation_euler", frame=1)
set_meshes_hide(waiter_meshes, 1, True)
set_scale_vis(tray, 1, False)
set_scale_vis(tray_plate, 1, False)
set_scale_vis(tray_glass, 1, False)
set_scale_vis(table_plate, 1, False)
set_scale_vis(table_food, 1, False)
set_scale_vis(table_glass, 1, False)


def schedule_waiter_visit(tag, f_enter, f_arrive, f_leave_table, f_exit, carry_mode=False, face_rot=rot_face_guest):
    # Base NLA track: walk in -> talking/idle -> walk out
    add_nla_strip(w_base_track, f"{tag}_In", f_enter, f_arrive, act_walk, repeat_fit=True)
    add_nla_strip(w_base_track, f"{tag}_AtTable", f_arrive, f_leave_table, act_talking, repeat_fit=True)
    add_nla_strip(w_base_track, f"{tag}_Out", f_leave_table, f_exit, act_walk, repeat_fit=True)

    if carry_mode:
        # Upper-body carrying overlay across the whole visit (or walk+serve)
        st_c = add_nla_strip(w_upper_track, f"{tag}_Carry", f_enter, f_exit, act_carrying_upper, repeat_fit=True)
        st_c.blend_type = "REPLACE"

    # Visibility
    set_meshes_hide(waiter_meshes, f_enter - 1, True)
    set_meshes_hide(waiter_meshes, f_enter, False)
    set_meshes_hide(waiter_meshes, f_exit - 1, False)
    set_meshes_hide(waiter_meshes, f_exit, True)

    # Root motion
    waiter.location = DOOR_POS
    waiter.rotation_euler = rot_in
    waiter.keyframe_insert("location", frame=f_enter - 1)
    waiter.keyframe_insert("location", frame=f_enter)
    waiter.keyframe_insert("rotation_euler", frame=f_enter)

    waiter.location = SERVE_POS
    waiter.rotation_euler = rot_in
    waiter.keyframe_insert("location", frame=f_arrive)
    waiter.keyframe_insert("rotation_euler", frame=f_arrive)

    waiter.rotation_euler = face_rot
    waiter.keyframe_insert("rotation_euler", frame=f_arrive + 6)

    waiter.location = SERVE_POS
    waiter.rotation_euler = face_rot
    waiter.keyframe_insert("location", frame=f_leave_table)
    waiter.keyframe_insert("rotation_euler", frame=f_leave_table)

    waiter.rotation_euler = rot_out
    waiter.keyframe_insert("rotation_euler", frame=f_leave_table + 6)

    waiter.location = DOOR_POS
    waiter.rotation_euler = rot_out
    waiter.keyframe_insert("location", frame=f_exit)
    waiter.keyframe_insert("rotation_euler", frame=f_exit)


# Visit 1: Order taking (00:28 - 00:44 -> f 700..1100, at table 8.5s > 5s)
schedule_waiter_visit("V1_Order", 700, 788, 1000, 1100, carry_mode=False, face_rot=rot_face_guest)

# Visit 2: Food delivery with tray (00:58 - 01:14 -> f 1450..1850)
schedule_waiter_visit("V2_Food", 1450, 1550, 1750, 1850, carry_mode=True, face_rot=rot_face_guest)
set_step_scale(tray, 1450, True)
set_step_scale(tray_plate, 1450, True)
set_step_scale(tray_plate, 1580, False)
set_step_scale(table_plate, 1580, True)
set_step_scale(table_food, 1580, True)
set_step_scale(tray, 1850, False)

# Visit 3: Drink delivery with tray (01:16 - 01:28 -> f 1900..2200)
schedule_waiter_visit("V3_Drink", 1900, 2000, 2100, 2200, carry_mode=True, face_rot=rot_face_guest)
set_step_scale(tray, 1900, True)
set_step_scale(tray_glass, 1900, True)
set_step_scale(tray_glass, 2025, False)
set_step_scale(table_glass, 2025, True)
set_step_scale(tray, 2200, False)

# Visit 4: Bill / payment (01:28 - 01:42 -> f 2205..2545)
schedule_waiter_visit("V4_Pay", 2205, 2300, 2450, 2545, carry_mode=False, face_rot=rot_face_guest)

# Visit 5: Cleaning empty table > 10s (01:52 - 02:13 -> f 2800..3325)
schedule_waiter_visit("V5_Clean", 2800, 2900, 3200, 3325, carry_mode=True, face_rot=rot_face_table)
set_step_scale(tray, 2800, True)
# At f=3050, waiter clears plate & glass onto tray
set_step_scale(table_plate, 3050, False)
set_step_scale(table_food, 3050, False)
set_step_scale(table_glass, 3050, False)
set_step_scale(tray_plate, 3050, True)
set_step_scale(tray_glass, 3050, True)
set_step_scale(tray, 3325, False)
set_step_scale(tray_plate, 3325, False)
set_step_scale(tray_glass, 3325, False)


# -------------------------------------------------------------------------
# 8. PREVIEW CHECK OR FULL MP4 RENDER
# -------------------------------------------------------------------------
if PREVIEW_ONLY:
    scene.render.image_settings.media_type = "IMAGE"
    scene.render.image_settings.file_format = "JPEG"
    scene.render.image_settings.quality = 88
    check_frames = [
        (50, "sim_01_empty.jpg"),
        (225, "sim_02_guest_walk.jpg"),
        (500, "sim_03_guest_seated.jpg"),
        (880, "sim_04_waiter_order.jpg"),
        (1500, "sim_05_waiter_carry_food.jpg"),
        (3080, "sim_06_waiter_clean.jpg"),
    ]
    for f, fn in check_frames:
        scene.frame_set(f)
        out = os.path.join(OUTPUT_DIR, fn)
        scene.render.filepath = out
        bpy.ops.render.render(write_still=True)
        print("Saved preview:", out)
else:
    scene.render.image_settings.media_type = "VIDEO"
    scene.render.image_settings.file_format = "FFMPEG"
    scene.render.ffmpeg.format = "MPEG4"
    scene.render.ffmpeg.codec = "H264"
    scene.render.ffmpeg.ffmpeg_preset = "REALTIME"
    scene.render.filepath = VIDEO_OUT

    t0 = time.time()
    bpy.ops.render.render(animation=True)
    dt = time.time() - t0
    print(f"RENDER COMPLETE: {VIDEO_OUT} in {dt:.1f}s ({3375 / max(dt, 0.1):.1f} FPS)")
