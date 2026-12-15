// 英会話 SPEAK GRID (63.0〜) の画面
//   ホーム (英会話レベル・今日のおすすめ・通常テスト・試験・レッスン一覧・学習の記録)、レッスン動画、テスト・試験、結果。
//   採点・レベル・レートはすべて Cloud Function (english) が決める。画面は返ってきた記録を描くだけ。
//   ログインしていない人 (ゲスト) はレッスン動画だけ見られる (記録・レートは無し)。
import { ENGLISH_LESSONS, englishLessonEstimateMs, englishSpeechRate } from './english-lessons.js?v=63.1';
import { C, SCENE_LABELS, drawThumb } from './english-scenes.js?v=63.1';
import { createPlayer, speak, loadVoices } from './english-player.js?v=63.1';
import {
    burstAtElement, callout, countTo, fireBurst, fireRain, flash, initBackground, initBurst,
    pulseBackground, setBackgroundMood, sfx, warp
} from './english-fx.js?v=63.1';

const TYPE_INFO = {
    reply: { en: 'LISTEN & REPLY', ja: '聞いて応える', skill: '応答' },
    meaning: { en: 'DECODE', ja: '意図をつかむ', skill: '意図' },
    say: { en: 'SAY IT', ja: '言いたいことを言う', skill: '言い回し' },
    fill: { en: 'FILL THE GAP', ja: '会話の穴埋め', skill: '穴埋め' },
    build: { en: 'BUILD IT', ja: '札を並べて言う', skill: '組み立て' },
    hear: { en: 'SIGNAL', ja: '聞き分け', skill: '聞き分け' }
};
const MODE_LABEL = { test: 'FREE TEST', daily: "TODAY'S MISSION", exam: 'GATE EXAM' };
const MODE_JA = { test: '通常テスト', daily: '今日のおすすめ', exam: '試験' };
const STATUS_CACHE = 'english.status.v1';
const COUNT_KEY = 'english.testCount';

const app = {
    status: null,
    guest: true,
    me: '',
    lessonById: new Map(ENGLISH_LESSONS.map(lesson => [lesson.id, lesson])),
    filter: 'all',
    libraryLimit: 15,
    testCount: Math.min(10, Math.max(1, Number(localStorage.getItem(COUNT_KEY)) || 5)),
    quiz: null,
    run: null,
    player: null,
    busy: false,
    lastSummary: null,
    thumbObserver: null
};

const $ = id => document.getElementById(id);

/** 要素を作る。children は文字列か要素 (文字列は textContent として入る) */
function h(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([key, value]) => {
        if (value === null || value === undefined || value === false) return;
        if (key === 'class') node.className = value;
        else if (key === 'style') node.setAttribute('style', value);
        else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
        else if (key === 'dataset') Object.assign(node.dataset, value);
        else node.setAttribute(key, value === true ? '' : value);
    });
    children.flat().forEach(child => {
        if (child === null || child === undefined || child === false) return;
        node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    });
    return node;
}

function fmtLevel(value) {
    return (Math.floor(Number(value || 0) * 10 + 1e-6) / 10).toFixed(1);
}

function fmtSigned(value, digits = 0) {
    const n = Number(value) || 0;
    const text = Math.abs(n).toFixed(digits);
    return `${n > 0 ? '+' : n < 0 ? '−' : '±'}${text}`;
}

function toast(message, type = '') {
    const node = $('en-toast');
    node.textContent = message;
    node.className = `en-toast on ${type}`;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => node.classList.remove('on'), 3600);
}

function bandLabel(band) {
    return band >= 9 ? 'Lv 90-100' : `Lv ${band * 10}-${band * 10 + 9}`;
}

/** 音声の文の目くらましを戻す (サーバーの maskText と逆) */
function unmask(b64, key) {
    try {
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        const keyBytes = new TextEncoder().encode(key);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i) ^ keyBytes[i % keyBytes.length];
        return new TextDecoder().decode(bytes);
    } catch {
        return '';
    }
}

/** iPhone は読み上げをボタンを押した流れの中で一度始めておかないと、あとから話せないことがある */
function primeSpeech() {
    if (!('speechSynthesis' in window)) return;
    try {
        const u = new SpeechSynthesisUtterance(' ');
        u.volume = 0;
        window.speechSynthesis.speak(u);
    } catch { /* 何もしない */ }
}

// ------------------------------------------------------------------
// 通信
// ------------------------------------------------------------------
async function api(action, payload = {}) {
    const token = await getFirebaseIdToken();
    if (!token) throw new Error('ログインが切れています。マイページでログインし直してください。');
    const response = await fetch(`${getFunctionsBaseUrl()}/english`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action, ...payload })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.status !== 'success') {
        const error = new Error(data.message || `通信に失敗しました (${response.status})`);
        error.status = response.status;
        throw error;
    }
    return data;
}

async function ensureLogin() {
    if (typeof isFirebaseConfigured !== 'function' || !isFirebaseConfigured()) return false;
    if (await waitForFirebaseUser(3000)) return true;
    const username = localStorage.getItem('authUsername');
    const password = localStorage.getItem('authPassword');
    if (!username || !password) return false;
    try {
        await qjongSignIn(username, password);
        return true;
    } catch (error) {
        console.warn('英会話のログインに失敗:', error);
        return false;
    }
}

function applyStatus(data) {
    if (!data || !data.level) return;
    const previous = app.status;
    app.status = data;
    app.me = data.me || app.me;
    try {
        localStorage.setItem(STATUS_CACHE, JSON.stringify({ me: app.me, data }));
    } catch { /* 容量が足りないときは何もしない */ }
    renderHud(previous);
    if (document.body.dataset.view === 'home') renderHome();
    if (previous && !previous.level.examReady && data.level.examReady) {
        setTimeout(() => {
            callout(`GATE ${data.level.cap} OPEN`, 'red');
            sfx.gateLock();
            toast(`レベル ${data.level.cap} に到達！ 試験に合格すると、その先へ進めます。`);
        }, 600);
    }
}

// ------------------------------------------------------------------
// 画面の切り替え
// ------------------------------------------------------------------
function showView(name) {
    document.body.dataset.view = name;
    document.querySelectorAll('.en-view').forEach(section => {
        section.hidden = section.dataset.view !== name;
    });
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
}

function route() {
    const hash = location.hash.slice(1);
    if (hash.startsWith('lesson/')) {
        const lesson = app.lessonById.get(decodeURIComponent(hash.slice(7)));
        if (lesson) return openLessonView(lesson);
    }
    if (hash === 'quiz' && app.quiz) return;
    if (app.quiz && !app.quiz.finished) app.quiz = null;
    app.player?.stop();
    setBackgroundMood({ speed: 1, tint: 0 });
    document.body.classList.remove('overdrive');
    warp(() => {
        showView('home');
        renderHome();
    });
}

// ------------------------------------------------------------------
// HUD・ホーム
// ------------------------------------------------------------------
function renderHud(previous) {
    const status = app.status;
    if (!status) {
        $('hud-level').textContent = '--.-';
        $('hud-rate').textContent = app.guest ? 'GUEST' : '-----';
        return;
    }
    $('hud-level').textContent = fmtLevel(status.level.value);
    countTo($('hud-rate'), status.score, { from: previous ? previous.score : status.score });
}

function renderHome() {
    const status = app.status;
    $('guest-banner').hidden = !app.guest;
    renderReactor();
    renderChips();
    renderMission();
    renderTestCard();
    renderExamCard();
    renderLibrary();
    renderRecord();
    if (!status) return;
}

