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

## 操作

- 1本指でなぞる：カメラの向きを変える（猫の上から始めると、撫でる）
- 2本指：つまむとズーム、動かすと向きが変わる。PCはマウスのホイールでズーム
- 右の「＋」「−」でもズームできる。まんなかの倍率を押すと、向きもズームも元に戻る
- しくみは `src/viewControl.js`（指の操作）と `src/cameras.js`（カメラの動き）
- 「マップ」：間取り図からカメラを選んで切り替える。猫の居場所も出る（`src/map.js`）
- 「撮影」：今の画面を写真にして保存する（`src/photo.js`）。iPhone・iPad は「写真に保存」をもう一度押して、共有の画面から保存する
- 撫でられるのは、カメラから 2.7m 以内の猫だけ（`src/interaction.js` の `PET_REACH`）。遠い猫は「呼ぶ」で近くに来てもらう
- 右上の猫の名前を押すと、猫の一覧が開く（`src/catList.js`）。猫ごとのなつき度を見たり、首輪をつけたりできる

## なつき度と首輪

- なつき度は猫ごとに別々（`src/bond.js`）。人なつっこい猫ほど上がりやすい。
- 首輪をつけた猫は、帰らずにいつも家にいる。うちの猫のほかに3匹まで（`MAX_COLLARS`）。首輪の形は `src/collar.js`。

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
- 「遊ぶ」ボタンを押すと、画面をなぞってねこじゃらしを振れる（`src/wandPlay.js`）。届くのはカメラの近くだけ（`REACH` で変えられる）。房をつかまえると、なつき度が少し上がる。

## 猫の行動のしくみ

- `src/cat.js` … 体。姿勢の移り変わり、向き変え、ジャンプ（高さと距離から放物線を計算する）、視線。
- `src/catBrain.js` … 何をするかを決めて、歩く・跳ぶ・よける。
- `src/catMoves.js` … 購入した動きに上乗せする、プログラム製の動き（あくび・へそ天・おなか見せ・アンモニャイト・ふみふみ・お尻フリフリ・スリスリ・カメラなめ・撫でたときの反応）。
- `src/petZones.js` … 画面のどこを触ると、体のどこを撫でたことになるかの判定。
- `src/catMind.js` … 気分（眠い・空腹・のど・遊びたい・かまってほしい等）と記憶。最近した行動は選ばれにくいので、同じことをくり返さない。
- `src/navigate.js` … 家具をよける道さがし（A*）。
- `src/herd.js` … 猫の出入り（1〜6匹、1匹のことがいちばん多い）。塀を越えて、子猫は塀の穴から来る。
- `src/social.js` … 猫どうしの関わり（鼻であいさつ・なめ合い・追いかけっこ・にらみ合い）と仲のよさ。
- `src/catLooks.js` … 遊びに来る12匹の柄・体格・性格。
- 毛柄と体型の作り直し：`python tools/prep-coats.py`、`bash tools/prep-cats.sh`

### 参考にした資料

- 一日の活動の山（朝と夕方）: https://pmc.ncbi.nlm.nih.gov/articles/PMC9494968
- 行動ごとの時間の割合: https://pmc.ncbi.nlm.nih.gov/articles/PMC10814636
- 猫どうしの遊び: https://www.frontiersin.org/articles/10.3389/fvets.2021.712310/full
- 狩りの順番: https://www.petmd.com/cat/behavior/understanding-cats-predatory-sequence
- ゆっくりまばたき: https://ui.adsabs.harvard.edu/abs/2020NatSR..1016503H
- ジャンプ: https://peerj.com/articles/8007
- 仰向けの姿勢（写真）: https://commons.wikimedia.org/wiki/File:Sleeping_cat_on_her_back.jpg ほか、Wikimedia Commons の仰向けの猫の写真
