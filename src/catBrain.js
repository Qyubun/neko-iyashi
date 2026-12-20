// 猫の「気分」を決めるファイル（行動の切り替え＝状態マシン）
//
// 猫はいつも次のどれか1つの状態にいる
//   idle(待機) / walk(歩く) / sit(座る) / sleep(寝る) / groom(毛づくろい) / sniff(においを嗅ぐ)
// 状態ごとに「続く時間」があり、時間が来たら確率表から次の状態を選ぶ
// 歩くときは、部屋の中と庭のどちらへ行くかも決める（開いた窓を通って出入りする）
// 見た目の動かし方は cat.js に任せ、ここでは「何をするか」「どこへ行くか」だけを決める

import * as THREE from 'three';

// 各状態の長さ（秒）：[最短, 最長]
const DURATION = {
  idle: [3, 7],
  sit: [6, 14],
  sleep: [20, 45],
  groom: [6, 12],
  sniff: [4, 9],
};

// 次の行動の確率（重み）。数字が大きいほど選ばれやすい
const NEXT = {
  idle: { walk: 5, sit: 2, groom: 2, sleep: 1, sniff: 1 },
  walk: { idle: 3, sit: 4, groom: 1, sleep: 2, sniff: 2 },
  sit: { idle: 2, walk: 3, groom: 3, sleep: 2 },
  sleep: { idle: 3, groom: 2, walk: 1 },
  groom: { idle: 2, sit: 2, walk: 2, sleep: 2 },
  sniff: { walk: 4, idle: 2, sit: 1 },
};

const LABEL = { idle: '待機', walk: '歩く', sit: '座る', sleep: '寝る', groom: '毛づくろい', sniff: 'においを嗅ぐ' };
const POSE = { idle: 'stand', walk: 'stand', sit: 'sit', sleep: 'sleep', groom: 'groom', sniff: 'sniff' };

const WALK_SPEED = 0.32; // 歩く速さ（m/秒）
const TURN_SPEED = 2.6; // 向きを変える速さ

const isNight = (h) => h >= 21 || h < 5;
const isDaytime = (h) => h >= 8 && h < 16;

// 時間帯と場所ごとの「やりたさ」の倍率
// 猫は明け方と夕方に活発になり、昼と夜はよく寝る。夜の庭からは家に帰りたがる
function timeMultiplier(hour, zone) {
  let m = {};
  if (hour >= 23 || hour < 5) m = { sleep: 4, walk: 0.4, idle: 0.6, groom: 0.7, sit: 0.8 }; // 深夜
  else if (hour < 8) m = { walk: 2, sleep: 0.5, idle: 1.2 }; // 明け方：運動会
  else if (hour >= 11 && hour < 15) m = { sleep: 2.2, sit: 1.3, walk: 0.7 }; // 昼：昼寝・日向ぼっこ
  else if (hour >= 17 && hour < 20) m = { walk: 1.8, sleep: 0.6, groom: 1.3 }; // 夕方：活発
  if (zone === 'inside') m.sniff = (m.sniff ?? 1) * 0.2; // 部屋の中ではあまり嗅がない
  if (zone === 'garden') {
    m.sniff = (m.sniff ?? 1) * 2.5;
    if (isNight(hour)) Object.assign(m, { walk: 3, sleep: 0.2 }); // 夜の庭は落ち着かない
  }
  return m;
}

function pickWeighted(table, mult = {}) {
  const entries = Object.entries(table).map(([name, w]) => [name, w * (mult[name] ?? 1)]);
  let r = Math.random() * entries.reduce((s, [, w]) => s + w, 0);
  for (const [name, w] of entries) {
    r -= w;
    if (r <= 0) return name;
  }
  return entries[0][0];
}

