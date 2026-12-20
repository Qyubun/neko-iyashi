// 購入したモデルのデータを「暗号化」してから公開するための仕組み
//
// CGTraderの規約では、ゲームに入れたモデルを遊ぶ人が取り出せないよう
// 対策することが求められている（例として「データの暗号化」が挙げられている）
// そこで公開するファイルは中身をかき混ぜた形（.bin）にしておき、
// ゲームが読み込むときにだけ元に戻す
//
// しくみ：鍵から作った「疑似乱数の列」と、データを1バイトずつXOR（排他的論理和）する
// 同じ列ともう一度XORすると元に戻るので、かき混ぜる側と戻す側で同じ関数が使える

const KEY = 'neko-iyashi:pet-camera:2026';

function seedFrom(text) {
  // 文字列から32ビットの数を作る（FNV-1aというハッシュの作り方）
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h || 1;
}

// bytes（Uint8Array）をその場でかき混ぜる／元に戻す
export function scramble(bytes, name) {
  let s = seedFrom(KEY + '/' + name);
  const n = bytes.length;
  for (let i = 0; i < n; i += 4) {
    // xorshift32：速くて簡単な疑似乱数
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    bytes[i] ^= s & 255;
    if (i + 1 < n) bytes[i + 1] ^= (s >>> 8) & 255;
    if (i + 2 < n) bytes[i + 2] ^= (s >>> 16) & 255;
    if (i + 3 < n) bytes[i + 3] ^= (s >>> 24) & 255;
  }
  return bytes;
}
