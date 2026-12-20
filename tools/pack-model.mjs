// 変換済みのモデル(.glb)を暗号化して public/models に置くスクリプト
// 使い方：node tools/pack-model.mjs <入力.glb> <名前>
//   例）node tools/pack-model.mjs assets-src/x/cat.opt.glb cat
//   → public/models/cat.bin ができる（元の .glb は公開しない）
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { scramble } from '../src/scramble.js';

const [input, name] = process.argv.slice(2);
if (!input || !name) {
  console.error('使い方: node tools/pack-model.mjs <入力.glb> <名前>');
  process.exit(1);
}
const bytes = new Uint8Array(readFileSync(input));
scramble(bytes, name);
mkdirSync('public/models', { recursive: true });
writeFileSync(`public/models/${name}.bin`, bytes);
console.log(`public/models/${name}.bin (${(bytes.length / 1e6).toFixed(2)} MB)`);
