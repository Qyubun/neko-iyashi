// 部屋の家具と猫グッズを置くファイル
//
// ・人の家具（ソファ・ベッド・テーブル・本棚・カーテン）… 形はプログラムで作り、
//   布や木の質感は写真から作られた無料テクスチャ（Poly Haven / CC0）を貼る
// ・小物（観葉植物・クッション・かご）… Poly Haven の無料モデル（CC0）
// ・猫グッズ（キャットタワー・爪とぎ・猫用ベッドなど）… 購入した Cats Family の付属品（暗号化して読み込む）
//
// 置き場所の決め方
//   item(x, z, rot) で「家具ごとの座標」を作り、家具の形や猫が乗る位置はその中の座標で書く
//   （家具を動かしたり回したりしても、猫が乗る位置が一緒について来る）
//   家具の中の座標：正面が +z、右が +x（rot だけ回して部屋に置く）
//
// perches（猫が飛び乗れる場所）の書き方
//   id      … 名前
//   zone    … 'inside'（部屋）か 'garden'（庭）
//   base    … 床のどこから飛び乗るか（下の段から乗る場所では書かない）
//   top     … 着地する点（y が高さ）
//   face    … 飛び乗るときに向く方向（ラジアン。0 が +z、π/2 が +x）
//   faceTop … 乗ったあとに向き直る方向（書かなければそのまま）
//   clear   … 飛ぶときの山の高さ（ふちを越えるのに必要な分）
//   actions … 乗ったあとにすること（重み）
//   next    … さらに上の段（あれば、ときどきそこへ飛び乗る）
//   down    … 降りるときに着地する点
//   downTo  … 降りた先が別の段なら、その id
//
// spots（床の上で猫が好んで行く場所）
//   pos … 行く場所  face … 向き  action … そこですること  name … 表示用の名前

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { loadPackedModel, loadModel } from './catModel.js';

const BASE = import.meta.env.BASE_URL;
const texLoader = new THREE.TextureLoader();
const texCache = new Map();

// 写真から作った布・木のテクスチャ（色・凹凸・ざらつきの3枚）で材質を作る
//   name … public/textures の名前  repeat … 1mあたりの繰り返し回数  color … 色味（白でそのまま）
function pbr(name, { repeat = 1, color = '#ffffff', roughness = 1, normal = 1 } = {}) {
  const load = (suffix, srgb) => {
    const key = `${name}_${suffix}`;
    if (!texCache.has(key)) {
      const t = texLoader.load(`${BASE}textures/${key}.webp`);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 4;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      texCache.set(key, t);
    }
    const t = texCache.get(key).clone();
    t.repeat.set(repeat, repeat);
    return t;
  };
  return new THREE.MeshStandardMaterial({
    map: load('diff', true),
    normalMap: load('nor', false),
    normalScale: new THREE.Vector2(normal, normal),
    roughnessMap: load('rough', false),
    roughness,
    color,
  });
}

// 家具ごとの座標 → 部屋の座標 に直す道具
function item(x, z, rot = 0) {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  return {
    x, z, rot,
    // 家具の中の点 (lx, ly, lz) → 部屋の点
    p: (lx, ly, lz) => new THREE.Vector3(x + lx * c + lz * s, ly, z - lx * s + lz * c),
    // 家具の中の向き → 部屋の向き
    a: (angle) => angle + rot,
    // 家具の中の四角い範囲 → 部屋の中で猫が入れない四角（回してもはみ出さないよう外側を囲む）
    block(x0, x1, z0, z1, pad = 0.04, h = 0.5) {
      const pts = [[x0, z0], [x1, z0], [x0, z1], [x1, z1]].map(([a, b]) => this.p(a, 0, b));
      return {
        minX: Math.min(...pts.map((v) => v.x)) - pad,
        maxX: Math.max(...pts.map((v) => v.x)) + pad,
        minZ: Math.min(...pts.map((v) => v.z)) - pad,
        maxZ: Math.max(...pts.map((v) => v.z)) + pad,
        h, // 上の面の高さ（ジャンプの途中でぶつからないか調べるのに使う）
      };
    },
  };
}

