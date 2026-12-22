// モデル(.glb)を読み込むファイル
//
//   const gltf = await loadCat({ body: 'fat', coat: 'fat_cow' }); … 猫（体型と毛柄を選ぶ）
//   const gltf = await loadPackedModel('acc/cat_bed'); … 暗号化した猫グッズ(models/acc/cat_bed.bin)
//   const gltf = await loadModel('models/decor/potted_plant_01.glb'); … 暗号化していない無料素材
//   gltf.scene      … 形（メッシュ）
//   gltf.animations … 動き（アニメーションクリップ）の一覧
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { scramble } from './scramble.js';

const BASE = import.meta.env.BASE_URL;
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder); // 圧縮されたデータを展開する道具

// 暗号化されたファイルを読み込んで、元のデータに戻す
async function loadPacked(name) {
  const res = await fetch(`${BASE}models/${name}.bin`);
  if (!res.ok) throw new Error(`モデル ${name} を読み込めませんでした (${res.status})`);
  return scramble(new Uint8Array(await res.arrayBuffer()), name);
}

// 購入したモデル：暗号化された .bin を元に戻してから読み込む
export async function loadPackedModel(name) {
  const bytes = await loadPacked(name);
  return loader.parseAsync(bytes.buffer, '');
}

// 一度読み込んだものは覚えておき、次からは使い回す（同じデータを何度もダウンロードしない）
const cache = new Map();
function once(key, load) {
  if (!cache.has(key)) {
    const p = load();
    p.catch(() => cache.delete(key)); // 失敗したら、次にもう一度試せるように
    cache.set(key, p);
  }
  return cache.get(key);
}

// 毛柄などの画像（これも暗号化してある）
function loadTexture(name, color) {
  return once(`tex:${name}`, async () => {
    const image = await createImageBitmap(new Blob([await loadPacked(name)], { type: 'image/webp' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const tex = new THREE.Texture(image);
    tex.flipY = false; // glTF の画像は上下をひっくり返さない決まり
    if (color) tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  });
}

// 猫を1匹ぶん用意する
//   大人の4体型は骨がまったく同じなので、動きは cat.bin のものをみんなで使う
//   子猫だけは骨の長さが違うので、専用の動きを使う
export async function loadCat({ body = 'simple', coat = null } = {}) {
  const [base, shape] = await Promise.all([
    body === 'kitten' ? null : once('cat', () => loadPackedModel('cat')),
    body === 'simple' ? null : once(`body:${body}`, () => loadPackedModel(`body/${body}`)),
  ]);
  const scene = cloneSkinned((shape ?? base).scene);
  const maps = coat && (await Promise.all([loadTexture(`coats/${coat}`, true), loadTexture(`coats/${body}_n`), loadTexture(`coats/${body}_r`)]));
  scene.traverse((o) => {
    if (!o.isMesh) return;
    o.material = o.material.clone();
    if (!maps) return;
    [o.material.map, o.material.normalMap, o.material.roughnessMap] = maps;
    o.material.roughness = 1;
    o.material.metalness = 0;
    o.material.alphaTest = 0.5;
  });
  return { scene, animations: (base ?? shape).animations };
}

// 無料素材（CC0）：そのまま読み込む
export function loadModel(path) {
  return loader.loadAsync(`${BASE}${path}`);
}
