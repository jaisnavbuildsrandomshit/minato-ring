// The sign atlas: layout (used by the city generator) and the canvas drawing (browser only).
const S = 2048;
// [x, y, w, h, columns, count] in pixels
export const BLADES = [0, 0, 128, 768, 16, 16], FASCIAS = [0, 768, 512, 96, 4, 20], BOARDS = [0, 1248, 512, 96, 4, 8], SCREENS = [0, 1536, 512, 512, 4, 4];
let draw = 0;
export const reseedSigns = () => { draw = 0; };          // same city for every player
const any = n => { draw++; const t = Math.sin(draw * 12.9898) * 43758.5453; return Math.floor((t - Math.floor(t)) * n); };
export function cell([x, y, w, h, cols, n], i = any(n)) { const u = x + (i % cols) * w, v = y + Math.floor(i / cols) * h; return [(u + 1) / S, 1 - (v + h - 1) / S, (u + w - 1) / S, 1 - (v + 1) / S]; }

const vertical = ['ラーメン', 'ホテル黒', '居酒屋', '電脳部品', 'カラオケ', '夜市場', '薬局', '酒場', '麻雀倶楽部', '寿司処', '質屋', '珈琲', '義体修理', '銭湯', '占い', '駐車場'];
const wide = ['KURO HOTEL', '拉麺 24H', 'NOODLE BAR', 'SUZUME ARCADE', '電気街', 'PACHINKO 777', 'ORCHID CLUB', '串焼き 大将', 'MOTOR PARTS', 'KITA PHARMACY', 'ビデオ・ゲーム', 'NIGHT MARKET', 'TAKO TAKO', 'IMPLANT CLINIC', '中古カメラ', 'LUCKY PAWN', 'RAMEN YOKO', 'TEA HOUSE', '焼肉 炎', 'CAPSULE INN'];
const FONT = '"Yu Gothic UI","Hiragino Kaku Gothic ProN","Noto Sans CJK JP","Noto Sans JP","Microsoft YaHei",sans-serif';

