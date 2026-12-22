// マップからカメラを選ぶ画面
// 部屋と庭を上から見た図に、カメラの位置と向き、猫たちの今いる場所を描く

import { CAMERAS } from './cameras.js';

const NS = 'http://www.w3.org/2000/svg';
const VIEW = { x: -4.9, y: -7.9, w: 9.8, h: 12.3 }; // 図に入れる範囲（m）。上が庭の奥

function el(name, attrs, parent, text) {
  const e = document.createElementNS(NS, name);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (text !== undefined) e.textContent = text;
  parent?.append(e);
  return e;
}

// onPick(番号) … カメラが選ばれた
export function setupMap({ world, herd, rig, onPick }) {
  const panel = document.getElementById('map-panel');
  const svg = document.getElementById('map');
  const list = document.getElementById('map-list');
  svg.setAttribute('viewBox', `${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}`);

  // ---- 部屋と庭 ----
  const box = (b, pad, cls) => el('rect', { x: b.minX - pad, y: b.minZ - pad, width: b.maxX - b.minX + pad * 2, height: b.maxZ - b.minZ + pad * 2, rx: 0.1, class: cls }, svg);
  box(world.garden.bounds, 0.3, 'garden');
  box(world.inside.bounds, 0.3, 'house');
  for (const zone of [world.garden, world.inside]) {
    for (const o of zone.obstacles) el('rect', { x: o.minX, y: o.minZ, width: o.maxX - o.minX, height: o.maxZ - o.minZ, rx: 0.06, class: zone === world.inside ? 'thing' : 'plant' }, svg);
  }
  el('text', { x: -4.3, y: -7.15, class: 'place' }, svg, '庭');
  el('text', { x: -4.3, y: 3.9, class: 'place' }, svg, '部屋');

  const catLayer = el('g', {}, svg);

  // ---- カメラ ----
  const marks = CAMERAS.map((c, i) => {
    const [x, , z] = c.pos;
    const g = el('g', { class: 'cam', role: 'button', tabindex: 0, 'aria-label': `カメラ${c.id} ${c.name}`, transform: `translate(${x} ${z})` }, svg);
    // 映る向きを扇形で表す（真下を見るカメラは円）
    const a = Math.atan2(c.look[0] - x, c.look[2] - z);
    if (Math.hypot(c.look[0] - x, c.look[2] - z) < 1) el('circle', { r: 1.2, class: 'cone' }, g);
    else {
      const p = (d) => `${Math.sin(a + d) * 1.7} ${Math.cos(a + d) * 1.7}`;
      el('path', { d: `M0 0L${p(-0.5)}A1.7 1.7 0 0 0 ${p(0.5)}Z`, class: 'cone' }, g);
    }
    el('circle', { r: 0.62, class: 'hit' }, g);
    el('circle', { r: 0.4, class: 'dot' }, g);
    el('text', { y: 0.16, class: 'num' }, g, String(Number(c.id)));
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = `${Number(c.id)} ${c.name}`;
    list.append(b);
    for (const t of [g, b]) t.addEventListener('click', () => pick(i));
    g.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && pick(i));
    return { g, b };
  });

  function pick(i) {
    close();
    onPick(i);
  }

  // ---- 猫の今いる場所 ----
  const dots = new Map();
  function drawCats() {
    for (const [one, d] of dots) if (!herd.cats.includes(one)) d.remove(), dots.delete(one);
    for (const one of herd.cats) {
      if (!one.started) continue;
      if (!dots.has(one)) {
        const g = el('g', { class: 'cat' }, catLayer);
        // 猫の顔（耳が2つ）
        el('path', { d: 'M-.22-.02L-.2-.3L-.06-.19H.06L.2-.3L.22-.02A.22.2 0 1 1-.22-.02Z' }, g);
        el('text', { y: 0.5 }, g, one.look.name);
        dots.set(one, g);
      }
      const p = one.cat.root.position;
      const g = dots.get(one);
      g.setAttribute('transform', `translate(${p.x} ${p.z})`);
      g.classList.toggle('home', one.brain.resident);
    }
  }

  let timer = 0;
  function open() {
    marks.forEach(({ g, b }, i) => {
      g.classList.toggle('on', i === rig.index);
      b.classList.toggle('on', i === rig.index);
    });
    panel.hidden = false;
    drawCats();
    clearInterval(timer);
    timer = setInterval(() => (panel.hidden ? clearInterval(timer) : drawCats()), 200);
  }
  const close = () => (panel.hidden = true);
  document.getElementById('camera-btn').addEventListener('click', open);
  return { open, close };
}
