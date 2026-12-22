# 体格ちがいの猫（太め・細め・のら・子猫）を、毛柄の画像なしで書き出すBlender用スクリプト
# 使い方:
#   blender -b --factory-startup --python tools/blender-body.py -- <入力.fbx(絶対パス)> <出力.glb(絶対パス)> [anim]
# 大人の4体型は骨がまったく同じなので、動きは cat.bin のものを共有する（形だけ書き出す）
# 子猫は骨の長さが違うので、最後に anim を付けて動きも一緒に書き出す
import bpy, sys, re, os
args = sys.argv[sys.argv.index('--')+1:]
fbx, out = args[0], args[1]
with_anim = len(args) > 2
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'blender-export.py'), encoding='utf-8').read()
KEEP = re.search(r'KEEP = """(.*?)"""', src, re.S).group(1).split()
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=fbx)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
mesh = next(o for o in bpy.data.objects if o.type == 'MESH')
arm.animation_data_create()
arm.animation_data.action = None
for t in list(arm.animation_data.nla_tracks): arm.animation_data.nla_tracks.remove(t)
for a in list(bpy.data.actions):
    short = a.name.split('|')[-1]
    if with_anim and short in KEEP:
        tr = arm.animation_data.nla_tracks.new(); tr.name = short
        st = tr.strips.new(short, int(a.frame_range[0]), a); st.name = short
        tr.mute = True
    else:
        bpy.data.actions.remove(a)
for pb in arm.pose.bones: pb.matrix_basis.identity()
m = mesh.data.materials[0]
nt = m.node_tree
for n in list(nt.nodes): nt.nodes.remove(n)
o = nt.nodes.new('ShaderNodeOutputMaterial'); b = nt.nodes.new('ShaderNodeBsdfPrincipled')
nt.links.new(b.outputs[0], o.inputs[0])
b.inputs['Metallic'].default_value = 0
m.blend_method = 'CLIP'; m.alpha_threshold = 0.5; m.use_backface_culling = True
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_animations=with_anim, export_nla_strips=with_anim,
    export_force_sampling=True, export_frame_step=1, export_apply=False, export_skins=True, export_morph=False, export_def_bones=False)
print('DONE', os.path.basename(out))
