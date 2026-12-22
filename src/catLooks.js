// 遊びに来る猫たちの一覧（見た目と性格）
//
//   body … 体型（simple:ふつう fat:太め skinny:細め stray:のら kitten:子猫）
//   coat … 毛柄（public/models/coats の名前。無いときは、もとの茶トラ柄）
//   size … 大きさの倍率
//   性格（どれも 0〜1）
//     bold   … 大胆さ（家に入ってくる・高い所や知らない猫を怖がらない）
//     playful… 遊び好き
//     lazy   … のんびり屋（よく寝る・歩くのが遅い）
//     social … 人や猫が好き
//     vocal  … おしゃべり
//   voice … 声の高さ（1がふつう。小さいほど低い）

// この家の猫。いつも必ずいる
export const HOME_CAT = {
  id: 'home', name: 'うちの猫', body: 'simple', coat: null, size: 1, voice: 1,
  bold: 0.6, playful: 0.6, lazy: 0.4, social: 0.65, vocal: 0.5,
};

// 外から遊びに来る猫たち
export const VISITORS = [
  { id: 'kuro', name: '黒猫', body: 'simple', coat: 'simple_black', bright: 2.1, size: 0.98, voice: 0.95, bold: 0.7, playful: 0.6, lazy: 0.3, social: 0.5, vocal: 0.3 },
  { id: 'shiro', name: '白猫', body: 'simple', coat: 'simple_white', bright: 1.05, size: 0.95, voice: 1.1, bold: 0.3, playful: 0.4, lazy: 0.5, social: 0.6, vocal: 0.4 },
  { id: 'hachi', name: 'ハチワレ', body: 'simple', coat: 'simple_tuxedo', bright: 1.35, size: 1.02, voice: 0.98, bold: 0.8, playful: 0.7, lazy: 0.3, social: 0.8, vocal: 0.8 },
  { id: 'cha', name: '茶トラ', body: 'simple', coat: 'simple_orange', bright: 1.3, size: 1.05, voice: 0.92, bold: 0.7, playful: 0.6, lazy: 0.5, social: 0.9, vocal: 0.7 },
  { id: 'ushi', name: '太った牛柄の猫', body: 'fat', coat: 'fat_cow', bright: 1.2, size: 1.08, voice: 0.82, bold: 0.6, playful: 0.2, lazy: 0.9, social: 0.6, vocal: 0.3 },
  { id: 'maru', name: 'まるまるした茶トラ', body: 'fat', coat: 'fat_orange', bright: 1.3, size: 1.05, voice: 0.85, bold: 0.8, playful: 0.3, lazy: 0.85, social: 0.8, vocal: 0.6 },
  { id: 'cream', name: 'ほっそりした薄茶の猫', body: 'skinny', coat: 'skinny_cream', bright: 1.35, size: 0.98, voice: 1.12, bold: 0.4, playful: 0.7, lazy: 0.2, social: 0.6, vocal: 0.9 },
  { id: 'koge', name: 'ほっそりしたこげ茶の猫', body: 'skinny', coat: 'skinny_brown', bright: 1.6, size: 1, voice: 1.08, bold: 0.6, playful: 0.8, lazy: 0.2, social: 0.4, vocal: 0.6 },
  { id: 'sabi', name: 'サビ猫', body: 'stray', coat: 'stray_tortie', bright: 1.5, size: 0.97, voice: 1, bold: 0.35, playful: 0.4, lazy: 0.4, social: 0.25, vocal: 0.3 },
  { id: 'kiji', name: 'キジトラのボス', body: 'stray', coat: 'stray_tabby', bright: 1.5, size: 1.1, voice: 0.78, bold: 0.95, playful: 0.3, lazy: 0.4, social: 0.2, vocal: 0.4 },
  { id: 'kousi', name: '牛柄の子猫', body: 'kitten', coat: 'kitten_cow', bright: 1.2, size: 1.05, voice: 1.4, bold: 0.6, playful: 1, lazy: 0.4, social: 0.9, vocal: 0.8 },
  { id: 'kocha', name: '茶トラの子猫', body: 'kitten', coat: 'kitten_orange', bright: 1.25, size: 1, voice: 1.45, bold: 0.45, playful: 1, lazy: 0.4, social: 0.8, vocal: 0.9 },
];
