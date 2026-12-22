#!/usr/bin/env bash
# 家具・猫グッズの素材を、ゲームで使える形にして public に置くスクリプト
#
# 使い方（games/neko-iyashi で、Git Bash から）： bash tools/prep-props.sh
#
# 1. 猫グッズ（Cats Family の付属品）… Blender で GLB に変換 → 圧縮 → 暗号化して public/models/acc/*.bin
#    （購入したモデルなので、猫の本体と同じく暗号化してから公開する）
# 2. Poly Haven のモデル（CC0）… 圧縮して public/models/decor/*.glb
# 3. Poly Haven の布・木のテクスチャ（CC0）… 512px の webp にして public/textures/*.webp
set -e
cd "$(dirname "$0")/.."

BLENDER="C:/Program Files/Blender Foundation/Blender 3.1/blender.exe"
ACC_SRC="$(pwd)/assets-src/x/acc/a"
WORK="$(pwd)/assets-src/props"

# ---- 1. 猫グッズ ----
if [ ! -f "$WORK/cat_tower.glb" ]; then
  "$BLENDER" -b -P tools/blender-props.py -- "$ACC_SRC" "$WORK"
fi
mkdir -p "$WORK/opt" public/models/acc
for n in cat_tower cat_house scratch_post cat_sofa cat_bed ball ball_hole mouse cat_toy bowls carrier; do
  case $n in ball|ball_hole|mouse|bowls) size=512 ;; *) size=1024 ;; esac
  npx --yes @gltf-transform/cli optimize "$WORK/$n.glb" "$WORK/opt/$n.glb" \
    --compress meshopt --texture-compress webp --texture-size $size --simplify false > /dev/null
  node tools/pack-model.mjs "$WORK/opt/$n.glb" "acc/$n"
done

# ---- 2. Poly Haven のモデル ----
mkdir -p public/models/decor
for n in potted_plant_01 potted_plant_02 throw_pillows_01 wicker_basket_01; do
  npx --yes @gltf-transform/cli optimize "assets-src/polyhaven/models/$n/${n}_1k.gltf" "public/models/decor/$n.glb" \
    --compress meshopt --texture-compress webp --texture-size 512 > /dev/null
  echo "public/models/decor/$n.glb"
done

# ---- 3. テクスチャ ----
mkdir -p public/textures
python - <<'EOF'
from PIL import Image, ImageOps, ImageStat
import glob, os
# 布の色は元の写真では青や緑なので、白黒にして明るさをそろえる（色はゲームの中で付ける）
FABRIC = ('rough_linen', 'stretch_poplin', 'knitted_fleece', 'wool_boucle')
for f in glob.glob('assets-src/polyhaven/tex/*/*_1k.jpg'):
    name = os.path.basename(f).replace('_1k.jpg', '').replace('_nor_gl', '_nor')
    im = Image.open(f).convert('RGB').resize((512, 512), Image.LANCZOS)
    if name.endswith('_diff') and name[:-5] in FABRIC:
        g = ImageOps.grayscale(im)
        mean = ImageStat.Stat(g).mean[0]
        sd = ImageStat.Stat(g).stddev[0]
        k = min(1.0, 28 / max(sd, 1))  # 模様のこさを控えめに
        g = g.point(lambda v: max(0, min(255, round(215 + (v - mean) * k))))
        im = g.convert('RGB')
    im.save(f'public/textures/{name}.webp', quality=82)
    print('public/textures/' + name + '.webp')
EOF
