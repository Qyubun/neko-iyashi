// 猫の一覧（右上の名前とハートを押すと開く）
// ・今いる猫と、それぞれのなつき度を見る
// ・名前を押すと、その猫を「呼ぶ」「おやつ」の相手に選ぶ
// ・首輪をつける・外す

import { COLLAR_COLORS } from './collar.js';
import { MAX_COLLARS } from './bond.js';

const make = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  if (tag === 'button') e.type = 'button';
  return e;
};

export function hearts(value) {
  const box = make('span', 'hearts');
  box.append(make('span', 'empty', '♥♥♥♥♥'));
  const fill = make('span', 'fill', '♥♥♥♥♥');
  fill.style.width = `${(value / 5) * 100}%`;
  box.append(fill);
  return box;
}

export function setupCatList({ herd, bond, getFocus, setFocus, toast }) {
  const panel = document.getElementById('cats-panel');
  const list = document.getElementById('cats-list');
  let choosing = null; // 首輪の色を選んでいる猫

  function draw() {
    list.replaceChildren();
    for (const one of herd.cats.filter((c) => c.started && !c.leaving)) {
      const { id, name } = one.look;
      const color = bond.collars[id];
      const row = make('div', 'cat-row');
      row.classList.toggle('on', one === getFocus());
      const pick = make('button', 'cat-name');
      pick.append(make('span', '', name), hearts(bond.hearts(id)));
      pick.addEventListener('click', () => {
        setFocus(one);
        draw();
      });
      const collar = make('button', 'collar-btn', color ? '首輪' : '首輪をつける');
      if (color) {
        const dot = make('i', 'dot');
        dot.style.background = color;
        collar.prepend(dot);
      }
      collar.addEventListener('click', () => {
        choosing = choosing === id ? null : id;
        draw();
      });
      row.append(pick, collar);
      if (choosing === id) {
        const colors = make('div', 'colors');
        COLLAR_COLORS.forEach((c, i) => {
          const b = make('button', 'color');
          b.style.background = c;
          b.setAttribute('aria-label', `首輪の色${i + 1}`);
          b.classList.toggle('on', c === color);
          b.addEventListener('click', () => put(one, c));
          colors.append(b);
        });
        if (color) {
          const off = make('button', 'collar-off', 'はずす');
          off.addEventListener('click', () => put(one, null));
          colors.append(off);
        }
        row.append(colors);
      }
      list.append(row);
    }
  }

  function put(one, color) {
    const had = !!bond.collars[one.look.id];
    if (!herd.setCollar(one, color)) return toast(one.leaving ? '帰るところみたい' : `首輪をつけられるのは、外から来た猫${MAX_COLLARS}匹までです`);
    choosing = null;
    if (one.look.id !== 'home' && !had) toast(`${one.look.name}が うちの子になった`);
    else if (one.look.id !== 'home' && !color) toast(`${one.look.name}の首輪をはずした`);
    draw();
  }

  document.getElementById('bond').addEventListener('click', () => {
    choosing = null;
    draw();
    panel.hidden = false;
  });
  return { refresh: () => panel.hidden || draw() };
}
