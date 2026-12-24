// ビンゴ (62.0〜。#bingo。2026/12/25 まで)。見た目は海賊 × クリスマス
//   10×10 のカード (1〜300 から 96個 + 真ん中の 2×2 のフリー)。抽選・カード・番付・レート (1ライン +1,000。62.1〜) は
//   すべて Cloud Function (casino の bgStatus) が決める。
//   画面は開いているあいだ 20秒ごとと、次の抽選の時刻に読み直す。前に見たときより球が増えていれば、増えたぶんを演出で見せる
//   (見た球の数はブラウザに覚える。たくさん増えていたら最後の数球だけを演出し、ほかはまとめて開く)。
//
//   演出 (62.1〜。要素ごとに、予想しない動きを入れる):
//     画面を開く      … 望遠鏡のレンズが開くように夜の海が現れ、BINGO の文字が砲弾になって落ちてきて着弾で揺れる
//     見出しの文字    … 押すと大砲のように撃って反動で回る
//     夜空            … ときどき、トナカイに引かれた海賊船が空を横切る。フリーのドクロを素早く5回押すと雪が金貨になる
//     次の抽選の時計  … 残り10秒から画面いっぱいの秒読み。船が揺れ、電球が速く点滅する
//     抽選            … 球ごとに5つの登場の仕方 (大砲・クラーケン・宝箱・プレゼント・瓶の手紙)。数で決まるので全員同じ。
//                       たまに数字のスロットが一度止まってから「待った！」と別の数に化ける
//     当たったマス    … 球がマスまで飛んでいき、着弾で金貨が飛び散ってマスが裏返る
//     リーチ          … カードがそのマスへズームし、心臓の音。マスに照準と WANTED の札
//     ビンゴ          … ラインのマスがドミノ倒しで光り、カードが1回転。+1,000 が数え上がり、金貨の雨と花火
//     成績の数字      … 変わるとオドメーターのように回る
//     抽選マップ      … 新しい球の場所から波紋が広がる
//     番付            … 順位が入れ替わると行が滑って入れ替わる。ほかの人のビンゴは汽笛つきで知らせる。
//                       名前を押すとその人のカードを出す (63.4〜。casino の bgCard。カードは変わらないので1回だけ読む)
//     カード          … 指やマウスの向きで傾き、光の筋が動く
//     節目 (50・75・100・150球) … 旗の知らせ
//   効果音は Web Audio で作る (音のファイルは使わない)。

const BINGO_POLL_MS = 20000;
const BINGO_SEEN_KEY = 'bingoSeenDraws';
const BINGO_ANIMATE_MAX = 5;   // 1回に演出する球の数 (それより多い分はまとめて開く)
const BINGO_STYLES = ['cannon', 'kraken', 'chest', 'present', 'bottle'];
const BINGO_MILESTONES = { 50: ['50球突破', '宝の海の、まだ序の口'], 75: ['折り返し', '150球の半分を引き揚げた'], 100: ['残り50球', '帆を張れ、聖夜はすぐそこ'], 150: ['150球達成', 'ここからは船長が1球ずつ引き揚げる'] };

const bingo = {
    data: null,          // サーバーの公開の形 (publicBingo)
    card: null,          // 自分のカード (100マス。フリーは 0)
    reward: 1000,        // 1ラインのレート
    shown: 0,            // カードに反映している球の数
    open: false,
    loading: false,
    pollTimer: null,
    drawTimer: null,
    clockTimer: null,
    sleighTimer: null,
    queue: [],
    playing: false,
    skip: null,
    sky: null,
    fx: null,
    clockOffset: 0,
    lastBoard: null,     // 前に描いた番付 (名前 → ライン数と順位)
    countdown: null,     // 秒読みで出している数
    gold: 0,             // 雪が金貨になっている終わりの時刻
    skullTaps: [],
    stats: { opened: 4, reach: 0, lines: 0 },
    peek: { name: null, cells: null },   // 番付から開いた、ほかの人のカード
    peekCache: new Map(),                // 名前 → 100マス (カードは作り直さないので使い回す)
    peekToken: 0
};

const BINGO_LINES = (() => {
    const lines = [];
    for (let r = 0; r < 10; r += 1) lines.push({ id: `r${r}`, cells: Array.from({ length: 10 }, (_, c) => r * 10 + c) });
    for (let c = 0; c < 10; c += 1) lines.push({ id: `c${c}`, cells: Array.from({ length: 10 }, (_, r) => r * 10 + c) });
    lines.push({ id: 'd0', cells: Array.from({ length: 10 }, (_, i) => i * 11) });
    lines.push({ id: 'd1', cells: Array.from({ length: 10 }, (_, i) => i * 10 + 9 - i) });
    return lines;
})();
const BINGO_FREE_CELLS = [44, 45, 54, 55];

function isBingoRoute() {
    return location.hash.slice(1) === 'bingo';
}

function bingoNow() {
    return Date.now() + bingo.clockOffset;
}

// 球の色はクリスマスの4色 (赤・緑・金・氷の青) を数ごとに少しずらす
const BINGO_HUES = [4, 150, 40, 187];
function bingoHue(n) {
    return BINGO_HUES[n % 4] + ((n * 7) % 17) - 8;
}

function bingoClosed() {
    return Boolean(bingo.data?.closed) || (bingo.data?.closeAt && bingoNow() >= Date.parse(bingo.data.closeAt));
}

function bingoSeen() {
    try {
        const value = Number(localStorage.getItem(BINGO_SEEN_KEY));
        return localStorage.getItem(BINGO_SEEN_KEY) !== null && Number.isFinite(value) && value >= 0 ? value : null;
    } catch (error) {
        return null;
    }
}

function setBingoSeen(count) {
    try { localStorage.setItem(BINGO_SEEN_KEY, String(count)); } catch (error) { /* 覚えられなくても動く */ }
}

/** カードの成績 (drawCount 個目までの球で) */
function bingoStats(cells, draws, drawCount = draws.length) {
    const drawn = new Set(draws.slice(0, drawCount).map(draw => draw.n));
    const open = cells.map(n => n === 0 || drawn.has(n));
    const lines = [];
    const reachCells = new Set();
    let reach = 0;
    BINGO_LINES.forEach(line => {
        const closed = line.cells.filter(i => !open[i]);
        if (closed.length === 0) lines.push(line);
        else if (closed.length === 1) { reach += 1; reachCells.add(closed[0]); }
    });
    return { open, opened: open.filter(Boolean).length, lines, reach, reachCells };
}

function reducedBingo() {
    return typeof prefersReducedMotion === 'function' && prefersReducedMotion();
}

// ------------------------------------------------------------------
// ゲーム一覧のタイル
// ------------------------------------------------------------------
function bingoTileBadge() {
    if (!bingo.data || bingoClosed()) return '';
    if (bingo.card) {
        const stats = bingoStats(bingo.card, bingo.data.draws);
        if (stats.lines.length) return `BINGO ×${stats.lines.length}`;
        if (stats.reach) return `リーチ ${stats.reach}`;
    }
    const seen = bingoSeen();
    const fresh = seen === null ? 0 : bingo.data.draws.length - seen;
    return fresh > 0 ? `新しい球 ${fresh}` : '';
}

function renderBingoTile() {
    const tile = document.querySelector('.game-tile[data-game="bingo"]');
    if (!tile) return;
    tile.classList.toggle('hidden', bingoClosed());
    const live = el('bg-tile-live');
    if (!live || !bingo.data) return;
    const count = bingo.data.draws.length;
    const next = bingo.data.nextDrawAt ? ` · 次 ${formatBingoTime(bingo.data.nextDrawAt)}` : ' · 自動抽選は終了';
    live.textContent = `${count}/${bingo.data.target}球${next}`;
}

