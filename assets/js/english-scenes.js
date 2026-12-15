// 英会話のレッスン動画の舞台と登場人物 (63.0〜)
//   どれも光の線だけで描く。座標は 160×90 の「舞台の単位」(床は v=72、地平線は v=40) で書き、
//   画面の大きさ・縦横に合わせて stageMap が実際の画素に直す。
//   reveal (0〜1) は線が引かれていく途中の割合、t は経過秒。

export const SCENE_LABELS = {
    cafe: 'カフェ', restaurant: 'レストラン', airport: '空港', hotel: 'ホテル', shop: 'お店', station: '駅',
    street: '街角', taxi: 'タクシー', office: 'オフィス', meeting: '会議', phone: '電話', clinic: '病院',
    party: 'パーティー', home: '家', campus: 'キャンパス', online: 'オンライン'
};

export const C = {
    cyan: '#00e5ff',
    cyanDim: 'rgba(0,229,255,0.45)',
    cyanFaint: 'rgba(0,229,255,0.18)',
    red: '#ff2b3d',
    redDim: 'rgba(255,43,61,0.5)',
    orange: '#ff7a1a',
    gold: '#ffd75e',
    white: '#eefcff',
    violet: '#b26bff'
};

/** 舞台の単位 → 画素。portrait (縦長) では舞台を幅に合わせ、床を画面の 70% の高さに置く */
export function stageMap(W, H) {
    const portrait = W / H < 1.2;
    const s = W / 160;
    const oy = portrait ? H * 0.70 - 72 * s : (H - 90 * s) / 2 + Math.max(0, (H - 90 * s) / 2) * 0.2;
    return { s, ox: 0, oy, portrait, X: u => u * s, Y: v => oy + v * s, W, H };
}

/** 光る線を引く。build(pen) でパスを作り、太い薄い線 → 細い濃い線 → 白い芯の順に重ねる */
export function glow(ctx, map, color, width, reveal, build) {
    const pen = makePen(ctx, map);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (reveal < 1) {
        const len = 1400 * map.s / 10;
        ctx.setLineDash([len, len]);
        ctx.lineDashOffset = len * (1 - Math.max(0, reveal));
    }
    ctx.beginPath();
    build(pen);
    const w = width * map.s * 0.35;
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.14;
    ctx.lineWidth = w * 6;
    ctx.stroke();
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = w * 2.4;
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.lineWidth = w;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = Math.max(0.6, w * 0.35);
    ctx.stroke();
    ctx.restore();
}

/** 塗り (光る面)。窓の明かりや画面など */
export function fillGlow(ctx, map, color, alpha, build) {
    const pen = makePen(ctx, map);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    build(pen);
    ctx.fill();
    ctx.restore();
}