/** White-on-black artwork; the shader multiplies in each sign's own colour, so 28 designs give hundreds of signs. */
export function drawAtlas() {
  const cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, S, S); g.textAlign = 'center'; g.textBaseline = 'middle';
  const glow = (t, x, y, px, max, weight = 800) => { g.font = `${weight} ${px}px ${FONT}`; const w = g.measureText(t).width, k = Math.min(1, max / w); g.save(); g.translate(x, y); g.scale(k, 1); g.shadowColor = '#fff'; g.shadowBlur = px * .16; g.fillStyle = '#fff'; g.fillText(t, 0, 0); g.shadowBlur = 0; g.fillText(t, 0, 0); g.restore(); };
  const at = ([x, y, w, h, c], i) => [x + (i % c) * w, y + Math.floor(i / c) * h, w, h];
  vertical.forEach((t, i) => { const [x, y, w, h] = at(BLADES, i), lit = i % 3 === 0, n = t.length, size = Math.min(100, (h - 70) / n * .92);
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.fillStyle = lit ? '#9a9a9a' : '#141414'; g.fillRect(x, y, w, h); g.strokeStyle = '#fff'; g.lineWidth = 5; if (!lit) { g.shadowColor = '#fff'; g.shadowBlur = 10; g.strokeRect(x + 9, y + 9, w - 18, h - 18); g.shadowBlur = 0; }
    [...t].forEach((c, k) => { const cy = y + h / 2 + (k - (n - 1) / 2) * ((h - 60) / n); if (lit) { g.font = `900 ${size}px ${FONT}`; g.fillStyle = '#080808'; g.fillText(c, x + w / 2, cy); } else glow(c, x + w / 2, cy, size, w - 26, 900); }); g.restore(); });
  wide.forEach((t, i) => { const [x, y, w, h] = at(FASCIAS, i), lit = i % 4 === 1; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.fillStyle = lit ? '#a8a8a8' : '#101010'; g.fillRect(x, y, w, h);
    if (lit) { g.font = `900 62px ${FONT}`; g.fillStyle = '#0a0a0a'; g.fillText(t, x + w / 2, y + h / 2 + 3, w - 40); } else { if (i % 2) { g.strokeStyle = '#ddd'; g.lineWidth = 3; g.strokeRect(x + 7, y + 7, w - 14, h - 14); } glow(t, x + w / 2, y + h / 2 + 3, 60, w - 44); } g.restore(); });
  const board = (i, bg, f) => { const [x, y, w, h] = at(BOARDS, i); g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.fillStyle = bg; g.fillRect(x, y, w, h); f(x, y, w, h); g.restore(); };
  board(0, '#0a0a0a', (x, y, w, h) => { for (let a = 0; a < 6; a++) for (let b = 0; b < 6; b++) if ((a + b) % 2) { g.fillStyle = '#fff'; g.fillRect(x + a * 16, y + b * 16, 16, 16); g.fillRect(x + w - 96 + a * 16, y + b * 16, 16, 16); } g.fillStyle = '#ffb347'; g.font = `900 54px ${FONT}`; g.fillText('START', x + w / 2, y + h / 2 + 3, 290); });
  [['中央区  2 km', 'Chuo'], ['湾岸線  出口 14', 'Wangan Route'], ['北門  800 m', 'Kitamon'], ['高架下  徐行', 'Under Viaduct'], ['旧市街  1.2 km', 'Old Quarter']].forEach(([a, b], i) => board(i + 1, '#0b4a34', (x, y, w, h) => { g.strokeStyle = '#d8e8e0'; g.lineWidth = 3; g.strokeRect(x + 6, y + 6, w - 12, h - 12); g.fillStyle = '#eef6f2'; g.textAlign = 'left'; g.font = `700 40px ${FONT}`; g.fillText(a, x + 26, y + 36); g.font = `600 24px ${FONT}`; g.fillText(b, x + 26, y + 72); g.textAlign = 'center'; g.font = `900 60px ${FONT}`; g.fillText('↑', x + w - 52, y + 48); }));
  for (const i of [6, 7]) board(i, i === 6 ? '#b9c6cc' : '#a03028', (x, y, w, h) => { for (let r = 0; r < 4; r++) for (let c = 0; c < 16; c++) { g.fillStyle = `hsl(${(c * 53 + r * 97) % 360} 60% 55%)`; g.fillRect(x + 14 + c * 31, y + 8 + r * 21, 18, 16); } });
  // LED screens: abstract adverts; motion and colour cycling are added in the shader
  const scr = (i, f) => { const [x, y, w, h] = at(SCREENS, i); g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); f(x, y, w, h); g.restore(); };
  scr(0, (x, y, w, h) => { const q = g.createLinearGradient(x, y, x, y + h); q.addColorStop(0, '#1b0a3a'); q.addColorStop(.6, '#c2255c'); q.addColorStop(1, '#ffb25a'); g.fillStyle = q; g.fillRect(x, y, w, h); g.fillStyle = '#ffe9c4'; g.beginPath(); g.arc(x + w / 2, y + 250, 120, 0, 7); g.fill(); g.fillStyle = '#c2255c'; for (let k = 0; k < 7; k++) g.fillRect(x, y + 240 + k * 22, w, 4 + k * 2); glow('夜を走れ', x + w / 2, y + 440, 92, w - 50, 900); });
  scr(1, (x, y, w, h) => { g.fillStyle = '#02222b'; g.fillRect(x, y, w, h); g.strokeStyle = '#54e6e0'; g.lineWidth = 9; for (let k = 0; k < 9; k++) { g.globalAlpha = 1 - k * .09; g.beginPath(); g.ellipse(x + w / 2, y + 215, 40 + k * 24, 170 - k * 9, k * .35, 0, 7); g.stroke(); } g.globalAlpha = 1; glow('SHIORI', x + w / 2, y + 440, 96, w - 50, 700); });
  scr(2, (x, y, w, h) => { g.fillStyle = '#f2ede2'; g.fillRect(x, y, w, h); g.fillStyle = '#d6301f'; g.beginPath(); g.arc(x + w / 2, y + 205, 150, 0, 7); g.fill(); g.fillStyle = '#fff'; g.font = `900 170px ${FONT}`; g.fillText('麺', x + w / 2, y + 215); g.fillStyle = '#151515'; g.font = `900 66px ${FONT}`; g.fillText('大盛 無料', x + w / 2, y + 435); });
  scr(3, (x, y, w, h) => { g.fillStyle = '#07070c'; g.fillRect(x, y, w, h); for (let k = 0; k < 26; k++) { g.fillStyle = `hsl(${205 + k * 4} 90% ${36 + k}%)`; const bh = 60 + 240 * Math.abs(Math.sin(k * .73) * Math.cos(k * .21)); g.fillRect(x + 20 + k * 18.4, y + 350 - bh, 12, bh); } glow('VANTA', x + w / 2, y + 438, 104, w - 50, 900); });
  return cv;
}