// ---- 家具の置き場所（部屋は x=-2.5〜2.5、z=-2〜4。z=-2 が窓のある壁）----
const AT = {
  sofa: item(-2.03, -0.05, Math.PI / 2), // 左の壁ぎわ、部屋の方を向く
  table: item(-0.72, -0.05, Math.PI / 2), // ソファの前のローテーブル
  bed: item(-1.79, 2.96, Math.PI), // 手前左、頭を手前の壁につける
  shelf: item(2.33, 1.0, -Math.PI / 2), // 右の壁ぎわの本棚
  tower: item(1.98, -1.42, -Math.PI / 2), // 右奥（窓のそば）のキャットタワー
  scratch: item(2.05, 0.05, -Math.PI / 2), // 右の壁ぎわの爪とぎ
  catSofa: item(-1.75, -1.55, 0.9), // 窓の近く、ソファの横の猫用ソファ
  catBed: item(-0.62, 3.55, Math.PI - 0.25), // ベッドの横の猫用ベッド
  house: item(1.9, 2.25, -Math.PI / 2), // 手前右の猫ハウス
  carrier: item(0.95, 3.6, Math.PI - 0.15), // 手前の壁ぎわのキャリー（入口は部屋の方）
  bowls: item(0.15, 3.72, Math.PI), // ごはん皿と水入れ
  cushion: item(0.12, -1.6, 0), // 窓ぎわのクッション
  basket: item(-2.12, 1.5, 0.3), // ソファとベッドのあいだのかご
  toyTrack: item(-0.5, 1.55, 0.4), // ボールが回るおもちゃ
};