function formatBingoTime(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** カジノの status から (ゲーム一覧用。カードは含まない) */
function receiveBingo(data, now) {
    if (!data) return;
    if (now) bingo.clockOffset = Date.parse(now) - Date.now();
    // 開いているあいだは bgStatus の返事 (カードつき) で描くので、ゲーム一覧の分だけ受け取る
    if (!bingo.open) bingo.data = data;
    renderBingoTile();
}

// ------------------------------------------------------------------
// 開く・閉じる・読み込み
// ------------------------------------------------------------------
function openBingo() {
    if (bingo.data && bingoClosed()) {
        showMessage(el('casino-message'), 'ビンゴは 12/25 で終わりました。ご参加ありがとうございました！', 'info');
        location.hash = '';
        return;
    }
    if (bingo.open) return;
    bingo.open = true;
    document.body.classList.add('is-bingo-open');
    playBingoIntro();
    startBingoSky();
    scheduleBingoSleigh(6000 + Math.random() * 8000);
    renderBingo();
    loadBingo();
    clearInterval(bingo.pollTimer);
    bingo.pollTimer = setInterval(() => { if (!document.hidden) loadBingo(); }, BINGO_POLL_MS);
    clearInterval(bingo.clockTimer);
    bingo.clockTimer = setInterval(renderBingoClock, 200);
}

function closeBingo() {
    if (!bingo.open) return;
    bingo.open = false;
    document.body.classList.remove('is-bingo-open');
    clearInterval(bingo.pollTimer);
    clearInterval(bingo.clockTimer);
    clearTimeout(bingo.drawTimer);
    clearTimeout(bingo.sleighTimer);
    stopBingoSky();
    if (bingo.skip) bingo.skip();
    bingo.queue = [];
    el('bg-stage')?.classList.add('hidden');
    hideBingoCountdown();
    closeBingoPeek();
}

async function loadBingo() {
    if (bingo.loading) return;
    bingo.loading = true;
    try {
        const sentAt = Date.now();
        const result = await callCasino('bgStatus');
        if (result.now) bingo.clockOffset = Date.parse(result.now) - (sentAt + Date.now()) / 2;
        receiveBingoStatus(result);
    } catch (error) {
        showMessage(el('bg-message'), error.message, 'error');
    } finally {
        bingo.loading = false;
    }
}

function receiveBingoStatus(result) {
    if (!bingo.open) return;
    const first = !bingo.card;
    bingo.data = result.bingo;
    if (Number(result.reward) > 0) bingo.reward = Number(result.reward);
    if (bingoClosed() && !result.card) {
        bingo.open = false;
        openBingo();
        return;
    }
    if (result.card) bingo.card = result.card.cells;
    const total = bingo.data.draws.length;
    if (first) {
        // はじめて開いた (カードを作った) ときは、カードが組み上がる演出のあと、いまある球をそのまま開く
        let seen = bingoSeen();
        if (result.created || seen === null) seen = total;
        seen = Math.min(seen, total);
        bingo.shown = Math.max(seen, total - BINGO_ANIMATE_MAX);
        buildBingoCard(result.created);
        enqueueBingoDraws(bingo.shown, total, total - seen);
    } else if (total > bingo.shown + bingo.queue.length) {
        enqueueBingoDraws(bingo.shown + bingo.queue.length, total, 0);
    }
    renderBingo();
    scheduleBingoDraw();
}

/** 次の抽選の時刻の少しあとに読み直す (サーバーは読まれた時点で時刻の来た球を引く) */
function scheduleBingoDraw() {
    clearTimeout(bingo.drawTimer);
    const next = bingo.data?.nextDrawAt ? Date.parse(bingo.data.nextDrawAt) : null;
    if (!next) return;
    const wait = next - bingoNow() + 1200;
    if (wait > 0 && wait < BINGO_POLL_MS) bingo.drawTimer = setTimeout(loadBingo, wait);
}

// ------------------------------------------------------------------
// 描画
// ------------------------------------------------------------------
function buildBingoCard(created) {
    const card = el('bg-card');
    card.innerHTML = '';
    const frag = document.createDocumentFragment();
    bingo.card.forEach((n, i) => {
        if (BINGO_FREE_CELLS.includes(i) && i !== 44) return;
        const r = Math.floor(i / 10);
        const c = i % 10;
        const cell = document.createElement('div');
        cell.className = 'bg-cell';
        cell.setAttribute('role', 'gridcell');
        cell.dataset.index = String(i);
        // 真ん中からの距離で、組み上がる演出の順番を決める
        const dist = Math.hypot(r - 4.5, c - 4.5);
        cell.style.setProperty('--d', `${(dist * 70 + (created ? Math.random() * 120 : 0)).toFixed(0)}ms`);
        if (n === 0) {
            cell.className = 'bg-cell is-free is-open';
            cell.style.gridArea = '5 / 5 / span 2 / span 2';
            cell.innerHTML = '<span class="bg-free-hat" aria-hidden="true"></span><span class="bg-free-star" aria-hidden="true">☠</span><span class="bg-free-text">FREE</span>';
            cell.setAttribute('aria-label', 'フリー');
        } else {
            cell.style.gridArea = `${r + 1} / ${c + 1}`;
            cell.style.setProperty('--h', String(bingoHue(n)));
            cell.dataset.n = String(n);
            cell.innerHTML = `<span class="bg-cell-face"><span class="bg-num">${n}</span></span>`;
        }
        frag.appendChild(cell);
    });
    card.appendChild(frag);
    card.classList.remove('is-assembling');
    void card.offsetWidth;
    card.classList.add('is-assembling');
    setTimeout(() => card.classList.remove('is-assembling'), 1800);
    if (created) {
        playBingoTone('build');
        flashBingoBanner('AHOY!', 'あなただけの宝の地図 (カード) が届きました');
    }
}

function renderBingo() {
    const data = bingo.data;
    if (!data) return;
    const draws = data.draws || [];
    const shownDraws = draws.slice(0, bingo.shown);
    el('bg-target').textContent = String(data.target);
    rollBingoNumber(el('bg-drawn'), bingo.shown);
    const bar = el('bg-gauge-bar');
    const length = 2 * Math.PI * 52;
    bar.style.strokeDasharray = `${length}`;
    bar.style.strokeDashoffset = `${length * (1 - Math.min(1, bingo.shown / data.target))}`;
    el('bg-sub').textContent = draws.length >= data.target
        ? `${data.target}球の自動抽選は終了 · ここからは船長 (マスター) が1球ずつ引く · 12/25 まで公開 · 1ライン +${bingo.reward.toLocaleString('ja-JP')}`
        : `12/23 23:59 までに ${data.target}球 · 抽選は 9:00〜24:00 · いまの間隔 ${formatBingoInterval(data.intervalMs)} · 1ライン +${bingo.reward.toLocaleString('ja-JP')}`;
    const latest = shownDraws[shownDraws.length - 1];
    setBingoBall(el('bg-latest-ball'), latest);
    renderBingoClock();
    renderBingoCardState();
    renderBingoRail(shownDraws);
    renderBingoMap(shownDraws);
    renderBingoBoard();
    renderBingoTile();
}

function formatBingoInterval(ms) {
    if (!Number.isFinite(ms) || ms <= 0) return '—';
    const minutes = Math.round(ms / 60000);
    if (minutes < 60) return `約${minutes}分`;
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return rest ? `約${hours}時間${rest}分` : `約${hours}時間`;
}

function setBingoBall(node, draw) {
    if (!node) return;
    if (!draw) {
        node.innerHTML = '<span>—</span>';
        node.style.removeProperty('--h');
        node.classList.remove('is-master');
        return;
    }
    if (node.dataset.n === String(draw.n)) return;
    node.dataset.n = String(draw.n);
    node.style.setProperty('--h', String(bingoHue(draw.n)));
    node.classList.toggle('is-master', draw.by === 'master');
    node.innerHTML = `<span>${draw.n}</span>`;
    node.classList.remove('is-pop');
    void node.offsetWidth;
    node.classList.add('is-pop');
}

/** 数をオドメーターのように回して変える */
function rollBingoNumber(node, value, prefix = '') {
    if (!node) return;
    const from = Number(node.dataset.value ?? value);
    node.dataset.value = String(value);
    if (from === value || reducedBingo()) { node.textContent = `${prefix}${value}`; return; }
    const started = performance.now();
    const step = now => {
        const t = Math.min(1, (now - started) / 700);
        const eased = 1 - (1 - t) ** 3;
        node.textContent = `${prefix}${Math.round(from + (value - from) * eased)}`;
        if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    node.classList.remove('is-roll');
    void node.offsetWidth;
    node.classList.add('is-roll');
}

function renderBingoClock() {
    const clock = el('bg-clock');
    if (!clock || !bingo.data) return;
    const next = bingo.data.nextDrawAt ? Date.parse(bingo.data.nextDrawAt) : null;
    const room = el('bingo-view');
    if (!next) {
        clock.textContent = 'COMPLETE';
        el('bg-next-at').textContent = '自動の抽選は終了 · 次は船長が引く';
        clock.classList.remove('is-soon');
        room.classList.remove('is-tense');
        hideBingoCountdown();
        return;
    }
    const left = Math.max(0, next - bingoNow());
    const s = Math.floor(left / 1000);
    const hh = Math.floor(s / 3600);
    const mm = Math.floor((s % 3600) / 60);
    const ss = s % 60;
    clock.textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
    clock.classList.toggle('is-soon', left < 60000);
    // 自動の抽選は 9:00〜24:00 (日本時間)。夜中は朝の最初の抽選まで待つ
    const jstHour = new Date(bingoNow() + 9 * 3600000).getUTCHours();
    const asleep = left > 0 && jstHour < (bingo.data.activeHours?.[0] ?? 9);
    el('bg-next-at').textContent = left === 0 ? '抽選中…' : `${asleep ? '夜のあいだはお休み · ' : ''}${formatBingoTime(bingo.data.nextDrawAt)} ごろ`;
    // 残り10秒から、画面いっぱいの秒読みと揺れる船
    const tense = left > 0 && left <= 10500 && !bingo.playing;
    room.classList.toggle('is-tense', tense);
    if (tense) showBingoCountdown(Math.ceil(left / 1000));
    else if (left === 0 && bingo.countdown !== null && !bingo.playing) showBingoCountdown(0);
    else if (!tense) hideBingoCountdown();
}

function showBingoCountdown(sec) {
    if (bingo.countdown === sec) return;
    bingo.countdown = sec;
    let box = el('bg-countdown');
    if (!box) {
        box = document.createElement('div');
        box.id = 'bg-countdown';
        box.className = 'bg-countdown';
        box.setAttribute('aria-hidden', 'true');
        document.body.appendChild(box);
    }
    box.classList.remove('hidden');
    const span = document.createElement('span');
    span.textContent = sec === 0 ? '⚓' : String(sec);
    span.className = sec <= 3 ? 'is-hot' : '';
    box.replaceChildren(span);
    document.body.dataset.bgTense = String(Math.max(0, 11 - sec));
    playBingoTone(sec === 0 ? 'horn' : 'beat', sec);
}

function hideBingoCountdown() {
    if (bingo.countdown === null) return;
    bingo.countdown = null;
    el('bg-countdown')?.classList.add('hidden');
    delete document.body.dataset.bgTense;
}

function renderBingoCardState(fresh = null) {
    if (!bingo.card || !bingo.data) return;
    const stats = bingoStats(bingo.card, bingo.data.draws, bingo.shown);
    const lineCells = new Set(stats.lines.flatMap(line => line.cells));
    el('bg-card').querySelectorAll('.bg-cell').forEach(cell => {
        const i = Number(cell.dataset.index);
        if (cell.classList.contains('is-free')) {
            cell.classList.toggle('is-line', [44, 45, 54, 55].some(index => lineCells.has(index)));
            return;
        }
        // 飛んでいる球が着くまでは開かない
        if (fresh !== null && Number(cell.dataset.n) === fresh) return;
        cell.classList.toggle('is-open', stats.open[i]);
        cell.classList.toggle('is-line', lineCells.has(i));
        cell.classList.toggle('is-reach', stats.reachCells.has(i));
    });
    const prev = bingo.stats;
    bingo.stats = { opened: stats.opened, reach: stats.reach, lines: stats.lines.length };
    rollBingoNumber(el('bg-opened'), stats.opened);
    rollBingoNumber(el('bg-reach'), stats.reach);
    rollBingoNumber(el('bg-lines'), stats.lines.length);
    if (prev.lines !== stats.lines.length || prev.reach !== stats.reach) {
        el('bg-stats-earned').textContent = stats.lines.length ? `+${(stats.lines.length * bingo.reward).toLocaleString('ja-JP')}` : '';
    }
    renderBingoLines(stats.lines);
    renderBingoPeek();
    const note = el('bg-card-note');
    note.textContent = stats.lines.length
        ? `${stats.lines.length}本ビンゴ (レート +${(stats.lines.length * bingo.reward).toLocaleString('ja-JP')})！ カードはこのまま、まだラインを重ねられます`
        : stats.reach ? `リーチ ${stats.reach}本 — 照準のついたマスが、あと1つのマス` : `96マスのうち ${stats.opened - 4}マスが開いています · 1ライン +${bingo.reward.toLocaleString('ja-JP')}`;
}

function renderBingoLines(lines, svg = el('bg-laser')) {
    const existing = new Set([...svg.querySelectorAll('line')].map(line => line.dataset.id));
    lines.forEach(line => {
        if (existing.has(line.id)) return;
        const a = line.cells[0];
        const b = line.cells[9];
        // 太い光 (glow) と細い芯の2本で、レーザーに見せる
        ['is-glow', 'is-core'].forEach(kind => {
            const node = document.createElementNS('http://www.w3.org/2000/svg', 'line');
            node.dataset.id = line.id;
            node.setAttribute('class', kind);
            node.setAttribute('x1', String((a % 10) + 0.5));
            node.setAttribute('y1', String(Math.floor(a / 10) + 0.5));
            node.setAttribute('x2', String((b % 10) + 0.5));
            node.setAttribute('y2', String(Math.floor(b / 10) + 0.5));
            node.setAttribute('pathLength', '1');
            svg.appendChild(node);
        });
    });
}

function renderBingoRail(draws) {
    const rail = el('bg-rail');
    el('bg-rail-count').textContent = draws.length ? `${draws.length}球` : '';
    const recent = draws.slice(-40).reverse();
    const key = recent.map(draw => draw.n).join(',');
    if (rail.dataset.key === key) return;
    rail.dataset.key = key;
    rail.innerHTML = recent.length ? '' : '<li class="bg-rail-empty">まだ球は引かれていません</li>';
    recent.forEach((draw, index) => {
        const li = document.createElement('li');
        const mine = bingo.card?.includes(draw.n);
        li.className = `bg-ball${mine ? ' is-mine' : ''}${draw.by === 'master' ? ' is-master' : ''}${index === 0 ? ' is-new' : ''}`;
        li.style.setProperty('--h', String(bingoHue(draw.n)));
        li.style.setProperty('--k', String(index));
        li.title = `${draws.length - index}球目 · ${formatBingoTime(draw.at)}${draw.by === 'master' ? ' · マスター' : ''}`;
        li.innerHTML = `<span>${draw.n}</span>`;
        rail.appendChild(li);
    });
}

function renderBingoMap(draws) {
    const map = el('bg-map');
    if (!map.childElementCount) {
        const frag = document.createDocumentFragment();
        for (let n = 1; n <= 300; n += 1) {
            const dot = document.createElement('span');
            dot.dataset.n = String(n);
            dot.style.setProperty('--h', String(bingoHue(n)));
            dot.textContent = String(n);
            frag.appendChild(dot);
        }
        map.appendChild(frag);
    }
    const drawn = new Set(draws.map(draw => draw.n));
    const mine = new Set(bingo.card || []);
    const last = draws[draws.length - 1]?.n;
    const rippled = last && map.dataset.last && map.dataset.last !== String(last);
    map.dataset.last = last ? String(last) : '';
    const lr = last ? Math.floor((last - 1) / 20) : 0;
    const lc = last ? (last - 1) % 20 : 0;
    map.querySelectorAll('span').forEach(dot => {
        const n = Number(dot.dataset.n);
        dot.classList.toggle('is-drawn', drawn.has(n));
        dot.classList.toggle('is-mine', mine.has(n));
        dot.classList.toggle('is-last', n === last);
        if (rippled) dot.style.setProperty('--rd', String(Math.hypot(Math.floor((n - 1) / 20) - lr, (n - 1) % 20 - lc).toFixed(1)));
    });
    if (rippled && !reducedBingo()) {
        map.classList.remove('is-ripple');
        void map.offsetWidth;
        map.classList.add('is-ripple');
        setTimeout(() => map.classList.remove('is-ripple'), 2200);
    }
}

function renderBingoBoard() {
    const board = el('bg-board');
    const rows = bingo.data.leaderboard || [];
    el('bg-players').textContent = bingo.data.players ? `${bingo.data.players}人` : '';
    // 前の位置 (FLIP で滑らせる)
    const before = new Map([...board.querySelectorAll('li[data-name]')].map(li => [li.dataset.name, li.getBoundingClientRect().top]));
    const prevBoard = bingo.lastBoard;
    board.innerHTML = rows.length ? '' : '<li class="bg-board-empty">まだ誰もいません</li>';
    let myRank = null;
    rows.forEach((row, index) => {
        const li = document.createElement('li');
        const me = row.name === casino.me;
        if (me) myRank = index + 1;
        li.dataset.name = row.name;
        li.className = `${me ? 'is-me' : ''}${row.lines ? ' has-bingo' : ''}`;
        const badge = row.lines ? `<b class="bg-board-bingo">BINGO ×${row.lines}</b>` : row.reach ? `<b class="bg-board-reach">REACH ${row.reach}</b>` : '';
        const first = row.firstBingo ? `<small>${row.firstBingo}球目で初ビンゴ · +${(row.lines * bingo.reward).toLocaleString('ja-JP')}</small>` : '';
        li.innerHTML = `<span class="bg-board-rank">${index + 1}</span><button type="button" class="bg-board-name"></button>${badge}<span class="bg-board-open">${row.opened}<small>/100</small></span>${first}`;
        const nameButton = li.querySelector('.bg-board-name');
        nameButton.textContent = row.name;
        nameButton.setAttribute('aria-label', me ? `${row.name} (あなた) のカードへ移動` : `${row.name} さんのカードを見る`);
        board.appendChild(li);
        const top = before.get(row.name);
        if (top !== undefined && !reducedBingo()) {
            const delta = top - li.getBoundingClientRect().top;
            if (Math.abs(delta) > 2) {
                li.animate([{ transform: `translateY(${delta}px)`, background: 'rgba(255,215,106,0.35)' }, { transform: 'none' }], { duration: 900, easing: 'cubic-bezier(.2,1.3,.3,1)' });
            }
        }
    });
    // ほかの人がビンゴしたら汽笛つきで知らせる (はじめて描くときは知らせない)
    if (prevBoard) {
        rows.forEach(row => {
            const prev = prevBoard.get(row.name);
            if (row.name !== casino.me && prev !== undefined && row.lines > prev) {
                bingoToast(`⚓ ${row.name} さんがビンゴ！`, `+${((row.lines - prev) * bingo.reward).toLocaleString('ja-JP')}`);
                playBingoTone('horn');
            }
        });
    }
    bingo.lastBoard = new Map(rows.map(row => [row.name, row.lines]));
    el('bg-rank').textContent = myRank ? `#${myRank}` : '—';
}

// ------------------------------------------------------------------
// ほかの人のカード (番付の名前を押す。63.4〜)
//   カードはサーバー (casino の bgCard) から名前と 100マスだけ読み、開いたマス・ライン・リーチは
//   自分のカードと同じく、いま見えている球 (bingo.shown 個目まで) で数える。抽選の演出が進むとこちらも開く
// ------------------------------------------------------------------
async function openBingoPeek(name) {
    if (!name) return;
    if (name === casino.me) {
        // 自分の行は、上の自分のカードへ移る
        el('bg-card').closest('.bg-card-frame')?.scrollIntoView({ behavior: reducedBingo() ? 'auto' : 'smooth', block: 'center' });
        return;
    }
    const dialog = el('bg-peek');
    const token = ++bingo.peekToken;
    bingo.peek = { name, cells: null };
    el('bg-peek-name').textContent = name;
    el('bg-peek-stats').textContent = '';
    el('bg-peek-card').innerHTML = '';
    el('bg-peek-laser').innerHTML = '';
    el('bg-peek-note').textContent = 'カードを読み込んでいます…';
    if (!dialog.open) dialog.showModal();
    try {
        let cells = bingo.peekCache.get(name);
        if (!cells) {
            const result = await callCasino('bgCard', { player: name });
            cells = result.card?.cells;
            if (!Array.isArray(cells) || cells.length !== 100) throw new Error('カードを読めませんでした。');
            bingo.peekCache.set(name, cells);
        }
        if (token !== bingo.peekToken) return;
        bingo.peek = { name, cells };
        buildBingoPeekCard(cells);
        el('bg-peek-note').textContent = '';
        renderBingoPeek();
    } catch (error) {
        if (token === bingo.peekToken) el('bg-peek-note').textContent = error.message;
    }
}

function closeBingoPeek() {
    const dialog = el('bg-peek');
    if (dialog?.open) dialog.close();
}

/** 自分のカード (buildBingoCard) と同じマスを、組み上がる演出なしで並べる */
function buildBingoPeekCard(cells) {
    const card = el('bg-peek-card');
    card.innerHTML = '';
    el('bg-peek-laser').innerHTML = '';
    const frag = document.createDocumentFragment();
    cells.forEach((n, i) => {
        if (BINGO_FREE_CELLS.includes(i) && i !== 44) return;
        const cell = document.createElement('div');
        cell.setAttribute('role', 'gridcell');
        cell.dataset.index = String(i);
        if (n === 0) {
            cell.className = 'bg-cell is-free is-open';
            cell.style.gridArea = '5 / 5 / span 2 / span 2';
            cell.innerHTML = '<span class="bg-free-hat" aria-hidden="true"></span><span class="bg-free-star" aria-hidden="true">☠</span><span class="bg-free-text">FREE</span>';
            cell.setAttribute('aria-label', 'フリー');
        } else {
            cell.className = 'bg-cell';
            cell.style.gridArea = `${Math.floor(i / 10) + 1} / ${(i % 10) + 1}`;
            cell.style.setProperty('--h', String(bingoHue(n)));
            cell.dataset.n = String(n);
            cell.innerHTML = `<span class="bg-cell-face"><span class="bg-num">${n}</span></span>`;
        }
        frag.appendChild(cell);
    });
    card.appendChild(frag);
}

function renderBingoPeek() {
    const dialog = el('bg-peek');
    const cells = bingo.peek.cells;
    if (!dialog?.open || !cells || !bingo.data) return;
    const stats = bingoStats(cells, bingo.data.draws, bingo.shown);
    const lineCells = new Set(stats.lines.flatMap(line => line.cells));
    el('bg-peek-card').querySelectorAll('.bg-cell').forEach(cell => {
        const i = Number(cell.dataset.index);
        if (cell.classList.contains('is-free')) {
            cell.classList.toggle('is-line', BINGO_FREE_CELLS.some(index => lineCells.has(index)));
            return;
        }
        cell.classList.toggle('is-open', stats.open[i]);
        cell.classList.toggle('is-line', lineCells.has(i));
        cell.classList.toggle('is-reach', stats.reachCells.has(i));
    });
    renderBingoLines(stats.lines, el('bg-peek-laser'));
    const rank = (bingo.data.leaderboard || []).findIndex(row => row.name === bingo.peek.name);
    const parts = [
        rank >= 0 ? `${rank + 1}位` : '',
        `開いたマス ${stats.opened}/100`,
        `リーチ ${stats.reach}本`,
        stats.lines.length ? `ビンゴ ${stats.lines.length}本 (+${(stats.lines.length * bingo.reward).toLocaleString('ja-JP')})` : 'ビンゴ 0本'
    ].filter(Boolean);
    el('bg-peek-stats').textContent = parts.join(' · ');
}

// ------------------------------------------------------------------
// 抽選の演出
// ------------------------------------------------------------------
function enqueueBingoDraws(from, to, missed) {
    for (let k = from; k < to; k += 1) bingo.queue.push(k);
    if (missed > BINGO_ANIMATE_MAX) {
        flashBingoBanner(`+${missed}`, `前に見てから ${missed}球 引き揚げられました`);
    }
    playBingoQueue();
}

async function playBingoQueue() {
    if (bingo.playing) return;
    bingo.playing = true;
    hideBingoCountdown();
    el('bingo-view').classList.remove('is-tense');
    await bingoWait(900);
    while (bingo.open && bingo.queue.length) {
        const index = bingo.queue.shift();
        const draw = bingo.data.draws[index];
        if (!draw) break;
        const before = bingoStats(bingo.card, bingo.data.draws, index);
        const after = bingoStats(bingo.card, bingo.data.draws, index + 1);
        const hit = bingo.card.includes(draw.n);
        const quick = bingo.queue.length > 0;
        await playBingoDraw(draw, index, before, after, bingo.queue.length);
        bingo.shown = index + 1;
        setBingoSeen(bingo.shown);
        renderBingo();
        renderBingoCardState(hit ? draw.n : null);
        if (hit) await flyBingoBall(draw, quick);
        renderBingoCardState();
        const newLines = after.lines.filter(line => !before.lines.some(old => old.id === line.id));
        if (newLines.length) await celebrateBingo(newLines);
        else if (hit && after.reach > before.reach && !quick) await zoomBingoReach([...after.reachCells].find(i => !before.reachCells.has(i)));
        const milestone = BINGO_MILESTONES[index + 1];
        if (milestone) flashBingoBanner(milestone[0], milestone[1]);
    }
    bingo.playing = false;
    renderBingoTile();
}

function bingoWait(ms) {
    return new Promise(resolve => {
        const timer = setTimeout(resolve, ms);
        const prev = bingo.skip;
        bingo.skip = () => { clearTimeout(timer); resolve(); if (prev) prev(); };
    });
}

/** 球の登場の仕方。数と何球目かで決まる (全員同じ) */
function bingoDrawStyle(draw, index) {
    return BINGO_STYLES[(draw.n * 7 + index * 3) % BINGO_STYLES.length];
}

const BINGO_SCENES = {
    cannon: { label: 'FIRE!', html: '<div class="bgs-cannon"><i class="bgs-barrel"></i><i class="bgs-wheel"></i><i class="bgs-flash"></i></div><div class="bgs-smoke"><i></i><i></i><i></i><i></i></div>' },
    kraken: { label: 'KRAKEN!', html: '<div class="bgs-kraken">' + '<i></i>'.repeat(7) + '</div><div class="bgs-splash"><i></i><i></i><i></i><i></i><i></i></div>' },
    chest: { label: 'TREASURE!', html: '<div class="bgs-rays"></div><div class="bgs-chest"><i class="bgs-lid"></i><i class="bgs-box"></i><i class="bgs-lock"></i></div>' },
    present: { label: 'GIFT!', html: '<div class="bgs-gift"><i class="bgs-side a"></i><i class="bgs-side b"></i><i class="bgs-side c"></i><i class="bgs-side d"></i><i class="bgs-ribbon"></i><i class="bgs-bow"></i></div>' },
    bottle: { label: 'MESSAGE!', html: '<div class="bgs-sea"></div><div class="bgs-bottle"><i class="bgs-glass"></i><i class="bgs-cork"></i><i class="bgs-scroll"></i></div>' }
};

/** 1球ぶんの演出。登場 (5種類) → 数字のスロット (たまにフェイント) → 衝撃波 → 当たり/外れ */
async function playBingoDraw(draw, index, before, after, rest) {
    const reduced = reducedBingo();
    const stage = el('bg-stage');
    const ball = el('bg-stage-ball');
    const num = el('bg-stage-num');
    const caption = el('bg-stage-caption');
    const big = el('bg-stage-big');
    const scene = el('bg-stage-scene');
    const hit = bingo.card.includes(draw.n);
    const quick = rest > 0;
    const style = quick || reduced ? 'drop' : bingoDrawStyle(draw, index);
    const feint = !quick && !reduced && (draw.n * 13 + index) % 6 === 0;
    stage.className = `bg-stage is-${style}`;
    stage.style.setProperty('--h', String(bingoHue(draw.n)));
    el('bg-stage-count').textContent = `${index + 1}球目${draw.by === 'master' ? ' · ☠ CAPTAIN\'S DRAW' : ''}${rest ? ` · あと${rest}球` : ''}`;
    caption.textContent = '';
    big.textContent = '';
    big.className = 'bg-stage-big';
    num.textContent = '?';
    scene.innerHTML = BINGO_SCENES[style]?.html || '';

    let skipped = false;
    const prevSkip = bingo.skip;
    bingo.skip = () => { skipped = true; if (prevSkip) prevSkip(); };

    // 登場
    if (style !== 'drop') {
        big.textContent = BINGO_SCENES[style].label;
        big.className = 'bg-stage-big is-scene';
        playBingoTone(style);
        await bingoSleep(1500, () => skipped);
        big.textContent = '';
        big.className = 'bg-stage-big';
    }
    stage.classList.add('is-ball');
    startBingoFx('warp', bingoHue(draw.n));
    playBingoTone('roll', quick ? 0.6 : 1.4);

    // 数字のスロット (だんだん遅く)
    const roll = async (ms, finalNumber) => {
        const started = performance.now();
        await new Promise(resolve => {
            const step = () => {
                const t = (performance.now() - started) / ms;
                if (t >= 1 || skipped || !bingo.open) { resolve(); return; }
                num.textContent = String(1 + Math.floor(Math.random() * 300));
                setTimeout(step, 30 + t * t * 140);
            };
            step();
        });
        num.textContent = String(finalNumber);
    };
    if (feint) {
        // フェイント: 別の数で止まり、「待った！」で化ける
        const fake = ((draw.n + 37 + index * 11) % 300) + 1;
        await roll(1300, fake);
        stage.classList.add('is-fake');
        playBingoTone('lock');
        await bingoSleep(900, () => skipped);
        caption.textContent = '…待った！';
        stage.classList.add('is-glitch');
        playBingoTone('glitch');
        await bingoSleep(600, () => skipped);
        stage.classList.remove('is-fake', 'is-glitch');
        caption.textContent = '';
        await roll(500, draw.n);
    } else {
        await roll(reduced ? 200 : quick ? 700 : 1500, draw.n);
    }
    stage.classList.add('is-lock', hit ? 'is-hit' : 'is-miss');
    shakeBingo(hit ? 2 : 1);
    startBingoFx(hit ? 'burst' : 'puff', bingoHue(draw.n));
    playBingoTone(hit ? 'hit' : 'lock');
    const newReach = after.reach > before.reach;
    const newLine = after.lines.length > before.lines.length;
    if (hit) {
        caption.textContent = newLine ? 'LINE COMPLETE!!' : newReach ? 'お宝発見！ そして… リーチ！' : 'お宝発見！ あなたのカードに！';
        if (newReach && !newLine) {
            big.textContent = 'REACH';
            big.className = 'bg-stage-big is-reach';
        }
    } else {
        caption.textContent = 'あなたのカードには無い球… 海へ還る';
    }
    if (!skipped) await bingoWait(reduced ? 500 : quick ? 650 : hit ? 1400 : 1100);
    stage.classList.add('is-out');
    await bingoWait(skipped ? 0 : 260);
    stage.classList.add('hidden');
    scene.innerHTML = '';
    stopBingoFx();
    bingo.skip = null;
}

/** skip されたら早く終わる待ち */
function bingoSleep(ms, skipped) {
    return new Promise(resolve => {
        const started = performance.now();
        const tick = () => {
            if (skipped() || performance.now() - started >= ms || !bingo.open) resolve();
            else setTimeout(tick, 40);
        };
        tick();
    });
}

function shakeBingo(power = 1) {
    if (reducedBingo()) return;
    document.body.classList.remove('bg-shake', 'bg-shake-2');
    void document.body.offsetWidth;
    document.body.classList.add(power > 1 ? 'bg-shake-2' : 'bg-shake');
    setTimeout(() => document.body.classList.remove('bg-shake', 'bg-shake-2'), 700);
}

/** 当たった球を、画面の真ん中からカードのマスへ飛ばす。着いたら金貨が飛び散ってマスが裏返る */
async function flyBingoBall(draw, quick) {
    const cell = el('bg-card').querySelector(`[data-n="${draw.n}"]`);
    if (!cell) return;
    const reduced = reducedBingo();
    if (!quick && !reduced) {
        cell.scrollIntoView({ behavior: 'smooth', block: 'center' });
        await bingoWait(450);
    }
    const rect = cell.getBoundingClientRect();
    if (!reduced) {
        const flyer = document.createElement('div');
        flyer.className = 'bg-ball bg-flyer';
        flyer.style.setProperty('--h', String(bingoHue(draw.n)));
        flyer.innerHTML = `<span>${draw.n}</span>`;
        document.body.appendChild(flyer);
        const sx = window.innerWidth / 2;
        const sy = window.innerHeight * 0.46;
        const ex = rect.left + rect.width / 2;
        const ey = rect.top + rect.height / 2;
        const mx = (sx + ex) / 2 + (ex < sx ? -80 : 80);
        const my = Math.min(sy, ey) - 160;
        const size = Math.max(rect.width, 24) / 90;
        const anim = flyer.animate([
            { transform: `translate(${sx}px, ${sy}px) translate(-50%, -50%) scale(2.2) rotate(0deg)` },
            { transform: `translate(${mx}px, ${my}px) translate(-50%, -50%) scale(1.4) rotate(360deg)`, offset: 0.5 },
            { transform: `translate(${ex}px, ${ey}px) translate(-50%, -50%) scale(${size}) rotate(720deg)` }
        ], { duration: quick ? 420 : 760, easing: 'cubic-bezier(.45,0,.55,1)' });
        playBingoTone('whoosh');
        await anim.finished.catch(() => {});
        flyer.remove();
        bingoCoins(ex, ey, quick ? 8 : 18);
    }
    cell.classList.add('is-open');
    cell.classList.remove('is-hit');
    void cell.offsetWidth;
    cell.classList.add('is-hit');
    setTimeout(() => cell.classList.remove('is-hit'), 1200);
    playBingoTone('coin');
    if (!quick) await bingoWait(500);
}

/** 金貨を (x, y) から飛び散らせる (DOM) */
function bingoCoins(x, y, count) {
    if (reducedBingo()) return;
    for (let i = 0; i < count; i += 1) {
        const coin = document.createElement('i');
        coin.className = 'bg-coin';
        document.body.appendChild(coin);
        const a = Math.random() * Math.PI * 2;
        const d = 40 + Math.random() * 90;
        coin.animate([
            { transform: `translate(${x}px, ${y}px) translate(-50%, -50%) scale(0.4) rotateY(0deg)`, opacity: 1 },
            { transform: `translate(${x + Math.cos(a) * d}px, ${y + Math.sin(a) * d - 60}px) translate(-50%, -50%) scale(1) rotateY(540deg)`, opacity: 1, offset: 0.5 },
            { transform: `translate(${x + Math.cos(a) * d * 1.3}px, ${y + Math.sin(a) * d + 120}px) translate(-50%, -50%) scale(0.6) rotateY(1080deg)`, opacity: 0 }
        ], { duration: 900 + Math.random() * 500, easing: 'cubic-bezier(.2,.7,.4,1)' }).finished.then(() => coin.remove(), () => coin.remove());
    }
}

/** リーチ: カードがそのマスへズームし、心臓の音を2回 */
async function zoomBingoReach(index) {
    const frame = document.querySelector('.bg-card-frame');
    const cell = el('bg-card').querySelector(`[data-index="${index}"]`);
    if (!frame || !cell || reducedBingo()) return;
    const fr = frame.getBoundingClientRect();
    const cr = cell.getBoundingClientRect();
    frame.style.transformOrigin = `${cr.left - fr.left + cr.width / 2}px ${cr.top - fr.top + cr.height / 2}px`;
    frame.classList.add('is-zoom');
    cell.classList.add('is-target');
    playBingoTone('beat', 1);
    await bingoWait(700);
    playBingoTone('beat', 1);
    await bingoWait(900);
    frame.classList.remove('is-zoom');
    await bingoWait(500);
    cell.classList.remove('is-target');
}

/** ビンゴ: ラインのマスがドミノ倒し → カードが1回転 → BINGO! と +1,000 が数え上がる → 金貨の雨と花火 */
async function celebrateBingo(lines) {
    const reduced = reducedBingo();
    const frame = document.querySelector('.bg-card-frame');
    if (!reduced) {
        frame.scrollIntoView({ behavior: 'smooth', block: 'center' });
        await bingoWait(400);
        const cells = lines.flatMap(line => line.cells);
        cells.forEach((i, k) => {
            const cell = el('bg-card').querySelector(`[data-index="${BINGO_FREE_CELLS.includes(i) ? 44 : i}"]`);
            if (!cell) return;
            setTimeout(() => {
                cell.classList.remove('is-domino');
                void cell.offsetWidth;
                cell.classList.add('is-domino');
                playBingoTone('tick', k);
                const r = cell.getBoundingClientRect();
                if (k % 3 === 0) bingoCoins(r.left + r.width / 2, r.top + r.height / 2, 3);
            }, (k % 10) * 90 + Math.floor(k / 10) * 300);
        });
        await bingoWait(900 + (lines.length - 1) * 300);
        frame.classList.add('is-spin');
        playBingoTone('whoosh');
        await bingoWait(1000);
        frame.classList.remove('is-spin');
    }
    const stage = el('bg-stage');
    const big = el('bg-stage-big');
    const count = lines.length;
    stage.className = 'bg-stage is-bingo';
    el('bg-stage-scene').innerHTML = '<div class="bgs-flag"><i></i></div>';
    el('bg-stage-count').textContent = '';
    el('bg-stage-caption').innerHTML = `${count > 1 ? `YO HO HO！ ${count}本 同時にそろった！` : 'YO HO HO！ ラインがそろった！'}<br><b class="bg-stage-reward">+<span id="bg-stage-reward">0</span></b>`;
    big.className = 'bg-stage-big is-bingo';
    big.innerHTML = 'BINGO!'.split('').map((ch, i) => `<span style="--i:${i}">${ch}</span>`).join('');
    startBingoFx('confetti', 0);
    playBingoTone('bingo');
    shakeBingo(2);
    // +1,000 を数え上げる
    const reward = el('bg-stage-reward');
    const total = count * bingo.reward;
    const started = performance.now();
    const step = now => {
        const t = Math.min(1, (now - started - 900) / 1300);
        if (t > 0) reward.textContent = Math.round(total * (1 - (1 - t) ** 3)).toLocaleString('ja-JP');
        if (t < 1 && !stage.classList.contains('hidden')) requestAnimationFrame(step);
        else reward.textContent = total.toLocaleString('ja-JP');
    };
    requestAnimationFrame(step);
    setTimeout(() => playBingoTone('coins'), 900);
    await bingoWait(4200);
    stage.classList.add('is-out');
    await bingoWait(300);
    stage.className = 'bg-stage hidden';
    el('bg-stage-scene').innerHTML = '';
    big.textContent = '';
    stopBingoFx();
    bingo.skip = null;
}

function flashBingoBanner(head, text) {
    const banner = document.createElement('div');
    banner.className = 'bg-banner';
    banner.innerHTML = '<strong></strong><span></span>';
    banner.querySelector('strong').textContent = head;
    banner.querySelector('span').textContent = text;
    document.body.appendChild(banner);
    setTimeout(() => banner.remove(), 3200);
}

function bingoToast(head, text) {
    const toast = document.createElement('div');
    toast.className = 'bg-toast';
    toast.innerHTML = '<strong></strong><b></b>';
    toast.querySelector('strong').textContent = head;
    toast.querySelector('b').textContent = text;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 4600);
}

// ------------------------------------------------------------------
// 画面を開いたとき・夜空・空飛ぶ海賊船・ドクロ・カードの傾き
// ------------------------------------------------------------------
function playBingoIntro() {
    const room = el('bingo-view');
    if (!room || reducedBingo()) return;
    room.classList.remove('is-intro');
    void room.offsetWidth;
    room.classList.add('is-intro');
    setTimeout(() => room.classList.remove('is-intro'), 2600);
    // 文字の砲弾が着くころに揺らす
    [700, 860, 1020, 1180, 1340].forEach((ms, i) => setTimeout(() => {
        if (!bingo.open) return;
        if (i === 4) shakeBingo(1);
        playBingoTone('thud', i);
    }, ms));
}

function scheduleBingoSleigh(wait) {
    clearTimeout(bingo.sleighTimer);
    bingo.sleighTimer = setTimeout(() => {
        if (!bingo.open) return;
        if (!document.hidden && !reducedBingo()) launchBingoSleigh();
        scheduleBingoSleigh(25000 + Math.random() * 35000);
    }, wait);
}

function launchBingoSleigh() {
    const room = document.querySelector('#bingo-view .bg-deck') || el('bingo-view');
    const sleigh = document.createElement('div');
    sleigh.className = 'bg-sleigh';
    sleigh.setAttribute('aria-hidden', 'true');
    const flip = Math.random() < 0.5;
    sleigh.innerHTML = '<span class="bg-sleigh-deer">🦌</span><span class="bg-sleigh-deer">🦌</span><span class="bg-sleigh-deer">🦌</span><svg class="bg-sleigh-ship" viewBox="0 0 60 40"><path d="M30 2 L30 26" stroke="#2a1a0e" stroke-width="2"/><path d="M30 4 L44 8 L30 12Z" fill="#111" stroke="#d4213d"/><path d="M30 8 Q18 18 16 26 L30 26Z" fill="rgba(255,255,255,.85)"/><path d="M4 26 L56 26 L50 36 Q30 40 10 36Z" fill="#7a3e0a" stroke="#ffd76a"/><circle cx="12" cy="30" r="1.6" fill="#ffd76a"/><circle cx="22" cy="31" r="1.6" fill="#ff4b5c"/><circle cx="32" cy="31" r="1.6" fill="#3dffa0"/><circle cx="42" cy="30" r="1.6" fill="#ffd76a"/></svg>';
    sleigh.style.top = `${4 + Math.random() * 16}%`;
    if (flip) sleigh.classList.add('is-flip');
    sleigh.addEventListener('click', () => {
        // 押すと、プレゼントを落とす
        const r = sleigh.getBoundingClientRect();
        bingoCoins(r.left + r.width * 0.7, r.top + r.height, 14);
        playBingoTone('coins');
        bingoToast('🎁 メリークリスマス！', 'YO HO HO!');
    }, { once: true });
    room.appendChild(sleigh);
    playBingoTone('bells');
    setTimeout(() => sleigh.remove(), 9000);
}

function pokeBingoSkull(cell) {
    cell.classList.remove('is-laugh');
    void cell.offsetWidth;
    cell.classList.add('is-laugh');
    playBingoTone('laugh');
    const now = Date.now();
    bingo.skullTaps = [...bingo.skullTaps.filter(t => now - t < 2500), now];
    const r = cell.getBoundingClientRect();
    const bubble = document.createElement('span');
    bubble.className = 'bg-laugh';
    bubble.textContent = ['HA!', 'HAHA!', 'YO HO!', 'ARRR!', '☠!'][bingo.skullTaps.length % 5];
    bubble.style.left = `${r.left + r.width / 2}px`;
    bubble.style.top = `${r.top}px`;
    document.body.appendChild(bubble);
    setTimeout(() => bubble.remove(), 1000);
    if (bingo.skullTaps.length >= 5) {
        bingo.skullTaps = [];
        bingo.gold = Date.now() + 15000;
        flashBingoBanner('GOLD RUSH', '雪が金貨に変わった！ (15秒)');
        playBingoTone('coins');
        el('bingo-view').classList.add('is-gold');
        setTimeout(() => el('bingo-view')?.classList.remove('is-gold'), 15000);
    }
}

function bindBingoTilt() {
    const frame = document.querySelector('.bg-card-frame');
    if (!frame) return;
    const reset = () => { frame.style.setProperty('--rx', '0deg'); frame.style.setProperty('--ry', '0deg'); };
    frame.addEventListener('pointermove', event => {
        if (reducedBingo() || event.pointerType === 'touch') return;
        const r = frame.getBoundingClientRect();
        const x = (event.clientX - r.left) / r.width - 0.5;
        const y = (event.clientY - r.top) / r.height - 0.5;
        frame.style.setProperty('--rx', `${(-y * 10).toFixed(2)}deg`);
        frame.style.setProperty('--ry', `${(x * 12).toFixed(2)}deg`);
        frame.style.setProperty('--mx', `${((x + 0.5) * 100).toFixed(1)}%`);
        frame.style.setProperty('--my', `${((y + 0.5) * 100).toFixed(1)}%`);
    });
    frame.addEventListener('pointerleave', reset);
}

function fitCanvas(canvas) {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width * ratio));
    const h = Math.max(1, Math.round(rect.height * ratio));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    return { w, h, ratio };
}