export class CatBrain {
  // world：部屋と庭の歩ける範囲・障害物・窓の通り道
  // getHour：今の時刻(0〜24)を返す関数
  constructor(cat, world, getHour = () => 12) {
    this.cat = cat;
    this.world = world;
    this.getHour = getHour;
    this.state = 'idle';
    this.timer = 3;
    this.path = []; // これから通る点の列（最後が目的地）
    this.arrival = null; // 目的地に着いたら { face: 向き, action: 次の行動, extra: 延長秒 }
    this.speed = 0;
    this.onChange = null; // 状態が変わったときに知らせる先（画面表示用）
  }

  // 今いる場所：'inside'（部屋） か 'garden'（庭）
  get zone() {
    return this.cat.root.position.z < -2.07 ? 'garden' : 'inside';
  }

  get label() {
    return `${this.zone === 'garden' ? '庭' : '部屋'}・${LABEL[this.state]}`;
  }

  // 今の時刻での眠たさ（0〜1）。アプリを開いたとき寝ているかどうかに使う
  sleepiness() {
    const h = this.getHour();
    if (h >= 23 || h < 5) return 0.85;
    if (h >= 11 && h < 15) return 0.5;
    return 0.2;
  }

  #pickNext(from) {
    return pickWeighted(NEXT[from], timeMultiplier(this.getHour(), this.zone));
  }

  // 次の状態へ移る
  enter(state) {
    this.state = state;
    if (state === 'walk') {
      this.#planTrip();
    } else {
      const [a, b] = DURATION[state];
      this.timer = a + Math.random() * (b - a);
      if (state === 'sleep') this.timer *= 1 + this.sleepiness() * 2; // 夜はぐっすり長く寝る
    }
    this.cat.setPose(POSE[state]);
    this.onChange?.(state);
  }

  // ===== どこへ行くかを決める =====
  #planTrip() {
    const hour = this.getHour();
    const from = this.zone;
    // 部屋 → 庭へ出る確率、庭 → 部屋へ戻る確率（夜は家にいたがる）
    const goOut = from === 'inside' && Math.random() < (isNight(hour) ? 0.08 : 0.35);
    const goIn = from === 'garden' && Math.random() < (isNight(hour) ? 0.8 : 0.3);
    const dest = goOut ? 'garden' : goIn ? 'inside' : from;

    // 行き先の場所と、着いたらやること
    let target;
    this.arrival = null;
    if (dest === 'inside' && Math.random() < 0.25) {
      // 窓ぎわに座って庭を眺める
      target = new THREE.Vector3(0.88, 0, -1.55);
      this.arrival = { face: Math.PI, action: 'sit', extra: 8 };
    } else if (dest === 'garden' && Math.random() < 0.55) {
      const spots = this.world.garden.spots.filter((s) => !s.dayOnly || isDaytime(hour));
      const spot = spots[Math.floor(Math.random() * spots.length)];
      target = spot.pos.clone();
      this.arrival = { face: spot.face, action: spot.action, extra: spot.action === 'sleep' ? 15 : 0 };
    }

    // 通り道を組み立てる（違う場所へ行くときは窓を通る）
    const door = this.world.door;
    const pos = this.cat.root.position.clone();
    if (dest !== from) {
      const near = from === 'inside' ? door.inside : door.outside;
      const far = from === 'inside' ? door.outside : door.inside;
      target ??= this.#randomSpot(dest, far);
      this.path = [...this.#route(pos, near, from), far.clone(), ...this.#route(far, target, dest)];
    } else {
      target ??= this.#randomSpot(dest, pos);
      this.path = this.#route(pos, target, dest);
    }
  }

  // 線分 a→b が障害物にぶつからないか（10か所を調べる）
  #clear(a, b, zone) {
    const obs = this.world[zone].obstacles;
    for (let s = 1; s <= 10; s++) {
      const x = THREE.MathUtils.lerp(a.x, b.x, s / 10);
      const z = THREE.MathUtils.lerp(a.z, b.z, s / 10);
      if (obs.some((o) => x > o.minX && x < o.maxX && z > o.minZ && z < o.maxZ)) return false;
    }
    return true;
  }

  // a から b への道順。まっすぐ行けないときは、両方から見通せる中継点を1つはさむ
  #route(a, b, zone) {
    if (this.#clear(a, b, zone)) return [b.clone()];
    for (let i = 0; i < 40; i++) {
      const via = this.#randomPoint(zone);
      if (this.#clear(a, via, zone) && this.#clear(via, b, zone)) return [via, b.clone()];
    }
    return [b.clone()];
  }

  #randomPoint(zone) {
    const { bounds } = this.world[zone];
    return new THREE.Vector3(
      THREE.MathUtils.lerp(bounds.minX, bounds.maxX, Math.random()),
      0,
      THREE.MathUtils.lerp(bounds.minZ, bounds.maxZ, Math.random()),
    );
  }

  // 場所の中で、障害物と重ならず、from から少し離れたランダムな地点
  #randomSpot(zone, from) {
    const obs = this.world[zone].obstacles;
    for (let tries = 0; tries < 40; tries++) {
      const p = this.#randomPoint(zone);
      const inside = obs.some((o) => p.x > o.minX - 0.1 && p.x < o.maxX + 0.1 && p.z > o.minZ - 0.1 && p.z < o.maxZ + 0.1);
      if (!inside && p.distanceTo(from) > 0.8) return p;
    }
    return zone === 'garden' ? new THREE.Vector3(0, 0, -4.5) : new THREE.Vector3(0, 0, 0.5);
  }

  // ===== 毎フレーム =====
  update(dt) {
    const root = this.cat.root;

    if (this.state === 'walk') {
      // 座っている・寝ているところから立ち上がる途中は、まだ動かない
      if (!this.cat.canMove) {
        this.speed = 0;
        return;
      }
      const next = this.path[0];
      if (!next) return this.#arrive(dt);
      const to = new THREE.Vector3().subVectors(next, root.position);
      to.y = 0;
      const dist = to.length();
      // 目的地の方へ向きを変える（正面は +z なので atan2(x, z)）
      const want = Math.atan2(to.x, to.z);
      root.rotation.y = turnToward(root.rotation.y, want, TURN_SPEED * dt);
      // 向きがだいたい合ってから歩き出す
      const facingError = Math.abs(angleDiff(root.rotation.y, want));
      const targetSpeed = facingError < 0.6 ? WALK_SPEED : 0.05;
      this.speed += (targetSpeed - this.speed) * Math.min(1, dt * 4);
      const step = Math.min(dist, this.speed * dt);
      root.position.x += Math.sin(root.rotation.y) * step;
      root.position.z += Math.cos(root.rotation.y) * step;
      if (dist < 0.07) this.path.shift(); // この点に着いたので次の点へ
      return;
    }

    this.speed += (0 - this.speed) * Math.min(1, dt * 6);
    this.timer -= dt;
    if (this.timer <= 0) this.enter(this.#pickNext(this.state));
  }

  // 目的地に着いたとき：向きを合わせてから、決めておいた行動へ
  #arrive(dt) {
    const root = this.cat.root;
    this.speed += (0 - this.speed) * Math.min(1, dt * 6);
    const a = this.arrival;
    if (a?.face !== undefined && Math.abs(angleDiff(root.rotation.y, a.face)) > 0.1) {
      root.rotation.y = turnToward(root.rotation.y, a.face, TURN_SPEED * dt);
      return;
    }
    this.speed = 0;
    if (a?.action) {
      this.enter(a.action);
      this.timer += a.extra ?? 0;
    } else {
      this.enter(this.#pickNext('walk'));
    }
  }
}

// 角度の差を -π〜π にそろえる（359°と1°の差を2°と考えるため）
function angleDiff(a, b) {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
}

function turnToward(current, goal, maxStep) {
  const d = angleDiff(current, goal);
  return current + THREE.MathUtils.clamp(d, -maxStep, maxStep);
}