function renderReactor() {
    const status = app.status;
    const level = status ? status.level : { value: 0, cap: 10, passedGate: 0, band: 0, examReady: false, atCap: false };
    const circumference = 2 * Math.PI * 160;
    const arc = $('reactor-arc');
    const capArc = $('reactor-cap');
    arc.style.strokeDasharray = `0 ${circumference}`;
    capArc.style.strokeDasharray = `${(circumference * level.cap) / 100} ${circumference}`;
    requestAnimationFrame(() => requestAnimationFrame(() => {
        arc.style.strokeDasharray = `${(circumference * Math.max(0.3, level.value)) / 100} ${circumference}`;
    }));
    // 目盛りと関門 (1回だけ作る)
    const ticks = $('reactor-ticks');
    if (!ticks.childElementCount) {
        const ns = 'http://www.w3.org/2000/svg';
        for (let i = 0; i < 100; i++) {
            const a = (i / 100) * Math.PI * 2 - Math.PI / 2;
            const major = i % 10 === 0;
            const r1 = major ? 168 : 172;
            const r2 = major ? 180 : 176;
            const line = document.createElementNS(ns, 'line');
            line.setAttribute('x1', 200 + Math.cos(a) * r1);
            line.setAttribute('y1', 200 + Math.sin(a) * r1);
            line.setAttribute('x2', 200 + Math.cos(a) * r2);
            line.setAttribute('y2', 200 + Math.sin(a) * r2);
            line.setAttribute('class', `tick${major ? ' major' : ''}`);
            ticks.append(line);
        }
    }
    const gates = $('reactor-gates');
    gates.innerHTML = '';
    const ns = 'http://www.w3.org/2000/svg';
    for (let g = 10; g <= 90; g += 10) {
        const a = (g / 100) * Math.PI * 2 - Math.PI / 2;
        const passed = g <= level.passedGate;
        const limit = g === level.cap && level.cap < 100;
        const line = document.createElementNS(ns, 'line');
        line.setAttribute('x1', 200 + Math.cos(a) * 148);
        line.setAttribute('y1', 200 + Math.sin(a) * 148);
        line.setAttribute('x2', 200 + Math.cos(a) * 172);
        line.setAttribute('y2', 200 + Math.sin(a) * 172);
        line.setAttribute('class', `gate${passed ? ' passed' : ''}${limit ? ' limit' : ''}`);
        gates.append(line);
        const text = document.createElementNS(ns, 'text');
        text.setAttribute('x', 200 + Math.cos(a) * 194);
        text.setAttribute('y', 200 + Math.sin(a) * 194);
        text.setAttribute('class', `gate-label${limit ? ' limit' : ''}`);
        text.textContent = limit ? `🔒${g}` : String(g);
        gates.append(text);
    }
    const display = fmtLevel(level.value).split('.');
    $('level-big').querySelector('.int').textContent = display[0];
    $('level-big').querySelector('.dec').textContent = `.${display[1]}`;
    $('level-sub').textContent = level.cap >= 100 ? `BAND ${level.band} · NO LIMIT` : `BAND ${level.band} · LIMIT ${level.cap}`;
    $('reactor').classList.toggle('at-cap', Boolean(level.atCap));
    const trend = $('level-trend');
    trend.className = 'en-trend';
    trend.textContent = '';
    const log = status?.levelLog || [];
    if (log.length >= 2) {
        const weekAgo = Date.now() - 7 * 86400000;
        const base = log.find(point => Date.parse(point.at) >= weekAgo) || log[0];
        const diff = level.value - base.l;
        if (Math.abs(diff) >= 0.05) {
            trend.classList.add(diff > 0 ? 'up' : 'down');
            trend.textContent = `${diff > 0 ? '▲' : '▼'} ${Math.abs(diff).toFixed(1)} / 7日`;
        }
    }
}

function renderChips() {
    const status = app.status;
    const stats = status?.stats;
    $('stat-rate').textContent = status ? Math.round(status.score).toLocaleString('ja-JP') : '-';
    $('stat-streak').firstChild.textContent = String(status?.streak?.days || 0);
    $('stat-acc').textContent = stats && stats.answered ? `${Math.round((stats.correct / stats.answered) * 100)}%` : '-';
    $('stat-answered').textContent = String(stats?.answered || 0);
    const watched = status ? Object.values(status.lessons || {}).filter(item => item.done > 0).length : 0;
    $('stat-lessons').textContent = `${watched}/${ENGLISH_LESSONS.length}`;
    $('stat-earned').textContent = stats ? `+${Math.round(stats.rateEarned).toLocaleString('ja-JP')}` : '0';
}

