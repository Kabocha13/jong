// 英会話 SPEAK GRID の演出 (63.0〜)
//   背景の光のグリッド・光の粒の爆発・画面の切り替え・効果音 (Web Audio で作る。音源ファイルは使わない)。

const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export const COLORS = {
    cyan: '#00e5ff',
    cyanSoft: '#8ff7ff',
    red: '#ff2b3d',
    orange: '#ff7a1a',
    gold: '#ffd75e',
    white: '#eefcff'
};

// ------------------------------------------------------------------
// 背景: 奥へ流れるグリッドの床・地平線の光・遠くの山の線・光の軌跡
// ------------------------------------------------------------------
const bg = {
    canvas: null,
    ctx: null,
    w: 0,
    h: 0,
    dpr: 1,
    t: 0,
    speed: 1,          // 床が流れる速さ (コンボで上がる)
    targetSpeed: 1,
    tint: 0,           // 0 = シアン、1 = 金 (オーバードライブ)、-1 = 赤 (試験)
    targetTint: 0,
    trails: [],
    stars: [],
    pulse: 0,
    running: false
};

function resizeBg() {
    bg.dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    bg.w = window.innerWidth;
    bg.h = window.innerHeight;
    bg.canvas.width = Math.round(bg.w * bg.dpr);
    bg.canvas.height = Math.round(bg.h * bg.dpr);
    bg.ctx.setTransform(bg.dpr, 0, 0, bg.dpr, 0, 0);
}

function mix(a, b, t) {
    const pa = a.match(/\w\w/g).map(x => parseInt(x, 16));
    const pb = b.match(/\w\w/g).map(x => parseInt(x, 16));
    return `rgb(${pa.map((v, i) => Math.round(v + (pb[i] - v) * t)).join(',')})`;
}

function gridColor() {
    if (bg.tint > 0) return mix('00e5ff', 'ffd75e', bg.tint);
    if (bg.tint < 0) return mix('00e5ff', 'ff2b3d', -bg.tint);
    return COLORS.cyan;
}

function spawnTrail() {
    const fromLeft = Math.random() < 0.5;
    const lane = 0.15 + Math.random() * 0.75;     // 床の奥行き (0 = 地平線、1 = 手前)
    bg.trails.push({
        x: fromLeft ? -0.2 : 1.2,
        dir: fromLeft ? 1 : -1,
        lane,
        v: 0.25 + Math.random() * 0.35,
        len: 0.25 + Math.random() * 0.35,
        color: Math.random() < 0.55 ? COLORS.cyan : (Math.random() < 0.6 ? COLORS.red : COLORS.orange),
        turn: Math.random() < 0.35 ? 0.3 + Math.random() * 0.4 : null   // 途中で直角に曲がる
    });
}

