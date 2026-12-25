// 言語化 (65.0〜) の画面の部品: 図形・手紙・瓶・字数つきの入力欄・割合の棒・推移のグラフ。通信はしない

import { dateText, fill, fmt, h, percent, svg } from './study-ui.js?v=65.0';

// ---------------------------------------------------------------
// 1. 図形 (functions/verbal-figures.js の prims と同じ描き方)
// ---------------------------------------------------------------
const INK = { w: '#fff', b: '#000' };

function primNode(p) {
    if (p.t === 'c') return svg('circle', { cx: p.x, cy: p.y, r: p.r, fill: INK[p.f] });
    if (p.t === 'l') return svg('line', { x1: p.x1, y1: p.y1, x2: p.x2, y2: p.y2 });
    return svg('polygon', { points: p.p.join(' '), fill: INK[p.f] });
}

const extentOf = p => {
    if (p.t === 'c') return [p.x - p.r, p.y - p.r, p.x + p.r, p.y + p.r];
    if (p.t === 'l') return [Math.min(p.x1, p.x2), Math.min(p.y1, p.y2), Math.max(p.x1, p.x2), Math.max(p.y1, p.y2)];
    const xs = p.p.filter((_, i) => i % 2 === 0);
    const ys = p.p.filter((_, i) => i % 2 === 1);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};

/** 6つがぜんぶ収まる正方形。同じ枠で描くので、大きさは6つの間で比べられる */
export function figureFrame(items) {
    const all = items.flatMap(it => it.prims.map(extentOf));
    const [x0, y0, x1, y1] = [0, 1, 2, 3].map(k => Math[k < 2 ? 'min' : 'max'](...all.map(e => e[k])));
    const size = Math.max(x1 - x0, y1 - y0) + 10;
    return `${(x0 + x1 - size) / 2} ${(y0 + y1 - size) / 2} ${size} ${size}`;
}

export const figureSvg = (prims, label, frame = '0 0 100 100') => svg('svg', {
    viewBox: frame, class: 'vb-fig', role: 'img', 'aria-label': label,
    stroke: '#000', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round'
}, prims.map(primNode));

// ---------------------------------------------------------------
// 2. 手紙の入った瓶
// ---------------------------------------------------------------
export const bottleSvg = () => svg('svg', { viewBox: '0 0 164 90', class: 'vb-bottle', 'aria-hidden': 'true', focusable: 'false' },
    svg('path', { d: 'M146 38h9a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-9z', fill: '#a87443', stroke: '#5b3a1c', 'stroke-width': 1.2 }),
    svg('rect', { x: 26, y: 33, width: 62, height: 24, rx: 3, fill: '#f6e8c6', stroke: '#8d6b36', 'stroke-width': 1.2 }),
    svg('ellipse', { cx: 88, cy: 45, rx: 4.5, ry: 12, fill: '#e3cd9b', stroke: '#8d6b36', 'stroke-width': 1.2 }),
    svg('path', { d: 'M88 38a3 7 0 0 1 0 13', fill: 'none', stroke: '#8d6b36', 'stroke-width': 1 }),
    svg('rect', { x: 53, y: 32, width: 7, height: 26, fill: '#9b2321' }),
    svg('path', { d: 'M22 20h66c16 0 18 17 32 17h22v16h-22c-14 0-16 17-32 17H22C11 70 8 62 8 45s3-25 14-25z', fill: 'rgba(150, 214, 200, 0.26)', stroke: 'rgba(214, 240, 226, 0.85)', 'stroke-width': 1.8 }),
    svg('rect', { x: 139, y: 34.5, width: 7, height: 21, rx: 2, fill: 'rgba(150, 214, 200, 0.5)', stroke: 'rgba(214, 240, 226, 0.85)', 'stroke-width': 1.4 }),
    svg('path', { d: 'M22 28h58M100 34c4 4 8 6.500 14 7', fill: 'none', stroke: 'rgba(255, 255, 255, 0.75)', 'stroke-width': 2.6, 'stroke-linecap': 'round' }));

const wave = (cls, d) => svg('svg', { viewBox: '0 0 240 24', preserveAspectRatio: 'none', class: `vb-wave ${cls}`, 'aria-hidden': 'true' }, svg('path', { d }));

/** 送っているあいだの海。瓶が流れていく */
export const sea = () => h('div', { class: 'vb-sea', 'aria-hidden': 'true' },
    wave('is-back', 'M0 12c20-10 40-10 60 0s40 10 60 0 40-10 60 0 40 10 60 0v12H0z'),
    h('span', { class: 'vb-drift' }, bottleSvg()),
    wave('is-front', 'M0 10c15 8 30 8 45 0s30-8 45 0 30 8 45 0 30-8 45 0 30 8 60 0v14H0z'));

