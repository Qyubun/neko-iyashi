// 猫がおもちゃで遊ぶときの動きを決めるファイル
//
// 本物の猫の狩りごっこをまねて、次の段階をくり返す
//   go     … おもちゃへ近づく（転がっていれば小走り・走りで追いかける）
//   stalk  … 身を低くして狙う（お尻を振る）。少しずつ忍び寄ることもある
//   pounce … 飛びかかる
//   swat   … 前足で叩く・押さえる
//   rest   … ひと息ついて、おもちゃを目で追う
// ひとりで遊ぶときは、何回か飛びかかったら満足して終わる
// 「遊ぶ」ボタンのねこじゃらしで遊ぶときは、飽きるまで続ける（飽きたら座って眺める）
//
// 猫の体を動かすのは catBrain.js と同じやり方（brain.speed / brain.turnRate を決めて、位置を進める）

import * as THREE from 'three';

const REACH = 0.27; // 体の中心から前足が届く距離（m）
const HIT_RANGE = 0.17; // 前足の先からこの距離にあれば当たる
const LOW = 0.26; // これより高いところにある房には前足が届かない

// 遊びの動き（クリップ）ごとの、前足が当たる瞬間（秒）と叩く向き
//   side … 体の正面からどちらへ払うか（プラスが猫の左）
const STRIKES = {
  Attack_F: { hits: [0.6], side: 0 }, // 前へ手を伸ばしてパンチ
  Attack_L: { hits: [0.5], side: 0.9 }, // 左へ払う
  Attack_R: { hits: [0.5], side: -0.9 }, // 右へ払う
  Attack_down: { hits: [0.8], pin: true }, // 低く伏せて押さえ込む
  Attack_Series: { hits: [0.7, 1.05, 1.4], side: 0 }, // 伏せて何度もちょいちょい叩く
  Attack_Crouch_IP: { hits: [0.9], side: 0 }, // 飛びかかる
};
const LEAP = [0.25, 0.95]; // 飛びかかる動きで、体が前へ進む時間帯（秒）

const rand = (a, b) => a + Math.random() * (b - a);

export class CatPlay {
  constructor(brain, toys) {
    this.brain = brain;
    this.toys = toys;
    this.active = false;
    this.toy = null;
    this.wandMode = false; // 「遊ぶ」ボタンのねこじゃらしで遊んでいるか
    this.onCatch = null; // ねこじゃらしの房をつかまえたときに知らせる先
  }

  get cat() {
    return this.brain.cat;
  }

  // ひとりで遊び始める：近くのおもちゃほど選ばれやすい。遊べるおもちゃがなければ false
  start() {
    const pos = this.cat.root.position;
    const cands = this.toys.list.filter((t) => !t.held && this.#approachPoint(t, 0.6));
    if (!cands.length) return false;
    const w = cands.map((t) => 1 / (0.4 + t.pos.distanceTo(pos)));
    let r = Math.random() * w.reduce((s, x) => s + x, 0);
    this.toy = cands.find((t, i) => (r -= w[i]) <= 0) ?? cands[0];
    this.wandMode = false;
    this.energy = 2 + Math.floor(Math.random() * 4); // 飛びかかったり叩いたりする回数
    this.timeLeft = rand(35, 70); // 長くてもこの秒数で満足する
    this.#begin();
    return true;
  }

  // ねこじゃらしで遊び始める（飽きっぽさは、なついているほど小さい）
  startWand() {
    this.toy = this.toys.wand;
    this.wandMode = true;
    this.interest = 1;
    this.#begin();
  }

  #begin() {
    this.active = true;
    this.path = [];
    this.replan = 0;
    this.#set('go');
  }

  stop() {
    this.active = false;
    this.brain.watch = null;
  }

  get label() {
    if (this.wandMode && this.phase === 'bored') return 'ねこじゃらしを眺める';
    return `${this.toy?.name ?? 'おもちゃ'}で遊ぶ`;
  }