function drawBg(dt) {
    const { ctx, w, h } = bg;
    bg.t += dt;
    bg.speed += (bg.targetSpeed - bg.speed) * Math.min(1, dt * 2);
    bg.tint += (bg.targetTint - bg.tint) * Math.min(1, dt * 1.5);
    bg.pulse = Math.max(0, bg.pulse - dt * 1.6);
    const horizon = h * 0.52;
    const color = gridColor();

    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#020509';
    ctx.fillRect(0, 0, w, h);

    // 空の光
    const sky = ctx.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, '#020509');
    sky.addColorStop(1, bg.tint < -0.3 ? 'rgba(60,4,10,0.9)' : 'rgba(0,40,56,0.85)');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, horizon);

    // 星 (データの粒)
    ctx.fillStyle = 'rgba(143,247,255,0.6)';
    bg.stars.forEach(star => {
        const tw = 0.4 + 0.6 * Math.abs(Math.sin(bg.t * star.s + star.p));
        ctx.globalAlpha = tw * 0.7;
        ctx.fillRect(star.x * w, star.y * horizon, star.r, star.r);
    });
    ctx.globalAlpha = 1;

    ctx.globalCompositeOperation = 'lighter';
    // 遠くの山 (ワイヤーフレームの三角)
    ctx.strokeStyle = bg.tint < -0.3 ? 'rgba(255,43,61,0.35)' : 'rgba(0,229,255,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const peaks = [0, 0.08, 0.16, 0.27, 0.34, 0.45, 0.55, 0.62, 0.74, 0.83, 0.92, 1];
    const heights = [0.02, 0.09, 0.04, 0.13, 0.06, 0.03, 0.1, 0.05, 0.15, 0.07, 0.11, 0.02];
    peaks.forEach((px, i) => {
        const x = px * w;
        const y = horizon - heights[i] * h * 0.9;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
    // 山の中の縦線
    peaks.forEach((px, i) => {
        if (i % 2) return;
        ctx.beginPath();
        ctx.moveTo(px * w, horizon - heights[i] * h * 0.9);
        ctx.lineTo(px * w + 30, horizon);
        ctx.stroke();
    });

    // 地平線
    const glow = ctx.createLinearGradient(0, horizon - 40, 0, horizon + 40);
    glow.addColorStop(0, 'rgba(0,0,0,0)');
    glow.addColorStop(0.5, bg.tint < -0.3 ? 'rgba(255,43,61,0.35)' : bg.tint > 0.3 ? 'rgba(255,215,94,0.35)' : 'rgba(0,229,255,0.30)');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, horizon - 40, w, 80);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5 + bg.pulse * 3;
    ctx.beginPath();
    ctx.moveTo(0, horizon);
    ctx.lineTo(w, horizon);
    ctx.stroke();

    // 床のグリッド: 縦線は消失点へ、横線は手前へ流れる
    const vx = w / 2;
    const floorH = h - horizon;
    ctx.lineWidth = 1;
    const cols = 22;
    for (let i = -cols; i <= cols; i++) {
        const xBottom = vx + i * (w / cols) * 1.6;
        const alpha = 0.10 + 0.25 * (1 - Math.abs(i) / cols);
        ctx.strokeStyle = color;
        ctx.globalAlpha = alpha + bg.pulse * 0.3;
        ctx.beginPath();
        ctx.moveTo(vx, horizon);
        ctx.lineTo(xBottom, h);
        ctx.stroke();
    }
    const rows = 16;
    const scroll = (bg.t * 0.35 * bg.speed) % 1;
    for (let r = 0; r < rows; r++) {
        const z = (r + scroll) / rows;            // 0 = 奥、1 = 手前
        const y = horizon + floorH * z * z;
        ctx.globalAlpha = Math.min(0.55, z * 0.7) + bg.pulse * 0.3;
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // 光の軌跡 (床を走るリボン)
    if (!REDUCED && Math.random() < dt * (0.35 + bg.speed * 0.25) && bg.trails.length < 6) spawnTrail();
    bg.trails = bg.trails.filter(trail => trail.x > -0.6 && trail.x < 1.6);
    bg.trails.forEach(trail => {
        trail.x += trail.dir * trail.v * dt * bg.speed;
        const y = horizon + floorH * trail.lane * trail.lane;
        const scale = 0.3 + trail.lane;
        const head = trail.x * w;
        const tail = head - trail.dir * trail.len * w * scale;
        const grad = ctx.createLinearGradient(tail, y, head, y);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(1, trail.color);
        ctx.strokeStyle = grad;
        ctx.lineWidth = 2 * scale;
        ctx.beginPath();
        ctx.moveTo(tail, y);
        ctx.lineTo(head, y);
        ctx.stroke();
        // 壁のように立ち上がる光
        ctx.globalAlpha = 0.25;
        ctx.fillStyle = grad;
        ctx.fillRect(Math.min(tail, head), y - 10 * scale, Math.abs(head - tail), 10 * scale);
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#fff';
        ctx.fillRect(head - 2, y - 2, 4, 4);
    });
    ctx.globalCompositeOperation = 'source-over';
}

let lastFrame = 0;
function bgLoop(now) {
    if (!bg.running) return;
    const dt = Math.min(0.05, (now - lastFrame) / 1000 || 0.016);
    lastFrame = now;
    drawBg(dt);
    requestAnimationFrame(bgLoop);
}

export function initBackground(canvas) {
    bg.canvas = canvas;
    bg.ctx = canvas.getContext('2d');
    bg.stars = Array.from({ length: 70 }, () => ({ x: Math.random(), y: Math.random() * 0.95, r: Math.random() < 0.15 ? 2 : 1, s: 0.5 + Math.random() * 2, p: Math.random() * 6 }));
    resizeBg();
    window.addEventListener('resize', resizeBg);
    if (REDUCED) {
        drawBg(0.016);
        return;
    }
    bg.running = true;
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) bg.running = false;
        else if (!bg.running) {
            bg.running = true;
            requestAnimationFrame(bgLoop);
        }
    });
    requestAnimationFrame(bgLoop);
}

