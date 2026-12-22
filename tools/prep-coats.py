# 遊びに来る猫の毛柄（色・凹凸・ざらつき）を縮めて webp にする（Python + Pillow）
# 使い方: python tools/prep-coats.py <テクスチャのフォルダ> <出力フォルダ>
#   → 出力フォルダに 毛柄の名前.webp と、体型ごとの 体型_n.webp（凹凸）・体型_r.webp（ざらつき）ができる
#   最後に node tools/pack-model.mjs で暗号化して public/models/coats/ に置く（tools/prep-cats.sh がまとめて行う）
import sys, os
from concurrent.futures import ThreadPoolExecutor
from PIL import Image, ImageChops
T, O = sys.argv[1], sys.argv[2]
os.makedirs(O, exist_ok=True)
COATS = {  # 名前: (色の画像, 影の画像)
    'simple_black': ('CatSimple_Albedo_1', 'CatSimple_AO'), 'simple_white': ('CatSimple_Albedo_2', 'CatSimple_AO'),
    'simple_tuxedo': ('CatSimple_Albedo_3', 'CatSimple_AO'), 'simple_orange': ('CatSimple_Albedo_5', 'CatSimple_AO'),
    'fat_cow': ('CatFat_Albedo_3', 'CatFat_AO'), 'fat_orange': ('CatFat_Albedo_5', 'CatFat_AO'),
    'skinny_cream': ('CatSkinny_Albedo_1', 'CatSkinny_AO'), 'skinny_brown': ('CatSkinny_Albedo_2', 'CatSkinny_AO'),
    'stray_tortie': ('CatStray_Albedo_5', 'CatStray_AO'), 'stray_tabby': ('CatStray_Albedo_3', 'CatStray_AO'),
    'kitten_cow': ('KittenSimple_Albedo3', 'KittenSimple_AO'), 'kitten_orange': ('KittenSimple_Albedo4', 'KittenSimple_AO'),
}
MAPS = {'simple': ('CatSimple_Normal', 'CatSimple_Roughness'), 'fat': ('CatFat_Normal', 'CatFat_Roughness'),
        'skinny': ('CatSkinny_Normal', 'CatSkinny_Roughness'), 'stray': ('CatStray_Normal_5', 'CatStray_Roughness_5'),
        'kitten': ('KittenSimple_Normal', 'KittenSimple_Roughness')}
op = lambda n: Image.open(os.path.join(T, n + '.png'))
def coat(kv):
    name, (alb, ao) = kv
    a = op(alb).convert('RGBA').resize((1024, 1024), Image.LANCZOS)
    s = op(ao).convert('L').resize((1024, 1024), Image.LANCZOS).point(lambda v: int(255 - (255 - v) * 0.6))
    rgb = ImageChops.multiply(a.convert('RGB'), Image.merge('RGB', (s, s, s)))
    Image.merge('RGBA', (*rgb.split(), a.split()[3])).save(os.path.join(O, name + '.webp'), quality=84, exact=True)
def maps(kv):
    body, (n, r) = kv
    op(n).convert('RGB').resize((1024, 1024), Image.LANCZOS).save(os.path.join(O, body + '_n.webp'), quality=82)
    op(r).convert('L').resize((512, 512), Image.LANCZOS).convert('RGB').save(os.path.join(O, body + '_r.webp'), quality=75)
with ThreadPoolExecutor(4) as ex:
    list(ex.map(coat, COATS.items())); list(ex.map(maps, MAPS.items()))
print('ok')
