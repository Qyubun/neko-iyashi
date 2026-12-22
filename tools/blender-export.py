# 猫モデルをFBXからGLBに変換するBlender用スクリプト（Blender 3.1で確認）
# 使い方:
#   blender -b --factory-startup --python tools/blender-export.py -- <入力.fbx> <下ごしらえ済みテクスチャのフォルダ> albedo.png <出力.glb>
# KEEP にあるクリップだけを残し、それぞれをglTFのアニメーションとして書き出す
import bpy, sys, os
args = sys.argv[sys.argv.index('--')+1:]
fbx, texdir, albedo, out = args
KEEP = """Idle_1 Idle_2 Idle_3 Idle_4 Idle_5 Idle_6 Idle_7 Idle_8
Walk_F_IP Walk_L_IP Walk_R_IP Trot_F_IP Run_F_IP Turn_L_IP Turn_R_IP Turn180_L_IP Turn180_R_IP
Sit_start Sit_loop_1 Sit_loop_2 Sit_loop_3 Sit_loop_4 Sit_end
Lie_side_start Lie_side_loop_1 Lie_side_loop_2 Lie_side_sleep_start Lie_side_sleep Lie_side_sleep_end Lie_side_end
Lie_belly_start Lie_belly_loop_1 Lie_belly_loop_2 Lie_belly_loop_3 Lie_belly_sleep_start Lie_belly_sleep Lie_belly_sleep_end Lie_belly_end
Trans_LieBelly_Sit Trans_LieSide_Sit Trans_Sit_LieBelly Trans_Sit_LieSide
Lick Scratching SharpenClaws_Horiz SharpenClaws_Vert Caress_idle Caress_sit Caress_lie
Eating Drinking EatDrink_start EatDrink_end CrouchIdle_start CrouchIdle_loop_1 CrouchIdle_loop_2 CrouchIdle_end Crouch_F_IP
JumpStart_Up JumpAir_up JumpUp1_end_IP JumpUp2_end_IP JumpUp3_end_IP JumpStart_Down_IP JumpAir_low JumpLand JumpPlace_IP
JumpAir_up_F JumpAir_high JumpAir_high_F JumpAir_low_F JumpAir_horiz JumpStart_F_IP JumpLand_F_IP JumpLand_Place JumpFw_IP JumpStart_place_IP
Attack_Crouch_IP Attack_down Attack_F Attack_L Attack_R Attack_Series Crouch_L_IP Crouch_R_IP CrouchTurn_L_IP CrouchTurn_R_IP
Run_L_IP Run_R_IP RunFast_F_IP RunFast_L_IP RunFast_R_IP JumpRun_IP
Combat_start Combat_loop Combat_end Co_attack_F Co_attack_L Co_attack_R Co_attack_Series Co_Hit_F Walk_B_IP Crouch_B_IP""".split()
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=fbx)
arm = next(o for o in bpy.data.objects if o.type=='ARMATURE')
mesh = next(o for o in bpy.data.objects if o.type=='MESH')
arm.animation_data_create()
arm.animation_data.action = None
for t in list(arm.animation_data.nla_tracks): arm.animation_data.nla_tracks.remove(t)
kept=0
for a in list(bpy.data.actions):
    short = a.name.split('|')[-1]
    if short in KEEP:
        tr = arm.animation_data.nla_tracks.new(); tr.name = short
        st = tr.strips.new(short, int(a.frame_range[0]), a); st.name = short
        tr.mute = True
        kept+=1
    else:
        bpy.data.actions.remove(a)
print('KEPT', kept, len(KEEP))
# material
m = mesh.data.materials[0]
nt = m.node_tree
for n in list(nt.nodes): nt.nodes.remove(n)
out_n = nt.nodes.new('ShaderNodeOutputMaterial'); bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
nt.links.new(bsdf.outputs[0], out_n.inputs[0])
def img(name, color=True):
    n = nt.nodes.new('ShaderNodeTexImage'); n.image = bpy.data.images.load(os.path.join(texdir,name))
    if not color: n.image.colorspace_settings.name='Non-Color'
    return n
a = img(albedo); nt.links.new(a.outputs['Color'], bsdf.inputs['Base Color']); nt.links.new(a.outputs['Alpha'], bsdf.inputs['Alpha'])
r = img('rough.png', False); nt.links.new(r.outputs['Color'], bsdf.inputs['Roughness'])
nm = img('normal.png', False); nmap = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(nm.outputs['Color'], nmap.inputs['Color']); nt.links.new(nmap.outputs['Normal'], bsdf.inputs['Normal'])
bsdf.inputs['Metallic'].default_value = 0; bsdf.inputs['Specular'].default_value = 0.3
m.blend_method = 'CLIP'; m.alpha_threshold = 0.5; m.use_backface_culling = True
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_animations=True, export_nla_strips=True,
    export_force_sampling=True, export_frame_step=1, export_image_format='AUTO', export_apply=False,
    export_skins=True, export_morph=False, export_def_bones=False)
print('DONE')