function nextResetText() {
    const nowJst = new Date(Date.now() + 9 * 3600000);
    const next = Date.UTC(nowJst.getUTCFullYear(), nowJst.getUTCMonth(), nowJst.getUTCDate() + 1) - 9 * 3600000;
    const left = Math.max(0, next - Date.now());
    const hh = Math.floor(left / 3600000);
    const mm = Math.floor((left % 3600000) / 60000);
    return `RESET ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function renderMission() {
    const status = app.status;
    const card = $('mission');
    const start = $('mission-start');
    const stamp = $('mission-stamp');
    const icon = $('mission-icon');
    $('mission-reset').textContent = nextResetText();
    card.classList.remove('cleared');
    stamp.hidden = true;
    icon.innerHTML = '';
    if (app.guest || !status || !status.daily) {
        $('mission-kind').textContent = 'LOCKED';
        $('mission-title').textContent = app.guest ? 'ログインすると今日のおすすめが受けられます' : '今日のおすすめを準備中…';
        $('mission-desc').textContent = 'クリアでレート +500。毎日 0:00 に新しいおすすめが届きます。';
        start.disabled = true;
        start.textContent = 'START';
        return;
    }
    const daily = status.daily;
    if (daily.kind === 'lesson' && daily.lesson) {
        $('mission-kind').textContent = `LESSON VIDEO · ${bandLabel(daily.lesson.band)}`;
        $('mission-title').textContent = `${daily.lesson.titleJa} ／ ${daily.lesson.title}`;
        $('mission-desc').textContent = '動画を最後まで見るとクリア。';
        const canvas = h('canvas');
        icon.append(canvas);
        requestAnimationFrame(() => drawThumb(canvas, daily.lesson.scene, daily.lesson.band));
        start.disabled = false;
        start.textContent = daily.cleared ? 'WATCH AGAIN' : 'PLAY ▶';
    } else {
        $('mission-kind').textContent = `QUICK TEST · ${status.rules.dailyCount}問`;
        $('mission-title').textContent = '今日の5問テスト';
        $('mission-desc').textContent = `${status.rules.dailyPass}問以上正解でクリア${daily.attempts ? ` (挑戦 ${daily.attempts}回・最高 ${daily.best}問)` : ''}。`;
        icon.append(h('canvas'));
        requestAnimationFrame(() => drawThumb(icon.querySelector('canvas'), 'online', status.level.band));
        start.disabled = Boolean(daily.cleared);
        start.textContent = daily.cleared ? 'SEE YOU TOMORROW' : 'START ▶';
    }
    if (daily.cleared) {
        card.classList.add('cleared');
        stamp.hidden = false;
    }
}

function renderTestCard() {
    const status = app.status;
    const wrap = $('test-count');
    if (!wrap.childElementCount) {
        for (let n = 1; n <= 10; n++) {
            const button = h('button', { type: 'button', role: 'radio', 'aria-label': `${n}問`, dataset: { n: String(n) } }, String(n));
            button.addEventListener('click', () => {
                app.testCount = n;
                localStorage.setItem(COUNT_KEY, String(n));
                sfx.click();
                renderTestCard();
            });
            wrap.append(button);
        }
    }
    [...wrap.children].forEach(button => {
        const n = Number(button.dataset.n);
        button.classList.toggle('on', n < app.testCount);
        button.classList.toggle('sel', n === app.testCount);
        button.setAttribute('aria-checked', String(n === app.testCount));
    });
    const reward = status?.rules?.correctReward || 50;
    $('test-max').textContent = `+${(app.testCount * reward).toLocaleString('ja-JP')}`;
    const startBtn = $('test-start');
    const resume = status?.session;
    startBtn.disabled = app.guest;
    startBtn.textContent = resume ? `RESUME ${MODE_LABEL[resume.mode] === 'GATE EXAM' ? 'EXAM' : ''} ${resume.idx + 1}/${resume.total}`.replace(/\s+/g, ' ') : 'START';
}

function renderExamCard() {
    const status = app.status;
    const card = $('exam-card');
    const button = $('exam-start');
    card.classList.remove('ready', 'maxed');
    if (!status) {
        $('exam-hint').textContent = 'レベル 10・20…90 で止まり、試験に合格するとその先へ進めます。';
        button.disabled = true;
        button.textContent = 'LOCKED';
        $('exam-progress').style.width = '0%';
        return;
    }
    const level = status.level;
    if (level.passedGate >= 90) {
        card.classList.add('maxed');
        $('exam-hint').textContent = 'すべての試験に合格しました。レベル 100 まで上限はありません。';
        button.disabled = true;
        button.textContent = 'ALL GATES OPEN';
        $('exam-progress').style.width = '100%';
        return;
    }
    const progress = Math.min(1, Math.max(0, (level.value - level.passedGate) / 10));
    $('exam-progress').style.width = `${progress * 100}%`;
    if (level.examReady) {
        card.classList.add('ready');
        $('exam-hint').textContent = `GATE ${level.cap}: ${status.rules.examCount}問中 ${status.rules.examPass}問正解で合格。合格すると上限が ${Math.min(100, level.cap + 10)} になります。`;
        button.disabled = false;
        button.textContent = `GATE ${level.cap} に挑む`;
    } else {
        $('exam-hint').textContent = `レベル ${level.cap} に届くと試験が開きます (あと ${Math.max(0, level.cap - level.value).toFixed(1)})。`;
        button.disabled = true;
        button.textContent = `LOCKED · LV ${level.cap}`;
    }
}

function renderLibrary() {
    const filterWrap = $('lesson-filter');
    const filters = [['all', 'ALL'], ['new', '未視聴'], ...Array.from({ length: 10 }, (_, b) => [`b${b}`, bandLabel(b)])];
    filterWrap.innerHTML = '';
    filters.forEach(([key, text]) => {
        filterWrap.append(h('button', {
            type: 'button', role: 'tab', 'aria-selected': String(app.filter === key),
            onclick: () => { app.filter = key; app.libraryLimit = 15; sfx.click(); renderLibrary(); }
        }, text));
    });
    const status = app.status;
    const lessons = status?.lessons || {};
    const myBand = status?.level?.band ?? 0;
    const pick = status?.daily?.kind === 'lesson' ? status.daily.lessonId : null;
    let list = ENGLISH_LESSONS;
    if (app.filter === 'new') list = list.filter(lesson => !(lessons[lesson.id]?.done > 0));
    else if (app.filter.startsWith('b')) list = list.filter(lesson => lesson.band === Number(app.filter.slice(1)));
    else list = [...list].sort((a, b) => (a.id === pick ? -1 : b.id === pick ? 1 : 0) || Math.abs(a.band - myBand) - Math.abs(b.band - myBand) || a.band - b.band);
    const watched = Object.values(lessons).filter(item => item.done > 0).length;
    $('lesson-count').textContent = `${watched}/${ENGLISH_LESSONS.length} 本視聴`;
    const grid = $('lesson-list');
    grid.innerHTML = '';
    app.thumbObserver?.disconnect();
    app.thumbObserver = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
        entries.forEach(entry => {
            if (!entry.isIntersecting) return;
            const canvas = entry.target;
            drawThumb(canvas, canvas.dataset.scene, Number(canvas.dataset.band));
            app.thumbObserver.unobserve(canvas);
        });
    }, { rootMargin: '200px' }) : null;
    const shown = list.slice(0, app.libraryLimit);
    shown.forEach((lesson, i) => {
        const record = lessons[lesson.id];
        const done = record?.done > 0;
        const canvas = h('canvas', { dataset: { scene: lesson.scene, band: String(lesson.band) } });
        const card = h('button', {
            type: 'button',
            class: `en-lesson${lesson.id === pick ? ' pick' : ''}`,
            style: `--i:${Math.min(i % 15, 14)}`,
            onclick: () => { sfx.click(); location.hash = `lesson/${encodeURIComponent(lesson.id)}`; }
        },
        canvas,
        lesson.id === pick ? h('span', { class: 'badge tag tag-gold' }, 'TODAY +500') : null,
        h('span', { class: 'meta' },
            h('span', { class: 't' }, lesson.titleJa),
            h('span', { class: 'e' }, lesson.title),
            h('span', { class: 'row' },
                h('span', {}, `${bandLabel(lesson.band)} · ${SCENE_LABELS[lesson.scene] || ''} · ${Math.round(englishLessonEstimateMs(lesson) / 1000)}s`),
                h('span', { class: done ? 'done' : 'new' }, done ? `✓${record.done > 1 ? `×${record.done}` : ''}` : 'NEW'))));
        grid.append(card);
        if (app.thumbObserver) app.thumbObserver.observe(canvas);
        else requestAnimationFrame(() => drawThumb(canvas, lesson.scene, lesson.band));
    });
    if (!list.length) grid.append(h('p', { class: 'en-empty' }, 'このしぼり込みのレッスンはありません。'));
    if (list.length > shown.length) {
        grid.append(h('button', {
            type: 'button', class: 'en-more',
            onclick: () => { app.libraryLimit += 15; sfx.click(); renderLibrary(); }
        }, `MORE ▼  残り ${list.length - shown.length} 本`));
    }
}

function renderRecord() {
    const status = app.status;
    const record = $('record');
    record.hidden = !status;
    if (!status) return;
    drawRadar(status.stats.byType || {});
    drawLevelChart(status.levelLog || [], status.level);
    // 場面ごと
    const bars = $('scene-bars');
    bars.innerHTML = '';
    const scenes = Object.entries(status.stats.byScene || {}).sort((a, b) => b[1][0] - a[1][0]).slice(0, 10);
    if (!scenes.length) bars.append(h('p', { class: 'en-empty' }, 'テストを受けると場面ごとの正答率が出ます。'));
    scenes.forEach(([scene, [answered, correct]]) => {
        const rate = answered ? correct / answered : 0;
        bars.append(h('div', { class: 'en-bar' },
            h('span', {}, SCENE_LABELS[scene] || scene),
            h('span', { class: 'track' }, h('i', { class: rate < 0.5 ? 'low' : '', style: `--w:${Math.round(rate * 100)}%` })),
            h('b', {}, `${Math.round(rate * 100)}% (${answered})`)));
    });
    // 直近の解答
    const dots = $('recent-dots');
    dots.innerHTML = '';
    const recent = status.recent || [];
    recent.slice().reverse().forEach(item => dots.append(h('i', { class: item.ok ? '' : 'ng', title: `${TYPE_INFO[item.t]?.ja || item.t} ${item.ok ? '正解' : '不正解'}` })));
    if (!recent.length) dots.append(h('p', { class: 'en-empty' }, 'まだ解答がありません。'));
    const last20 = recent.slice(0, 20);
    $('recent-acc').textContent = last20.length ? `直近${last20.length}問の正答率 ${Math.round((last20.filter(item => item.ok).length / last20.length) * 100)}%` : '';
    // 履歴
    const log = $('session-log');
    log.innerHTML = '';
    (status.sessions || []).forEach(item => {
        const diff = item.to - item.from;
        const label = item.mode === 'exam' ? `試験 GATE ${item.gate}` : MODE_JA[item.mode];
        log.append(h('li', { class: item.mode },
            h('span', {}, `${label} · ${new Date(item.at).toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' })}`),
            h('b', {}, `${item.correct}/${item.total}${item.rate ? ` · +${item.rate}` : ''}`),
            h('em', { class: diff >= 0 ? 'up' : 'down' }, `Lv ${fmtLevel(item.to)} (${fmtSigned(diff, 1)})`)));
    });
    if (!log.childElementCount) log.append(h('li', {}, h('span', {}, 'まだ履歴がありません。'), h('b', {}, ''), h('em', {}, '')));
    // 復習
    const review = $('review-list');
    review.innerHTML = '';
    (status.review || []).forEach(item => {
        const question = item.prompt || item.dialog || '';
        review.append(h('div', { class: 'en-review-item' },
            h('span', { class: 'n' }, `MISS ×${item.n}`),
            h('p', { class: 'q' }, `${TYPE_INFO[item.type]?.ja || ''} ／ ${question}${item.audio && item.type !== 'hear' ? ` 「${item.audio}」` : ''}`),
            h('p', { class: 'a' }, h('button', { type: 'button', class: 'en-say', 'aria-label': '読み上げる', onclick: () => speak(item.answer, { voice: 'f', rate: englishSpeechRate(item.band) }) }), item.answer),
            h('p', { class: 'x' }, item.explain)));
    });
    if (!review.childElementCount) review.append(h('p', { class: 'en-empty' }, '取り返していない間違いはありません。'));
}