/** 背景の気分。speed: 床の速さ、tint: 1 金 / 0 シアン / -1 赤 */
export function setBackgroundMood({ speed = 1, tint = 0 } = {}) {
    bg.targetSpeed = speed;
    bg.targetTint = tint;
}

export function pulseBackground() {
    bg.pulse = 1;
}

// ------------------------------------------------------------------
// 光の粒の爆発 (正解・レベルアップ・クリア)
// ------------------------------------------------------------------
const burst = { canvas: null, ctx: null, parts: [], running: false, dpr: 1 };

function resizeBurst() {
    burst.dpr = Math.min(window.devicePixelRatio || 1, 2);
    burst.canvas.width = Math.round(window.innerWidth * burst.dpr);
    burst.canvas.height = Math.round(window.innerHeight * burst.dpr);
    burst.ctx.setTransform(burst.dpr, 0, 0, burst.dpr, 0, 0);
}

export function initBurst(canvas) {
    burst.canvas = canvas;
    burst.ctx = canvas.getContext('2d');
    resizeBurst();
    window.addEventListener('resize', resizeBurst);
}

function burstLoop() {
    const { ctx } = burst;
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    ctx.globalCompositeOperation = 'lighter';
    burst.parts = burst.parts.filter(p => p.life > 0);
    burst.parts.forEach(p => {
        p.life -= p.decay;
        p.vx *= p.drag;
        p.vy = p.vy * p.drag + p.g;
        const px = p.x;
        const py = p.y;
        p.x += p.vx;
        p.y += p.vy;
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size;
        if (p.kind === 'ring') {
            p.r += p.vr;
            ctx.beginPath();
            if (p.hex) {
                for (let i = 0; i <= 6; i++) {
                    const a = Math.PI / 3 * i + Math.PI / 6;
                    const x = p.x + Math.cos(a) * p.r;
                    const y = p.y + Math.sin(a) * p.r;
                    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
                }
            } else ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
            ctx.stroke();
        } else {
            ctx.beginPath();
            ctx.moveTo(px - p.vx * 2.5, py - p.vy * 2.5);
            ctx.lineTo(p.x, p.y);
            ctx.stroke();
        }
    });
    ctx.globalAlpha = 1;
    if (burst.parts.length) requestAnimationFrame(burstLoop);
    else burst.running = false;
}

/** x, y (画面の座標) から光の粒を飛ばす */
export function fireBurst(x, y, { colors = [COLORS.cyan, COLORS.white], count = 60, power = 9, rings = 2, hex = true, gravity = 0.08 } = {}) {
    if (!burst.ctx || REDUCED) return;
    for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = power * (0.3 + Math.random() * 0.9);
        burst.parts.push({
            x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
            life: 1, decay: 0.012 + Math.random() * 0.02, drag: 0.95, g: gravity,
            size: 1 + Math.random() * 2, color: colors[i % colors.length]
        });
    }
    for (let i = 0; i < rings; i++) {
        burst.parts.push({ kind: 'ring', hex, x, y, r: 10 + i * 14, vr: 6 + i * 3, vx: 0, vy: 0, g: 0, drag: 1, life: 1, decay: 0.03, size: 2, color: colors[0] });
    }
    if (!burst.running) {
        burst.running = true;
        requestAnimationFrame(burstLoop);
    }
}

