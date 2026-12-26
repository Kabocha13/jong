// 言語化 (65.0〜) の「図形を伝える」で使う図形。設計書は docs/verbal-design.md の 4.1。
//   お題は、よく似た6つの図形とそのうちの1つ。図形は大きい形 a・小さい形 b・点か線 c の組み合わせで、
//   6つは決まった数の特徴 (難しさ1は2つ、2は3つ、3は4つ) だけが違う。その特徴を全部書かないと1つに決まらない。
//   乱数で作るので、お題は使い切らない。見本の文・足りない特徴・わざと足りない文も、図形の特徴から作る。
//   画面と AI の読み手には同じ部品 (prims) を渡す。画面は SVG、AI は PNG (外部のライブラリは使わない) で描く。

import { deflateSync } from 'node:zlib';

const DIRS = {
  up: { label: '真上', x: 0, y: -1 },
  upright: { label: '右上', x: Math.SQRT1_2, y: -Math.SQRT1_2 },
  right: { label: '右', x: 1, y: 0 },
  downright: { label: '右下', x: Math.SQRT1_2, y: Math.SQRT1_2 },
  down: { label: '真下', x: 0, y: 1 },
  downleft: { label: '左下', x: -Math.SQRT1_2, y: Math.SQRT1_2 },
  left: { label: '左', x: -1, y: 0 },
  upleft: { label: '左上', x: -Math.SQRT1_2, y: -Math.SQRT1_2 }
};
const DIR_KEYS = Object.keys(DIRS);
const SHAPES = { circle: '丸', square: '四角', triangle: '三角', diamond: 'ひし形' };
const SHAPE_KEYS = Object.keys(SHAPES);
const FILLS = { w: '白い', b: '黒い' };
const PLACES = { up: '上', down: '下', left: '左', right: '右' };
const POINTS = { up: '上向き', right: '右向き', down: '下向き', left: '左向き' };

/** 特徴のキー → 本人に見せる名前 (「足りなかったこと」として出す) */
export const FEATURES = {
  'a.k': '大きい形が何か',
  'a.fill': '大きい形の色',
  'b.k': '小さい形が何か',
  'b.fill': '小さい形の色',
  'b.dir': '小さい形の位置',
  'b.rel': '小さい形が離れているか、くっついているか、重なっているか',
  'b.size': '小さい形の大きさ',
  'b.point': '小さい三角の向き',
  'c.k': '点か線か',
  'c.n': '点や線の数',
  'c.place': '点や線の場所',
  'c.align': '点の並びや線の向き (横か縦か)'
};
const COARSE = ['a.k', 'a.fill', 'b.k', 'b.fill', 'b.dir', 'c.k', 'c.place'];
const SUBTLE = ['b.rel', 'b.size', 'b.point', 'c.n', 'c.align'];

// ---------------------------------------------------------------
// 1. 形と配置 (100×100 の箱)
// ---------------------------------------------------------------
const MAIN_R = 19;
const SUB_R = { s: 5.5, m: 10 };
const GAP_APART = 8;
const STROKE = 2;

/** 中心を (0,0) とした形。丸は半径 r、ほかは頂点の列 */
function shapeOf(k, size, point = 'up') {
  if (k === 'circle') return { r: size };
  if (k === 'square') { const q = size * 0.9; return { pts: [[-q, -q], [q, -q], [q, q], [-q, q]] }; }
  const q = size * 1.2;
  if (k === 'diamond') return { pts: [[0, -q], [q, 0], [0, q], [-q, 0]] };
  const base = [[0, -q], [q * 0.866, q / 2], [-q * 0.866, q / 2]];
  const turn = { up: 0, right: 90, down: 180, left: 270 }[point] * Math.PI / 180;
  return { pts: base.map(([x, y]) => [x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn)]) };
}

