// 猫どうしの関わりを担当するファイル
//
// 近くにいる2匹が、相性（affinity 0〜1）しだいで次のどれかをする
//   greet … あいさつ：近づいて鼻と鼻をくっつけ、仲がよければ体をすりつける
//   groom … 毛づくろい：片方が座って、もう片方の頭や首をなめる
//   play  … 追いかけっこと、前足でちょいちょい叩き合うじゃれ合い（役を交代しながら）
//   tense … にらみ合い：少し離れてじっと見る → 弱気な方がシャーッと威嚇して離れる
// 何度も会ううちに相性は少しずつよくなる（この端末には保存しない）
//
// 参考にした研究は README に記載（あいさつは鼻から、なめるのは頭と首が中心、
// 遊びは役の交代と休みが多く、けんかは見つめ合いから始まって片方が離れて終わる）

import * as THREE from 'three';
import { activity, rand } from './catMind.js';

const LABEL = { greet: 'あいさつ', groom: '毛づくろいし合う', play: '追いかけっこ', tense: 'にらみ合い' };
const FREE = ['idle', 'sit', 'sniff', 'lie', 'walk']; // この行動のときだけ、関わりを始められる

export class Social {
  constructor({ getHour, onHiss }) {
    this.getHour = getHour;
    this.onHiss = onHiss;
    this.pairs = new Map(); // 2匹の組ごとの { affinity, wait }
    this.meets = [];
    this.tick = 0;
  }

  pair(a, b) {
    const key = [a.cat.look.id, b.cat.look.id].sort().join('+');
    if (!this.pairs.has(key)) {
      const s = (a.mind.nature.social + b.mind.nature.social) / 2;
      const kitten = [a, b].some((x) => x.cat.look.body === 'kitten') ? 0.15 : 0; // 子猫には優しい
      this.pairs.set(key, { affinity: THREE.MathUtils.clamp(s + kitten + rand(-0.25, 0.2), 0.05, 0.95), wait: rand(5, 25) });
    }
    return this.pairs.get(key);
  }

  update(dt, brains) {
    for (const p of this.pairs.values()) p.wait -= dt;
    for (const m of this.meets) m.update(dt);
    this.meets = this.meets.filter((m) => !m.over);

    this.tick -= dt;
    if (this.tick > 0) return;
    this.tick = 1;
    for (let i = 0; i < brains.length; i++) for (let j = i + 1; j < brains.length; j++) {
      const a = brains[i];
      const b = brains[j];
      if (!this.#free(a) || !this.#free(b) || a.zone !== b.zone) continue;
      const d = a.cat.root.position.distanceTo(b.cat.root.position);
      const p = this.pair(a, b);
      if (d > 2.6 || p.wait > 0 || Math.random() > 0.12) continue;
      this.start(a, b);
    }
  }

  #free(b) {
    const a = b.arrival;
    return FREE.includes(b.state) && !b.perch && !b.visiting && !b.petting && !b.goingForTreat && b.cat.ready && !b.after
      && !(b.state === 'walk' && (a?.called || a?.playWand || a?.perch || a?.action === 'eat'));
  }

  start(a, b, kind = null) {
    const p = this.pair(a, b);
    if (Math.random() < 0.5) [a, b] = [b, a];
    if (!kind) {
      const playful = (a.mind.need.playful * a.mind.nature.playful + b.mind.need.playful * b.mind.nature.playful) * activity(this.getHour());
      const w = { greet: 1, groom: p.affinity > 0.45 ? p.affinity * 1.1 : 0, play: p.affinity > 0.35 ? playful * 2.2 : 0, tense: Math.max(0, 0.6 - p.affinity) * 3.5 };
      let r = Math.random() * Object.values(w).reduce((s, x) => s + x, 0);
      kind = Object.keys(w).find((k) => (r -= w[k]) <= 0) ?? 'greet';
    }
    p.wait = rand(45, 110);
    const m = new Meet(a, b, kind, p, this);
    this.meets.push(m);
    return m;
  }
}

class Meet {
  constructor(a, b, kind, pair, social) {
    Object.assign(this, { a, b, kind, pair, social, over: false, t: 0, total: 0, label: LABEL[kind] });
    a.beginSocial(this);
    b.beginSocial(this);
    for (const x of [a, b]) x.cat.setPose('alert');
    this.reach = 0.285 * (a.cat.size + b.cat.size); // 鼻と鼻がつく、体の中心どうしの距離
    this.round = 0;
    this.#go('approach');
  }