function startBingoSky() {
    const canvas = el('bg-sky');
    if (!canvas || bingo.sky) return;
    const ctx = canvas.getContext('2d');
    const flakes = Array.from({ length: 90 }, () => ({ x: Math.random(), y: Math.random(), r: Math.random() * 1.8 + 0.4, s: Math.random() * 0.25 + 0.08, w: Math.random() * Math.PI * 2, star: Math.random() < 0.45 }));
    const reduced = reducedBingo();
    let last = performance.now();
    let shooting = null;
    const frame = now => {
        if (!bingo.sky) return;
        const dt = Math.min(64, now - last) / 1000;
        last = now;
        const { w, h, ratio } = fitCanvas(canvas);
        const gold = Date.now() < bingo.gold;
        ctx.clearRect(0, 0, w, h);
        flakes.forEach(f => {
            if (f.star) {
                const tw = 0.4 + 0.6 * Math.abs(Math.sin(now / 900 + f.w * 3));
                ctx.fillStyle = `rgba(255,255,255,${tw * 0.8})`;
                ctx.beginPath();
                ctx.arc(f.x * w, f.y * h, f.r * ratio * 0.7, 0, Math.PI * 2);
                ctx.fill();
                return;
            }
            if (!reduced) {
                f.y += f.s * dt * (gold ? 0.6 : 0.35);
                f.x += Math.sin(now / 1400 + f.w) * dt * 0.012;
                if (f.y > 1.02) { f.y = -0.02; f.x = Math.random(); }
            }
            if (gold) {
                // 金貨: くるくる回る楕円
                const spin = Math.abs(Math.cos(now / 300 + f.w * 5));
                ctx.fillStyle = `hsl(45, 100%, ${50 + spin * 25}%)`;
                ctx.beginPath();
                ctx.ellipse(f.x * w, f.y * h, (f.r + 2.4) * ratio * spin + 0.5, (f.r + 2.4) * ratio, 0, 0, Math.PI * 2);
                ctx.fill();
            } else {
                ctx.fillStyle = 'rgba(235,245,255,0.75)';
                ctx.beginPath();
                ctx.arc(f.x * w, f.y * h, f.r * ratio, 0, Math.PI * 2);
                ctx.fill();
            }
        });
        // 流れ星 (ときどき)
        if (!reduced) {
            if (!shooting && Math.random() < dt * 0.12) shooting = { x: Math.random() * w * 0.6 + w * 0.3, y: Math.random() * h * 0.25, t: 0 };
            if (shooting) {
                shooting.t += dt;
                const len = 120 * ratio;
                const x = shooting.x - shooting.t * 700 * ratio;
                const y = shooting.y + shooting.t * 300 * ratio;
                const grad = ctx.createLinearGradient(x, y, x + len, y - len * 0.43);
                grad.addColorStop(0, 'rgba(255,255,255,0.95)');
                grad.addColorStop(1, 'rgba(255,255,255,0)');
                ctx.strokeStyle = grad;
                ctx.lineWidth = 2 * ratio;
                ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + len, y - len * 0.43); ctx.stroke();
                if (shooting.t > 1.2) shooting = null;
            }
        }
        bingo.sky = requestAnimationFrame(frame);
    };
    bingo.sky = requestAnimationFrame(frame);
}