/** 点 (x, y) から形の境界までの距離。中は負 */
function distanceTo(shape, x, y) {
  if (shape.r != null) return Math.hypot(x, y) - shape.r;
  const p = shape.pts;
  let best = Infinity;
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i, i += 1) {
    const [xi, yi] = p[i];
    const [xj, yj] = p[j];
    const ex = xj - xi;
    const ey = yj - yi;
    const t = Math.min(1, Math.max(0, ((x - xi) * ex + (y - yi) * ey) / (ex * ex + ey * ey)));
    best = Math.min(best, Math.hypot(x - xi - ex * t, y - yi - ey * t));
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside ? -best : best;
}

function outline(shape, n = 72) {
  if (shape.r != null) return Array.from({ length: n }, (_, i) => { const t = (i / n) * 2 * Math.PI; return [shape.r * Math.cos(t), shape.r * Math.sin(t)]; });
  const out = [];
  const m = Math.ceil(n / shape.pts.length);
  shape.pts.forEach(([x, y], i) => {
    const [x2, y2] = shape.pts[(i + 1) % shape.pts.length];
    for (let s = 0; s < m; s += 1) out.push([x + ((x2 - x) * s) / m, y + ((y2 - y) * s) / m]);
  });
  return out;
}

/** main の dir の向きに sub を置き、2つの境界の間がちょうど gap (負なら重なりの深さ) になる距離を探す */
function distanceForGap(main, sub, dir, gap) {
  const edge = outline(sub);
  const gapAt = t => Math.min(...edge.map(([x, y]) => distanceTo(main, x + dir.x * t, y + dir.y * t)));
  let lo = 0;
  let hi = 90;
  for (let i = 0; i < 40; i += 1) {
    const mid = (lo + hi) / 2;
    if (gapAt(mid) < gap) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

const boundsOf = pts => ({
  x0: Math.min(...pts.map(p => p[0])), x1: Math.max(...pts.map(p => p[0])),
  y0: Math.min(...pts.map(p => p[1])), y1: Math.max(...pts.map(p => p[1]))
});
const apartBy = (a, b, m) => a.x0 - m >= b.x1 || b.x0 - m >= a.x1 || a.y0 - m >= b.y1 || b.y0 - m >= a.y1;
const round = x => Math.round(x * 10) / 10;

/** 特徴 → 描く部品。形として成り立たない組み合わせ (黒の上の黒・はみ出し・ぶつかり) は null */
function layout(f) {
  const main = shapeOf(f.a.k, MAIN_R);
  const mainBox = boundsOf(outline(main));
  const { b } = f;
  if (b.rel !== 'apart' && f.a.fill === 'b' && b.fill === 'b') return null;
  if (b.rel === 'inside' && (b.size !== 's' || !['circle', 'square'].includes(f.a.k))) return null;
  const sub = shapeOf(b.k, SUB_R[b.size], b.point);
  const dir = DIRS[b.dir];
  const depth = b.size === 's' ? 5 : 8;
  const t = b.rel === 'inside' ? 9.5 : distanceForGap(main, sub, dir, { apart: GAP_APART, touch: 0, overlap: -depth }[b.rel]);
  const move = ([x, y]) => [x + dir.x * t, y + dir.y * t];
  const subBox = boundsOf(outline(sub).map(move));

  const prims = [];
  const shapePrim = (shape, at, fill) => (shape.r != null
    ? { t: 'c', x: at[0], y: at[1], r: shape.r, f: fill }
    : { t: 'p', p: shape.pts.flatMap(([x, y]) => [x + at[0], y + at[1]]), f: fill });
  prims.push(shapePrim(main, [0, 0], f.a.fill));
  prims.push(shapePrim(sub, move([0, 0]), b.fill));

  let boxes = [mainBox, subBox];
  if (f.c) {
    const { c } = f;
    const row = c.align === 'row';
    const step = c.k === 'dots' ? 9 : 6;
    const half = c.k === 'dots' ? ((c.n - 1) * step) / 2 + 2.6 : 13;          // 並ぶ向きの半分の長さ
    const thick = c.k === 'dots' ? 2.6 : ((c.n - 1) * step) / 2 + 1;           // その直角の向きの半分
    const hx = row ? half : thick;
    const hy = row ? thick : half;
    const cx = c.place === 'left' ? mainBox.x0 - 7 - hx : c.place === 'right' ? mainBox.x1 + 7 + hx : 0;
    const cy = c.place === 'up' ? mainBox.y0 - 7 - hy : c.place === 'down' ? mainBox.y1 + 7 + hy : 0;
    const box = { x0: cx - hx, x1: cx + hx, y0: cy - hy, y1: cy + hy };
    if (!apartBy(box, subBox, 4)) return null;
    boxes = [...boxes, box];
    for (let i = 0; i < c.n; i += 1) {
      const o = (i - (c.n - 1) / 2) * step;
      if (c.k === 'dots') prims.push({ t: 'c', x: cx + (row ? o : 0), y: cy + (row ? 0 : o), r: 2.6, f: 'b' });
      else prims.push(row ? { t: 'l', x1: cx - half, y1: cy + o, x2: cx + half, y2: cy + o } : { t: 'l', x1: cx + o, y1: cy - half, x2: cx + o, y2: cy + half });
    }
  }
  const all = { x0: Math.min(...boxes.map(x => x.x0)), x1: Math.max(...boxes.map(x => x.x1)), y0: Math.min(...boxes.map(x => x.y0)), y1: Math.max(...boxes.map(x => x.y1)) };
  if (all.x1 - all.x0 > 92 || all.y1 - all.y0 > 92) return null;
  const ox = 50 - (all.x0 + all.x1) / 2;
  const oy = 50 - (all.y0 + all.y1) / 2;
  return prims.map(p => {
    if (p.t === 'c') return { ...p, x: round(p.x + ox), y: round(p.y + oy), r: round(p.r) };
    if (p.t === 'l') return { ...p, x1: round(p.x1 + ox), y1: round(p.y1 + oy), x2: round(p.x2 + ox), y2: round(p.y2 + oy) };
    return { ...p, p: p.p.map((v, i) => round(v + (i % 2 ? oy : ox))) };
  });
}

// ---------------------------------------------------------------
// 2. お題を作る
// ---------------------------------------------------------------
const get = (f, key) => { const [g, k] = key.split('.'); return f[g][k]; };
const withFeature = (f, key, value) => { const [g, k] = key.split('.'); return { ...f, [g]: { ...f[g], [k]: value } }; };

function draw(random, list) { return list[Math.floor(random() * list.length)]; }
function shuffled(random, list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i -= 1) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** 特徴 key の、今の値と違う値を1つ選ぶ */
function otherValue(random, f, key, level) {
  const now = get(f, key);
  const from = {
    'a.k': SHAPE_KEYS, 'b.k': SHAPE_KEYS, 'a.fill': ['w', 'b'], 'b.fill': ['w', 'b'], 'b.size': ['s', 'm'],
    'b.rel': ['apart', 'touch', 'overlap', 'inside'], 'b.point': Object.keys(POINTS), 'c.k': ['dots', 'line'],
    'c.place': Object.keys(PLACES), 'c.align': ['row', 'col'],
    'c.n': f.c && f.c.k === 'line' ? [1, 2] : [2, 3, 4], 'b.dir': DIR_KEYS
  }[key].filter(v => v !== now);
  if (key === 'b.dir') {
    // 難しさ3は隣の向き (真上と右上など)、それまでは90度以上離れた向き
    const i = DIR_KEYS.indexOf(now);
    return draw(random, from.filter(v => { const d = Math.abs(DIR_KEYS.indexOf(v) - i); const near = Math.min(d, 8 - d); return level >= 3 ? near === 1 : near >= 2; }));
  }
  if (key === 'c.n' && f.c.k === 'dots') return draw(random, from.filter(v => Math.abs(v - now) === 1));
  return draw(random, from);
}

function randomFigure(random, level) {
  return {
    a: { k: draw(random, SHAPE_KEYS), fill: draw(random, ['w', 'w', 'b']) },
    b: { k: draw(random, SHAPE_KEYS), fill: draw(random, ['w', 'b']), size: draw(random, ['s', 'm']), dir: draw(random, DIR_KEYS), rel: draw(random, ['apart', 'touch', 'overlap', 'inside']), point: 'up' },
    c: level === 1 ? null : { k: draw(random, ['dots', 'line']), n: draw(random, [2, 3]), place: draw(random, Object.keys(PLACES)), align: draw(random, ['row', 'col']) }
  };
}

function chooseFeatures(random, level) {
  if (level === 1) {
    const first = draw(random, ['a.k', 'b.k', 'b.dir']);
    const second = draw(random, ['a.k', 'a.fill', 'b.k', 'b.fill', 'b.dir'].filter(k => k !== first));
    return [first, second];
  }
  const coarse = shuffled(random, COARSE);
  const subtle = shuffled(random, SUBTLE);
  return level === 2 ? [...coarse.slice(0, 2), subtle[0]] : [coarse[0], ...subtle.slice(0, 3)];
}

/** 6つの図形。先頭が正解 (並べ替えは呼び出し側)。成り立たない組み合わせなら null */
function variants(random, level) {
  const keys = chooseFeatures(random, level);
  if (keys.includes('b.point') && keys.includes('b.k')) return null;
  let base = randomFigure(random, level);
  if (base.c && base.c.k === 'line') base = withFeature(base, 'c.n', draw(random, [1, 2]));
  if (keys.includes('c.k')) base = withFeature(base, 'c.n', 2);                 // 点2つと線2本で比べる
  if (keys.includes('b.point')) base = withFeature(base, 'b.k', 'triangle');
  if (base.b.k === 'triangle' || keys.includes('b.k')) base = withFeature(base, 'b.point', keys.includes('b.point') ? draw(random, Object.keys(POINTS)) : 'up');
  const alt = keys.map(k => otherValue(random, base, k, level));
  if (alt.some(v => v == null)) return null;
  const flip = (f, i) => withFeature(f, keys[i], alt[i]);
  let list;
  if (level === 1) {
    const third = otherValue(random, flip(base, 0), keys[0], level);
    if (third == null || third === get(base, keys[0]) || third === alt[0]) return null;
    const c3 = withFeature(base, keys[0], third);
    list = [base, flip(base, 0), c3].flatMap(f => [f, flip(f, 1)]);
  } else if (level === 2) list = [base, flip(base, 0), flip(base, 1), flip(base, 2), flip(flip(base, 0), 1), flip(flip(flip(base, 0), 1), 2)];
  else list = [base, flip(base, 0), flip(base, 1), flip(base, 2), flip(base, 3), flip(flip(base, 0), 1)];
  return { keys, list };
}

/**
 * お題を1つ作る。items は6つの図形 (並べ替え済み)、target は正解の番号、
 * diff は正解と違う特徴のキー、model は見本の文、needs は書かないと1つに決まらない特徴
 */
export function makeFigureTask(level, random = Math.random) {
  for (let i = 0; i < 4000; i += 1) {
    const v = variants(random, level);
    if (!v) continue;
    const drawn = v.list.map(layout);
    if (drawn.some(p => !p)) continue;
    if (new Set(drawn.map(p => JSON.stringify(p))).size !== 6) continue;
    const order = shuffled(random, [0, 1, 2, 3, 4, 5]);
    const base = v.list[0];
    return {
      items: order.map(n => ({ prims: drawn[n], diff: v.keys.filter(k => get(v.list[n], k) !== get(base, k)) })),
      target: order.indexOf(0),
      needs: v.keys,
      figure: base,
      model: describeFigure(base)
    };
  }
  throw new Error('図形のお題を作れませんでした。');
}

// ---------------------------------------------------------------
// 3. 言葉にする (見本と、読み手の練習で使う「足りない文」)
// ---------------------------------------------------------------
/** omit に入れた特徴は書かない (読み手の練習で、決められない説明文を作るため) */
export function describeFigure(f, omit = []) {
  const skip = new Set(omit);
  const mainName = skip.has('a.k') ? '形' : SHAPES[f.a.k];
  const main = `大きな${skip.has('a.fill') ? '' : FILLS[f.a.fill]}${mainName}`;
  const point = f.b.k === 'triangle' && !skip.has('b.k') && !skip.has('b.point') ? `${POINTS[f.b.point]}の` : '';
  const size = skip.has('b.size') ? '' : { s: '小さな', m: '中くらいの' }[f.b.size];
  const sub = `${point}${size}${skip.has('b.fill') ? '' : FILLS[f.b.fill]}${skip.has('b.k') ? '形' : SHAPES[f.b.k]}`;
  const where = skip.has('b.dir') ? 'そば' : DIRS[f.b.dir].label;
  let text;
  if (skip.has('b.rel')) text = `${main}の${where}に、${sub}がある。`;
  else if (f.b.rel === 'inside') text = skip.has('b.dir') ? `${main}の中に、${sub}がある。` : `${main}の中の${where.replace('真', '')}寄りに、${sub}がある。`;
  else if (f.b.rel === 'touch') text = `${main}の${where}に、${sub}がくっついている。`;
  else if (f.b.rel === 'overlap') text = `${main}の${where}に、${sub}が一部重なっている。`;
  else text = `${main}の${where}に、少し離れて${sub}がある。`;
  if (f.c) {
    const lineWord = skip.has('c.align') ? '線' : f.c.align === 'row' ? '横線' : '縦線';
    const place = skip.has('c.place') ? '近く' : PLACES[f.c.place];
    const dots = `点が${skip.has('c.align') ? '' : f.c.align === 'row' ? '横に' : '縦に'}${skip.has('c.n') ? 'いくつか' : `${f.c.n}つ`}`;
    const what = skip.has('c.k') ? `印が${f.c.n}つある` : f.c.k === 'dots' ? `${dots}並ぶ` : `${lineWord}が${skip.has('c.n') ? '' : `${f.c.n}本`}ある`;
    text += `${mainName}の${place}に、${what}。`;
  }
  return text;
}

// ---------------------------------------------------------------
// 4. PNG (AI の読み手に渡す。白地に黒、1辺 PNG_SIZE px)
// ---------------------------------------------------------------
export const PNG_SIZE = 320;
const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  let c = 0xffffffff;
  for (const x of body) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE((c ^ 0xffffffff) >>> 0);
  return Buffer.concat([len, body, crc]);
}

/** 部品を PNG にする。重なりは後の部品が上 (SVG と同じ) */
export function figurePng(prims, size = PNG_SIZE) {
  const scale = size / 100;
  const px = new Float32Array(size * size).fill(1);
  const cover = d => Math.min(1, Math.max(0, 0.5 - d * scale));
  prims.forEach(p => {
    let dist;
    if (p.t === 'c') dist = (x, y) => Math.hypot(x - p.x, y - p.y) - p.r;
    else if (p.t === 'l') {
      const ex = p.x2 - p.x1;
      const ey = p.y2 - p.y1;
      dist = (x, y) => { const t = Math.min(1, Math.max(0, ((x - p.x1) * ex + (y - p.y1) * ey) / (ex * ex + ey * ey))); return Math.hypot(x - p.x1 - ex * t, y - p.y1 - ey * t) - STROKE / 2; };
    } else {
      const pts = [];
      for (let i = 0; i < p.p.length; i += 2) pts.push([p.p[i], p.p[i + 1]]);
      dist = (x, y) => distanceTo({ pts }, x, y);
    }
    for (let j = 0; j < size; j += 1) {
      for (let i = 0; i < size; i += 1) {
        const d = dist((i + 0.5) / scale, (j + 0.5) / scale);
        if (d > 3) continue;
        const at = j * size + i;
        if (p.t === 'l' || p.f === 'b') { px[at] *= 1 - cover(d - (p.t === 'l' ? 0 : STROKE / 2)); continue; }
        const fill = cover(d);
        px[at] = px[at] * (1 - fill) + fill;
        px[at] *= 1 - cover(Math.abs(d) - STROKE / 2);
      }
    }
  });
  const raw = Buffer.alloc(size * (size * 3 + 1));
  for (let j = 0; j < size; j += 1) {
    for (let i = 0; i < size; i += 1) raw.fill(Math.round(px[j * size + i] * 255), j * (size * 3 + 1) + 1 + i * 3, j * (size * 3 + 1) + 4 + i * 3);
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
