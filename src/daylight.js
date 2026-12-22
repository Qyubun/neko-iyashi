// 現実の時刻に合わせて、部屋の明るさを変えるファイル
//
// ・日の出／日の入りの時刻は季節で変わる（夏は早く明け、冬は遅い。日本くらいの緯度を想定）
// ・昼は窓から日差し、夕方はオレンジ色、夜は暗くなって月明かりだけ
// ・夕方〜23時までは部屋の照明が点いている（家の人が点けた想定）

import * as THREE from 'three';
import { getHour, getNow } from './gameTime.js';

const smooth = (x, a, b) => THREE.MathUtils.smoothstep(x, a, b);

// その日の日の出・日の入り（時）と、太陽の一番高い角度
export function sunTimes(date) {
  const start = new Date(date.getFullYear(), 0, 0);
  const dayOfYear = Math.floor((date - start) / 86400000);
  const season = Math.cos((2 * Math.PI * (dayOfYear - 172)) / 365); // 夏至で1、冬至で-1
  const dayLength = 12 + 2.4 * season;
  const noon = 11.75;
  return {
    sunrise: noon - dayLength / 2,
    sunset: noon + dayLength / 2,
    maxElevation: 0.95 + 0.4 * season, // ラジアン（冬は低く、夏は高い）
  };
}

// 太陽の高さ（ラジアン、マイナスは地平線の下）と、1日のどのあたりか(0=日の出,1=日の入り)
export function sunState(date) {
  const h = getHour(date);
  const { sunrise, sunset, maxElevation } = sunTimes(date);
  if (h >= sunrise && h <= sunset) {
    const t = (h - sunrise) / (sunset - sunrise);
    return { elevation: Math.sin(Math.PI * t) * maxElevation, t };
  }
  // 夜：日の出・日の入りから離れるほど深く沈む（1時間で約15度）
  const after = h > sunset ? h - sunset : h + 24 - sunset;
  const before = h < sunrise ? sunrise - h : sunrise + 24 - h;
  return { elevation: -Math.min(after, before) * 0.26, t: h > sunset ? 1 : 0 };
}

export function createDaylight(scene) {
  // 空と床の照り返しによる、部屋全体のぼんやりした明るさ
  const hemi = new THREE.HemisphereLight('#fff6ea', '#8a6f55', 1.1);
  scene.add(hemi);

  // 太陽（窓の外から差し込む。影を作る）
  const sun = new THREE.DirectionalLight('#fff1dc', 2.2);
  // 影を作る範囲：部屋と庭がまるごと入る広さ
  sun.target.position.set(0, 0, -2.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -7.5, right: 7.5, top: 7.5, bottom: -7.5, near: 1, far: 40 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 4;
  scene.add(sun, sun.target);

  // 月明かり（夜だけ、青白く弱い）
  const moon = new THREE.DirectionalLight('#9fb4ff', 0);
  moon.position.set(1.5, 6, -9);
  scene.add(moon);

  // 窓から入った光の照り返し（昼だけ、部屋の奥をほんのり明るくする）
  const bounce = new THREE.PointLight('#fff3e0', 0, 6, 1.2);
  bounce.position.set(0.5, 1.0, -1.3);
  scene.add(bounce);

  // 庭の外灯（窓の上。照明と同じ時間に点く）
  const porch = new THREE.PointLight('#ffd49a', 0, 6, 1.6);
  porch.position.set(1.6, 2.3, -2.45);
  scene.add(porch);

  // 空の色と、遠くがかすむ霧
  scene.background = new THREE.Color();
  scene.fog = new THREE.Fog('#ffffff', 14, 45);

  // 天井の照明（リビング側と、ベッド側の2つ）
  const lamp = new THREE.PointLight('#ffdcb0', 0, 8, 1.5);
  lamp.position.set(-0.3, 2.4, 0.0);
  scene.add(lamp);
  const lamp2 = new THREE.PointLight('#ffd6a8', 0, 7, 1.5);
  lamp2.position.set(-0.2, 2.4, 2.9);
  scene.add(lamp2);

  const DAY_SKY = new THREE.Color('#a8cbe8');
  const DUSK_SKY = new THREE.Color('#e9a27a');
  const NIGHT_SKY = new THREE.Color('#0a0f1e');
  const NOON_SUN = new THREE.Color('#fff4e2');
  const LOW_SUN = new THREE.Color('#ff9a52');
  const tmp = new THREE.Color();

  const state = { day: 1, dark: false, lampOn: false };
  let first = true;

  function update(date) {
    const { elevation, t } = sunState(date);
    const h = getHour(date);
    const { sunset } = sunTimes(date);

    const day = smooth(elevation, -0.12, 0.22); // 0=夜 1=昼
    const golden = day * (1 - smooth(elevation, 0.05, 0.45)); // 朝夕の赤み
    const lampOn = h >= sunset - 0.5 && h < 23; // 夕方〜23時は照明オン

    // 太陽：朝は左（東）、夕方は右（西）から、高さに合わせて差し込む
    // 庭の側（-z）の空から、朝は左（東）・夕方は右（西）
    const x = THREE.MathUtils.lerp(-9, 9, t);
    const y = 1 + Math.sin(Math.max(elevation, 0.08)) * 10;
    sun.position.set(x, y, -12);
    sun.intensity = 2.4 * day;
    sun.color.copy(tmp.copy(NOON_SUN).lerp(LOW_SUN, golden));

    hemi.intensity = 0.1 + 1.0 * day + (lampOn ? 0.35 * (1 - day) : 0); // 照明の照り返しも足す
    hemi.color.set(day > 0.3 ? '#fff6ea' : lampOn ? '#ffe2c0' : '#8090c0');
    moon.intensity = 0.6 * (1 - day);
    bounce.intensity = 2.2 * day;

    // 照明は少しずつ明るさを変える（パッと切り替わらないように）
    // （開いた直後だけは、すぐにその明るさにする）
    const lampTarget = lampOn ? 5 : 0;
    lamp.intensity = first ? lampTarget : lamp.intensity + (lampTarget - lamp.intensity) * 0.15;
    lamp2.intensity = lamp.intensity * 0.8;
    porch.intensity = (lampTarget / 5) * 3;
    first = false;

    // 空の色（背景と霧を同じ色にすると、遠くが空に溶け込む）
    const sky = tmp.copy(NIGHT_SKY).lerp(DAY_SKY, day).lerp(DUSK_SKY, golden * 0.7);
    scene.background.copy(sky);
    scene.fog.color.copy(sky);

    state.day = day;
    state.lampOn = lampOn;
    state.dark = day < 0.3 && !lampOn; // 暗くて普通のカメラでは見えにくい
  }

  update(getNow());
  return { update, state };
}