function stopBingoSky() {
    if (bingo.sky) cancelAnimationFrame(bingo.sky);
    bingo.sky = null;
}

function startBingoFx(mode, hue) {
    const canvas = el('bg-fx');
    if (!canvas || reducedBingo()) return;
    const ctx = canvas.getContext('2d');
    const { w, h, ratio } = fitCanvas(canvas);
    const cx = w / 2;
    const cy = h * 0.46;
    const fx = bingo.fx || { parts: [], mode, raf: null };
    fx.mode = mode;
    const add = (count, make) => { for (let i = 0; i < count; i += 1) fx.parts.push(make(i)); };
    if (mode === 'warp') {
        fx.parts = [];
        add(160, () => ({ kind: 'streak', a: Math.random() * Math.PI * 2, d: Math.random() * 40, v: 200 + Math.random() * 900, hue: hue + (Math.random() * 60 - 30) }));
    } else if (mode === 'burst' || mode === 'puff') {
        fx.parts = fx.parts.filter(p => p.kind === 'streak').map(p => ({ ...p, v: p.v * 0.3 }));
        const n = mode === 'burst' ? 220 : 60;
        add(n, () => {
            const a = Math.random() * Math.PI * 2;
            const v = (mode === 'burst' ? 300 : 140) + Math.random() * (mode === 'burst' ? 900 : 300);
            return { kind: 'spark', x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, hue: hue + (Math.random() * 80 - 40), size: (Math.random() * 3 + 1.2) };
        });
    } else if (mode === 'confetti') {
        fx.parts = [];
        add(320, () => ({ kind: 'confetti', x: Math.random() * w, y: -Math.random() * h * 0.6, vx: (Math.random() - 0.5) * 220, vy: 160 + Math.random() * 380, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 14, hue: BINGO_HUES[Math.floor(Math.random() * 4)], gold: Math.random() < 0.35, life: 1, size: 5 + Math.random() * 7 }));
        add(5, i => ({ kind: 'firework', x: w * (0.15 + 0.17 * i), y: h * (0.18 + Math.random() * 0.22), t: -i * 0.4 - 0.3, hue: BINGO_HUES[i % 4], done: false }));
    }
    let last = performance.now();
    const frame = now => {
        const dt = Math.min(48, now - last) / 1000;
        last = now;
        ctx.globalCompositeOperation = 'source-over';
        if (fx.mode === 'confetti' || fx.mode === 'fade-c') ctx.clearRect(0, 0, w, h);
        else { ctx.fillStyle = 'rgba(6,13,17,0.28)'; ctx.fillRect(0, 0, w, h); }
        ctx.globalCompositeOperation = 'lighter';
        const born = [];
        fx.parts = fx.parts.filter(p => {
            if (p.kind === 'streak') {
                const d0 = p.d;
                p.d += p.v * dt * ratio;
                p.v *= 1.03;
                const x0 = cx + Math.cos(p.a) * d0;
                const y0 = cy + Math.sin(p.a) * d0;
                const x1 = cx + Math.cos(p.a) * p.d;
                const y1 = cy + Math.sin(p.a) * p.d;
                ctx.strokeStyle = `hsla(${p.hue},100%,70%,0.85)`;
                ctx.lineWidth = 1.6 * ratio;
                ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
                if (p.d > Math.hypot(w, h)) { if (fx.mode === 'warp') { p.d = Math.random() * 20; p.v = 200 + Math.random() * 900; } else return false; }
                return true;
            }
            if (p.kind === 'spark') {
                p.vx *= 0.94; p.vy = p.vy * 0.94 + 260 * dt;
                p.x += p.vx * dt * ratio; p.y += p.vy * dt * ratio;
                p.life -= dt * 0.7;
                ctx.fillStyle = `hsla(${p.hue},100%,65%,${Math.max(0, p.life)})`;
                ctx.beginPath(); ctx.arc(p.x, p.y, p.size * ratio * p.life + 0.3, 0, Math.PI * 2); ctx.fill();
                return p.life > 0;
            }
            if (p.kind === 'confetti') {
                p.x += p.vx * dt * ratio; p.y += p.vy * dt * ratio; p.rot += p.vr * dt;
                p.vx += Math.sin(now / 300 + p.hue) * 6 * dt;
                ctx.globalCompositeOperation = 'source-over';
                ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
                if (p.gold) {
                    // 金貨
                    const spin = Math.abs(Math.cos(p.rot * 2));
                    ctx.fillStyle = `hsl(45,100%,${48 + spin * 25}%)`;
                    ctx.beginPath(); ctx.ellipse(0, 0, p.size * ratio * 0.6 * spin + 0.5, p.size * ratio * 0.6, 0, 0, Math.PI * 2); ctx.fill();
                } else {
                    ctx.fillStyle = `hsl(${p.hue},85%,55%)`;
                    ctx.fillRect(-p.size * ratio / 2, -p.size * ratio / 4, p.size * ratio, p.size * ratio / 2 * Math.abs(Math.cos(p.rot * 2)) + 1);
                }
                ctx.restore();
                ctx.globalCompositeOperation = 'lighter';
                return p.y < h + 40;
            }
            if (p.kind === 'firework') {
                p.t += dt;
                if (p.t > 0 && !p.done) {
                    p.done = true;
                    for (let i = 0; i < 90; i += 1) {
                        const a = (i / 90) * Math.PI * 2;
                        const v = 260 + Math.random() * 140;
                        born.push({ kind: 'spark', x: p.x, y: p.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1.2, hue: p.hue + Math.random() * 30, size: 2.2 });
                    }
                    playBingoTone('pop');
                }
                return !p.done;
            }
            return false;
        });
        fx.parts.push(...born);
        if (fx.parts.length && bingo.fx === fx) fx.raf = requestAnimationFrame(frame);
        else if (bingo.fx === fx) { ctx.clearRect(0, 0, w, h); bingo.fx = null; }
    };
    if (fx.raf) cancelAnimationFrame(fx.raf);
    bingo.fx = fx;
    fx.raf = requestAnimationFrame(frame);
}

