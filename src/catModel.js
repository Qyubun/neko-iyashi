// 暗号化した猫モデル(.bin)を読み込んで、three.js で使える形にするファイル
//
//   const gltf = await loadCatModel();
//   gltf.scene      … 猫の体（骨入りのメッシュ）
//   gltf.animations … 動き（アニメーションクリップ）の一覧
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { scramble } from './scramble.js';

const MODEL_URL = `${import.meta.env.BASE_URL}models/cat.bin`;

export async function loadCatModel(name = 'cat') {
  const res = await fetch(MODEL_URL.replace('cat.bin', `${name}.bin`));
  if (!res.ok) throw new Error(`猫モデルを読み込めませんでした (${res.status})`);
  const bytes = scramble(new Uint8Array(await res.arrayBuffer()), name); // 元に戻す
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder); // 圧縮されたデータを展開する道具
  return loader.parseAsync(bytes.buffer, '');
}