export function label(ctx, map, text, u, v, { size = 2.4, color = C.cyan, align = 'center', font = 'Orbitron', weight = 700, alpha = 1 } = {}) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha;
    ctx.font = `${weight} ${size * map.s}px ${font}, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 8;
    ctx.fillText(text, map.X(u), map.Y(v));
    ctx.restore();
}

function makePen(ctx, map) {
    const X = map.X;
    const Y = map.Y;
    return {
        m: (u, v) => ctx.moveTo(X(u), Y(v)),
        l: (u, v) => ctx.lineTo(X(u), Y(v)),
        line(u1, v1, u2, v2) { ctx.moveTo(X(u1), Y(v1)); ctx.lineTo(X(u2), Y(v2)); },
        rect(u, v, w, h) { ctx.moveTo(X(u), Y(v)); ctx.lineTo(X(u + w), Y(v)); ctx.lineTo(X(u + w), Y(v + h)); ctx.lineTo(X(u), Y(v + h)); ctx.closePath(); },
        poly(points, close = true) {
            points.forEach(([u, v], i) => (i ? ctx.lineTo(X(u), Y(v)) : ctx.moveTo(X(u), Y(v))));
            if (close) ctx.closePath();
        },
        circle(u, v, r) { ctx.moveTo(X(u + r), Y(v)); ctx.arc(X(u), Y(v), r * map.s, 0, Math.PI * 2); },
        arc(u, v, r, a0, a1) { ctx.moveTo(X(u) + Math.cos(a0) * r * map.s, Y(v) + Math.sin(a0) * r * map.s); ctx.arc(X(u), Y(v), r * map.s, a0, a1); },
        ellipse(u, v, rx, ry) { ctx.moveTo(X(u + rx), Y(v)); ctx.ellipse(X(u), Y(v), rx * map.s, ry * map.s, 0, 0, Math.PI * 2); },
        hex(u, v, r, rot = 0) {
            for (let i = 0; i <= 6; i++) {
                const a = Math.PI / 3 * i + rot;
                const x = X(u) + Math.cos(a) * r * map.s;
                const y = Y(v) + Math.sin(a) * r * map.s;
                if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
            }
        },
        wave(u1, u2, v, amp, freq, phase) {
            for (let u = u1; u <= u2; u += 0.8) {
                const y = v + Math.sin(u * freq + phase) * amp;
                if (u === u1) ctx.moveTo(X(u), Y(y)); else ctx.lineTo(X(u), Y(y));
            }
        }
    };
}

// ------------------------------------------------------------------
// 舞台セット (16か所)。どれも (ctx, map, t, reveal) で描く
// ------------------------------------------------------------------
function counter(p, u, w, top = 56) {
    p.poly([[u, top], [u + w, top], [u + w, 72], [u, 72]]);
    p.poly([[u, top], [u + 3, top - 3], [u + w + 3, top - 3], [u + w, top]], false);
    p.line(u + w, 72, u + w + 3, 69);
    p.line(u + w + 3, top - 3, u + w + 3, 69);
}

const SETS = {
    cafe(ctx, map, t, r) {
        glow(ctx, map, C.cyanDim, 1, r, p => {
            p.rect(56, 10, 48, 16);
            for (let i = 0; i < 4; i++) { p.line(60, 14 + i * 3.4, 74, 14 + i * 3.4); p.line(86, 14 + i * 3.4, 100, 14 + i * 3.4); }
        });
        label(ctx, map, 'MENU', 80, 8, { size: 2.2, color: C.gold, alpha: r });
        [28, 132].forEach((u, i) => {
            const sway = Math.sin(t * 1.2 + i) * 0.8;
            glow(ctx, map, C.gold, 1.2, r, p => { p.line(u, 0, u + sway, 9); p.poly([[u + sway - 4, 14], [u + sway + 4, 14], [u + sway + 2, 9], [u + sway - 2, 9]]); });
            fillGlow(ctx, map, C.gold, 0.08 * r, p => p.poly([[u + sway - 4, 14], [u + sway + 4, 14], [u + sway + 14, 40], [u + sway - 14, 40]]));
        });
        glow(ctx, map, C.cyan, 1.6, r, p => {
            counter(p, 52, 56);
            p.rect(58, 44, 13, 12);
            p.line(62, 56, 62, 52); p.line(67, 56, 67, 52);
            p.poly([[90, 50], [97, 50], [96, 56], [91, 56]]);
            p.arc(98, 53, 1.6, -Math.PI / 2, Math.PI / 2);
        });
        glow(ctx, map, C.white, 0.8, r, p => {
            for (let i = 0; i < 3; i++) p.wave(91.5 + i * 2, 91.5 + i * 2 + 0.01, 45, 0, 0, 0);
            for (let i = 0; i < 3; i++) {
                const u = 91.5 + i * 2;
                for (let v = 48; v > 40; v -= 0.8) {
                    const x = u + Math.sin(v * 0.9 + t * 3 + i) * 0.7;
                    if (v === 48) p.m(x, v); else p.l(x, v);
                }
            }
        });
    },
    restaurant(ctx, map, t, r) {
        glow(ctx, map, C.cyanDim, 1, r, p => {
            [30, 80, 130].forEach(u => { p.arc(u, 20, 10, Math.PI, 0); p.line(u - 10, 20, u - 10, 40); p.line(u + 10, 20, u + 10, 40); p.line(u, 10, u, 40); p.line(u - 10, 28, u + 10, 28); });
        });
        glow(ctx, map, C.cyan, 1.6, r, p => {
            p.ellipse(80, 58, 22, 4);
            p.line(66, 61, 64, 72); p.line(94, 61, 96, 72); p.line(80, 62, 80, 72);
            p.ellipse(72, 57, 4, 1); p.ellipse(88, 57, 4, 1);
            p.line(76, 57, 76, 52); p.line(84, 57, 84, 52);
        });
        const flick = 0.8 + Math.sin(t * 13) * 0.2;
        glow(ctx, map, C.orange, 1, r, p => { p.line(80, 57, 80, 52); });
        fillGlow(ctx, map, C.gold, 0.5 * r * flick, p => p.ellipse(80, 50.5, 0.9, 1.6));
        fillGlow(ctx, map, C.orange, 0.06 * r, p => p.circle(80, 51, 12));
    },
    airport(ctx, map, t, r) {
        glow(ctx, map, C.cyanDim, 1, r, p => { p.line(132, 40, 134, 20); p.line(140, 40, 138, 20); p.poly([[130, 20], [142, 20], [140, 15], [132, 15]]); p.line(136, 15, 136, 11); });
        const px = ((t * 9) % 220) - 30;
        glow(ctx, map, C.white, 1, 1, p => {
            p.poly([[px, 14], [px + 16, 14], [px + 19, 12.5], [px + 16, 11.5], [px + 2, 11.5], [px - 1, 9], [px - 2.5, 9], [px - 1, 12.5]]);
            p.poly([[px + 7, 12.5], [px + 4, 17], [px + 6.5, 17], [px + 11, 12.5]], false);
        });
        fillGlow(ctx, map, C.red, 0.9 * (Math.sin(t * 8) > 0 ? 1 : 0.1), p => p.circle(px + 19, 12.5, 0.5));
        glow(ctx, map, C.cyan, 1.4, r, p => {
            p.rect(54, 18, 52, 22);
            for (let i = 0; i < 4; i++) p.line(57, 27 + i * 3.2, 103, 27 + i * 3.2);
        });
        label(ctx, map, 'DEPARTURES', 80, 21.5, { size: 2.1, color: C.gold, alpha: r });
        const rows = ['TOKYO   ON TIME', 'NEW YORK  DELAYED', 'LONDON  BOARDING', 'HONOLULU  GATE 12'];
        rows.forEach((row, i) => {
            const flicker = Math.sin(t * 2 + i * 1.7) > 0.96 ? 0.3 : 1;
            label(ctx, map, row, 58, 28.6 + i * 3.2, { size: 1.6, color: i === 1 ? C.red : C.cyan, align: 'left', alpha: r * flicker, weight: 500 });
        });
        glow(ctx, map, C.cyan, 1.6, r, p => { counter(p, 60, 40, 58); });
    },
    hotel(ctx, map, t, r) {
        glow(ctx, map, C.cyanDim, 1, r, p => {
            p.rect(46, 2, 68, 38);
            for (let row = 0; row < 6; row++) for (let col = 0; col < 8; col++) p.rect(49 + col * 8, 5 + row * 5.6, 5, 3);
        });
        for (let row = 0; row < 6; row++) for (let col = 0; col < 8; col++) {
            const lit = Math.sin(row * 7.1 + col * 3.3 + Math.floor(t / 3)) > 0.3;
            if (lit) fillGlow(ctx, map, C.gold, 0.25 * r, p => p.rect(49 + col * 8, 5 + row * 5.6, 5, 3));
        }
        label(ctx, map, 'GRAND NEON HOTEL', 80, 44, { size: 2, color: C.gold, alpha: r });
        glow(ctx, map, C.cyan, 1.6, r, p => {
            counter(p, 54, 52);
            p.arc(92, 55.6, 2.6, Math.PI, 0); p.line(88.6, 55.6, 95.4, 55.6); p.line(92, 53, 92, 52.4);
            p.rect(64, 53, 6, 2.6);
        });
    },
    shop(ctx, map, t, r) {
        glow(ctx, map, C.cyanDim, 1, r, p => {
            for (let i = 0; i < 3; i++) p.line(20, 16 + i * 10, 140, 16 + i * 10);
            for (let i = 0; i < 12; i++) p.rect(22 + i * 10, 8 + (i % 3) * 10, 6, 7.6);
        });
        glow(ctx, map, C.cyan, 1.5, r, p => {
            p.line(52, 42, 108, 42); p.line(54, 42, 52, 72); p.line(106, 42, 108, 72);
            for (let i = 0; i < 7; i++) {
                const u = 57 + i * 7.5;
                const sw = Math.sin(t * 1.5 + i) * 0.4;
                p.poly([[u + sw, 42], [u + sw, 43.5], [u - 3 + sw, 46], [u + 3 + sw, 46]], false);
                p.poly([[u - 3 + sw, 46], [u + 3 + sw, 46], [u + 3.6 + sw, 56], [u - 3.6 + sw, 56]]);
            }
        });
        const swing = Math.sin(t * 2) * 0.15;
        ctx.save();
        glow(ctx, map, C.orange, 1.2, r, p => { p.line(100, 46, 102 + swing * 10, 50); p.poly([[100, 50], [106, 50], [106, 54], [100, 54]]); });
        ctx.restore();
        label(ctx, map, '50%', 103, 52, { size: 1.8, color: C.orange, alpha: r });
    },
    station(ctx, map, t, r) {
        glow(ctx, map, C.cyanDim, 0.8, r, p => { p.line(0, 8, 160, 8); p.line(0, 10, 160, 10); for (let u = 10; u < 160; u += 30) p.line(u, 0, u, 10); });
        const arrive = Math.min(1, t / 3.5);
        const ease = 1 - Math.pow(1 - arrive, 3);
        const tx = 170 - ease * 150;
        glow(ctx, map, C.cyan, 1.5, 1, p => {
            p.poly([[tx, 24], [tx + 120, 24], [tx + 120, 44], [tx - 4, 44], [tx - 8, 34], [tx - 4, 26]]);
            for (let i = 0; i < 8; i++) p.rect(tx + 4 + i * 14, 27, 9, 7);
            p.line(tx, 38, tx + 120, 38);
        });
        fillGlow(ctx, map, C.cyan, 0.08, p => { for (let i = 0; i < 8; i++) p.rect(tx + 4 + i * 14, 27, 9, 7); });
        glow(ctx, map, C.orange, 1.4, r, p => { p.line(0, 50, 160, 50); });
        glow(ctx, map, C.gold, 1, r, p => { for (let u = 2; u < 160; u += 4) p.line(u, 51.5, u + 2, 51.5); });
        glow(ctx, map, C.cyan, 1.2, r, p => { p.line(80, 10, 80, 13); p.rect(66, 13, 28, 7); });
        label(ctx, map, 'PLATFORM 3 ▸', 80, 16.6, { size: 2, color: C.white, alpha: r });
    },
    street(ctx, map, t, r) {
        const blds = [[2, 14, 16], [20, 6, 12], [34, 18, 18], [54, 10, 10], [66, 22, 14], [82, 4, 12], [96, 16, 20], [118, 8, 14], [134, 20, 24]];
        glow(ctx, map, C.cyanDim, 1, r, p => {
            blds.forEach(([u, top, w]) => { p.rect(u, top, w, 40 - top); for (let v = top + 3; v < 38; v += 4) p.line(u + 2, v, u + w - 2, v); });
        });
        glow(ctx, map, C.white, 1.2, r, p => {
            for (let i = 0; i < 6; i++) {
                const u = 50 + i * 11;
                p.poly([[u, 74], [u + 7, 74], [u + 8, 82], [u - 1, 82]]);
            }
        });
        const phase = Math.floor(t / 3) % 3;
        glow(ctx, map, C.cyan, 1.3, r, p => { p.line(146, 72, 146, 30); p.rect(143, 22, 6, 16); p.line(10, 72, 10, 34); p.poly([[10, 36], [24, 36], [27, 38.5], [24, 41], [10, 41]]); p.poly([[10, 43], [-2, 43], [-5, 45.5], [-2, 48], [10, 48]]); });
        [[C.red, 25], [C.gold, 30], [C.cyan, 35]].forEach(([color, v], i) => fillGlow(ctx, map, color, (phase === i ? 0.9 : 0.12) * r, p => p.circle(146, v, 1.6)));
        label(ctx, map, 'MAIN ST', 17, 38.5, { size: 1.7, color: C.gold, alpha: r });
    },
    taxi(ctx, map, t, r) {
        glow(ctx, map, C.cyanDim, 0.9, r, p => { for (let i = 0; i < 9; i++) p.rect(4 + i * 18, 22 + (i % 3) * 5, 12, 18 - (i % 3) * 5); });
        const dash = (t * 30) % 16;
        glow(ctx, map, C.gold, 1.2, 1, p => { for (let u = -dash; u < 160; u += 16) p.line(u, 78, u + 8, 78); });
        const bob = Math.sin(t * 9) * 0.3;
        glow(ctx, map, C.gold, 1.7, r, p => {
            p.poly([[52, 66 + bob], [54, 58 + bob], [64, 57 + bob], [70, 50 + bob], [92, 50 + bob], [100, 57 + bob], [110, 58 + bob], [111, 66 + bob]]);
            p.poly([[71, 51.5 + bob], [80, 51.5 + bob], [80, 57 + bob], [66, 57 + bob]]);
            p.poly([[82, 51.5 + bob], [91, 51.5 + bob], [97, 57 + bob], [82, 57 + bob]]);
            p.rect(77, 47 + bob, 8, 3);
        });
        label(ctx, map, 'TAXI', 81, 48.6 + bob, { size: 1.6, color: C.gold, alpha: r });
        [62, 100].forEach(u => {
            glow(ctx, map, C.cyan, 1.5, r, p => {
                p.circle(u, 67, 4);
                const a = t * 8;
                p.line(u + Math.cos(a) * 4, 67 + Math.sin(a) * 4, u - Math.cos(a) * 4, 67 - Math.sin(a) * 4);
                p.line(u + Math.cos(a + 1.57) * 4, 67 + Math.sin(a + 1.57) * 4, u - Math.cos(a + 1.57) * 4, 67 - Math.sin(a + 1.57) * 4);
            });
        });
    },
    office(ctx, map, t, r) {
        glow(ctx, map, C.cyanDim, 0.9, r, p => { p.rect(20, 6, 120, 30); for (let v = 9; v < 36; v += 3) p.line(22, v, 138, v); p.line(80, 6, 80, 36); });
        glow(ctx, map, C.white, 1, r, p => {
            p.circle(80, 3, 0);
        });
        glow(ctx, map, C.cyan, 1.5, r, p => {
            [[56, 58], [90, 58]].forEach(([u, v]) => {
                p.poly([[u - 2, v], [u + 16, v], [u + 16, v + 1.5], [u - 2, v + 1.5]]);
                p.line(u, v + 1.5, u, 72); p.line(u + 14, v + 1.5, u + 14, 72);
                p.rect(u + 2, v - 9, 10, 7); p.line(u + 7, v - 2, u + 7, v);
            });
        });
        fillGlow(ctx, map, C.cyan, 0.1 + Math.sin(t * 3) * 0.04, p => { p.rect(58, 49, 10, 7); p.rect(92, 49, 10, 7); });
        glow(ctx, map, C.cyan, 1, r, p => {
            p.poly([[78, 72], [82, 72], [81.5, 66], [78.5, 66]]);
            for (let i = 0; i < 4; i++) { p.line(80, 66, 76 + i * 2.6, 60 + Math.sin(t + i) * 0.5); }
        });
        glow(ctx, map, C.white, 1, r, p => {
            p.circle(150, 12, 4);
            const a = t * 0.8;
            p.line(150, 12, 150 + Math.cos(a) * 3, 12 + Math.sin(a) * 3);
            p.line(150, 12, 150 + Math.cos(a / 12) * 2, 12 + Math.sin(a / 12) * 2);
        });
    },
    meeting(ctx, map, t, r) {
        glow(ctx, map, C.cyan, 1.4, r, p => { p.rect(52, 6, 56, 30); p.line(80, 36, 80, 40); });
        const grow = Math.min(1, t / 3);
        glow(ctx, map, C.gold, 1.6, 1, p => {
            [0.35, 0.55, 0.45, 0.8, 0.95].forEach((h, i) => { const hh = 22 * h * grow; p.rect(58 + i * 8, 33 - hh, 4, hh); });
        });
        glow(ctx, map, C.red, 1, 1, p => {
            [[58, 25], [66, 20], [74, 23], [82, 14], [90, 11], [100, 9]].forEach(([u, v], i) => (i ? p.l(u, v + (1 - grow) * 10) : p.m(u, v + (1 - grow) * 10)));
        });
        label(ctx, map, 'Q4 ROADMAP', 80, 9, { size: 1.6, color: C.white, alpha: r, weight: 500 });
        glow(ctx, map, C.cyan, 1.6, r, p => {
            p.poly([[44, 58], [116, 58], [128, 70], [32, 70]]);
            p.line(36, 70, 36, 74); p.line(124, 70, 124, 74);
            for (let i = 0; i < 4; i++) p.rect(52 + i * 16, 54, 8, 4);
        });
    },
    phone(ctx, map, t, r) {
        glow(ctx, map, C.cyanDim, 1, r, p => { p.line(80, 0, 80, 90); });
        glow(ctx, map, C.redDim, 1, r, p => { for (let i = 0; i < 4; i++) p.rect(4 + i * 18, 18 + (i % 2) * 6, 12, 22 - (i % 2) * 6); });
        glow(ctx, map, C.cyanDim, 1, r, p => { p.rect(100, 14, 40, 24); p.line(120, 14, 120, 38); p.line(100, 26, 140, 26); p.circle(132, 20, 3); });
        [[14, C.orange], [146, C.cyan]].forEach(([u, color]) => glow(ctx, map, color, 1.4, r, p => { p.rect(u - 5, 44, 10, 18); p.line(u - 2, 60, u + 2, 60); }));
        for (let i = 0; i < 4; i++) {
            const k = ((t * 0.7 + i / 4) % 1);
            glow(ctx, map, C.white, 0.8, 1, p => {
                p.arc(58 + k * 20, 40, 6 + k * 6, -0.6, 0.6);
                p.arc(102 - k * 20, 40, 6 + k * 6, Math.PI - 0.6, Math.PI + 0.6);
            });
        }
    },
    clinic(ctx, map, t, r) {
        glow(ctx, map, C.red, 1.6, r, p => { p.poly([[76, 8], [84, 8], [84, 14], [90, 14], [90, 22], [84, 22], [84, 28], [76, 28], [76, 22], [70, 22], [70, 14], [76, 14]]); });
        glow(ctx, map, C.cyan, 1.2, r, p => { p.rect(104, 20, 32, 20); p.line(120, 40, 120, 72); p.line(114, 72, 126, 72); });
        const span = 28;
        glow(ctx, map, C.cyan, 1.4, 1, p => {
            for (let i = 0; i <= 60; i++) {
                const u = 106 + (i / 60) * span;
                const ph = ((i / 60) * 2 + t * 0.9) % 1;
                let v = 31;
                if (ph > 0.42 && ph < 0.46) v = 24;
                else if (ph >= 0.46 && ph < 0.5) v = 36;
                else if (ph > 0.6 && ph < 0.68) v = 29;
                if (i === 0) p.m(u, v); else p.l(u, v);
            }
        });
        glow(ctx, map, C.cyan, 1.6, r, p => { counter(p, 40, 40, 56); });
        label(ctx, map, 'RECEPTION', 60, 62, { size: 1.8, color: C.cyan, alpha: r });
    },
    party(ctx, map, t, r) {
        const bulbs = [];
        glow(ctx, map, C.cyanDim, 0.8, r, p => {
            for (let u = 0; u <= 160; u += 2) {
                const v = 6 + Math.sin((u / 160) * Math.PI * 3) * 3 + 4;
                if (u === 0) p.m(u, v); else p.l(u, v);
                if (u % 8 === 0) bulbs.push([u, v + 1.5]);
            }
        });
        const colors = [C.red, C.gold, C.cyan, C.violet];
        bulbs.forEach(([u, v], i) => fillGlow(ctx, map, colors[i % 4], (0.4 + 0.6 * Math.abs(Math.sin(t * 3 + i))) * r, p => p.circle(u, v, 1)));
        glow(ctx, map, C.white, 1.3, r, p => { p.line(80, 0, 80, 14); p.hex(80, 20, 6, t); p.hex(80, 20, 3.5, -t * 1.3); });
        for (let i = 0; i < 6; i++) {
            const a = t * 0.8 + i * Math.PI / 3;
            fillGlow(ctx, map, colors[i % 4], 0.06 * r, p => p.poly([[80, 20], [80 + Math.cos(a) * 80, 20 + Math.sin(a) * 70 + 30], [80 + Math.cos(a + 0.12) * 80, 20 + Math.sin(a + 0.12) * 70 + 30]]));
        }
        const beat = 1 + Math.max(0, Math.sin(t * 8)) * 0.25;
        [[6, C.red], [146, C.cyan]].forEach(([u, color]) => glow(ctx, map, color, 1.4, r, p => { p.rect(u, 46, 8, 26); p.circle(u + 4, 54, 2.4 * beat); p.circle(u + 4, 64, 3 * beat); }));
        glow(ctx, map, C.cyan, 1.4, r, p => { p.rect(66, 60, 28, 2); p.line(68, 62, 68, 72); p.line(92, 62, 92, 72); p.poly([[72, 60], [75, 60], [74.5, 56], [72.5, 56]]); p.poly([[84, 60], [87, 60], [86.5, 56], [84.5, 56]]); });
    },
    home(ctx, map, t, r) {
        glow(ctx, map, C.cyanDim, 1, r, p => { p.rect(100, 8, 34, 26); p.line(117, 8, 117, 34); p.line(100, 21, 134, 21); });
        glow(ctx, map, C.gold, 1, r, p => { p.arc(126, 14, 3, -1.3, 2.2); });
        glow(ctx, map, C.cyan, 1.6, r, p => {
            p.poly([[46, 72], [46, 58], [50, 54], [110, 54], [114, 58], [114, 72]]);
            p.line(46, 62, 114, 62); p.line(80, 54, 80, 62);
        });
        glow(ctx, map, C.gold, 1.2, r, p => { p.poly([[22, 36], [30, 36], [28, 30], [24, 30]]); p.line(26, 36, 26, 72); p.line(22, 72, 30, 72); });
        fillGlow(ctx, map, C.gold, 0.07 * r, p => p.poly([[22, 36], [30, 36], [40, 72], [12, 72]]));
        glow(ctx, map, C.cyan, 1.2, r, p => { p.rect(30, 14, 26, 15); p.line(43, 29, 43, 33); });
        fillGlow(ctx, map, C.violet, 0.12 + Math.abs(Math.sin(t * 5)) * 0.08, p => p.rect(30, 14, 26, 15));
    },
    campus(ctx, map, t, r) {
        glow(ctx, map, C.cyanDim, 1, r, p => {
            p.rect(54, 16, 52, 24); p.rect(72, 4, 16, 12); p.poly([[70, 4], [80, -4], [90, 4]], false);
            for (let i = 0; i < 6; i++) p.line(58 + i * 9, 20, 58 + i * 9, 40);
        });
        glow(ctx, map, C.white, 1, r, p => { p.circle(80, 10, 3.4); const a = t * 0.3; p.line(80, 10, 80 + Math.cos(a) * 2.6, 10 + Math.sin(a) * 2.6); p.line(80, 10, 80, 8); });
        [[18, 1], [142, 1.2], [126, 0.8]].forEach(([u, k]) => glow(ctx, map, C.cyan, 1.2, r, p => {
            for (let i = 0; i < 3; i++) p.poly([[u - 8 * k + i * 1.5, 40 - i * 7 * k], [u + 8 * k - i * 1.5, 40 - i * 7 * k], [u, 30 - i * 7 * k]]);
            p.line(u, 40, u, 72);
        }));
        glow(ctx, map, C.cyan, 1.4, r, p => { p.line(60, 64, 100, 64); p.line(62, 64, 62, 72); p.line(98, 64, 98, 72); p.line(60, 60, 100, 60); });
        glow(ctx, map, C.gold, 1, r, p => { p.rect(70, 61, 8, 1.4); p.rect(71, 59.6, 7, 1.4); });
    },
    online(ctx, map, t, r) {
        const nodes = Array.from({ length: 9 }, (_, i) => [12 + i * 17 + Math.sin(t + i) * 3, 8 + (i % 3) * 6 + Math.cos(t * 0.8 + i) * 2]);
        glow(ctx, map, C.cyanFaint, 0.7, r, p => { nodes.forEach((n, i) => { if (i) p.line(nodes[i - 1][0], nodes[i - 1][1], n[0], n[1]); if (i > 2) p.line(nodes[i - 3][0], nodes[i - 3][1], n[0], n[1]); }); });
        nodes.forEach(n => fillGlow(ctx, map, C.cyan, 0.7 * r, p => p.circle(n[0], n[1], 0.7)));
        [[24, C.orange], [100, C.cyan]].forEach(([u, color], i) => glow(ctx, map, color, 1.4, r, p => {
            p.rect(u, 24 + i * 2, 36, 22); p.line(u, 42 + i * 2, u + 36, 42 + i * 2);
            p.circle(u + 18, 31 + i * 2, 3); p.arc(u + 18, 40 + i * 2, 5, Math.PI, 0);
        }));
        for (let i = 0; i < 3; i++) {
            const k = (t * 0.25 + i / 3) % 1;
            glow(ctx, map, C.white, 0.9, 1 - k, p => { p.rect(70 + (i - 1) * 6, 62 - k * 40, 12, 4); p.line(72 + (i - 1) * 6, 66 - k * 40, 71 + (i - 1) * 6, 67.6 - k * 40); });
        }
        label(ctx, map, '● REC', 30, 28, { size: 1.5, color: C.red, alpha: r * (Math.sin(t * 4) > 0 ? 1 : 0.3) });
    }
};

/** 舞台セットを描く。知らない場面はカフェにする */
export function drawSet(ctx, map, scene, t, reveal) {
    (SETS[scene] || SETS.cafe)(ctx, map, t, Math.max(0, Math.min(1, reveal)));
}

// ------------------------------------------------------------------
// 登場人物 (光の線の人型)。color は 0 = 相手 (赤橙) / 1 = あなた (シアン)
// ------------------------------------------------------------------
/**
 * @param {object} o { u: 立つ位置, talk: 0〜1 (口の動き), speaking, t, build: 0〜1 (現れる途中), mood, facing: 1/-1, scale }
 */
export function drawAvatar(ctx, map, o) {
    const color = o.side === 0 ? C.orange : C.cyan;
    const k = o.scale || 1;
    const f = o.facing || 1;
    let base = 72;
    let lean = 0;
    let armUp = 0;
    let head = 0;
    const t = o.t;
    const breathe = Math.sin(t * 2 + o.side) * 0.25;
    if (o.mood === 'laugh') base -= Math.abs(Math.sin(t * 12)) * 1.2;
    if (o.mood === 'surprise') { base -= Math.max(0, Math.sin(Math.min(1, o.moodT * 3) * Math.PI)) * 3; armUp = 1; }
    if (o.mood === 'cheer') { armUp = 1; base -= Math.abs(Math.sin(t * 8)) * 1.5; }
    if (o.mood === 'sad') { head = 1.2; lean = 0; }
    if (o.mood === 'rush') lean = 2 * f;
    const gesture = o.speaking ? Math.sin(t * 5) * 0.5 + 0.5 : 0;
    const u = o.u;
    const P = (du, dv) => [u + (du + lean * (1 - (dv + 34) / 34)) * k, base + dv * k];
    const build = Math.max(0, Math.min(1, o.build ?? 1));
    ctx.save();
    if (build < 1) {
        const top = map.Y(base - 40 * k * build);
        ctx.beginPath();
        ctx.rect(0, top, map.W, map.H);
        ctx.clip();
    }
    const dim = o.dim ? 0.45 : 1;
    ctx.globalAlpha = dim;
    // 足
    glow(ctx, map, color, 1.5, 1, p => {
        p.poly([P(-3, -12), P(-4.5, 0)], false);
        p.poly([P(3, -12), P(4.5, 0)], false);
        p.poly([P(-8, -26 + breathe), P(8, -26 + breathe), P(5, -12), P(-5, -12)]);
        // 腕 (話しているときは手ぶり)
        const armL = armUp ? P(-12, -36) : P(-10 - gesture * 2 * (f < 0 ? 1 : 0.3), -15 - gesture * 5 * (f < 0 ? 1 : 0.2));
        const armR = armUp ? P(12, -36) : P(10 + gesture * 2 * (f > 0 ? 1 : 0.3), -15 - gesture * 5 * (f > 0 ? 1 : 0.2));
        p.poly([P(-8, -26 + breathe), armL], false);
        p.poly([P(8, -26 + breathe), armR], false);
    });
    // 胸の回路
    glow(ctx, map, color, 0.7, 1, p => {
        p.poly([P(0, -24 + breathe), P(0, -18), P(-2.5, -15.5)], false);
        p.poly([P(0, -18), P(2.5, -15.5)], false);
        const [cu, cv] = P(0, -21 + breathe);
        p.hex(cu, cv, 1.4 * k, t);
    });
    // 頭
    const [hu, hv] = P(0, -32.5 + head + breathe);
    glow(ctx, map, color, 1.6, 1, p => p.hex(hu, hv, 5 * k, Math.PI / 6));
    // 目のバイザー
    const visor = o.speaking ? 0.6 + o.talk * 0.4 : 0.45 + Math.max(0, Math.sin(t * 0.7 + o.side * 2)) * 0.1;
    fillGlow(ctx, map, color, visor, p => p.rect(hu - 3.6 * k + f * 0.6 * k, hv - 1.4 * k, 7.2 * k, 1.5 * k));
    if (Math.sin(t * 1.3 + o.side * 3) > 0.985) fillGlow(ctx, map, '#000', 1, p => p.rect(hu - 3.6 * k, hv - 1.4 * k, 7.2 * k, 1.5 * k));
    // 口
    const mouth = o.speaking ? 0.3 + o.talk * 2.2 : 0.25;
    glow(ctx, map, C.white, 0.6, 1, p => { p.line(hu - 1.5 * k, hv + 2 * k, hu + 1.5 * k, hv + 2 * k); if (o.speaking) p.line(hu - 0.9 * k, hv + (2 + mouth * 0.5) * k, hu + 0.9 * k, hv + (2 + mouth * 0.5) * k); });
    // 話しているときの輪
    if (o.speaking) {
        for (let i = 0; i < 2; i++) {
            const ring = (t * 1.4 + i * 0.5) % 1;
            ctx.globalAlpha = (1 - ring) * 0.7 * dim;
            glow(ctx, map, color, 0.6, 1, p => p.hex(hu, hv, (6 + ring * 8) * k, Math.PI / 6));
        }
        ctx.globalAlpha = dim;
    }
    if (o.mood === 'surprise' && o.moodT < 1.6) label(ctx, map, '!', hu + 7 * k * f, hv - 6 * k, { size: 6 * k, color: C.gold });
    if (o.mood === 'ring') {
        for (let i = 0; i < 3; i++) {
            const ring = (t * 2 + i / 3) % 1;
            ctx.globalAlpha = (1 - ring) * dim;
            glow(ctx, map, C.gold, 0.6, 1, p => p.arc(hu + 6 * k * f, hv, (2 + ring * 5) * k, -0.8, 0.8));
        }
        ctx.globalAlpha = dim;
    }
    if (o.mood === 'sad') {
        for (let i = 0; i < 6; i++) {
            const drop = (t * 0.8 + i / 6) % 1;
            glow(ctx, map, 'rgba(120,160,255,0.6)', 0.4, 1, p => p.line(hu - 8 + i * 3, hv - 14 + drop * 30, hu - 8 + i * 3, hv - 12.5 + drop * 30));
        }
    }
    if (build < 1) {
        const top = base - 40 * k * build;
        ctx.globalAlpha = 1;
        glow(ctx, map, C.white, 1.2, 1, p => p.line(u - 12 * k, top, u + 12 * k, top));
    }
    ctx.restore();
    // 名札
    label(ctx, map, o.name.toUpperCase(), hu, hv - 9.5 * k, { size: 1.7 * k, color, alpha: 0.9 * dim * build });
    if (o.role) label(ctx, map, o.role, hu, hv - 7.3 * k, { size: 1.5 * k, color: C.white, alpha: 0.55 * dim * build, font: 'sans-serif', weight: 600 });
}

/** 一覧の小さな絵 (動かない1コマ)。canvas の大きさに合わせて描く */
export function drawThumb(canvas, scene, band) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = canvas.clientWidth || 200;
    const H = canvas.clientHeight || Math.round(W * 9 / 16);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#01060a';
    ctx.fillRect(0, 0, W, H);
    const map = stageMap(W, H);
    drawFloor(ctx, map, 1.5, band >= 7 ? C.red : C.cyan, 0.6);
    drawSet(ctx, map, scene, 2.5, 1);
}

/** 舞台の床 (奥へ流れるグリッド) */
export function drawFloor(ctx, map, t, color = C.cyan, alpha = 1) {
    const { W, H } = map;
    const horizon = map.Y(40);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const sky = ctx.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, 'rgba(0,0,0,0)');
    sky.addColorStop(1, color === C.red ? 'rgba(80,6,14,0.55)' : 'rgba(0,50,70,0.55)');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, horizon);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    const vx = W / 2;
    for (let i = -14; i <= 14; i++) {
        ctx.globalAlpha = (0.08 + 0.22 * (1 - Math.abs(i) / 14)) * alpha;
        ctx.beginPath();
        ctx.moveTo(vx, horizon);
        ctx.lineTo(vx + i * W * 0.16, H);
        ctx.stroke();
    }
    const scroll = (t * 0.3) % 1;
    for (let rIndex = 0; rIndex < 12; rIndex++) {
        const z = (rIndex + scroll) / 12;
        const y = horizon + (H - horizon) * z * z;
        ctx.globalAlpha = Math.min(0.5, z * 0.6) * alpha;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
    }
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, horizon);
    ctx.lineTo(W, horizon);
    ctx.stroke();
    ctx.restore();
}
