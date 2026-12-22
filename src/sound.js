// 音を担当するファイル（ブラウザの Web Audio を使う）
//
// ・猫の声：鳴き声（録音）・ゴロゴロ（録音）・カリカリ食べる音と着地の音（プログラムで作る）
// ・まわりの音：昼の鳥・夜の虫（録音）、部屋の静かな空気の音（プログラムで作る）
// ・猫の声は「カメラ（＝マイク）から猫までの距離」で大きさが変わり、画面の左右に合わせて聞こえる
//   猫が別の場所（部屋と庭）にいるときは、窓越しにこもった小さな音になる
//
// 録音の素材は BigSoundBank（CC0）。切り出し方は tools/prep-sounds.sh
// ブラウザは、画面を一度タップ／クリックするまで音を出せない決まりがある。
// そのため最初は消音で、右上のスピーカーのボタンで音を出す（選んだ状態はこの端末に保存）

import * as THREE from 'three';

const STORAGE_KEY = 'neko-iyashi.sound';
const FILES = [
  'purr', 'birds', 'crickets', 'robin',
  'mew1', 'mew2', 'mew3', 'mew4', 'mew5',
  'meow1', 'meow2', 'meow3', 'meow4', 'meow5', 'meow6', 'meow7', 'meow8',
];
const MEWS = ['mew1', 'mew2', 'mew3', 'mew4', 'mew5']; // 短い「にゃ」（返事・あいさつ）
const MEOWS = ['meow1', 'meow2', 'meow3', 'meow4', 'meow5', 'meow6']; // はっきりした「にゃーん」

const isGarden = (z) => z < -2.07; // 部屋と庭の境目（窓の位置）