export function createFurniture() {
  const group = new THREE.Group();
  const obstacles = [];
  const perches = [];
  const spots = [];
  const updaters = []; // 毎フレーム動かすもの（カーテンなど）

  // 家具の部品を作って置く（at の座標で、家具の中の位置 pos に）
  const part = (parent, geo, mat, pos, rot = [0, 0, 0]) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos);
    m.rotation.set(...rot);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const place = (at) => {
    const g = new THREE.Group();
    g.position.set(at.x, 0, at.z);
    g.rotation.y = at.rot;
    group.add(g);
    return g;
  };
  // 角の丸い箱（幅・高さ・奥行き・丸み）
  const rbox = (w, h, d, r = 0.03) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2));

  // 材質
  const linen = pbr('rough_linen', { repeat: 2.2, color: '#c9c2b6', normal: 0.8 }); // ソファの麻
  const linenDark = pbr('rough_linen', { repeat: 2.2, color: '#a8a195', normal: 0.8 });
  const oak = pbr('oak_veneer_01', { repeat: 1.2, color: '#f0e2cc', normal: 0.5 }); // 明るいオーク
  const sheet = pbr('stretch_poplin', { repeat: 2.5, color: '#f3f1ec', normal: 0.6 }); // 白いシーツ
  const duvet = pbr('stretch_poplin', { repeat: 2.5, color: '#d9dfe3', normal: 0.6 }); // 薄い青灰の掛け布団
  const fleece = pbr('knitted_fleece', { repeat: 2.5, color: '#d8b994', normal: 1 }); // からし色のニット
  const boucle = pbr('wool_boucle', { repeat: 3, color: '#efe8dc', normal: 1 }); // クッション（千鳥格子）
  const metal = new THREE.MeshStandardMaterial({ color: '#2f2f30', roughness: 0.45, metalness: 0.6 });

  // ===== ソファ（3人がけ、幅2m）=====
  {
    const at = AT.sofa;
    const g = place(at);
    const W = 2.0;
    const D = 0.9;
    for (const x of [-0.92, 0.92]) for (const z of [-0.36, 0.36]) part(g, new THREE.CylinderGeometry(0.018, 0.014, 0.1, 8), oak, [x, 0.05, z]);
    part(g, rbox(W, 0.22, D, 0.04), linenDark, [0, 0.2, 0]); // 土台
    part(g, rbox(0.16, 0.36, D, 0.06), linen, [-W / 2 + 0.08, 0.42, 0]); // ひじ掛け
    part(g, rbox(0.16, 0.36, D, 0.06), linen, [W / 2 - 0.08, 0.42, 0]);
    part(g, rbox(W - 0.04, 0.46, 0.2, 0.06), linenDark, [0, 0.54, -D / 2 + 0.1]); // 背もたれ
    for (const x of [-0.42, 0.42]) {
      part(g, rbox(0.82, 0.14, 0.66, 0.05), linen, [x, 0.38, 0.1]); // 座面クッション（上面 0.45）
      part(g, rbox(0.8, 0.4, 0.17, 0.07), linen, [x, 0.6, -0.22], [-0.18, 0, 0]); // 背クッション
    }
    obstacles.push(at.block(-W / 2, W / 2, -D / 2, D / 2, 0.04, 0.45));
    perches.push(
      {
        id: 'sofa', zone: 'inside', base: at.p(0.3, 0, 0.72), top: at.p(0.3, 0.45, 0.12),
        face: at.a(Math.PI), faceTop: at.a(0.35), clear: 0.12,
        actions: { sleep: 3, sit: 2, groom: 1 }, next: 'sofaBack', down: at.p(0.35, 0, 0.74), spread: 0.12,
      },
      {
        // ソファのもう片方の席（2匹で並んで座れる）
        id: 'sofa2', name: 'ソファ', zone: 'inside', base: at.p(-0.35, 0, 0.72), top: at.p(-0.12, 0.45, 0.14),
        face: at.a(Math.PI - 0.3), faceTop: at.a(-0.3), clear: 0.12,
        actions: { sleep: 2, sit: 2, groom: 1 }, down: at.p(-0.3, 0, 0.74), buddy: 'sofa',
      },
      {
        // 背もたれの上（細いところを歩いて、外を眺める）
        id: 'sofaBack', zone: 'inside', top: at.p(-0.35, 0.8, -0.36),
        face: at.a(Math.atan2(-0.65, -0.48)), faceTop: at.a(Math.PI / 2 + 0.25), clear: 0.1, next: 'camShelf2',
        actions: { sit: 2, idle: 1, sleep: 1 }, down: at.p(-0.2, 0.45, 0.12), downTo: 'sofa',
      },
    );
    // クッション（Poly Haven のモデル）
    addModel(g, 'models/decor/throw_pillows_01.glb', { pos: [-0.6, 0.45, -0.05], rot: 0.1, width: 0.95 });
  }

  // ===== ローテーブル（オーク、1m × 0.55m、高さ0.4m）=====
  {
    const at = AT.table;
    const g = place(at);
    part(g, rbox(1.0, 0.035, 0.55, 0.01), oak, [0, 0.385, 0]); // 天板
    part(g, rbox(0.92, 0.02, 0.47, 0.005), oak, [0, 0.12, 0]); // 下の棚
    for (const x of [-0.46, 0.46]) for (const z of [-0.24, 0.24]) part(g, new THREE.BoxGeometry(0.035, 0.37, 0.035), oak, [x, 0.185, z]);
    // 天板の上の小物：本と、マグカップ
    part(g, new THREE.BoxGeometry(0.22, 0.03, 0.16), new THREE.MeshStandardMaterial({ color: '#5d7a8c', roughness: 0.8 }), [0.28, 0.418, 0.05], [0, 0.2, 0]);
    part(g, new THREE.CylinderGeometry(0.04, 0.035, 0.09, 16), new THREE.MeshStandardMaterial({ color: '#f1ede4', roughness: 0.3 }), [-0.3, 0.448, -0.08]);
    obstacles.push(at.block(-0.5, 0.5, -0.28, 0.28, 0.04, 0.403));
    perches.push({
      id: 'table', zone: 'inside', base: at.p(-0.1, 0, 0.75), top: at.p(-0.05, 0.403, 0.02),
      face: at.a(Math.PI), faceTop: at.a(-Math.PI / 2 + 0.4), clear: 0.12,
      actions: { sit: 3, groom: 2, idle: 1 }, down: at.p(-0.1, 0, 0.8), spread: 0.08,
    });
  }

  // ===== ベッド（幅1.4m × 長さ2m）=====
  {
    const at = AT.bed;
    const g = place(at);
    for (const x of [-0.68, 0.68]) for (const z of [-0.98, 0.98]) part(g, new THREE.BoxGeometry(0.05, 0.12, 0.05), oak, [x, 0.06, z]);
    part(g, rbox(1.46, 0.2, 2.04, 0.015), oak, [0, 0.2, 0]); // 木の枠
    part(g, rbox(1.4, 0.22, 1.96, 0.06), sheet, [0, 0.39, 0]); // マットレス（上面 0.5）
    part(g, rbox(1.46, 0.08, 1.45, 0.04), duvet, [0, 0.52, 0.27]); // 掛け布団
    part(g, rbox(0.04, 0.24, 1.42, 0.02), duvet, [-0.73, 0.42, 0.27]); // 掛け布団の垂れた横
    part(g, rbox(0.04, 0.24, 1.42, 0.02), duvet, [0.73, 0.42, 0.27]);
    part(g, rbox(1.5, 0.05, 0.5, 0.025), fleece, [0, 0.575, 0.72]); // 足元のブランケット
    part(g, rbox(0.04, 0.2, 0.5, 0.02), fleece, [-0.76, 0.48, 0.72]);
    part(g, rbox(0.04, 0.2, 0.5, 0.02), fleece, [0.76, 0.48, 0.72]);
    for (const x of [-0.33, 0.33]) part(g, rbox(0.58, 0.13, 0.36, 0.06), sheet, [x, 0.565, -0.74], [0.25, 0, 0]); // 枕
    part(g, rbox(1.46, 0.95, 0.05, 0.015), oak, [0, 0.475, -1.0]); // ヘッドボード
    obstacles.push(at.block(-0.75, 0.75, -1.03, 1.03, 0.04, 0.6));
    perches.push({
      // 部屋側（家具の中では -x 側）から飛び乗り、足元のブランケットの上でくつろぐ
      id: 'bed', zone: 'inside', base: at.p(-1.18, 0, 0.45), top: at.p(-0.35, 0.6, 0.5),
      face: at.a(Math.PI / 2), faceTop: at.a(0.5), clear: 0.12,
      actions: { sleep: 5, groom: 2, sit: 1 }, down: at.p(-1.2, 0, 0.55), spread: 0.15,
    }, {
      // ベッドのまん中（先に寝ている猫のとなり）
      id: 'bed2', name: 'ベッド', zone: 'inside', base: at.p(-1.18, 0, 0.05), top: at.p(-0.3, 0.565, 0.12),
      face: at.a(Math.PI / 2), faceTop: at.a(0.9), clear: 0.12,
      actions: { sleep: 4, groom: 2, sit: 1 }, down: at.p(-1.2, 0, 0.1), buddy: 'bed',
    });
  }

  // ===== 本棚（オーク、幅0.9m・高さ0.95m）=====
  {
    const at = AT.shelf;
    const g = place(at);
    const W = 0.9;
    const H = 0.95;
    const D = 0.32;
    part(g, new THREE.BoxGeometry(0.025, H, D), oak, [-W / 2 + 0.0125, H / 2, 0]);
    part(g, new THREE.BoxGeometry(0.025, H, D), oak, [W / 2 - 0.0125, H / 2, 0]);
    part(g, new THREE.BoxGeometry(W, 0.012, D), oak, [0, H / 2, -D / 2 + 0.006]); // 背板（裏側）
    for (const y of [0.03, 0.33, 0.63, H - 0.0125]) part(g, new THREE.BoxGeometry(W, 0.025, D), oak, [0, y, 0]);
    // 本（高さ・厚み・色をばらばらにして並べる）
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const bookColors = ['#7b4b3a', '#3e5f6f', '#c9b28a', '#5b6e4a', '#8c8c86', '#a3533f', '#2f3d55', '#d8d1c4'];
    for (const shelfY of [0.0425, 0.3425]) {
      let x = -W / 2 + 0.04;
      while (x < W / 2 - 0.12) {
        const t = 0.025 + rnd() * 0.03;
        const h = 0.18 + rnd() * 0.08;
        const mat = new THREE.MeshStandardMaterial({ color: bookColors[Math.floor(rnd() * bookColors.length)], roughness: 0.8 });
        const lean = x > W / 2 - 0.25 && rnd() < 0.5 ? 0.25 : 0;
        part(g, new THREE.BoxGeometry(t, h, 0.2 + rnd() * 0.05), mat, [x + t / 2, shelfY + h / 2, 0.01], [0, 0, lean]);
        x += t + 0.002;
        if (lean) break;
      }
    }
    // いちばん上の段にはかごと小さな鉢
    addModel(g, 'models/decor/wicker_basket_01.glb', { pos: [0.05, 0.645, 0.02], width: 0.42 });
    addModel(g, 'models/decor/potted_plant_01.glb', { pos: [0.3, H, 0.02], height: 0.36 });
    obstacles.push(at.block(-W / 2, W / 2, -D / 2, D / 2, 0.04, 1.3));
  }

  // ===== カーテン（窓の両側。開いた窓から入る風でゆれる）=====
  {
    const rail = part(group, new THREE.CylinderGeometry(0.012, 0.012, 2.4, 10), metal, [0.55, 2.2, -1.9], [0, 0, Math.PI / 2]);
    rail.castShadow = false;
    const cloth = pbr('rough_linen', { repeat: 2, color: '#f4efe6', normal: 0.6 });
    cloth.side = THREE.DoubleSide;
    // x0〜x1 の幅に、ひだを寄せたカーテン。windy は開いた所に近いほど大きくゆれる
    const curtain = (x0, x1, pleats, windy, phase) => {
      const w = x1 - x0;
      const h = 2.17;
      const geo = new THREE.PlaneGeometry(w, h, Math.round(pleats * 4), 14);
      const pos = geo.attributes.position;
      const rest = Float32Array.from(pos.array);
      const m = part(group, geo, cloth, [(x0 + x1) / 2, h / 2 + 0.01, -1.88]);
      updaters.push((t) => {
        for (let i = 0; i < pos.count; i++) {
          const x = rest[i * 3];
          const y = rest[i * 3 + 1];
          const down = Math.max(0, (h / 2 - y) / h); // 0：上（レール）〜 1：下（誤差で負にならないように）
          const k = (x - -w / 2) / w; // 0：左端〜1：右端
          const pleat = Math.sin(k * pleats * Math.PI * 2) * 0.035; // ひだ
          // 風：いくつかの波を重ねて、自然なゆらぎにする
          const gust = 0.5 + 0.5 * Math.sin(t * 0.37 + phase) * Math.sin(t * 0.13 + phase * 2);
          const wave = Math.sin(t * 1.7 + k * 3 + down * 2 + phase) * 0.6 + Math.sin(t * 2.9 + k * 7 + phase) * 0.25;
          const sway = windy * gust * down ** 1.6;
          pos.setXYZ(i, x + sway * wave * 0.05, y, pleat + sway * (0.16 + wave * 0.08));
        }
        pos.needsUpdate = true;
        geo.computeVertexNormals();
      });
      return m;
    };
    curtain(-0.62, 0.2, 7, 0.45, 0); // 左：閉じたガラス戸の前に半分かかる
    curtain(1.22, 1.7, 6, 1, 1.7); // 右：開いた所のすぐ横に寄せてある（よくゆれる）
  }

  // ===== 窓ぎわのクッション（ひなたぼっこの場所）=====
  {
    const at = AT.cushion;
    const g = place(at);
    const c = part(g, new THREE.CylinderGeometry(0.3, 0.3, 0.08, 32), boucle, [0, 0.045, 0]);
    c.scale.set(1, 1, 0.85);
    part(g, new THREE.TorusGeometry(0.29, 0.03, 10, 32), boucle, [0, 0.05, 0], [Math.PI / 2, 0, 0]).scale.set(1, 0.85, 1);
    perches.push({
      id: 'cushion', zone: 'inside', base: at.p(0.05, 0, 0.62), top: at.p(0, 0.085, 0),
      face: at.a(Math.PI), faceTop: at.a(Math.PI / 2 + 0.3), clear: 0.06,
      actions: { sleep: 4, sit: 2, groom: 1 }, down: at.p(0.1, 0, 0.6),
    });
    obstacles.push(at.block(-0.3, 0.3, -0.26, 0.26, 0.02, 0.085));
  }

  // ===== 観葉植物（窓の左。大きな葉）=====
  {
    const g = place(item(-0.85, -1.68, 0.4));
    addModel(g, 'models/decor/potted_plant_02.glb', { pos: [0, 0, 0], height: 0.75 });
    obstacles.push({ minX: -1.12, maxX: -0.58, minZ: -1.95, maxZ: -1.41, h: 0.75 });
  }

  // ===== ソファとベッドのあいだのかご（中で丸まって寝る）=====
  {
    const at = AT.basket;
    const g = place(at);
    addModel(g, 'models/decor/wicker_basket_01.glb', { pos: [0, 0, 0], width: 0.56 });
    obstacles.push(at.block(-0.3, 0.3, -0.22, 0.22, 0.02, 0.2));
    perches.push({
      id: 'basket', zone: 'inside', base: at.p(0.75, 0, 0.1), top: at.p(0, 0.03, 0),
      face: at.a(-Math.PI / 2), faceTop: at.a(Math.PI / 2 + 0.6), clear: 0.28,
      actions: { sleep: 4, sit: 1 }, down: at.p(0.8, 0, 0.15),
    });
  }

  // ===== 猫グッズ（購入した付属品）=====
  // キャットタワー（高さ2m）
  {
    const at = AT.tower;
    addPacked(place(at), 'acc/cat_tower');
    obstacles.push(at.block(-0.42, 0.42, -0.42, 0.42, 0.04, 2.1));
    // 床 → 中段の台(1.11m) → いちばん上(2.01m)、または中段から上の箱の中へ
    perches.push(
      {
        id: 'tower1', zone: 'inside', base: at.p(0.12, 0, 1.0), top: at.p(0.15, 1.11, 0.3),
        face: at.a(Math.PI), faceTop: at.a(0.3), clear: 0.12,
        actions: { sit: 2, idle: 1, groom: 1 }, next: ['tower2', 'towerBox'], down: at.p(0.1, 0, 1.0),
      },
      {
        id: 'tower2', zone: 'inside', top: at.p(0.15, 2.01, -0.25),
        face: at.a(Math.PI), faceTop: at.a(0.2), clear: 0.12,
        actions: { sleep: 3, sit: 2 }, down: at.p(0.18, 1.11, 0.3), downTo: 'tower1',
      },
      {
        // 上の箱の中（入口は正面）。中で丸まって寝たり、顔だけ出して外を見たりする
        id: 'towerBox', zone: 'inside', top: at.p(0.15, 1.12, -0.12),
        face: at.a(Math.PI), faceTop: at.a(0), clear: 0.04,
        actions: { sleep: 3, sit: 2 }, down: at.p(0.15, 1.11, 0.32), downTo: 'tower1',
      },
    );
  }
  // 爪とぎ（ぶら下がったボールつき）
  {
    const at = AT.scratch;
    addPacked(place(at), 'acc/scratch_post');
    obstacles.push(at.block(-0.12, 0.12, -0.17, 0.12, 0.04, 0.7)); // 柱のまわりだけ（台は平らなので上を歩ける）
    // 柱の正面（台の上）に立って、前足で爪をとぐ
    spots.push({ name: '爪とぎ', pos: at.p(0, 0, 0.37), face: at.a(Math.PI), action: 'scratch' });
  }
  // 猫用ソファ
  {
    const at = AT.catSofa;
    addPacked(place(at), 'acc/cat_sofa');
    obstacles.push(at.block(-0.36, 0.4, -0.25, 0.25, 0.02, 0.3));
    perches.push({
      id: 'catSofa', zone: 'inside', base: at.p(0, 0, 0.75), top: at.p(-0.02, 0.15, 0),
      face: at.a(Math.PI), faceTop: at.a(Math.PI / 2), clear: 0.14,
      actions: { sleep: 4, sit: 1, groom: 1 }, down: at.p(0.05, 0, 0.75),
    });
  }
  // 猫用ベッド
  {
    const at = AT.catBed;
    addPacked(place(at), 'acc/cat_bed');
    obstacles.push(at.block(-0.38, 0.38, -0.27, 0.27, 0.02, 0.2));
    perches.push({
      id: 'catBed', zone: 'inside', base: at.p(0, 0, 0.72), top: at.p(0, 0.12, 0.02),
      face: at.a(Math.PI), faceTop: at.a(Math.PI / 2 + 0.4), clear: 0.18,
      actions: { sleep: 5, groom: 1 }, down: at.p(0.05, 0, 0.72),
    });
  }
  // 猫ハウス（中にもぐれる箱＋上に2つの台）
  {
    const at = AT.house;
    addPacked(place(at), 'acc/cat_house');
    obstacles.push(at.block(-0.68, 0.26, -0.5, 0.5, 0.04, 1.1));
    perches.push(
      {
        // 箱の中にもぐる（入口は正面）。顔を外に向けてのぞいたり、中で寝たりする
        id: 'houseIn', zone: 'inside', base: at.p(0.02, 0, 0.85), top: at.p(0.02, 0.035, 0.07),
        face: at.a(Math.PI), faceTop: at.a(0), clear: 0.05,
        actions: { sleep: 3, sit: 3 }, down: at.p(0.05, 0, 0.82),
      },
      {
        id: 'house1', zone: 'inside', base: at.p(0.05, 0, 0.9), top: at.p(0.02, 0.49, 0.05),
        face: at.a(Math.PI), faceTop: at.a(0.4), clear: 0.1,
        actions: { sit: 2, idle: 1, groom: 1 }, next: 'house2', down: at.p(0.1, 0, 0.85),
      },
      {
        id: 'house2', zone: 'inside', top: at.p(-0.45, 0.66, -0.25),
        face: at.a(Math.atan2(-0.47, -0.3)), faceTop: at.a(0.8), clear: 0.1,
        actions: { sit: 2, groom: 1 }, next: 'house3', down: at.p(-0.02, 0.49, 0.05), downTo: 'house1',
      },
      {
        id: 'house3', zone: 'inside', top: at.p(-0.45, 1.09, 0.22),
        face: at.a(0), faceTop: at.a(0.5), clear: 0.1,
        actions: { sleep: 2, sit: 2 }, down: at.p(-0.42, 0.66, -0.22), downTo: 'house2',
      },
    );
  }
  // キャリー
  {
    const at = AT.carrier;
    addPacked(place(at), 'acc/carrier');
    obstacles.push(at.block(-0.22, 0.22, -0.34, 0.34, 0.02, 0.45));
    perches.push({
      // 中に入って、入口の方を向いて丸まる
      id: 'carrier', zone: 'inside', base: at.p(0, 0, 0.8), top: at.p(0, 0.03, 0.02),
      face: at.a(Math.PI), faceTop: at.a(0), clear: 0.04,
      actions: { sleep: 3, sit: 2 }, down: at.p(0.03, 0, 0.8),
    });
  }
  // ごはん皿と水入れ
  {
    const at = AT.bowls;
    addPacked(place(at), 'acc/bowls');
    obstacles.push(at.block(-0.15, 0.15, -0.08, 0.08, 0.02, 0.06));
    // 右の器（家具の中では +x 側）が水入れ
    spots.push({ name: '水入れ', pos: at.p(0.065, 0, 0.33), face: at.a(Math.PI), action: 'drink' });
    spots.push({ name: 'ごはん皿', pos: at.p(-0.065, 0, 0.33), face: at.a(Math.PI), action: 'meal' });
    // 家具の角にほおをこすりつけて、においをつける場所
    spots.push({ name: 'ソファの角', pos: new THREE.Vector3(-1.3, 0, 1.05), face: -2.2, action: 'rub' });
    spots.push({ name: '本棚の角', pos: new THREE.Vector3(1.85, 0, 0.62), face: 1.2, action: 'rub' });
  }
  // ボールが回るおもちゃ
  {
    const at = AT.toyTrack;
    addPacked(place(at), 'acc/cat_toy');
    obstacles.push(at.block(-0.15, 0.15, -0.15, 0.15, 0.03, 0.12));
  }

  // ===== カメラのそばの壁棚（キャットステップ）=====
  // なついた猫が登ってきて、カメラをのぞきこんだり、つついたりする場所
  {
    const step = (x, y, z, w, d, rot = 0) => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      g.rotation.y = rot;
      group.add(g);
      part(g, rbox(w, 0.03, d, 0.012), oak, [0, -0.02, 0]);
      part(g, rbox(w - 0.06, 0.012, d - 0.06, 0.005), fleece, [0, -0.001, 0]); // すべり止めの布
      for (const k of [-1, 1]) part(g, new THREE.BoxGeometry(0.02, 0.14, d * 0.7), metal, [k * (w / 2 - 0.08), -0.1, d * 0.12]);
    };
    // 手前の壁：1段目 → カメラ01の下
    step(1.5, 1.0, 3.79, 0.6, 0.38);
    step(0.66, 1.66, 3.71, 0.28, 0.58);
    // 左の壁：カメラ02の下（ソファの背から登る）
    step(-2.27, 1.38, 1.36, 0.6, 0.42, -Math.PI / 2);
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    perches.push(
      {
        id: 'step1', name: '壁の棚', zone: 'inside', base: V(1.2, 0, 2.78), top: V(1.5, 1.005, 3.78), face: 0.15, faceTop: Math.PI - 0.4, clear: 0.12,
        actions: { sit: 2, idle: 1, groom: 1 }, next: 'camShelf1', down: V(1.2, 0, 2.78),
      },
      {
        id: 'camShelf1', name: 'カメラの前の棚', zone: 'inside', top: V(0.6, 1.665, 3.52), face: -1.4, faceTop: -0.2, clear: 0.1,
        actions: { sit: 2, camera: 3, lie: 1 }, down: V(1.42, 1.005, 3.78), downTo: 'step1',
      },
      {
        id: 'camShelf2', name: 'カメラの前の棚', zone: 'inside', top: V(-2.14, 1.385, 1.34), face: 0.2, faceTop: -0.35, clear: 0.1,
        actions: { sit: 2, camera: 3, lie: 1 }, down: AT.sofa.p(-0.35, 0.8, -0.36), downTo: 'sofaBack',
      },
    );
  }

  return {
    group,
    obstacles,
    perches,
    spots,
    update(t) {
      for (const f of updaters) f(t);
    },
  };
}