/** 画面の上から光の雨 (クリア・合格) */
export function fireRain({ colors = [COLORS.gold, COLORS.cyan, COLORS.white], count = 120 } = {}) {
    if (!burst.ctx || REDUCED) return;
    const w = window.innerWidth;
    for (let i = 0; i < count; i++) {
        burst.parts.push({
            x: Math.random() * w, y: -20 - Math.random() * 300, vx: (Math.random() - 0.5) * 2, vy: 4 + Math.random() * 6,
            life: 1.4, decay: 0.008 + Math.random() * 0.008, drag: 0.995, g: 0.05, size: 1.5 + Math.random() * 1.5,
            color: colors[i % colors.length]
        });
    }
    if (!burst.running) {
        burst.running = true;
        requestAnimationFrame(burstLoop);
    }
}

export function burstAtElement(element, options) {
    if (!element) return;
    const rect = element.getBoundingClientRect();
    fireBurst(rect.left + rect.width / 2, rect.top + rect.height / 2, options);
}

// ------------------------------------------------------------------
// 画面の切り替え (光の帯が走る間に中身を入れ替える)
// ------------------------------------------------------------------
export function warp(swap) {
    const el = document.getElementById('en-warp');
    sfx.whoosh();
    if (!el || REDUCED) {
        swap();
        return Promise.resolve();
    }
    el.classList.remove('on');
    void el.offsetWidth;
    el.classList.add('on');
    return new Promise(resolve => {
        setTimeout(() => {
            swap();
            pulseBackground();
        }, 260);
        setTimeout(() => {
            el.classList.remove('on');
            resolve();
        }, 760);
    });
}

/** 大きな文字を一瞬出す (ROUND 03 / GATE OPEN など) */
export function callout(text, tone = '') {
    if (REDUCED) return Promise.resolve();
    const el = document.createElement('div');
    el.className = `en-roundcall ${tone}`;
    const b = document.createElement('b');
    b.textContent = text;
    el.appendChild(b);
    document.body.appendChild(el);
    return new Promise(resolve => setTimeout(() => {
        el.remove();
        resolve();
    }, 900));
}

export function flash(kind) {
    const el = document.createElement('div');
    el.className = `en-flash ${kind}`;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 700);
}