function stopBingoFx() {
    const fx = bingo.fx;
    if (!fx) return;
    // 火花は自然に消えるまで残す (流れ星のワープだけ止める)
    fx.mode = fx.mode === 'confetti' ? 'fade-c' : 'fade';
    fx.parts = fx.parts.filter(p => p.kind !== 'streak');
}

// ------------------------------------------------------------------
// 効果音 (Web Audio で作る。最初の操作のあとだけ鳴る)
// ------------------------------------------------------------------
function playBingoTone(kind, arg = 1) {
    const ctx = typeof gameSound !== 'undefined' ? gameSound.context : null;
    if (!ctx || ctx.state !== 'running') return;
    const t0 = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.value = 0.22;
    out.connect(ctx.destination);
    const tone = (freq, start, dur, type = 'sine', vol = 1, slide = null) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, t0 + start);
        if (slide) osc.frequency.exponentialRampToValueAtTime(slide, t0 + start + dur);
        gain.gain.setValueAtTime(0.0001, t0 + start);
        gain.gain.exponentialRampToValueAtTime(vol, t0 + start + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + start + dur);
        osc.connect(gain); gain.connect(out);
        osc.start(t0 + start); osc.stop(t0 + start + dur + 0.05);
    };
    const noise = (start, dur, vol = 1, freq = 800, q = 0.7) => {
        const length = Math.max(1, Math.floor(ctx.sampleRate * dur));
        const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < length; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 2;
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = freq;
        filter.Q.value = q;
        const gain = ctx.createGain();
        gain.gain.value = vol;
        src.connect(filter); filter.connect(gain); gain.connect(out);
        src.start(t0 + start);
    };
    try {
        if (kind === 'roll') {
            const ticks = Math.round(arg * 14);
            for (let i = 0; i < ticks; i += 1) tone(600 + Math.random() * 900, (i / ticks) ** 1.4 * arg, 0.04, 'square', 0.25);
            tone(80, 0, arg, 'sawtooth', 0.35, 420);
        } else if (kind === 'lock') {
            tone(180, 0, 0.35, 'triangle', 0.9, 60);
            tone(660, 0, 0.18, 'square', 0.25);
        } else if (kind === 'hit') {
            tone(160, 0, 0.4, 'triangle', 0.9, 50);
            [784, 988, 1319, 1568].forEach((f, i) => tone(f, 0.05 + i * 0.07, 0.45, 'sine', 0.6));
        } else if (kind === 'bingo') {
            [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(f, i * 0.11, 0.5, i % 2 ? 'square' : 'sawtooth', 0.35));
            tone(65, 0, 1.4, 'sawtooth', 0.5, 130);
            noise(0, 0.8, 1.4, 300);
        } else if (kind === 'pop') {
            tone(1200 + Math.random() * 600, 0, 0.3, 'sine', 0.4, 200);
            noise(0, 0.25, 0.6, 2000);
        } else if (kind === 'build') {
            [392, 523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.35, 'triangle', 0.4));
        } else if (kind === 'cannon' || kind === 'thud') {
            noise(0, kind === 'cannon' ? 0.9 : 0.35, kind === 'cannon' ? 2.2 : 1.2, kind === 'cannon' ? 260 : 180);
            tone(kind === 'cannon' ? 90 : 120 - arg * 8, 0, 0.5, 'sine', 1, 35);
        } else if (kind === 'kraken') {
            tone(55, 0, 1.4, 'sawtooth', 0.6, 38);
            noise(0.6, 0.9, 1.2, 900);
        } else if (kind === 'chest') {
            tone(200, 0, 0.3, 'square', 0.4, 140);
            [1047, 1319, 1568, 2093].forEach((f, i) => tone(f, 0.55 + i * 0.08, 0.6, 'sine', 0.4));
        } else if (kind === 'present') {
            [0, 0.3, 0.6].forEach(s => noise(s, 0.12, 0.8, 1500));
            noise(1.0, 0.4, 1.5, 1200);
            [784, 1047].forEach((f, i) => tone(f, 1.05 + i * 0.1, 0.4, 'triangle', 0.4));
        } else if (kind === 'bottle') {
            noise(0, 1, 0.6, 500);
            tone(900, 0.9, 0.12, 'sine', 0.9, 2400);
        } else if (kind === 'glitch') {
            for (let i = 0; i < 8; i += 1) tone(100 + Math.random() * 1600, i * 0.04, 0.05, 'square', 0.4);
        } else if (kind === 'whoosh') {
            noise(0, 0.5, 0.9, 2200, 3);
        } else if (kind === 'coin') {
            tone(1976, 0, 0.12, 'square', 0.25);
            tone(2637, 0.07, 0.3, 'square', 0.25);
        } else if (kind === 'coins') {
            for (let i = 0; i < 10; i += 1) tone(1800 + Math.random() * 1400, i * 0.06 + Math.random() * 0.03, 0.15, 'square', 0.15);
        } else if (kind === 'tick') {
            tone(523 * 2 ** ((arg % 10) / 12), 0, 0.12, 'triangle', 0.4);
        } else if (kind === 'beat') {
            tone(60, 0, 0.18, 'sine', 1, 40);
            tone(55, 0.2, 0.16, 'sine', 0.8, 38);
            if (arg <= 3) tone(880, 0, 0.08, 'square', 0.2);
        } else if (kind === 'horn') {
            tone(98, 0, 1.1, 'sawtooth', 0.45);
            tone(147, 0, 1.1, 'sawtooth', 0.3);
        } else if (kind === 'laugh') {
            [0, 0.12, 0.24].forEach((s, i) => tone(260 - i * 30, s, 0.1, 'sawtooth', 0.4, 200 - i * 30));
        } else if (kind === 'bells') {
            [1319, 1568, 1319, 1175, 1319].forEach((f, i) => tone(f, i * 0.18, 0.5, 'sine', 0.25));
        }
    } catch (error) {
        /* 鳴らせなくても進める */
    }
}