function drawRadar(byType) {
    const canvas = $('radar');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = 320;
    const H = 300;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    const keys = ['hear', 'meaning', 'reply', 'say', 'fill', 'build'];
    const cx = W / 2;
    const cy = H / 2 + 6;
    const R = 104;
    const point = (i, r) => {
        const a = -Math.PI / 2 + (i / keys.length) * Math.PI * 2;
        return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
    };
    const values = keys.map(key => {
        const [answered, correct] = byType[key] || [0, 0];
        return answered ? correct / answered : 0;
    });
    let grow = 0;
    const frame = () => {
        grow = Math.min(1, grow + 0.04);
        const e = 1 - Math.pow(1 - grow, 3);
        ctx.clearRect(0, 0, W, H);
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineWidth = 1;
        for (let ring = 1; ring <= 4; ring++) {
            ctx.strokeStyle = `rgba(0,229,255,${ring === 4 ? 0.45 : 0.15})`;
            ctx.beginPath();
            keys.forEach((_, i) => { const [x, y] = point(i, (R * ring) / 4); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
            ctx.closePath();
            ctx.stroke();
        }
        keys.forEach((key, i) => {
            const [x, y] = point(i, R);
            ctx.strokeStyle = 'rgba(0,229,255,0.15)';
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.lineTo(x, y);
            ctx.stroke();
            const [lx, ly] = point(i, R + 22);
            ctx.fillStyle = '#cfeef5';
            ctx.font = '600 12px "Hiragino Sans", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(TYPE_INFO[key].skill, lx, ly - 6);
            const [answered] = byType[key] || [0];
            ctx.fillStyle = answered ? '#8ff7ff' : '#6f97a3';
            ctx.font = '700 11px Orbitron, sans-serif';
            ctx.fillText(answered ? `${Math.round(values[i] * 100)}%` : '-', lx, ly + 8);
        });
        ctx.beginPath();
        values.forEach((value, i) => { const [x, y] = point(i, R * Math.max(0.04, value) * e); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
        ctx.closePath();
        ctx.fillStyle = 'rgba(0,229,255,0.18)';
        ctx.fill();
        ctx.strokeStyle = '#00e5ff';
        ctx.shadowColor = '#00e5ff';
        ctx.shadowBlur = 10;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.shadowBlur = 0;
        values.forEach((value, i) => {
            const [x, y] = point(i, R * Math.max(0.04, value) * e);
            ctx.fillStyle = '#fff';
            ctx.fillRect(x - 2, y - 2, 4, 4);
        });
        if (grow < 1) requestAnimationFrame(frame);
    };
    frame();
}

function drawLevelChart(log, level) {
    const svg = $('level-chart');
    const ns = 'http://www.w3.org/2000/svg';
    svg.innerHTML = '';
    const W = 600;
    const H = 240;
    const pad = { l: 34, r: 10, t: 12, b: 22 };
    const points = log.slice(-60);
    const top = Math.min(100, Math.max(10, Math.ceil((Math.max(level.cap, ...points.map(p => p.l)) + 0.1) / 10) * 10));
    const x = i => pad.l + (points.length <= 1 ? (W - pad.l - pad.r) / 2 : (i / (points.length - 1)) * (W - pad.l - pad.r));
    const y = v => H - pad.b - (v / top) * (H - pad.t - pad.b);
    const make = (tag, attrs) => {
        const node = document.createElementNS(ns, tag);
        Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
        svg.append(node);
        return node;
    };
    const defs = make('defs', {});
    defs.innerHTML = '<linearGradient id="chartFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="rgba(0,229,255,0.35)"/><stop offset="1" stop-color="rgba(0,229,255,0)"/></linearGradient>';
    for (let v = 0; v <= top; v += top <= 20 ? 2 : 10) {
        make('line', { x1: pad.l, x2: W - pad.r, y1: y(v), y2: y(v), class: v % 10 === 0 && v > 0 ? 'gate' : 'grid' });
        const text = make('text', { x: pad.l - 6, y: y(v) + 3, 'text-anchor': 'end', class: 'axis' });
        text.textContent = String(v);
    }
    if (!points.length) {
        const text = make('text', { x: W / 2, y: H / 2, 'text-anchor': 'middle', class: 'axis' });
        text.textContent = 'NO DATA';
        return;
    }
    const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.l).toFixed(1)}`).join(' ');
    make('path', { d: `${d} L${x(points.length - 1)},${y(0)} L${x(0)},${y(0)} Z`, class: 'area' });
    const line = make('path', { d, class: 'line' });
    const len = Math.ceil(line.getTotalLength ? line.getTotalLength() : 2000);
    line.style.setProperty('--len', String(len || 2000));
    points.forEach((p, i) => make('circle', { cx: x(i), cy: y(p.l), r: p.k === 'exam' ? 4 : 2.5, class: `pt ${p.k}` }));
}

// ------------------------------------------------------------------
// レッスン動画
// ------------------------------------------------------------------
function ensurePlayer() {
    if (app.player) return app.player;
    app.player = createPlayer({
        stage: $('stage'),
        canvas: $('stage-canvas'),
        title: $('title-card'),
        situation: $('situation'),
        sub: $('subtitle'),
        recap: $('recap'),
        yourturn: $('yourturn'),
        complete: $('complete'),
        bigplay: $('bigplay'),
        playBtn: $('ctl-play'),
        fill: $('timeline-fill'),
        timeline: $('timeline'),
        time: $('ctl-time')
    }, {
        onFirstPlay: lesson => startLessonRun(lesson),
        onFinish: () => finishLessonRun(),
        onNote: text => { $('player-note').textContent = text; }
    });
    return app.player;
}

function openLessonView(lesson) {
    const player = ensurePlayer();
    app.quiz = null;
    setBackgroundMood({ speed: 0.6, tint: lesson.band >= 7 ? -0.5 : 0 });
    warp(() => {
        showView('lesson');
        $('player-title').textContent = `${lesson.titleJa} ／ ${lesson.title}`;
        $('player-band').textContent = `${bandLabel(lesson.band)} · ${SCENE_LABELS[lesson.scene] || ''}`;
        const daily = app.status?.daily;
        $('player-daily').hidden = !(daily && daily.kind === 'lesson' && daily.lessonId === lesson.id && !daily.cleared);
        $('player-note').textContent = '';
        app.run = null;
        player.load(lesson);
    });
}

async function startLessonRun(lesson) {
    primeSpeech();
    if (app.guest) return;
    try {
        const data = await api('lessonStart', { lessonId: lesson.id });
        app.run = data.run;
        applyStatus(data);
    } catch (error) {
        $('player-note').textContent = `記録を始められませんでした: ${error.message}`;
    }
}

async function finishLessonRun() {
    const lesson = app.player.lesson;
    const box = $('complete');
    box.innerHTML = '';
    box.append(h('h3', {}, 'LESSON COMPLETE'), h('p', {}, `${lesson.titleJa} ／ ${lesson.title}`));
    const info = h('div', { class: 'lv' }, app.guest ? 'ゲストなので記録されません' : '記録しています…');
    box.append(info);
    const next = nextLesson(lesson);
    box.append(h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => { sfx.click(); app.player.restart(); } }, h('span', {}, 'もう一度')),
        next ? h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => { sfx.click(); location.hash = `lesson/${encodeURIComponent(next.id)}`; } }, h('span', {}, '次のレッスン ▶')) : null,
        h('button', { type: 'button', class: 'btn btn-primary', onclick: () => { sfx.click(); location.hash = 'home'; } }, h('span', {}, 'ホームへ'))));
    box.classList.add('on');
    sfx.levelUp();
    burstAtElement($('stage'), { colors: [C.cyan, C.white, C.gold], count: 90, power: 12 });
    if (app.guest || !app.run || app.run.lessonId !== lesson.id) {
        if (!app.guest) info.textContent = '再生の記録が見つからないため、今回は記録されませんでした。';
        return;
    }
    try {
        const data = await api('lessonDone', { lessonId: lesson.id, runId: app.run.id });
        app.run = null;
        const done = data.lessonDone;
        applyStatus(data);
        info.textContent = '';
        info.append(`LEVEL ${fmtLevel(done.levelBefore)} → `, h('b', {}, fmtLevel(done.levelAfter)), done.firstTime ? ' (初めての視聴)' : ' (視聴済み: レベルは動きません)');
        if (done.dailyCleared) {
            const gain = h('div', { class: 'gain' }, `TODAY'S MISSION CLEAR  +${done.dailyReward}`);
            box.insertBefore(gain, info);
            fireRain();
            sfx.reward();
            $('player-daily').hidden = true;
        }
    } catch (error) {
        info.textContent = `記録できませんでした: ${error.message}`;
    }
}