// ---------------------------------------------------------------
// 3. 文
// ---------------------------------------------------------------
/** 送った文・見本を便せんに載せる */
export const letter = (label, text, note = null) => h('figure', { class: 'vb-letter' },
    h('figcaption', {}, h('b', {}, label), note ? h('span', {}, note) : null),
    h('p', {}, text));

/** 字数 (空白と改行は数えない)。サーバーの lengthOf と同じ数え方 */
export const lengthOf = text => [...String(text || '').replace(/\s/g, '')].length;

/**
 * 字数の残りと、使えない言葉をその場で知らせる入力欄
 * @returns {{ node: Node, value: () => string, focus: () => void }}
 */
export function editor({ id, label, value, limits, ban = [], rows = 5, onInput }) {
    const area = h('textarea', { id, class: 'vb-paper', rows, spellcheck: 'false', 'aria-describedby': `${id}-count`, enterkeyhint: 'enter' });
    area.value = value;
    const bar = h('i');
    const count = h('span', { class: 'vb-count-num' });
    const note = h('span', { class: 'vb-count-note', role: 'status' });
    const update = () => {
        const n = lengthOf(area.value);
        const used = ban.find(b => area.value.includes(b));
        const over = n - limits.max;
        count.textContent = `${n} / ${limits.max}字`;
        const text = used ? `「${used}」は使えません` : over > 0 ? `${over}字オーバー` : n && n < limits.min ? `あと${limits.min - n}字以上` : '';
        if (note.textContent !== text) note.textContent = text;
        box.classList.toggle('is-bad', Boolean(used) || over > 0);
        bar.style.setProperty('--v', Math.min(1, n / limits.max));
    };
    const box = h('div', { class: 'vb-editor' }, h('label', { for: id }, label), area,
        h('p', { class: 'vb-count', id: `${id}-count` }, h('span', { class: 'vb-meter' }, bar), count, note));
    area.addEventListener('input', () => { update(); onInput(area.value); });
    update();
    return { node: box, value: () => area.value, focus: () => area.focus() };
}

// ---------------------------------------------------------------
// 4. 6つから選ぶ (図形・気持ち)
// ---------------------------------------------------------------
/** 6つの図形か言葉。cell(i) → { cls, flag, foot } で、印や割合を足す。onpick があれば選べる */
export function sixGrid({ items, words, cell = () => ({}), onpick = null }) {
    const list = items || words;
    const frame = items ? figureFrame(items) : null;
    return h(onpick ? 'div' : 'ul', { class: `vb-six ${items ? 'is-figures' : 'is-words'}` }, list.map((it, i) => {
        const { cls = '', flag = null, foot = null } = cell(i);
        const body = [
            flag ? h('span', { class: 'vb-flag' }, flag) : null,
            items ? figureSvg(it.prims, `図形${i + 1}`, frame) : h('span', { class: 'vb-word' }, h('b', {}, it.word), h('small', {}, it.mean)),
            foot
        ];
        if (!onpick) return h('li', { class: `vb-cell ${cls}` }, body);
        return h('label', { class: `vb-cell vb-pick ${cls}` }, h('input', { type: 'radio', name: 'vb-pick', value: i, onchange: () => onpick(i) }), body);
    }));
}

/** 横棒と数字。v は 0〜1 */
export const meter = (v, text) => h('span', { class: 'vb-meter-row' }, h('span', { class: 'vb-meter' }, h('i', { style: `--v:${Math.max(0, Math.min(1, v))}` })), h('span', { class: 'vb-meter-num' }, text ?? percent(v)));

// ---------------------------------------------------------------
// 5. 言語化力の推移
// ---------------------------------------------------------------
const tickStep = span => [50, 100, 200, 250, 500, 1000].find(s => span / s <= 4) || 1000;

