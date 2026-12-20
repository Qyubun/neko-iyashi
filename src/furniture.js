// 部屋の家具（ソファ・キャットタワー）を置くファイル
//
// ※今は箱や円柱を組み合わせた「仮の家具」。あとで細かく作り直すときは、
//   このファイルの見た目の部分だけを差し替えればよい（猫が乗る位置 perches はそのまま使える）
//
// perches（猫が飛び乗れる場所）の書き方
//   id      … 名前
//   zone    … 'inside'（部屋）か 'garden'（庭）
//   base    … 床のどこから飛び乗るか（下の段から乗る場所では書かない）
//   top     … 着地する点（y が高さ）
//   face    … 飛び乗るときに向く方向（ラジアン。0 が +z、π/2 が +x）
//   faceTop … 乗ったあとに向き直る方向（書かなければそのまま）
//   clear   … 飛ぶときの山の高さ（ふちを越えるのに必要な分）
//   actions … 乗ったあとにすること（重み）
//   next    … さらに上の段（あれば、ときどきそこへ飛び乗る）
//   down    … 降りるときに着地する点
//   downTo  … 降りた先が別の段なら、その id

import * as THREE from 'three';

export function createFurniture() {
  const group = new THREE.Group();
  const box = (w, h, d, mat, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };

  // ---- ソファ（左の壁ぎわ、部屋の方を向く） ----
  const fabric = new THREE.MeshStandardMaterial({ color: '#7d8a99', roughness: 0.95 });
  const fabricDark = new THREE.MeshStandardMaterial({ color: '#6c7887', roughness: 0.95 });
  const legMat = new THREE.MeshStandardMaterial({ color: '#4a3526', roughness: 0.7 });
  const S = { x0: -1.98, x1: -1.13, z0: -0.5, z1: 1.1 }; // ソファが占める範囲
  const sx = (S.x0 + S.x1) / 2;
  const sz = (S.z0 + S.z1) / 2;
  const len = S.z1 - S.z0;
  box(S.x1 - S.x0, 0.24, len, fabricDark, sx, 0.2, sz); // 土台
  box(S.x1 - S.x0 - 0.2, 0.12, len - 0.24, fabric, sx + 0.1, 0.36, sz); // 座面クッション（上面 0.42）
  box(0.2, 0.55, len, fabricDark, S.x0 + 0.1, 0.6, sz); // 背もたれ
  box(S.x1 - S.x0, 0.2, 0.12, fabricDark, sx, 0.42, S.z0 + 0.06); // ひじ掛け
  box(S.x1 - S.x0, 0.2, 0.12, fabricDark, sx, 0.42, S.z1 - 0.06);
  for (const [x, z] of [[S.x0 + 0.06, S.z0 + 0.06], [S.x1 - 0.06, S.z0 + 0.06], [S.x0 + 0.06, S.z1 - 0.06], [S.x1 - 0.06, S.z1 - 0.06]]) {
    box(0.05, 0.08, 0.05, legMat, x, 0.04, z);
  }

  // ---- キャットタワー（右の壁ぎわ、2段） ----
  const wood = new THREE.MeshStandardMaterial({ color: '#c9a47a', roughness: 0.8 });
  const carpet = new THREE.MeshStandardMaterial({ color: '#e8e0d2', roughness: 1 });
  const rope = new THREE.MeshStandardMaterial({ color: '#b89968', roughness: 1 });
  const T = { x: 1.68, z: -0.5 };
  box(0.5, 0.04, 0.6, carpet, T.x, 0.02, T.z); // 台座
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.05, 12), rope); // 麻ひもを巻いた柱
  post.position.set(1.84, 0.525, T.z);
  post.castShadow = post.receiveShadow = true;
  group.add(post);
  box(0.42, 0.03, 0.38, carpet, 1.55, 0.5, -0.33); // 下の段（上面 0.515）
  box(0.46, 0.04, 0.46, carpet, 1.7, 1.05, -0.64); // 上の段（上面 1.07）
  // 上の段のふち（丸まって寝やすいように低い囲い）
  box(0.46, 0.06, 0.03, wood, 1.7, 1.1, -0.865);
  box(0.03, 0.06, 0.46, wood, 1.935, 1.1, -0.64);

  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  return {
    group,
    obstacles: [
      { minX: S.x0, maxX: S.x1 + 0.05, minZ: S.z0 - 0.05, maxZ: S.z1 + 0.05 },
      { minX: 1.3, maxX: 2, minZ: -0.85, maxZ: -0.15 },
    ],
    perches: [
      {
        id: 'sofa', zone: 'inside', base: V(-0.72, 0, 0.3), top: V(-1.42, 0.42, 0.3),
        face: -Math.PI / 2, faceTop: Math.PI / 2 + 0.3, clear: 0.15,
        actions: { sleep: 3, sit: 2, groom: 1 }, down: V(-0.75, 0, 0.45),
      },
      {
        id: 'tower1', zone: 'inside', base: V(0.98, 0, -0.33), top: V(1.5, 0.515, -0.33),
        face: Math.PI / 2, faceTop: -Math.PI / 2, clear: 0.12,
        actions: { sit: 2, idle: 1, groom: 1 }, next: 'tower2', down: V(0.95, 0, -0.2),
      },
      {
        id: 'tower2', zone: 'inside', top: V(1.66, 1.07, -0.62),
        face: Math.atan2(0.16, -0.29), faceTop: -2.2, clear: 0.12,
        actions: { sleep: 3, sit: 2 }, down: V(1.5, 0.515, -0.33), downTo: 'tower1',
      },
    ],
  };
}
