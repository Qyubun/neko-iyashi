// 猫の通り道を探すファイル
//
// 部屋や庭を 10cm のマス目に分け、家具から猫の体の幅ぶん離れたマスだけを通って、
// 目的地までのいちばん短い道を探す（A*「エースター」という有名な探し方）
//   const nav = new NavGrid(歩ける範囲, 障害物の一覧);
//   nav.path(今いる点, 目的地) … 通る点の列

import * as THREE from 'three';

const CELL = 0.1;
const BODY = 0.1; // 猫の体の幅の半分くらい。家具からこれだけ離れて歩く

export class NavGrid {
  constructor(bounds, obstacles) {
    this.b = bounds;
    this.obstacles = obstacles;
    this.w = Math.ceil((bounds.maxX - bounds.minX) / CELL) + 1;
    this.h = Math.ceil((bounds.maxZ - bounds.minZ) / CELL) + 1;
    this.free = new Uint8Array(this.w * this.h);
    for (let k = 0; k < this.free.length; k++) {
      const p = this.#point(k);
      this.free[k] = this.open(p.x, p.z) ? 1 : 0;
    }
  }

  // その点に猫が立てるか（pad：家具からどれだけ離れているか）
  open(x, z, pad = BODY) {
    return !this.obstacles.some((o) => x > o.minX - pad && x < o.maxX + pad && z > o.minZ - pad && z < o.maxZ + pad);
  }

  #point(k) {
    return new THREE.Vector3(this.b.minX + (k % this.w) * CELL, 0, this.b.minZ + Math.floor(k / this.w) * CELL);
  }

  // その点にいちばん近い、通れるマス
  #nearest(p) {
    const cx = THREE.MathUtils.clamp(Math.round((p.x - this.b.minX) / CELL), 0, this.w - 1);
    const cz = THREE.MathUtils.clamp(Math.round((p.z - this.b.minZ) / CELL), 0, this.h - 1);
    let best = -1;
    let bestD = Infinity;
    for (let r = 0; r < 12; r++) {
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const x = cx + dx, z = cz + dz;
        if (x < 0 || z < 0 || x >= this.w || z >= this.h || !this.free[z * this.w + x]) continue;
        const d = Math.hypot(this.b.minX + x * CELL - p.x, this.b.minZ + z * CELL - p.z);
        if (d < bestD) { bestD = d; best = z * this.w + x; }
      }
      if (best >= 0) return best;
    }
    return best;
  }

  // a から b まで、まっすぐ歩いて家具に当たらないか
  clear(a, b, pad = BODY - 0.02) {
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.05));
    for (let i = 1; i < n; i++) if (!this.open(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n, pad)) return false;
    return true;
  }

  path(a, b) {
    if (this.clear(a, b)) return [b.clone()];
    const s = this.#nearest(a);
    const g = this.#nearest(b);
    if (s < 0 || g < 0) return [b.clone()];
    const { w, h, free } = this;
    const cost = new Float32Array(w * h).fill(Infinity);
    const from = new Int32Array(w * h).fill(-1);
    const done = new Uint8Array(w * h);
    const gx = g % w, gz = Math.floor(g / w);
    const guess = (k) => Math.hypot((k % w) - gx, Math.floor(k / w) - gz); // ゴールまでの直線の長さ
    const open = [s];
    cost[s] = 0;
    while (open.length) {
      // 「ここまでの道のり＋残りの直線」がいちばん短いマスから調べる
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (cost[open[i]] + guess(open[i]) < cost[open[bi]] + guess(open[bi])) bi = i;
      const k = open.splice(bi, 1)[0];
      if (k === g) break;
      if (done[k]) continue;
      done[k] = 1;
      const x = k % w, z = Math.floor(k / w);
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const nx = x + dx, nz = z + dz;
        if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
        const n = nz * w + nx;
        if (!free[n] || done[n]) continue;
        if (dx && dz && (!free[z * w + nx] || !free[nz * w + x])) continue; // 家具の角を斜めに横切らない
        const c = cost[k] + (dx && dz ? 1.414 : 1);
        if (c < cost[n]) { cost[n] = c; from[n] = k; open.push(n); }
      }
    }
    if (from[g] < 0 && g !== s) return [b.clone()];
    const cells = [];
    for (let k = g; k >= 0; k = from[k]) cells.unshift(this.#point(k));
    cells.push(b.clone());
    // カクカクしないよう、まっすぐ見通せるところは途中の点を省く
    const out = [];
    let cur = a;
    let i = 0;
    while (i < cells.length) {
      let j = cells.length - 1;
      while (j > i && !this.clear(cur, cells[j])) j--;
      out.push(cells[j]);
      cur = cells[j];
      i = j + 1;
    }
    return out;
  }
}
