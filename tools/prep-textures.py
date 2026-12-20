# 猫モデルのテクスチャ下ごしらえ（Python + Pillow）
# 使い方: python tools/prep-textures.py <テクスチャのフォルダ> <出力フォルダ> <色番号1〜6>
# 色番号 6 = 茶トラ（キジトラ）。AO（影）を色に焼き込み、大きさをスマホ向けに縮める
import sys, os
from PIL import Image, ImageChops
T, O, col = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(O, exist_ok=True)
alb = Image.open(os.path.join(T, f'CatSimple_Albedo_{col}.png')).convert('RGBA')
ao = Image.open(os.path.join(T, 'CatSimple_AO.png')).convert('L')
ao = ao.point(lambda v: int(255 - (255 - v) * 0.6))  # AOを6割の強さで焼き込む
rgb = ImageChops.multiply(alb.convert('RGB'), Image.merge('RGB', (ao, ao, ao)))
r, g, b = rgb.split(); a = alb.split()[3]
Image.merge('RGBA', (r, g, b, a)).resize((2048, 2048), Image.LANCZOS).save(os.path.join(O, 'albedo.png'))
Image.open(os.path.join(T, 'CatSimple_Roughness.png')).convert('L').resize((1024, 1024), Image.LANCZOS).convert('RGB').save(os.path.join(O, 'rough.png'))
Image.open(os.path.join(T, 'CatSimple_Normal.png')).convert('RGB').resize((1024, 1024), Image.LANCZOS).save(os.path.join(O, 'normal.png'))
print('ok')
