# 猫と癒し

ペットカメラ越しに部屋の猫を眺める、スマホ向けの3D癒しゲームです。
猫は現実の時刻に合わせて過ごし、部屋の明るさも朝・昼・夕方・夜で変わります。

遊ぶ: https://qyubun.github.io/neko-iyashi/

## 開発

```
npm install
npm run dev        # PCで確認
npm run dev:phone  # 同じWi-FiのスマホでもURLを開ける
```

確認用のURLオプション: `?debug`（猫の状態を表示）、`?hour=21`（時刻を指定して試す）

使っているもの: Vite / Three.js（JavaScript）

## 猫モデルについて

- 猫は CGTrader で購入した「Cats Family」（作者 billl90）を使っています（Royalty Free License）。
- 規約で「遊ぶ人がモデルを取り出せないようにする対策」が求められているため、公開しているのは暗号化した `public/models/cat.bin` だけです。元のファイルは `assets-src/`（Gitに入れない）に置きます。
- 作り直す手順
  1. `python tools/prep-textures.py <テクスチャのフォルダ> assets-src/x/prep 6`
  2. `blender -b --factory-startup --python tools/blender-export.py -- <Cat_Simple_anim_IP.fbx> <prepフォルダ> albedo.png assets-src/x/cat.glb`
  3. `npx @gltf-transform/cli optimize assets-src/x/cat.glb assets-src/x/cat.opt.glb --compress meshopt --texture-compress webp --texture-size 2048 --simplify false`
  4. `node tools/pack-model.mjs assets-src/x/cat.opt.glb cat`
- 動きの確認ページ（開発時のみ）：`npm run dev` のあと http://localhost:5173/tools/viewer.html

## 音について

- 鳴き声・ゴロゴロ・鳥・虫の録音は [BigSoundBank](https://bigsoundbank.com)（Joseph SARDIN）の素材で、すべて CC0（パブリックドメイン）。表記は必須ではないが、感謝をこめて記載する。
  - 使用素材：Cat purring #2 / Small mewing of a cat / Little meow of a cat / Meow cat #2・#13・#14 / Evening birds / Robin #1 / Field cricket
- カリカリ食べる音・着地の音・部屋の空気の音は、プログラム（`src/sound.js`）で作っている。
- 作り直し方：素材の `.ogg` を `assets-src/sounds/`（Gitには入らない）に置いて `sh tools/prep-sounds.sh` を実行すると、`public/sounds/` に切り出した MP3 ができる。

## 家具・猫グッズについて

- 猫グッズ（キャットタワー・猫ハウス・爪とぎ・猫用ソファ・猫用ベッド・キャリー・ごはん皿・ボール・ネズミなど）は、購入した Cats Family に付いている付属品のモデル。猫の本体と同じく、暗号化した `public/models/acc/*.bin` として公開している。
- 観葉植物・クッション・かごのモデルと、ソファ・ベッド・テーブル・本棚・カーテンに貼っている布と木のテクスチャは [Poly Haven](https://polyhaven.com) の素材で、すべて CC0（パブリックドメイン）。表記は必須ではないが、感謝をこめて記載する。
  - モデル：Potted Plant 01・02 / Throw Pillows 01 / Wicker Basket 01
  - テクスチャ：Rough Linen / Stretch Poplin / Knitted Fleece / Wool Boucle / Oak Veneer 01
- ソファ・ベッド・テーブル・本棚・カーテン・縁側の形は、プログラム（`src/furniture.js`、`src/garden.js`）で作っている。
- 作り直し方：Poly Haven の素材を `assets-src/polyhaven/`、付属品を `assets-src/x/acc/a/`（どちらも Git には入らない）に置いて `bash tools/prep-props.sh` を実行する。

## おもちゃと遊び

- 床のおもちゃ（ボール・穴あきボール・ネズミ・毛糸玉・ねこじゃらし）は `src/toys.js`。ボールは転がり、ネズミはすべり、壁や家具に当たると跳ね返る。毛糸玉とねこじゃらしはプログラムで作っている（ねこじゃらしの糸は、点をつないだひもの計算で揺れる）。
- 猫の遊び方（近づく → 身を低くして狙う → 飛びかかる → 前足で叩く → 追いかける）は `src/catPlay.js`。
- 「遊ぶ」ボタンを押すと、画面をなぞってねこじゃらしを振れる（`src/wandPlay.js`）。房をつかまえると、なつき度が少し上がる。