/** 1本の折れ線。なぞるか矢印キーで1回ごとの値を見られる。表でも見られる */
export function powerChart(history, labelOf) {
    const pts = history.map(p => ({ t: Date.parse(p.at), v: p.total, ex: labelOf(p.ex) }));
    const plot = h('div', { class: 'vb-plot' });
    const tip = h('div', { class: 'vb-tip', hidden: true });
    const box = h('figure', { class: 'vb-chart' }, h('figcaption', {}, '言語化力の推移'), h('div', { class: 'vb-plot-wrap' }, plot, tip),
        h('details', { class: 'vb-details' }, h('summary', {}, '表で見る'), h('table', { class: 'vb-table' },
            h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, '日付'), h('th', { scope: 'col' }, '測った練習'), h('th', { scope: 'col' }, '言語化力'))),
            h('tbody', {}, [...pts].reverse().slice(0, 30).map(p => h('tr', {}, h('td', {}, dateText(p.t)), h('td', {}, p.ex), h('td', {}, fmt(p.v))))))));
    let at = pts.length - 1;

    const draw = () => {
        const W = Math.max(240, plot.clientWidth);
        const H = 190;
        const pad = { l: 42, r: 46, t: 14, b: 26 };
        const t0 = pts[0].t;
        const t1 = Math.max(pts[pts.length - 1].t, t0 + 14 * 86400000);
        const lo0 = Math.min(...pts.map(p => p.v));
        const hi0 = Math.max(...pts.map(p => p.v));
        const step = tickStep(Math.max(150, hi0 - lo0));
        const lo = Math.max(0, Math.floor(lo0 / step) * step);
        const hi = Math.max(lo + step, Math.ceil(hi0 / step) * step);
        const x = t => pad.l + ((t - t0) / (t1 - t0)) * (W - pad.l - pad.r);
        const y = v => H - pad.b - ((v - lo) / (hi - lo)) * (H - pad.t - pad.b);
        const ticks = Array.from({ length: Math.round((hi - lo) / step) + 1 }, (_, i) => lo + i * step);
        const last = pts[pts.length - 1];
        const hair = svg('line', { class: 'vb-hair', y1: pad.t, y2: H - pad.b, visibility: 'hidden' });
        const dot = svg('circle', { class: 'vb-dot', r: 5, visibility: 'hidden' });
        const chart = svg('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', tabindex: 0, 'aria-label': `言語化力の折れ線グラフ。${dateText(t0)} の ${fmt(pts[0].v)} から、${dateText(last.t)} の ${fmt(last.v)} まで` },
            ticks.map(v => [svg('line', { class: 'vb-grid', x1: pad.l, x2: W - pad.r, y1: y(v), y2: y(v) }), svg('text', { class: 'vb-axis', x: pad.l - 7, y: y(v) + 4, 'text-anchor': 'end' }, fmt(v))]),
            svg('text', { class: 'vb-axis', x: pad.l, y: H - 7 }, dateText(t0)),
            x(last.t) - pad.l > 90 ? svg('text', { class: 'vb-axis', x: x(last.t), y: H - 7, 'text-anchor': 'middle' }, dateText(last.t)) : null,
            hair,
            svg('polyline', { class: 'vb-line', points: pts.map(p => `${x(p.t)},${y(p.v)}`).join(' ') }),
            svg('circle', { class: 'vb-dot', cx: x(last.t), cy: y(last.v), r: 5 }),
            svg('text', { class: 'vb-end', x: x(last.t) + 9, y: y(last.v) + 5 }, fmt(last.v)),
            dot);
        const point = i => {
            at = Math.max(0, Math.min(pts.length - 1, i));
            const p = pts[at];
            [['x1', x(p.t)], ['x2', x(p.t)], ['visibility', 'visible']].forEach(([k, v]) => hair.setAttribute(k, v));
            [['cx', x(p.t)], ['cy', y(p.v)], ['visibility', 'visible']].forEach(([k, v]) => dot.setAttribute(k, v));
            fill(tip, h('b', {}, fmt(p.v)), h('span', {}, `${dateText(p.t)} ${p.ex}`));
            tip.hidden = false;
            tip.style.transform = `translate(${Math.max(0, Math.min(W - tip.offsetWidth, x(p.t) - tip.offsetWidth / 2))}px, ${Math.max(0, y(p.v) - tip.offsetHeight - 12)}px)`;
        };
        const leave = () => { tip.hidden = true; hair.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); };
        chart.addEventListener('pointermove', e => {
            const px = e.clientX - chart.getBoundingClientRect().left;
            point(pts.reduce((best, p, i) => (Math.abs(x(p.t) - px) < Math.abs(x(pts[best].t) - px) ? i : best), 0));
        });
        chart.addEventListener('pointerleave', leave);
        chart.addEventListener('focus', () => point(at));
        chart.addEventListener('blur', leave);
        chart.addEventListener('keydown', e => {
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
            e.preventDefault();
            point(at + (e.key === 'ArrowLeft' ? -1 : 1));
        });
        leave();
        fill(plot, chart);
    };
    let width = 0;
    new ResizeObserver(([entry]) => {
        const next = Math.round(entry.contentRect.width);
        if (next && next !== width) { width = next; draw(); }
    }).observe(plot);
    return box;
}