function nextLesson(lesson) {
    const list = ENGLISH_LESSONS;
    const watched = app.status?.lessons || {};
    const sameBand = list.filter(item => item.band === lesson.band && item.id !== lesson.id && !(watched[item.id]?.done > 0));
    if (sameBand.length) return sameBand[0];
    const index = list.indexOf(lesson);
    return list[(index + 1) % list.length];
}

// ------------------------------------------------------------------
// テスト・試験
// ------------------------------------------------------------------
async function startSession(mode, count) {
    if (app.guest) {
        toast('テストを受けるにはログインしてください。', 'error');
        return;
    }
    if (app.busy) return;
    primeSpeech();
    sfx.unlock();
    app.busy = true;
    try {
        const resume = app.status?.session;
        let data;
        if (mode === 'resume' && resume) data = { ...app.status, session: resume };
        else data = await api('start', { mode, count });
        applyStatus(data);
        openQuiz(data.session);
    } catch (error) {
        toast(error.message, 'error');
    } finally {
        app.busy = false;
    }
}

function openQuiz(session) {
    const status = app.status;
    app.quiz = {
        session,
        idx: session.idx,
        results: session.results.map(result => result.ok),
        levelStart: status.level.value,
        level: status.level.value,
        rate: 0,
        combo: Math.max(0, session.streak || 0),
        bestCombo: 0,
        answered: false,
        finished: false,
        summary: null
    };
    const mode = session.mode;
    setBackgroundMood({ speed: mode === 'exam' ? 1.4 : 1.2, tint: mode === 'exam' ? -1 : mode === 'daily' ? 0.4 : 0 });
    history.pushState(null, '', '#quiz');
    warp(() => {
        showView('quiz');
        const modeEl = $('quiz-mode');
        modeEl.className = `en-quiz-mode ${mode}`;
        modeEl.textContent = mode === 'exam' ? `GATE ${session.gate} EXAM` : `${MODE_LABEL[mode]} · ${session.total}Q`;
        $('quiz-level').textContent = fmtLevel(app.quiz.level);
        $('quiz-rate').textContent = '+0';
        $('quiz-rate').dataset.value = '0';
        $('combo').textContent = '';
        $('exam-gate').hidden = mode !== 'exam';
        $('exam-gate').classList.remove('open');
        renderSegments();
        renderQuestion();
        callout(mode === 'exam' ? `GATE ${session.gate}` : mode === 'daily' ? 'MISSION' : 'READY', mode === 'exam' ? 'red' : mode === 'daily' ? 'gold' : '');
        sfx.slam();
    });
}

function renderSegments() {
    const quiz = app.quiz;
    const segs = $('quiz-segs');
    segs.innerHTML = '';
    for (let i = 0; i < quiz.session.total; i++) {
        const ok = quiz.results[i];
        segs.append(h('i', { class: ok === true ? 'ok' : ok === false ? 'ng' : i === quiz.idx ? 'now' : '' }));
    }
    if (quiz.session.mode === 'exam') {
        const ring = $('exam-ring');
        ring.innerHTML = '';
        const pass = app.status.rules.examPass;
        for (let i = 0; i < quiz.session.total; i++) {
            const ok = quiz.results[i];
            ring.append(h('i', { class: `${i < pass ? 'need' : ''} ${ok === true ? 'ok' : ok === false ? 'ng' : ''}` }));
        }
    }
}

function choiceKey(i) {
    return 'ABCD'[i] || String(i + 1);
}

