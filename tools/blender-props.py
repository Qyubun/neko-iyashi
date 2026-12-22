# 猫グッズ（Cats Family の付属品）を、ゲームで使う GLB に変換する Blender スクリプト
#
# 使い方（games/neko-iyashi で）：
#   "C:/Program Files/Blender Foundation/Blender 3.1/blender.exe" -b -P tools/blender-props.py -- <付属品フォルダ> <出力フォルダ> [preview]
#   付属品フォルダ … AccessoriesCat の .obj と texture フォルダがある場所（assets-src/x/acc/a）
#   preview を付けると、見た目確認用の画像（<出力フォルダ>/preview_*.png）も作る
#
# テクスチャの組み合わせ
#   *_Albedo   … 色
#   *_Normal   … 表面の細かい凹凸
#   *_Metallic … 緑がざらざら具合、青が金属らしさ（glTF の metallicRoughness と同じ並び）

import bpy
import sys
import os
import math

args = sys.argv[sys.argv.index('--') + 1:]
SRC, OUT = args[0], args[1]
PREVIEW = 'preview' in args
os.makedirs(OUT, exist_ok=True)

# 変換するもの：(出力名, OBJ ファイル名, テクスチャの名前)
ITEMS = [
    ('cat_tower', 'CatHouseBig', 'CatHouseBig'),
    ('cat_house', 'CatHouse', 'CatHouse'),
    ('scratch_post', 'ScratchingPostBig', 'ScratchingPostBig'),
    ('scratch_post_small', 'ScratchingPost', 'ScratchingPost'),
    ('cat_sofa', 'CatSofa', 'CatSofa'),
    ('cat_bed', 'CatBed', 'CatBed'),
    ('ball', 'Ball', 'Ball'),
    ('ball_hole', 'Ball_hole', 'BallHole'),
    ('mouse', 'Mouse', 'Mouse'),
    ('cat_toy', 'CatToy', 'CatToy'),
    ('bowls', 'DobleBowl', 'DobleBowl'),
    ('carrier', 'Carrier', 'Carrier'),
]


def tex(name):
    for ext in ('.tif', '.png'):
        for suffix in ('', '_1'):
            p = os.path.join(SRC, 'texture', name + suffix + ext)
            if os.path.exists(p):
                return bpy.data.images.load(p)
    return None


def make_material(texname):
    mat = bpy.data.materials.new(texname)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes['Principled BSDF']
    albedo = tex(texname + '_Albedo')
    if albedo:
        n = nt.nodes.new('ShaderNodeTexImage')
        n.image = albedo
        nt.links.new(n.outputs['Color'], bsdf.inputs['Base Color'])
    mr = tex(texname + '_Metallic')
    if mr:
        n = nt.nodes.new('ShaderNodeTexImage')
        n.image = mr
        mr.colorspace_settings.name = 'Non-Color'
        sep = nt.nodes.new('ShaderNodeSeparateRGB')
        nt.links.new(n.outputs['Color'], sep.inputs['Image'])
        nt.links.new(sep.outputs['G'], bsdf.inputs['Roughness'])
        nt.links.new(sep.outputs['B'], bsdf.inputs['Metallic'])
    nor = tex(texname + '_Normal')
    if nor:
        n = nt.nodes.new('ShaderNodeTexImage')
        n.image = nor
        nor.colorspace_settings.name = 'Non-Color'
        nm = nt.nodes.new('ShaderNodeNormalMap')
        nt.links.new(n.outputs['Color'], nm.inputs['Color'])
        nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    return mat


report = []
for out_name, obj_name, tex_name in ITEMS:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.obj(filepath=os.path.join(SRC, obj_name + '.obj'))
    objs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    mat = make_material(tex_name)
    tris = 0
    for o in objs:
        o.data.materials.clear()
        o.data.materials.append(mat)
        tris += sum(len(p.vertices) - 2 for p in o.data.polygons)
    # 大きさ（メートル）
    xs, ys, zs = [], [], []
    for o in objs:
        for c in o.bound_box:
            w = o.matrix_world @ __import__('mathutils').Vector(c)
            xs.append(w.x); ys.append(w.y); zs.append(w.z)
    size = (max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs))
    center = ((max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2, min(zs))
    report.append(f"{out_name}: size(x,y,z)={size[0]:.3f},{size[1]:.3f},{size[2]:.3f} floor-center={center[0]:.3f},{center[1]:.3f},{center[2]:.3f} tris={tris} objs={len(objs)}")

    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=os.path.join(OUT, out_name + '.glb'),
        export_format='GLB', use_selection=True, export_yup=True,
    )

    if PREVIEW:
        scene = bpy.context.scene
        scene.render.engine = 'BLENDER_EEVEE'
        scene.render.resolution_x = scene.render.resolution_y = 320
        world = bpy.data.worlds.new('w'); world.use_nodes = True
        world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.75, 0.75, 0.75, 1)
        world.node_tree.nodes['Background'].inputs['Strength'].default_value = 1.0
        scene.world = world
        r = max(size) * 1.6 + 0.05
        cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
        scene.collection.objects.link(cam)
        cam.location = (center[0] + r, center[1] - r, center[2] + size[2] * 0.5 + r * 0.7)
        tgt = __import__('mathutils').Vector((center[0], center[1], center[2] + size[2] * 0.45))
        cam.rotation_euler = (cam.location - tgt).to_track_quat('Z', 'Y').to_euler()
        scene.camera = cam
        sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
        sun.data.energy = 3
        sun.rotation_euler = (math.radians(45), 0, math.radians(30))
        scene.collection.objects.link(sun)
        scene.render.filepath = os.path.join(OUT, 'preview_' + out_name + '.png')
        bpy.ops.render.render(write_still=True)

print('=== REPORT ===')
for line in report:
    print(line)
