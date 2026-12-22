// モデル(.glb)を読み込むファイル
//
//   const gltf = await loadCatModel();          … 暗号化した猫モデル(models/cat.bin)
//   const gltf = await loadPackedModel('acc/cat_bed'); … 暗号化した猫グッズ(models/acc/cat_bed.bin)
//   const gltf = await loadModel('models/decor/potted_plant_01.glb'); … 暗号化していない無料素材
//   gltf.scene      … 形（メッシュ）
//   gltf.animations … 動き（アニメーションクリップ）の一覧
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { scramble } from './scramble.js';

const BASE = import.meta.env.BASE_URL;
const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder); // 圧縮されたデータを展開する道具

// 購入したモデル：暗号化された .bin を元に戻してから読み込む
export async function loadPackedModel(name) {
  const res = await fetch(`${BASE}models/${name}.bin`);
  if (!res.ok) throw new Error(`モデル ${name} を読み込めませんでした (${res.status})`);
  const bytes = scramble(new Uint8Array(await res.arrayBuffer()), name); // 元に戻す
  return loader.parseAsync(bytes.buffer, '');
}

export function loadCatModel() {
  return loadPackedModel('cat');
}

// 無料素材（CC0）：そのまま読み込む
export function loadModel(path) {
  return loader.loadAsync(`${BASE}${path}`);
}