function renderQuestion() {
    const quiz = app.quiz;
    const q = quiz.session.questions[quiz.idx];
    const stage = $('qstage');
    stage.innerHTML = '';
    quiz.answered = false;
    const info = TYPE_INFO[q.type] || { en: q.type, ja: '' };
    const card = h('article', { class: 'en-q', id: 'qcard' });
    card.append(h('div', { class: 'en-qhead' },
        h('span', { class: 'no' }, `Q${String(quiz.idx + 1).padStart(2, '0')}`, h('small', {}, ` / ${quiz.session.total}`)),
        h('span', { class: 'kind' }, info.en),
        h('span', { class: 'kindja' }, info.ja),
        h('span', { class: 'scene' }, `${(SCENE_LABELS[q.scene] || q.scene)} · ${bandLabel(q.band)}`)));
    if (q.prompt) card.append(h('p', { class: 'en-prompt' }, q.prompt));

    const audioText = q.audio ? unmask(q.audio, quiz.session.id) : '';
    if (audioText) {
        const orb = h('button', { type: 'button', class: 'en-orb', 'aria-label': '音声を再生' }, h('span', { class: 'ripple' }), h('span', { class: 'ripple' }), h('span', { class: 'ripple' }));
        const wave = h('div', { class: 'en-wave', 'aria-hidden': 'true' }, ...Array.from({ length: 28 }, () => h('i')));
        const slow = h('button', { type: 'button', class: 'en-slow' }, 'ゆっくり');
        const count = h('span', { class: 'en-time' }, '');
        card.append(h('div', { class: 'en-audio' }, orb, wave, h('div', { class: 'en-audio-side' }, slow, count)));
        let plays = 0;
        const play = slowly => {
            plays += 1;
            count.textContent = `再生 ${plays}回`;
            playAudio(audioText, q, orb, wave, slowly);
        };
        orb.addEventListener('click', () => play(false));
        slow.addEventListener('click', () => play(true));
        setTimeout(() => { if (app.quiz === quiz && !quiz.answered) play(false); }, 750);
    }
    if (q.dialog) {
        const dialog = h('div', { class: 'en-dialog' });
        q.dialog.forEach((turn, i) => {
            const bubble = h('div', { class: `en-bubble s${turn.s}`, style: `animation-delay:${0.2 + i * 0.25}s` }, h('small', {}, turn.s === 1 ? 'YOU' : 'THEM'));
            const parts = turn.en.split('___');
            bubble.append(parts[0]);
            if (parts.length > 1) {
                bubble.append(h('span', { class: 'en-blank', id: 'blank' }, '?'));
                bubble.append(parts.slice(1).join('___'));
            }
            dialog.append(bubble);
        });
        card.append(dialog);
    }
    if (q.type === 'build') renderBuild(card, q);
    else {
        const list = h('div', { class: 'en-choices', role: 'group', 'aria-label': '選択肢' });
        q.choices.forEach((choice, i) => {
            const isJa = /[぀-ヿ一-鿿]/.test(choice);
            const button = h('button', {
                type: 'button', class: `en-choice${isJa ? ' ja' : ''}`, style: `--i:${i}`, dataset: { i: String(i) },
                onclick: () => submitAnswer({ choice: i }, button)
            }, h('span', { class: 'k' }, h('span', {}, choiceKey(i))), h('span', {}, choice));
            button.addEventListener('pointerenter', () => sfx.hover());
            if (q.type === 'fill') {
                button.addEventListener('pointerenter', () => { const blank = $('blank'); if (blank && !quiz.answered) blank.textContent = choice; });
                button.addEventListener('pointerleave', () => { const blank = $('blank'); if (blank && !quiz.answered) blank.textContent = '?'; });
            }
            list.append(button);
        });
        card.append(list);
    }
    stage.append(card);
}

function playAudio(text, q, orb, wave, slowly) {
    const bars = [...wave.children];
    const turns = q.type === 'meaning' ? text.split(/\s+\/\s+/) : [text];
    let animating = true;
    orb.classList.add('playing');
    const animate = () => {
        if (!animating) {
            bars.forEach(bar => { bar.style.height = '8%'; });
            return;
        }
        bars.forEach((bar, i) => { bar.style.height = `${10 + Math.abs(Math.sin(performance.now() / 90 + i * 0.7)) * Math.random() * 90}%`; });
        requestAnimationFrame(animate);
    };
    animate();
    const rate = englishSpeechRate(q.band) * (slowly ? 0.72 : 1);
    (async () => {
        for (let i = 0; i < turns.length; i++) {
            const handle = speak(turns[i], { voice: i % 2 ? 'm' : 'f', rate });
            await handle.done;
            if (i < turns.length - 1) await new Promise(resolve => setTimeout(resolve, 250));
        }
        animating = false;
        orb.classList.remove('playing');
    })();
}

function renderBuild(card, q) {
    const rail = h('div', { class: 'en-rail', 'aria-label': '並べた言葉' }, h('span', { class: 'ph' }, '下の札をタップして、言いたい順に並べよう'));
    const tiles = h('div', { class: 'en-tiles' });
    const picked = [];
    const submit = h('button', { type: 'button', class: 'btn btn-primary', disabled: true }, h('span', {}, 'SUBMIT'));
    const reset = h('button', { type: 'button', class: 'btn btn-ghost' }, h('span', {}, 'RESET'));
    const refresh = () => {
        rail.innerHTML = '';
        if (!picked.length) rail.append(h('span', { class: 'ph' }, '下の札をタップして、言いたい順に並べよう'));
        picked.forEach((index, pos) => {
            rail.append(h('button', {
                type: 'button', class: 'en-tile', style: `--i:0`,
                onclick: () => { if (app.quiz.answered) return; picked.splice(pos, 1); sfx.tick(); refresh(); }
            }, q.tiles[index]));
        });
        [...tiles.children].forEach((tile, index) => tile.classList.toggle('used', picked.includes(index)));
        submit.disabled = picked.length !== q.slots;
    };
    q.tiles.forEach((text, index) => {
        tiles.append(h('button', {
            type: 'button', class: 'en-tile', style: `--i:${index}`,
            onclick: () => { if (app.quiz.answered || picked.includes(index)) return; picked.push(index); sfx.tick(); refresh(); }
        }, text));
    });
    reset.addEventListener('click', () => { if (app.quiz.answered) return; picked.length = 0; refresh(); });
    submit.addEventListener('click', () => submitAnswer({ order: picked.slice() }, rail));
    card.append(rail, tiles, h('div', { class: 'en-build-act' }, reset, submit));
}

async function submitAnswer(answer, sourceEl) {
    const quiz = app.quiz;
    if (!quiz || quiz.answered || app.busy) return;
    quiz.answered = true;
    app.busy = true;
    sfx.click();
    const card = $('qcard');
    card.querySelectorAll('button.en-choice, .en-tile, .btn').forEach(button => { button.disabled = true; });
    if (sourceEl) sourceEl.classList.add('picked');
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    try {
        const data = await api('answer', { sessionId: quiz.session.id, index: quiz.idx, ...answer });
        const result = data.answer;
        applyStatus({ ...data, answer: undefined });
        showVerdict(result, data.summary, sourceEl);
    } catch (error) {
        quiz.answered = false;
        card.querySelectorAll('button.en-choice, .en-tile, .btn').forEach(button => { button.disabled = false; });
        if (sourceEl) sourceEl.classList.remove('picked');
        toast(error.message, 'error');
        if (error.status === 409) setTimeout(() => route(), 1200);
    } finally {
        app.busy = false;
    }
}