// ---- モデルを読み込んで、読み込めたら置く ----
function shadowAll(obj) {
  obj.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
}

// 購入した猫グッズ（暗号化してある）。大きさは猫と同じ縮尺のまま使う
function addPacked(parent, name) {
  loadPackedModel(name)
    .then((gltf) => {
      shadowAll(gltf.scene);
      parent.add(gltf.scene);
    })
    .catch((e) => console.warn(e));
}

// 無料素材。height（高さ）か width（横幅）に合わせて大きさをそろえ、底を pos の高さに置く
function addModel(parent, path, { pos = [0, 0, 0], rot = 0, height, width } = {}) {
  loadModel(path)
    .then((gltf) => {
      const obj = gltf.scene;
      shadowAll(obj);
      const box = new THREE.Box3().setFromObject(obj);
      const size = box.getSize(new THREE.Vector3());
      const s = height ? height / size.y : width ? width / Math.max(size.x, size.z) : 1;
      obj.scale.setScalar(s);
      const center = box.getCenter(new THREE.Vector3());
      obj.position.set(pos[0] - center.x * s, pos[1] - box.min.y * s, pos[2] - center.z * s);
      const holder = new THREE.Group();
      holder.rotation.y = rot;
      holder.add(obj);
      parent.add(holder);
    })
    .catch((e) => console.warn(e));
}