  #go(phase, wait = 0) {
    this.phase = phase;
    this.wait = wait;
    this.t = 0;
  }

  #pos(x) {
    return x.cat.root.position;
  }

  #dir(x, y) {
    const p = this.#pos(x);
    const q = this.#pos(y);
    return Math.atan2(q.x - p.x, q.z - p.z);
  }

  // x が y の方を向く
  #face(dt, x, y) {
    return x.faceTo(dt, this.#dir(x, y));
  }

  #watchEachOther() {
    for (const [x, y] of [[this.a, this.b], [this.b, this.a]]) {
      if (y.cat.bones) x.watch = y.cat.bones.head.getWorldPosition(new THREE.Vector3());
    }
  }

  cancel() {
    if (!this.over) this.#end('sit', 'sit');
  }

  #end(na, nb) {
    this.over = true;
    this.a.endSocial(na);
    this.b.endSocial(nb);
  }

  update(dt) {
    const { a, b } = this;
    // どちらかが呼ばれるなどしていなくなったら終わり
    if (a.state !== 'social' || b.state !== 'social') return this.#end('sit', 'sit');
    this.t += dt;
    this.total += dt;
    if (this.total > 60) return this.#end('away', 'sit');
    this.#watchEachOther();
    const dist = Math.hypot(this.#pos(a).x - this.#pos(b).x, this.#pos(a).z - this.#pos(b).z);
    this[`_${this.kind}`](dt, dist);
  }

  // a が b の前まで歩いていく。gap … 体の中心どうしの距離
  #approach(dt, dist, gap, speed = 0.3) {
    const { a, b } = this;
    this.#face(dt, b, a);
    if (dist > gap + 0.05) {
      const k = this.#dir(b, a);
      const p = this.#pos(b);
      let target = new THREE.Vector3(p.x + Math.sin(k) * gap, 0, p.z + Math.cos(k) * gap);
      if (!a.isFree(target, a.zone)) target = p.clone().setY(0);
      a.moveTo(dt, target, speed);
      if (this.t > 14) this.#end('sit', 'sit'); // たどり着けない
      return false;
    }
    return this.#face(dt, a, b) < 0.25;
  }

  // ---- あいさつ ----
  _greet(dt, dist) {
    const { a, b } = this;
    if (this.phase === 'approach') {
      if (this.#approach(dt, dist, this.reach)) this.#go('nose', rand(1.6, 3));
    } else if (this.phase === 'nose') {
      this.#face(dt, a, b);
      this.#face(dt, b, a);
      if (this.t < this.wait) return;
      this.pair.affinity = Math.min(1, this.pair.affinity + 0.015);
      if (this.pair.affinity < 0.45 || !a.cat.canMove) return this.#end('away', 'sit');
      a.cat.strike('Caress_idle', 'alert'); // 頭と体をすりつける
      if (Math.random() < 0.5) b.cat.strike('Caress_idle', 'alert');
      this.#go('rub', 3.2);
    } else {
      a.halt(dt);
      b.halt(dt);
      if (this.t > this.wait) this.#end('sit', Math.random() < 0.5 ? 'lie' : 'sit');
    }
  }

  // ---- 毛づくろい ----
  _groom(dt, dist) {
    const { a, b } = this;
    if (this.phase === 'approach') {
      if (this.#approach(dt, dist, this.reach)) this.#go('nose', rand(1, 2));
    } else if (this.phase === 'nose') {
      if (this.t < this.wait) return;
      b.cat.setPose(Math.random() < 0.5 ? 'sit' : 'lie'); // なめてもらう方は、座るか伏せる
      this.#go('settle');
    } else if (this.phase === 'settle') {
      // なめる方は、相手の頭の横まで回りこむ
      b.halt(dt);
      const f = b.cat.root.rotation.y + 0.75;
      const p = this.#pos(b);
      const r = 0.36 * (a.cat.size + b.cat.size) * 0.5 + 0.06;
      const target = new THREE.Vector3(p.x + Math.sin(f) * r, 0, p.z + Math.cos(f) * r);
      if (this.t > 6 || !a.isFree(target, a.zone) || a.moveTo(dt, target, 0.22)) this.#go('turn');
    } else if (this.phase === 'turn') {
      b.halt(dt);
      const h = b.cat.bones.head.getWorldPosition(new THREE.Vector3());
      const p = this.#pos(a);
      if (a.faceTo(dt, Math.atan2(h.x - p.x, h.z - p.z)) > 0.12 && this.t < 3) return;
      a.cat.setPose('lick');
      this.#go('lick', rand(9, 18));
    } else {
      a.halt(dt);
      b.halt(dt);
      b.watch = null; // 気持ちよさそうに前を向いている
      if (this.t < this.wait) return;
      this.pair.affinity = Math.min(1, this.pair.affinity + 0.02);
      a.mind.need.lonely *= 0.4;
      b.mind.need.lonely *= 0.4;
      b.mind.need.dirty *= 0.5;
      this.#end('sit', 'lie');
    }
  }

  // ---- 遊び：追いかけっこ → じゃれ合い → 役を交代 ----
  _play(dt, dist) {
    const { a, b } = this; // a が追う方、b が逃げる方
    const s = Math.min(a.cat.size, b.cat.size) * 0.4 + 0.6;
    if (this.phase === 'approach') {
      if (dist > 1.1) this.#approach(dt, dist, 1.0, 0.5);
      else {
        // 遊びの誘い：身を低くして狙う
        a.cat.setPose('crouch');
        this.wiggled = false;
        this.#go('stalk', rand(1.8, 2.8));
      }
    } else if (this.phase === 'stalk') {
      this.#face(dt, a, b);
      this.#face(dt, b, a);
      if (!this.wiggled && this.t > 0.9) {
        this.wiggled = true;
        a.cat.wiggle(this.wait - this.t); // お尻フリフリ
      }
      if (this.t < this.wait) return;
      a.cat.setPose('alert');
      this.run = this.#escape();
      this.#go('chase', rand(1.8, 3.6));
    } else if (this.phase === 'chase') {
      const there = b.moveTo(dt, this.run, 1.55 * s);
      if (dist > 0.5) a.moveTo(dt, this.#pos(b).clone().setY(0), 1.6 * s);
      else this.#face(dt, a, b);
      if (there) this.run = this.#escape();
      if (this.t > this.wait) this.#go('gather');
    } else if (this.phase === 'gather') {
      if (this.#approach(dt, dist, this.reach * 0.95, 0.5)) this.#go('spar', 0.2);
    } else if (this.phase === 'spar') {
      // 交互に前足を出す
      this.#face(dt, a, b);
      this.#face(dt, b, a);
      if (this.t < this.wait) return;
      const x = this.round % 2 ? b : a;
      if (x.cat.canMove) x.cat.strike(['Attack_F', 'Attack_L', 'Attack_R'][Math.floor(Math.random() * 3)], 'alert');
      this.round++;
      this.#go('spar', rand(0.8, 1.5));
      if (this.round % 3 === 0) {
        this.pair.affinity = Math.min(1, this.pair.affinity + 0.008);
        for (const y of [a, b]) y.mind.need.playful *= 0.7;
        if (this.round >= 9 || Math.random() < 0.3) return this.#go('tired', 1.4);
        [this.a, this.b] = [b, a]; // 役を交代して、もう一度
        this.#go('approach');
      }
    } else {
      a.halt(dt);
      b.halt(dt);
      if (this.t > this.wait) this.#end('sit', Math.random() < 0.5 ? 'lick' : 'lie');
    }
  }

  // 逃げる先：相手から離れた、空いている場所
  #escape() {
    const zone = this.b.zone;
    const { bounds: q, nav } = this.b.world[zone];
    let best = this.#pos(this.b).clone();
    let score = -1;
    for (let i = 0; i < 14; i++) {
      const p = new THREE.Vector3(rand(q.minX, q.maxX), 0, rand(q.minZ, q.maxZ));
      const far = p.distanceTo(this.#pos(this.a)) - 0.35 * p.distanceTo(this.#pos(this.b));
      if (nav.open(p.x, p.z, 0.2) && far > score) {
        score = far;
        best = p;
      }
    }
    return best;
  }

  // ---- にらみ合い ----
  _tense(dt, dist) {
    const { a, b } = this;
    // 大胆さと体の大きさで、強気な方と弱気な方が決まる
    const power = (x) => x.mind.nature.bold + 0.6 * x.cat.size;
    const weak = power(a) < power(b) ? a : b;
    const strong = weak === a ? b : a;
    if (this.phase === 'approach') {
      if (dist > 1.15) this.#approach(dt, dist, 1.05, 0.22);
      else this.#go('stare', rand(1.8, 4));
    } else if (this.phase === 'stare') {
      const ea = this.#face(dt, a, b);
      const eb = this.#face(dt, b, a);
      if (this.t < this.wait || (Math.max(ea, eb) > 0.3 && this.t < 6)) return;
      weak.cat.setPose('hiss');
      this.social.onHiss?.(weak.cat);
      this.#go('hiss', rand(2.2, 3.6));
    } else if (this.phase === 'hiss') {
      a.halt(dt);
      b.halt(dt);
      if (this.t < this.wait) return;
      this.pair.affinity = Math.min(1, this.pair.affinity + 0.01); // 顔なじみになるにつれて、少しずつ慣れる
      const out = dist < 0.9 || Math.random() < 0.4 ? 'flee' : 'away';
      this.#end(weak === a ? out : 'sit', weak === b ? out : 'sit');
      strong.cat.attention = 0;
    }
  }
}