function showVerdict(result, summary, sourceEl) {
    const quiz = app.quiz;
    const q = quiz.session.questions[quiz.idx];
    const card = $('qcard');
    quiz.results[quiz.idx] = result.ok;
    quiz.combo = result.ok ? result.combo : 0;
    quiz.bestCombo = Math.max(quiz.bestCombo, quiz.combo);
    // 選択肢の色
    if (q.type !== 'build') {
        card.querySelectorAll('.en-choice').forEach((button, i) => {
            if (i === result.answerIndex) button.classList.add('right');
            else if (button.classList.contains('picked')) button.classList.add('miss');
            else button.classList.add('dim');
        });
        if (q.type === 'fill') {
            const blank = $('blank');
            if (blank) { blank.textContent = result.answer; blank.classList.add('filled'); }
        }
    } else {
        const rail = card.querySelector('.en-rail');
        rail.classList.add('done');
        rail.style.borderColor = result.ok ? 'var(--cyan)' : 'var(--red)';
    }
    // 演出
    if (result.ok) {
        flash('ok');
        sfx.correct(quiz.combo);
        burstAtElement(sourceEl || card, { colors: quiz.combo >= 5 ? [C.gold, C.white, C.orange] : [C.cyan, C.white], count: 50 + quiz.combo * 12, power: 8 + quiz.combo });
        pulseBackground();
        if (quiz.combo >= 2) {
            const combo = $('combo');
            combo.textContent = `${quiz.combo} COMBO${quiz.combo >= 5 ? ' · OVERDRIVE' : ''}`;
            combo.classList.remove('pop');
            void combo.offsetWidth;
            combo.classList.add('pop');
            sfx.combo(quiz.combo);
        }
        if (quiz.combo === 3) callout('COMBO ×3', 'gold');
        if (quiz.combo === 5) callout('OVERDRIVE', 'gold');
        const mode = quiz.session.mode;
        if (mode !== 'exam') {
            if (quiz.combo >= 5) { document.body.classList.add('overdrive'); setBackgroundMood({ speed: 2.8, tint: 1 }); }
            else if (quiz.combo >= 3) setBackgroundMood({ speed: 1.9, tint: 0.6 });
        } else setBackgroundMood({ speed: 1.4 + quiz.combo * 0.2, tint: -1 });
    } else {
        flash('ng');
        sfx.wrong();
        card.classList.add('wrong');
        $('combo').textContent = '';
        document.body.classList.remove('overdrive');
        setBackgroundMood({ speed: 0.7, tint: quiz.session.mode === 'exam' ? -1 : -0.3 });
        setTimeout(() => setBackgroundMood({ speed: 1.2, tint: quiz.session.mode === 'exam' ? -1 : 0 }), 1400);
    }
    // メーター
    const delta = result.levelAfter - result.levelBefore;
    quiz.level = result.levelAfter;
    countTo($('quiz-level'), result.levelAfter, { from: result.levelBefore, format: value => fmtLevel(value), duration: 700 });
    const deltaEl = $('quiz-level-delta');
    deltaEl.className = delta >= 0 ? 'up' : 'down';
    deltaEl.textContent = Math.abs(delta) < 0.05 ? (delta >= 0 ? '+0.0' : '−0.0') : fmtSigned(delta, 1);
    void deltaEl.offsetWidth;
    if (result.reward) {
        const before = quiz.rate;
        quiz.rate += result.reward;
        countTo($('quiz-rate'), quiz.rate, { from: before, format: value => `+${Math.round(value)}` });
        sfx.reward();
    }
    renderSegments();
    // 判定の欄
    const verdict = h('div', { class: `en-verdict${result.ok ? '' : ' ng'}` });
    verdict.append(h('div', { class: 'big' }, result.ok ? 'CORRECT' : 'MISS', result.reward ? h('em', {}, `+${result.reward} RATE`) : null));
    if (result.transcript && q.type !== 'build') {
        verdict.append(h('p', { class: 'en-transcript' }, h('small', {}, 'TRANSCRIPT'), result.transcript.replace(/\s+\/\s+/g, ' ／ ')));
    }
    if (!result.ok || q.type === 'say' || q.type === 'build') {
        verdict.append(h('p', { class: 'ans' },
            h('button', { type: 'button', class: 'en-say', 'aria-label': '正解を読み上げる', onclick: () => speak(result.answer, { voice: 'm', rate: englishSpeechRate(q.band) }) }),
            `正解: ${result.answer}`));
    }
    if (result.explain) verdict.append(h('p', { class: 'ex' }, result.explain));
    const last = Boolean(summary);
    const nextBtn = h('button', { type: 'button', class: 'btn btn-primary', id: 'next-btn' }, h('span', {}, last ? 'RESULT ▶' : 'NEXT ▶'));
    nextBtn.addEventListener('click', () => nextQuestion(summary));
    verdict.append(h('div', { class: 'next' }, nextBtn));
    card.append(verdict);
    if (q.type === 'say' || q.type === 'build') setTimeout(() => speak(result.answer, { voice: 'm', rate: englishSpeechRate(q.band) }), 500);
    setTimeout(() => nextBtn.focus({ preventScroll: true }), 50);
    verdict.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function nextQuestion(summary) {
    const quiz = app.quiz;
    if (!quiz) return;
    sfx.click();
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    if (summary) {
        quiz.finished = true;
        quiz.summary = summary;
        showResult(summary);
        return;
    }
    quiz.idx += 1;
    const card = $('qcard');
    card.classList.add('out');
    sfx.whoosh();
    setTimeout(() => {
        renderSegments();
        renderQuestion();
    }, 320);
}

function showResult(summary) {
    const quiz = app.quiz;
    const status = app.status;
    const box = $('result-card');
    box.innerHTML = '';
    const pct = summary.total ? summary.correct / summary.total : 0;
    let verdictText = '';
    let verdictClass = 'pass';
    if (summary.mode === 'exam') {
        verdictText = summary.exam.passed ? 'GATE CLEARED' : 'GATE LOCKED';
        verdictClass = summary.exam.passed ? 'pass' : 'fail';
    } else if (summary.mode === 'daily') {
        verdictText = summary.dailyCleared ? 'MISSION CLEAR' : 'MISSION FAILED';
        verdictClass = summary.dailyCleared ? 'gold' : 'fail';
    } else {
        verdictText = pct === 1 ? 'PERFECT' : pct >= 0.8 ? 'EXCELLENT' : pct >= 0.6 ? 'GOOD' : 'KEEP GOING';
        verdictClass = pct === 1 ? 'gold' : pct >= 0.6 ? 'pass' : 'fail';
    }
    const levelDelta = summary.levelTo - summary.levelFrom;
    box.append(
        h('div', { class: 'mode' }, summary.mode === 'exam' ? `GATE ${summary.exam.gate} EXAM` : MODE_LABEL[summary.mode]),
        h('div', { class: 'score' }, String(summary.correct), h('small', {}, ` / ${summary.total}`)),
        h('div', { class: `verdict ${verdictClass}` }, verdictText));
    if (summary.mode === 'exam' && summary.exam.passed) box.append(h('div', { class: 'en-limit-break' }, 'LIMIT BREAK'));
    const dots = h('div', { class: 'en-result-list en-dots' }, ...quiz.results.map(ok => h('i', { class: ok ? '' : 'ng' })));
    box.append(dots);
    const levelEl = h('b', { class: levelDelta >= 0 ? 'up' : 'down' }, fmtLevel(summary.levelFrom));
    const rateEl = h('b', { class: 'gold' }, '+0');
    const stats = h('div', { class: 'en-result-stats' },
        h('div', {}, h('small', {}, `英会話レベル (${fmtSigned(levelDelta, 1)})`), levelEl),
        summary.mode === 'exam'
            ? h('div', {}, h('small', {}, 'レベルの上限'), h('b', { class: summary.exam.passed ? 'gold' : '' }, summary.exam.passed ? `${summary.exam.gate} → ${summary.exam.nextCap}` : String(summary.exam.nextCap)))
            : h('div', {}, h('small', {}, '獲得レート'), rateEl),
        h('div', {}, h('small', {}, '正答率'), h('b', {}, `${Math.round(pct * 100)}%`)),
        h('div', {}, h('small', {}, '最大コンボ'), h('b', {}, String(quiz.bestCombo))));
    box.append(stats);
    if (summary.mode === 'exam') {
        box.append(h('p', { class: 'hint' }, summary.exam.passed
            ? `上限が ${summary.exam.nextCap} になりました。レベル ${summary.exam.gate} の先へ進めます。`
            : `合格には ${summary.exam.need}問の正解が必要です。何度でも挑戦できます。`));
    }
    if (summary.mode === 'daily' && !summary.dailyCleared) box.append(h('p', { class: 'hint' }, `${status.rules.dailyPass}問以上正解でクリアです。もう一度挑戦できます。`));
    const actions = h('div', { class: 'en-result-actions' });
    const again = mode => h('button', { type: 'button', class: 'btn btn-primary', onclick: () => startSession(mode, summary.total) }, h('span', {}, 'もう一度'));
    if (summary.mode === 'test') actions.append(again('test'));
    if (summary.mode === 'daily' && !summary.dailyCleared) actions.append(again('daily'));
    if (summary.mode === 'exam' && !summary.exam.passed && status.level.examReady) actions.append(h('button', { type: 'button', class: 'btn btn-danger', onclick: () => startSession('exam') }, h('span', {}, '再挑戦')));
    actions.append(h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => { sfx.click(); app.quiz = null; location.hash = 'home'; } }, h('span', {}, 'ホームへ')));
    box.append(actions);

    warp(() => {
        showView('result');
        document.body.classList.remove('overdrive');
        countTo(levelEl, summary.levelTo, { from: summary.levelFrom, format: value => fmtLevel(value), duration: 1600 });
        const totalRate = summary.reward + summary.dailyReward;
        countTo(rateEl, totalRate, { from: 0, format: value => `+${Math.round(value).toLocaleString('ja-JP')}`, duration: 1400 });
        const good = (summary.mode === 'exam' && summary.exam.passed) || summary.dailyCleared || (summary.mode === 'test' && pct >= 0.6);
        if (summary.mode === 'exam') {
            if (summary.exam.passed) {
                setBackgroundMood({ speed: 3, tint: 1 });
                sfx.gateOpen();
                setTimeout(() => { fireBurst(window.innerWidth / 2, window.innerHeight / 3, { colors: [C.cyan, C.white, C.gold], count: 200, power: 16, rings: 4 }); fireRain(); }, 500);
            } else {
                setBackgroundMood({ speed: 0.4, tint: -1 });
                sfx.gateLock();
            }
        } else if (good) {
            sfx.levelUp();
            setBackgroundMood({ speed: 1.6, tint: summary.dailyCleared || pct === 1 ? 1 : 0 });
            setTimeout(() => fireRain({ count: summary.dailyCleared ? 160 : 80 }), 300);
        } else {
            setBackgroundMood({ speed: 0.8, tint: 0 });
        }
    });
}