/** 数字を回して近づける (オドメーター) */
export function countTo(element, to, { from = null, duration = 900, format = v => Math.round(v).toLocaleString('ja-JP') } = {}) {
    if (!element) return;
    const start = from ?? Number(element.dataset.value || 0);
    element.dataset.value = String(to);
    if (REDUCED || start === to) {
        element.textContent = format(to);
        return;
    }
    const t0 = performance.now();
    const tick = now => {
        const t = Math.min(1, (now - t0) / duration);
        const e = 1 - Math.pow(1 - t, 3);
        element.textContent = format(start + (to - start) * e);
        if (t < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
}

// ------------------------------------------------------------------
// 効果音 (Web Audio で合成する)
// ------------------------------------------------------------------
const SOUND_KEY = 'english.sound';
let audioCtx = null;
let master = null;
let enabled = localStorage.getItem(SOUND_KEY) !== 'off';

function ac() {
    if (!enabled) return null;
    // 画面に一度も触れていないうちは作らない (ブラウザに止められて警告が出るだけなので)
    if (!audioCtx && navigator.userActivation && !navigator.userActivation.hasBeenActive) return null;
    if (!audioCtx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return null;
        audioCtx = new Ctx();
        master = audioCtx.createGain();
        master.gain.value = 0.32;
        master.connect(audioCtx.destination);
    }
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
}

function tone(freq, { type = 'sine', at = 0, dur = 0.15, vol = 0.4, slide = null, attack = 0.005 } = {}) {
    const ctx = ac();
    if (!ctx) return;
    const t = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slide) osc.frequency.exponentialRampToValueAtTime(slide, t + dur);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(vol, t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain).connect(master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
}

function noise({ at = 0, dur = 0.4, vol = 0.3, from = 400, to = 4000, q = 1.2 } = {}) {
    const ctx = ac();
    if (!ctx) return;
    const t = ctx.currentTime + at;
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = q;
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(to, t + dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(vol, t + dur * 0.3);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(gain).connect(master);
    src.start(t);
}

export const sfx = {
    get enabled() { return enabled; },
    setEnabled(value) {
        enabled = value;
        localStorage.setItem(SOUND_KEY, value ? 'on' : 'off');
        if (!value && audioCtx) audioCtx.suspend().catch(() => {});
        if (value) ac();
    },
    unlock() { ac(); },
    click() { tone(1800, { type: 'square', dur: 0.04, vol: 0.08 }); tone(900, { type: 'sine', dur: 0.06, vol: 0.12, at: 0.01 }); },
    hover() { tone(2400, { type: 'sine', dur: 0.03, vol: 0.03 }); },
    whoosh() { noise({ dur: 0.45, vol: 0.25, from: 300, to: 6000 }); tone(120, { type: 'sawtooth', dur: 0.35, vol: 0.05, slide: 60 }); },
    correct(combo = 1) {
        const base = 660 * Math.pow(1.06, Math.min(combo, 8));
        [1, 1.25, 1.5, 2].forEach((m, i) => tone(base * m, { type: 'triangle', at: i * 0.055, dur: 0.22, vol: 0.18 }));
        tone(base * 4, { type: 'sine', at: 0.22, dur: 0.5, vol: 0.06 });
        noise({ at: 0.02, dur: 0.25, vol: 0.06, from: 6000, to: 12000, q: 0.7 });
    },
    wrong() {
        tone(180, { type: 'sawtooth', dur: 0.35, vol: 0.16, slide: 70 });
        tone(187, { type: 'square', dur: 0.3, vol: 0.08, slide: 75 });
        noise({ dur: 0.2, vol: 0.12, from: 800, to: 200 });
    },
    reward() { [0, 0.07, 0.14, 0.21, 0.28].forEach((at, i) => tone(1046 + i * 220, { type: 'sine', at, dur: 0.12, vol: 0.1 })); },
    combo(n) { tone(300, { type: 'sawtooth', dur: 0.4, vol: 0.08, slide: 300 * Math.pow(1.12, n) * 3 }); },
    slam() { tone(70, { type: 'sine', dur: 0.5, vol: 0.5, slide: 35 }); noise({ dur: 0.3, vol: 0.2, from: 2000, to: 200 }); },
    tick() { tone(1200, { type: 'square', dur: 0.025, vol: 0.05 }); },
    type() { tone(2000 + Math.random() * 800, { type: 'square', dur: 0.015, vol: 0.025 }); },
    levelUp() {
        [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, { type: 'triangle', at: i * 0.08, dur: 0.5, vol: 0.14 }));
        tone(55, { type: 'sine', dur: 1.2, vol: 0.4, slide: 30 });
        noise({ at: 0.1, dur: 1.0, vol: 0.12, from: 200, to: 9000 });
    },
    gateOpen() {
        tone(40, { type: 'sawtooth', dur: 1.6, vol: 0.25, slide: 120 });
        [392, 523, 659, 784, 1046].forEach((f, i) => tone(f, { type: 'sine', at: 0.5 + i * 0.1, dur: 1, vol: 0.12 }));
        noise({ at: 0.3, dur: 1.4, vol: 0.2, from: 100, to: 8000 });
    },
    gateLock() {
        tone(90, { type: 'square', dur: 0.6, vol: 0.2, slide: 40 });
        tone(95, { type: 'sawtooth', dur: 0.6, vol: 0.12, slide: 42, at: 0.05 });
        noise({ at: 0.05, dur: 0.4, vol: 0.2, from: 1500, to: 100 });
    },
    lessonStart() { tone(110, { type: 'sawtooth', dur: 1.2, vol: 0.08, slide: 220 }); noise({ dur: 1.1, vol: 0.1, from: 200, to: 5000 }); tone(880, { type: 'sine', at: 0.9, dur: 0.6, vol: 0.08 }); },
    keyPhrase() { tone(1318, { type: 'sine', dur: 0.3, vol: 0.08 }); tone(1760, { type: 'sine', at: 0.08, dur: 0.4, vol: 0.06 }); },
    surprise() { tone(400, { type: 'square', dur: 0.12, vol: 0.1, slide: 1200 }); noise({ dur: 0.18, vol: 0.12, from: 3000, to: 9000 }); },
    ring() { [0, 0.18, 0.5, 0.68].forEach(at => tone(1400, { type: 'square', at, dur: 0.12, vol: 0.05 })); }
};