  #set(phase) {
    this.phase = phase;
    this.t = 0;
    this.hitIndex = 0;
    const cat = this.cat;
    const dist = this.#rel().dist;
    if (phase === 'go') {
      // 止まっているおもちゃが遠くにあれば、たいてい身を低くして狙ってから飛びかかる
      this.plan = this.toy.speed < 0.2 && dist > 0.8 && Math.random() < 0.65 ? 'stalk' : 'direct';
      this.stalkDist = rand(0.55, 0.8);
      this.goTime = 0;
      cat.setPose('alert');
    } else if (phase === 'stalk') {
      this.wait = this.wandMode ? rand(0.7, 2.2) : rand(1.4, 3.4);
      cat.setPose('crouch');
    } else if (phase === 'pounce') {
      const { dist } = this.#rel();
      this.leapFrom = cat.root.position.clone();
      this.leapDir = cat.root.rotation.y;
      // 着地する場所が家具や壁に入らないように、届く距離を縮める
      let d = THREE.MathUtils.clamp(dist - REACH, 0, 0.75);
      while (d > 0 && !this.brain.isFree(this.#ahead(this.leapFrom, this.leapDir, d))) d -= 0.05;
      this.leapDist = Math.max(0, d);
      this.clip = 'Attack_Crouch_IP';
      cat.strike(this.clip, 'alert');
    } else if (phase === 'swat') {
      const { lx } = this.#rel();
      const onFloor = this.toy.pos.y < 0.06;
      let clip = lx > 0.07 ? 'Attack_L' : lx < -0.07 ? 'Attack_R' : 'Attack_F';
      const r = Math.random();
      // 押さえ込んだ次は、たいてい叩いて飛ばす（押さえてばかりにならないように）
      if (onFloor && r < (this.justPinned ? 0.05 : 0.22)) clip = 'Attack_down';
      else if (onFloor && this.toy.kind === 'wand' && r < 0.55) clip = 'Attack_Series';
      this.clip = clip;
      cat.strike(clip, 'alert');
    } else if (phase === 'rest') {
      this.wait = this.toy.speed > 0.3 ? rand(0.2, 0.7) : rand(0.6, 1.8);
      cat.setPose('alert');
    } else if (phase === 'bored') {
      cat.setPose('sit');
    }
  }

  // おもちゃが猫から見てどこにあるか
  //   dist … 床の上での距離  err … 向きのずれ  lx … 体の横方向（プラスが猫の左）
  #rel() {
    const root = this.cat.root;
    const dx = this.toy.pos.x - root.position.x;
    const dz = this.toy.pos.z - root.position.z;
    const f = root.rotation.y;
    return {
      dist: Math.hypot(dx, dz),
      want: Math.atan2(dx, dz),
      err: angleDiff(f, Math.atan2(dx, dz)),
      lx: dx * Math.cos(f) - dz * Math.sin(f),
    };
  }