export class SoundSystem {
  constructor({ herd, camera, getHour }) {
    this.herd = herd;
    this.voices = new Map(); // 猫ごとの声の通り道
    this.camera = camera;
    this.getHour = getHour;
    this.enabled = localStorage.getItem(STORAGE_KEY) === 'on';
    this.ctx = null; // 音を出す準備（はじめて音を出すときに作る）
    this.buffers = {};
    this.robinWait = 20;

    // 一度画面に触れたら、音を出せるようにする（前回オンにしていた人向け）
    const unlock = () => {
      if (this.enabled) this.#start();
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    // 別のタブを見ている間は止める
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) this.ctx.suspend();
      else if (this.enabled) this.ctx.resume();
    });
  }

  // オン／オフを切り替える（ボタンから呼ぶ）
  toggle() {
    this.enabled = !this.enabled;
    localStorage.setItem(STORAGE_KEY, this.enabled ? 'on' : 'off');
    if (this.enabled) this.#start();
    else this.ctx?.suspend();
    return this.enabled;
  }

  // 音の準備：つなぎ方（下の図）を作って、録音を読み込む
  //   猫の声 → [距離で大きさ] → [こもり(ローパス)] → [左右] ┐
  //   鳥・虫・部屋の空気 → [場所で大きさ・こもり] ─────────┴→ [全体の音量] → スピーカー
  async #start() {
    if (this.ctx) {
      this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(ctx.destination);

    this.fx = ctx.createGain(); // カメラをつつく音など
    this.fx.connect(this.master);

    this.ambFilter = ctx.createBiquadFilter();
    this.ambFilter.type = 'lowpass';
    this.ambFilter.frequency.value = 18000;
    this.ambFilter.connect(this.master);

    this.noise = makeNoise(ctx);
    this.roomTone = this.#roomTone();

    const base = `${import.meta.env.BASE_URL}sounds/`;
    await Promise.all(
      FILES.map(async (name) => {
        try {
          const res = await fetch(`${base}${name}.mp3`);
          this.buffers[name] = await ctx.decodeAudioData(await res.arrayBuffer());
        } catch (e) {
          console.warn('音を読み込めませんでした', name, e);
        }
      }),
    );
    this.birds = new LoopTrack(ctx, this.buffers.birds, this.ambFilter);
    this.crickets = new LoopTrack(ctx, this.buffers.crickets, this.ambFilter);
  }

  get ready() {
    return !!this.ctx && this.ctx.state === 'running' && !!this.crickets;
  }

  // その猫の声の通り道（なければ作る）
  #voiceOf(one) {
    if (!this.voices.has(one)) {
      const ctx = this.ctx;
      const gain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 18000;
      const pan = ctx.createStereoPanner();
      gain.connect(filter).connect(pan).connect(this.master);
      this.voices.set(one, { gain, filter, pan, purr: new LoopTrack(ctx, this.buffers.purr, gain), purrLevel: 0, crunchWait: 0 });
    }
    return this.voices.get(one);
  }

  // 猫が鳴く：'mew'（短い返事）か 'meow'（はっきり鳴く）。口も合わせて開ける
  // 音が出せないときも口は動かす（消音で見ている人にも鳴いたのがわかるように）
  meow(one, kind = 'mew', delay = 0) {
    const list = kind === 'mew' ? MEWS : MEOWS;
    const name = list[Math.floor(Math.random() * list.length)];
    const buf = this.buffers[name];
    const rate = one.look.voice * (0.95 + Math.random() * 0.1);
    const dur = buf ? buf.duration / rate : kind === 'mew' ? 0.6 : 1.4;
    setTimeout(() => one.cat.say(dur), delay * 1000);
    if (!this.ready || !buf) return;
    this.#play(buf, this.#voiceOf(one).gain, 0.85, delay, rate);
  }

  // クリップが切り替わったとき（herd.onClip から呼ぶ）：動きに合わせて音を出す
  onClip(one, name) {
    if (name === 'Idle_3') {
      // 「鳴く」動き：口が開く 0.6秒後と 2.5秒後に合わせて鳴く（モデルの口の動きを調べた値）
      this.#voice(one, 'meow2', 0.6);
      this.#voice(one, Math.random() < 0.5 ? 'meow7' : 'mew1', 2.5);
    } else if (/^JumpUp\d_end|^JumpLand/.test(name)) {
      const soft = isGarden(one.cat.root.position.z) ? 0.5 : 1; // 庭の土の上は静か
      if (this.ready) this.#thud(this.#voiceOf(one).gain, soft * (name === 'JumpLand_Place' ? 0.6 : 1) * one.cat.size);
    }
  }

  #voice(one, name, delay) {
    const buf = this.buffers[name];
    if (this.ready && buf) this.#play(buf, this.#voiceOf(one).gain, 0.85, delay, one.look.voice * (0.97 + Math.random() * 0.06));
  }

  // 威嚇の「シャーッ」：息の音を、強く出してだんだん弱める
  hiss(cat) {
    const one = this.herd.cats.find((c) => c.cat === cat);
    cat.say(1);
    if (!this.ready || !one) return;
    const t = this.ctx.currentTime + 0.5;
    const out = this.#voiceOf(one).gain;
    this.#noiseBurst(t, { freq: 4200, q: 0.6, volume: 0.35, length: 0.9 }, out);
    this.#noiseBurst(t + 0.03, { freq: 7500, q: 0.8, volume: 0.2, length: 0.7 }, out);
  }

  // カメラをつつく「コツッ」
  tap() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.#noiseBurst(t, { freq: 900, q: 1.2, volume: 0.6, length: 0.06 }, this.fx);
    this.#noiseBurst(t + 0.01, { freq: 180, q: 0.8, volume: 0.7, length: 0.12, type: 'lowpass' }, this.fx);
  }

  // シャッターの「カシャッ」
  shutter() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.#noiseBurst(t, { freq: 3200, q: 0.8, volume: 0.35, length: 0.04 }, this.fx);
    this.#noiseBurst(t + 0.07, { freq: 2100, q: 0.8, volume: 0.4, length: 0.06 }, this.fx);
  }

  // レンズをなめる「ぺろ、ぺろ」
  lick(one) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    for (let i = 0; i < 4; i++) this.#noiseBurst(t + i * 0.59, { freq: 1500, q: 0.7, volume: 0.16, length: 0.16 }, this.#voiceOf(one).gain);
  }

  // 録音を1回流す
  #play(buffer, dest, volume, delay = 0, rate = 1) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate; // 少しだけ高さを変えて、毎回同じに聞こえないように
    const g = ctx.createGain();
    g.gain.value = volume;
    src.connect(g).connect(dest);
    src.start(ctx.currentTime + delay);
  }

  // 着地の「トッ」：低い音と、こもった雑音を短く
  #thud(out, strength) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + 0.05;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(90, t);
    osc.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(0.5 * strength, t + 0.008);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
    osc.connect(og).connect(out);
    osc.start(t);
    osc.stop(t + 0.2);
    this.#noiseBurst(t, { freq: 350, q: 0.7, volume: 0.25 * strength, length: 0.09, type: 'lowpass' }, out);
  }

  // カリカリを噛む「カリッ」：高めの雑音をごく短く
  #crunch(out) {
    const t = this.ctx.currentTime;
    const n = 1 + Math.floor(Math.random() * 3); // 1回で1〜3つ割れる
    for (let i = 0; i < n; i++) {
      this.#noiseBurst(t + i * (0.02 + Math.random() * 0.03), {
        freq: 2200 + Math.random() * 2600,
        q: 1.4,
        volume: 0.18 + Math.random() * 0.12,
        length: 0.03 + Math.random() * 0.04,
      }, out);
    }
  }

  #noiseBurst(t, { freq, q, volume, length, type = 'bandpass' }, out) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(volume, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + length);
    src.connect(f).connect(g).connect(out);
    src.start(t, Math.random() * 1.5);
    src.stop(t + length + 0.02);
  }

  // 部屋の静かな空気の音（とても小さな低い「サー」）
  #roomTone() {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 500;
    const g = ctx.createGain();
    g.gain.value = 0;
    src.connect(f).connect(g).connect(this.master);
    src.start();
    return g;
  }

  // 1匹ぶんの声：距離・場所・左右と、ゴロゴロ・カリカリ
  #updateVoice(one, dt, now, cam, camInGarden) {
    const { cat, brain } = one;
    const v = this.#voiceOf(one);
    const p = cat.bones.head.getWorldPosition(new THREE.Vector3());
    const dist = p.distanceTo(cam);
    const sameZone = isGarden(cat.root.position.z) === camInGarden;
    // 近いほど大きく（0.7mでいちばん大きい）。別の場所にいたら窓越しにこもって小さく
    let level = THREE.MathUtils.clamp(1.3 / Math.max(dist, 0.7), 0.08, 1.4);
    if (!sameZone) level *= 0.45;
    v.gain.gain.setTargetAtTime(level, now, 0.1);
    v.filter.frequency.setTargetAtTime(sameZone ? 18000 : 1100, now, 0.2);
    // 画面の右にいれば右から聞こえる（カメラの後ろ側なら真ん中）
    p.project(this.camera);
    v.pan.pan.setTargetAtTime(p.z < 1 ? THREE.MathUtils.clamp(p.x * 0.7, -0.8, 0.8) : 0, now, 0.1);

    // ゴロゴロ：撫でられているとき。カメラの前でこちらを見ているときや、なめ合っているときも小さく
    let purr = 0;
    if (brain.petting) purr = 1;
    else if (brain.state === 'knead' || brain.state === 'belly') purr = 0.6;
    else if (brain.state === 'camera') purr = 0.3 + 0.5 * cat.fondness;
    else if (brain.meet?.kind === 'groom') purr = 0.5;
    else if (cat.attention > 0 && cat.fondness > 0.6) purr = 0.35;
    else if (brain.state === 'eat') purr = 0.2;
    v.purrLevel += (purr - v.purrLevel) * Math.min(1, dt * (purr > v.purrLevel ? 1.2 : 0.7));
    v.purr.setLevel(v.purrLevel * 0.9);
    v.purr.tick();

    // カリカリ：食べる動きのあいだ、ときどき噛む（ひと休みもはさむ）
    if (cat.actName === 'Eating') {
      v.crunchWait -= dt;
      if (v.crunchWait <= 0) {
        this.#crunch(v.gain);
        v.crunchWait = Math.random() < 0.15 ? 0.8 + Math.random() * 0.6 : 0.16 + Math.random() * 0.25;
      }
    }
  }

  // ===== 毎フレーム =====
  update(dt) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const cam = this.camera.position;
    const camInGarden = isGarden(cam.z);

    // いなくなった猫の声を片づける
    for (const [one, v] of this.voices) {
      if (this.herd.cats.includes(one)) continue;
      v.purr.setLevel(0);
      v.gain.disconnect();
      this.voices.delete(one);
    }
    for (const one of this.herd.cats) if (one.started) this.#updateVoice(one, dt, now, cam, camInGarden);

    // --- まわりの音：時刻で昼の鳥と夜の虫を入れ替える ---
    const h = this.getHour();
    const day = smooth(h, 5.5, 7) * (1 - smooth(h, 17.5, 19)); // 0〜1
    const night = smooth(h, 19, 20.5) + (1 - smooth(h, 4, 5.5)); // 夜の虫
    // 庭のカメラなら大きく、部屋の中なら開いた窓越しに小さくこもって
    const amb = camInGarden ? 1 : 0.3;
    this.ambFilter.frequency.setTargetAtTime(camInGarden ? 18000 : 2200, now, 0.3);
    this.birds.setLevel(0.45 * day * amb);
    this.crickets.setLevel(0.35 * Math.min(1, night) * amb);
    this.birds.tick();
    this.crickets.tick();
    // ときどき近くでコマドリが鳴く（昼だけ）
    this.robinWait -= dt;
    if (this.robinWait <= 0) {
      this.robinWait = 25 + Math.random() * 50;
      if (day > 0.5 && this.buffers.robin) this.#play(this.buffers.robin, this.ambFilter, 0.35 * amb, 0, 0.95 + Math.random() * 0.1);
    }
    this.roomTone.gain.setTargetAtTime(camInGarden ? 0 : 0.012, now, 0.5);
  }
}