// ------------------------------------------------------------------
// 起動
// ------------------------------------------------------------------
function initBingo() {
    const stage = el('bg-stage');
    if (!stage) return;
    // 演出は画面いっぱいに出すので body の直下に置く (画面ゆれの transform の中だと位置がずれるため)
    document.body.appendChild(stage);
    stage.addEventListener('click', () => { if (bingo.skip) { const skip = bingo.skip; bingo.skip = null; skip(); } });
    el('bg-card').addEventListener('click', event => {
        const cell = event.target.closest('.bg-cell');
        if (!cell) return;
        if (cell.classList.contains('is-free')) { pokeBingoSkull(cell); return; }
        cell.classList.remove('is-poke');
        void cell.offsetWidth;
        cell.classList.add('is-poke');
        // 抽選マップのその数を光らせる
        const dot = el('bg-map').querySelector(`[data-n="${cell.dataset.n}"]`);
        if (dot) {
            dot.classList.remove('is-ping');
            void dot.offsetWidth;
            dot.classList.add('is-ping');
        }
    });
    // 見出しの文字は押すと大砲のように撃つ
    document.querySelectorAll('.bg-title span').forEach(letter => {
        letter.addEventListener('click', () => {
            letter.classList.remove('is-fire');
            void letter.offsetWidth;
            letter.classList.add('is-fire');
            playBingoTone('thud', 0);
            const r = letter.getBoundingClientRect();
            bingoCoins(r.left + r.width / 2, r.top + r.height / 2, 5);
        });
    });
    // 番付: 行を押すとその人のカード (自分の行なら自分のカードへ移る)
    el('bg-board').addEventListener('click', event => {
        const row = event.target.closest('li[data-name]');
        if (row) openBingoPeek(row.dataset.name);
    });
    const peek = el('bg-peek');
    el('bg-peek-close').addEventListener('click', closeBingoPeek);
    // 枠の外 (暗くしたところ) を押しても閉じる
    peek.addEventListener('click', event => { if (event.target === peek) closeBingoPeek(); });
    peek.addEventListener('close', () => { bingo.peekToken += 1; bingo.peek = { name: null, cells: null }; });
    el('bg-peek-card').addEventListener('click', event => {
        const cell = event.target.closest('.bg-cell');
        if (!cell || cell.classList.contains('is-free')) return;
        cell.classList.remove('is-poke');
        void cell.offsetWidth;
        cell.classList.add('is-poke');
    });
    bindBingoTilt();
    document.addEventListener('visibilitychange', () => {
        if (bingo.open && !document.hidden) loadBingo();
    });
    // 最初の操作で AudioContext を起こす (効果音のファイルを読まない場面でも鳴らせるように)
    const wake = () => { if (typeof gameSoundContext === 'function') { const ctx = gameSoundContext(); ctx?.resume?.().catch(() => {}); } };
    ['pointerdown', 'keydown'].forEach(type => document.addEventListener(type, wake, { passive: true }));
}