  #ahead(from, angle, d) {
    return new THREE.Vector3(from.x + Math.sin(angle) * d, 0, from.z + Math.cos(angle) * d);
  }

  // おもちゃから standoff だけ離れた、猫が立てる場所（猫のいる側から優先して探す）
  #approachPoint(toy, standoff) {
    const pos = this.cat.root.position;
    const base = Math.atan2(pos.x - toy.pos.x, pos.z - toy.pos.z);
    for (const off of [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2.1, -2.1, Math.PI]) {
      const p = new THREE.Vector3(toy.pos.x + Math.sin(base + off) * standoff, 0, toy.pos.z + Math.cos(base + off) * standoff);
      if (this.brain.isFree(p)) return p;
    }
    return null;
  }

  // おもちゃに届くか（房が高すぎない・家具の上や壁ぎわすぎない）
  #reachable() {
    return this.toy.pos.y < LOW && !!this.#approachPoint(this.toy, REACH);
  }

  // target へ向かって進む（障害物があれば中継点を通る）。着いたら true
  #moveTo(dt, target, speed) {
    const b = this.brain;
    const root = this.cat.root;
    if (!this.cat.canMove) {
      b.speed = 0;
      b.turnRate = 0;
      return false;
    }
    this.replan -= dt;
    if (this.replan <= 0 || !this.path.length) {
      this.path = b.route(root.position.clone(), target, 'inside');
      this.replan = 0.4;
    }
    let next = this.path[0];
    if (this.path.length > 1 && root.position.distanceTo(next) < 0.12) {
      this.path.shift();
      next = this.path[0];
    }
    const dx = next.x - root.position.x;
    const dz = next.z - root.position.z;
    const dist = Math.hypot(dx, dz);
    if (this.path.length === 1 && dist < 0.06) {
      b.speed += (0 - b.speed) * Math.min(1, dt * 8);
      return true;
    }
    const err = Math.abs(b.steer(dt, Math.atan2(dx, dz), speed > 0.6 ? 3.4 : 2.3));
    // 大きく向きがずれていたら速さを落として曲がる（走っているときは弧を描く）
    let want = err < 0.5 ? speed : err < 1.4 ? speed * 0.5 : speed > 0.6 ? speed * 0.25 : 0;
    // 目的地の手前で減速する
    if (this.path.length === 1) want = Math.min(want, 0.25 + dist * 2.2);
    b.speed += (want - b.speed) * Math.min(1, dt * 4);
    const step = Math.min(dist, b.speed * dt);
    root.position.x += Math.sin(root.rotation.y) * step;
    root.position.z += Math.cos(root.rotation.y) * step;
    return false;
  }

  // その場で向きを変えるだけ
  #face(dt, angle) {
    const b = this.brain;
    b.speed += (0 - b.speed) * Math.min(1, dt * 8);
    if (!this.cat.canMove) {
      b.turnRate = 0;
      return Math.abs(angleDiff(this.cat.root.rotation.y, angle));
    }
    return b.steer(dt, angle, 2.4);
  }

  #idle(dt) {
    const b = this.brain;
    b.speed += (0 - b.speed) * Math.min(1, dt * 8);
    b.turnRate += (0 - b.turnRate) * Math.min(1, dt * 8);
  }

  // 前足が当たる瞬間：届いていれば、叩いて飛ばす（または押さえる）
  #hit(info) {
    const root = this.cat.root;
    const paw = this.#ahead(root.position, root.rotation.y, REACH);
    const toy = this.toy;
    const d = Math.hypot(toy.pos.x - paw.x, toy.pos.z - paw.z);
    if (d > HIT_RANGE + toy.r || toy.pos.y > LOW) return false;
    this.justPinned = info.pin || (this.clip === 'Attack_Crouch_IP' && Math.random() < 0.35);
    if (this.justPinned) {
      toy.pin(0.8);
    } else {
      const angle = root.rotation.y + info.side + rand(-0.45, 0.45);
      const power = this.clip === 'Attack_Series' ? rand(0.3, 0.7) : rand(0.9, 2.1);
      toy.kick(angle, power);
    }
    if (this.wandMode) {
      this.interest = Math.min(1, this.interest + 0.06);
      this.onCatch?.();
    }
    return true;
  }

  // 遊びを終える（満足した）
  #finish() {
    this.stop();
    this.brain.endPlay();
  }

  update(dt) {
    if (!this.active) return;
    const b = this.brain;
    const cat = this.cat;
    const toy = this.toy;
    this.t += dt;
    b.watch = toy.pos;
    const rel = this.#rel();

    // 終わりの判定
    if (!this.wandMode) {
      this.timeLeft -= dt;
      const tired = this.energy <= 0 || this.timeLeft <= 0;
      if (tired && (this.phase === 'go' || this.phase === 'rest')) return this.#finish();
    } else {
      // ねこじゃらし：近くで動かしてもらえると夢中になり、放っておかれると飽きてくる
      const lively = toy.speed > 0.35 && rel.dist < 1.6;
      const fade = 0.006 + 0.01 * (1 - b.getAffection());
      this.interest = THREE.MathUtils.clamp(this.interest + (lively ? 0.015 : -fade) * dt, 0, 1);
      if (this.interest < 0.12 && (this.phase === 'go' || this.phase === 'rest')) this.#set('bored');
    }

    switch (this.phase) {
      case 'go': {
        this.goTime += dt;
        if (!this.#reachable()) {
          // 届かない（高すぎる・家具の上）：近くで見上げて待つ
          this.#face(dt, rel.want);
          if (!this.wandMode && this.goTime > 3) return this.#finish();
          return;
        }
        if (this.goTime > 14) return this.wandMode ? this.#set('rest') : this.#finish(); // たどり着けない
        const moving = toy.speed > 0.25;
        // 追いかけている途中でおもちゃが止まったら、身を低くして狙い直すことがある
        if (!moving && this.plan === 'direct' && rel.dist > 0.75 && Math.random() < dt * (this.wandMode ? 1.5 : 0.6)) {
          this.plan = 'stalk';
          this.stalkDist = Math.min(this.stalkDist, rel.dist - 0.1);
        }
        // 前足が届く所まで来たら叩く
        if (rel.dist < REACH + 0.1) {
          if (Math.abs(rel.err) < 0.45 && cat.canMove) return this.#set('swat');
          this.#face(dt, rel.want);
          return;
        }
        if (this.plan === 'stalk' && !moving && rel.dist < this.stalkDist + 0.12) {
          if (this.#face(dt, rel.want) < 0.3) this.#set('stalk');
          return;
        }
        const standoff = this.plan === 'stalk' && !moving ? this.stalkDist : REACH;
        const spot = this.#approachPoint(toy, standoff);
        if (!spot) return this.wandMode ? this.#set('rest') : this.#finish();
        // 転がっていれば追いかける（速いほど速く）。遠ければ小走り
        const speed = moving
          ? THREE.MathUtils.clamp(toy.speed * 1.15 + 0.4, 0.55, 1.9)
          : rel.dist > 1.4 ? 0.9 : 0.34;
        if (this.#moveTo(dt, spot, speed)) {
          // 着いたのに届かない（おもちゃが少し動いたなど）：狙う予定ならそのまま狙う
          if (this.#face(dt, rel.want) < 0.3 && this.plan === 'stalk') this.#set('stalk');
        }
        return;
      }

      case 'stalk': {
        // 狙っている最中におもちゃが遠くへ行ったら、立って追いかける
        if (toy.speed > 0.6 && rel.dist > 1.1) return this.#set('go');
        const err = Math.abs(rel.err);
        if (rel.dist > 0.95 && err < 0.4 && cat.canMove) {
          this.#moveTo(dt, toy.pos.clone().setY(0), 0.16); // じりじり忍び寄る
        } else {
          this.#face(dt, rel.want);
        }
        // ねこじゃらしが動いた瞬間や、狙いが定まったら飛びかかる
        const tempt = this.wandMode && toy.speed > 0.3 && this.t > 0.5;
        if ((this.t > this.wait || tempt) && err < 0.3 && cat.canMove) {
          if (rel.dist < REACH + 0.08) return this.#set('swat');
          if (rel.dist < 1.05 && toy.pos.y < LOW) return this.#set('pounce');
        }
        if (this.t > this.wait + 4) this.#set('go');
        return;
      }

      case 'pounce': {
        this.#idle(dt);
        // 体を前へ運ぶ（ゆっくり出て、ゆっくり着地する）
        if (cat.clipName === this.clip) {
          const s = THREE.MathUtils.smoothstep(cat.clipTime, LEAP[0], LEAP[1]);
          const p = this.#ahead(this.leapFrom, this.leapDir, this.leapDist * s);
          cat.root.position.x = p.x;
          cat.root.position.z = p.z;
        }
        this.#strikeUpdate();
        return;
      }

      case 'swat':
        this.#idle(dt);
        this.#strikeUpdate();
        return;

      case 'rest':
        this.#face(dt, rel.want);
        if (this.t > this.wait && cat.canMove) this.#set('go');
        return;

      case 'bored':
        this.#idle(dt);
        // 目の前で楽しそうに振ってもらえると、また遊びたくなる
        if (toy.speed > 0.5 && rel.dist < 1.0) this.interest += 0.05 * dt;
        if (this.interest > 0.35 && this.t > 3) this.#set('go');
        return;
    }
  }

  // 叩く動きの途中：当たる瞬間を調べ、動きが終わったらひと息つく
  #strikeUpdate() {
    const cat = this.cat;
    const info = STRIKES[this.clip];
    if (cat.clipName === this.clip) {
      while (this.hitIndex < info.hits.length && cat.clipTime >= info.hits[this.hitIndex]) {
        this.#hit(info);
        this.hitIndex++;
      }
      return;
    }
    // クリップが終わって次の動きに移った
    if (!this.wandMode) this.energy--;
    this.#set('rest');
  }
}

// 角度の差を -π〜π にそろえる
function angleDiff(a, b) {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
}