// 長い録音をくり返し流す。つなぎ目でプツッとならないよう、終わりと次の始まりを少し重ねて入れ替える
class LoopTrack {
  constructor(ctx, buffer, dest, fade = 1.5) {
    this.ctx = ctx;
    this.buffer = buffer;
    this.fade = fade;
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.out.connect(dest);
    this.next = 0; // 次の1回を流し始める時刻
    this.level = 0;
  }

  setLevel(v) {
    this.level = v;
    this.out.gain.setTargetAtTime(v, this.ctx.currentTime, 0.4);
  }

  // 毎フレーム呼ぶ：そろそろ今の1回が終わるなら、次の1回を重ねて流し始める
  tick() {
    if (!this.buffer) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    if (this.level < 0.001 && now > this.next) return; // 聞こえないあいだは流さない
    if (now < this.next - 0.5) return;
    const start = Math.max(now + 0.05, this.next);
    const dur = this.buffer.duration;
    const src = ctx.createBufferSource();
    src.buffer = this.buffer;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, start);
    g.gain.linearRampToValueAtTime(1, start + this.fade);
    g.gain.setValueAtTime(1, start + dur - this.fade);
    g.gain.linearRampToValueAtTime(0, start + dur);
    src.connect(g).connect(this.out);
    src.start(start);
    this.next = start + dur - this.fade;
  }
}

// 雑音（ザー）を2秒ぶん作っておく。少し低めにそろえた「ピンクノイズ」に近い音
function makeNoise(ctx) {
  const len = ctx.sampleRate * 2;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99765 * b0 + w * 0.099046;
    b1 = 0.963 * b1 + w * 0.2965164;
    b2 = 0.57 * b2 + w * 1.0526913;
    d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
  }
  return buf;
}

// a〜b のあいだで 0 から 1 へなめらかに変わる
function smooth(x, a, b) {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
