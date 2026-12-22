#!/bin/bash
# 遊びに来る猫の「体型」と「毛柄」を圧縮・暗号化して public/models に置く
# 先に tools/blender-body.py で assets-src/x/body/*.glb を作っておく
set -e
cd "$(dirname "$0")/.."
OPT="--compress meshopt --simplify false --flatten false --join false --instance false --palette false --prune-attributes false"
python tools/prep-coats.py assets-src/x/tex/texture assets-src/x/coats &
for pair in CatFat:fat CatSkinny:skinny CatStray:stray Kitten:kitten; do
  ( npx @gltf-transform/cli optimize "assets-src/x/body/${pair%%:*}.glb" "assets-src/x/body/${pair##*:}.opt.glb" $OPT >/dev/null ) &
done
wait
mkdir -p public/models/body public/models/coats
for b in fat skinny stray kitten; do node tools/pack-model.mjs "assets-src/x/body/$b.opt.glb" "body/$b"; done
for f in assets-src/x/coats/*.webp; do node tools/pack-model.mjs "$f" "coats/$(basename "$f" .webp)" >/dev/null; done