async function quitQuiz() {
    const quiz = app.quiz;
    if (!quiz) return;
    if (!quiz.finished && !confirm('テストをやめますか？ (途中までの結果とレートはそのまま残り、残りの問題は捨てます)')) return;
    if (!quiz.finished) {
        try {
            const data = await api('abandon', { sessionId: quiz.session.id });
            applyStatus(data);
        } catch { /* やめるだけなので気にしない */ }
    }
    app.quiz = null;
    location.hash = 'home';
}

// ------------------------------------------------------------------
// 起動
// ------------------------------------------------------------------
function wireControls() {
    $('sound-toggle').setAttribute('aria-pressed', String(sfx.enabled));
    $('sound-toggle').addEventListener('click', () => {
        sfx.setEnabled(!sfx.enabled);
        $('sound-toggle').setAttribute('aria-pressed', String(sfx.enabled));
        if (sfx.enabled) sfx.click();
    });
    $('mission-start').addEventListener('click', () => {
        const daily = app.status?.daily;
        if (!daily) return;
        sfx.click();
        primeSpeech();
        if (daily.kind === 'lesson' && daily.lessonId) location.hash = `lesson/${encodeURIComponent(daily.lessonId)}`;
        else startSession('daily');
    });
    $('test-start').addEventListener('click', () => {
        sfx.click();
        if (app.status?.session) startSession('resume');
        else startSession('test', app.testCount);
    });
    $('exam-start').addEventListener('click', () => {
        sfx.click();
        if (app.status?.session && app.status.session.mode === 'exam') startSession('resume');
        else startSession('exam');
    });
    $('player-close').addEventListener('click', () => { sfx.click(); location.hash = 'home'; });
    $('bigplay').addEventListener('click', () => { primeSpeech(); app.player?.play(); });
    $('ctl-play').addEventListener('click', () => { primeSpeech(); app.player?.toggle(); });
    $('ctl-replay').addEventListener('click', () => app.player?.replayLine());
    $('ctl-ja').addEventListener('click', event => {
        const on = event.currentTarget.getAttribute('aria-pressed') !== 'true';
        event.currentTarget.setAttribute('aria-pressed', String(on));
        app.player?.setJa(on);
    });
    $('ctl-speed').addEventListener('click', event => {
        const speed = app.player?.setSpeed();
        if (speed) event.currentTarget.textContent = `${speed.toFixed(speed === 1.25 ? 2 : 1)}x`;
    });
    $('quiz-quit').addEventListener('click', quitQuiz);
    window.addEventListener('hashchange', route);
    document.addEventListener('keydown', event => {
        const view = document.body.dataset.view;
        if (event.target.closest('input, textarea')) return;
        if (view === 'lesson' && event.code === 'Space') {
            event.preventDefault();
            app.player?.toggle();
        }
        if (view === 'quiz' && app.quiz) {
            if (!app.quiz.answered) {
                const index = '1234'.indexOf(event.key) >= 0 ? '1234'.indexOf(event.key) : 'abcd'.indexOf(event.key.toLowerCase());
                const button = document.querySelector(`.en-choice[data-i="${index}"]`);
                if (index >= 0 && button) button.click();
            } else if (event.key === 'Enter' && $('next-btn')) {
                event.preventDefault();
                $('next-btn').click();
            }
        }
    });
    setInterval(() => { if (document.body.dataset.view === 'home') $('mission-reset').textContent = nextResetText(); }, 30000);
}

async function boot() {
    initBackground($('en-bg'));
    initBurst($('en-burst'));
    wireControls();
    loadVoices();
    // 前回の記録を先に出す (読み込みのあいだも画面が空にならない)
    try {
        const cached = JSON.parse(localStorage.getItem(STATUS_CACHE) || 'null');
        if (cached && cached.me && cached.me === localStorage.getItem('authUsername')) {
            app.status = cached.data;
            app.guest = false;
        }
    } catch { /* 何もしない */ }
    const loggedIn = await ensureLogin();
    app.guest = !loggedIn;
    if (loggedIn) {
        try {
            applyStatus(await api('status'));
        } catch (error) {
            toast(error.message, 'error');
            if (error.status === 401) app.guest = true;
        }
    } else {
        app.status = null;
    }
    renderHud();
    const hash = location.hash.slice(1);
    if (hash === 'quiz' || hash === 'result') history.replaceState(null, '', '#home');
    route();
}

boot();
