// 猫の「気分」を決めるファイル（行動の切り替え＝状態マシン）
//
// 猫はいつも次のどれか1つの状態にいる
//   idle(待機) / walk(歩く) / sit(座る) / sleep(寝る) / groom(毛づくろい)
// 状態ごとに「続く時間」があり、時間が来たら確率表から次の状態を選ぶ
// 見た目の動かし方は cat.js に任せ、ここでは「何をするか」だけを決める

import * as THREE from 'three';

// 各状態の長さ（秒）：[最短, 最長]
const DURATION = {
  idle: [3, 7],
  sit: [6, 14],
  sleep: [20, 45],
  groom: [6, 12],
};

// 次の行動の確率（重み）。数字が大きいほど選ばれやすい
// 例：待機のあとは 歩く:5, 座る:2, 毛づくろい:2, 寝る:1
const NEXT = {
  idle: { walk: 5, sit: 2, groom: 2, sleep: 1 },
  walk: { idle: 3, sit: 4, groom: 1, sleep: 2 },
  sit: { idle: 2, walk: 3, groom: 3, sleep: 2 },
  sleep: { idle: 3, groom: 2, walk: 1 },
  groom: { idle: 2, sit: 2, walk: 2, sleep: 2 },
};

const LABEL = { idle: '待機', walk: '歩く', sit: '座る', sleep: '寝る', groom: '毛づくろい' };

const WALK_SPEED = 0.32; // 歩く速さ（m/秒）
const TURN_SPEED = 2.6; // 向きを変える速さ

// 時間帯ごとの「やりたさ」の倍率（現実の時刻で変わる）
// 猫は明け方と夕方に活発になり、昼と夜はよく寝る
function timeMultiplier(hour) {
  if (hour >= 23 || hour < 5) return { sleep: 4, walk: 0.4, idle: 0.6, groom: 0.7, sit: 0.8 }; // 深夜
  if (hour < 8) return { walk: 2, sleep: 0.5, idle: 1.2 }; // 明け方：運動会
  if (hour >= 11 && hour < 15) return { sleep: 2.2, sit: 1.3, walk: 0.7 }; // 昼：昼寝・日向ぼっこ
  if (hour >= 17 && hour < 20) return { walk: 1.8, sleep: 0.6, groom: 1.3 }; // 夕方：活発
  return {};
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
  // getHour：今の時刻(0〜24)を返す関数。時刻で行動の確率を変えるのに使う
  constructor(cat, room, getHour = () => 12) {
    this.cat = cat;
    this.room = room;
    this.getHour = getHour;
    this.state = 'idle';
    this.timer = 3;
    this.target = null; // 歩いて向かう場所
    this.facing = null; // 着いたあとに向きたい角度（窓の方など）
    this.speed = 0;
    this.onChange = null; // 状態が変わったときに知らせる先（画面表示用）
  }

  // 今の時刻での眠たさ（0〜1）。アプリを開いたとき寝ているかどうかに使う
  sleepiness() {
    const h = this.getHour();
    if (h >= 23 || h < 5) return 0.85;
    if (h >= 11 && h < 15) return 0.5;
    return 0.2;
  }

  // 時刻を考えて次の行動を選ぶ
  #pickNext(from) {
    return pickWeighted(NEXT[from], timeMultiplier(this.getHour()));
  }

  get label() {
    return LABEL[this.state];
  }

  // 次の状態へ移る
  enter(state) {
    this.state = state;
    if (state === 'walk') {
      // 3回に1回くらいは窓のそばへ行き、着いたら外を眺める
      if (Math.random() < 0.3) {
        this.target = this.room.windowSpot.clone();
        this.facing = Math.PI; // 奥（窓の方）を向く
        this.thenSit = true;
      } else {
        this.target = this.#randomSpot();
        this.facing = null;
        this.thenSit = false;
      }
    } else {
      const [a, b] = DURATION[state];
      this.timer = a + Math.random() * (b - a);
      if (state === 'sleep') this.timer *= 1 + this.sleepiness() * 2; // 夜はぐっすり長く寝る
    }
    this.cat.setPose({ idle: 'stand', walk: 'stand', sit: 'sit', sleep: 'sleep', groom: 'groom' }[state]);
    this.onChange?.(state);
  }

  // 部屋の中で、障害物（箱）と重ならないランダムな場所
  #randomSpot() {
    const { bounds, obstacles } = this.room;
    const pos = this.cat.root.position;
    for (let tries = 0; tries < 30; tries++) {
      const x = THREE.MathUtils.lerp(bounds.minX, bounds.maxX, Math.random());
      const z = THREE.MathUtils.lerp(bounds.minZ, bounds.maxZ, Math.random());
      // 目的地だけでなく、途中の道のり（10か所）も箱にぶつからないか調べる
      let blocked = false;
      for (let s = 1; s <= 10 && !blocked; s++) {
        const px = THREE.MathUtils.lerp(pos.x, x, s / 10);
        const pz = THREE.MathUtils.lerp(pos.z, z, s / 10);
        blocked = obstacles.some((o) => px > o.minX && px < o.maxX && pz > o.minZ && pz < o.maxZ);
      }
      const farEnough = Math.hypot(x - pos.x, z - pos.z) > 0.8;
      if (!blocked && farEnough) return new THREE.Vector3(x, 0, z);
    }
    return new THREE.Vector3(0, 0, 0.5);
  }

  update(dt) {
    const root = this.cat.root;

    if (this.state === 'walk') {
      const to = new THREE.Vector3().subVectors(this.target, root.position);
      to.y = 0;
      const dist = to.length();
      // 目的地の方へ向きを変える（正面は +z なので atan2(x, z)）
      const want = Math.atan2(to.x, to.z);
      root.rotation.y = turnToward(root.rotation.y, want, TURN_SPEED * dt);
      // 向きがだいたい合ってから歩き出す
      const facingError = Math.abs(angleDiff(root.rotation.y, want));
      const targetSpeed = dist < 0.05 ? 0 : facingError < 0.6 ? WALK_SPEED : 0.05;
      this.speed += (targetSpeed - this.speed) * Math.min(1, dt * 4);
      const step = Math.min(dist, this.speed * dt);
      root.position.x += Math.sin(root.rotation.y) * step;
      root.position.z += Math.cos(root.rotation.y) * step;

      if (dist < 0.06) {
        if (this.facing !== null && Math.abs(angleDiff(root.rotation.y, this.facing)) > 0.1) {
          // 着いたけれど、まだ窓の方を向いていない → その場で向きを変える
          root.rotation.y = turnToward(root.rotation.y, this.facing, TURN_SPEED * dt);
          return;
        }
        this.speed = 0;
        if (this.thenSit) {
          this.enter('sit');
          this.timer += 8; // 外を眺めるときは長めに座る
        } else {
          this.enter(this.#pickNext('walk'));
        }
      }
      return;
    }

    this.speed += (0 - this.speed) * Math.min(1, dt * 6);
    this.timer -= dt;
    if (this.timer <= 0) this.enter(this.#pickNext(this.state));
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
