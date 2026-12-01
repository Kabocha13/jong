// ビンゴ (62.0〜。#bingo。2026/12/25 まで)
//   10×10 のカード (1〜300 から 96個 + 真ん中の 2×2 のフリー)。抽選・カード・番付はすべて Cloud Function (casino の bgStatus) が決める。
//   画面は開いているあいだ 20秒ごとと、次の抽選の時刻に読み直す。前に見たときより球が増えていれば、増えたぶんを演出で見せる
//   (見た球の数はブラウザに覚える。たくさん増えていたら最後の数球だけを演出し、ほかはまとめて開く)。
//   演出: 夜空 (星と雪) の背景、球が降ってくるときのワープ・数字のスロット・衝撃波・火花、当たったマスの反転、
//   ビンゴのラインのレーザー、リーチのマスの脈動。効果音は Web Audio で作る (音のファイルは使わない)。

const BINGO_POLL_MS = 20000;
const BINGO_SEEN_KEY = 'bingoSeenDraws';
const BINGO_ANIMATE_MAX = 5;   // 1回に演出する球の数 (それより多い分はまとめて開く)

const bingo = {
    data: null,          // サーバーの公開の形 (publicBingo)
    card: null,          // 自分のカード (100マス。フリーは 0)
    shown: 0,            // カードに反映している球の数
    open: false,
    loading: false,
    pollTimer: null,
    drawTimer: null,
    clockTimer: null,
    queue: [],
    playing: false,
    skip: null,
    sky: null,
    fx: null,
    clockOffset: 0,
    created: false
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
const BINGO_HUES = [354, 140, 44, 196];
function bingoHue(n) {
    return BINGO_HUES[n % 4] + ((n * 7) % 17) - 8;
}

function bingoClosed() {
    return Boolean(bingo.data?.closed) || (bingo.data?.closeAt && bingoNow() >= Date.parse(bingo.data.closeAt));
}

function bingoSeen() {
    try {
        const value = Number(localStorage.getItem(BINGO_SEEN_KEY));
        return Number.isFinite(value) && value >= 0 ? value : null;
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
    const next = bingo.data.nextDrawAt ? ` · 次 ${formatBingoTime(bingo.data.nextDrawAt)}` : ' · 抽選終了';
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
    startBingoSky();
    renderBingo();
    loadBingo();
    clearInterval(bingo.pollTimer);
    bingo.pollTimer = setInterval(() => { if (!document.hidden) loadBingo(); }, BINGO_POLL_MS);
    clearInterval(bingo.clockTimer);
    bingo.clockTimer = setInterval(renderBingoClock, 250);
}

function closeBingo() {
    if (!bingo.open) return;
    bingo.open = false;
    document.body.classList.remove('is-bingo-open');
    clearInterval(bingo.pollTimer);
    clearInterval(bingo.clockTimer);
    clearTimeout(bingo.drawTimer);
    stopBingoSky();
    if (bingo.skip) bingo.skip();
    bingo.queue = [];
    el('bg-stage')?.classList.add('hidden');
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
    if (result.session) casino.session = result.session;
    if (bingoClosed() && !result.card) {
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
    el('bg-drawn').textContent = String(bingo.shown);
    const bar = el('bg-gauge-bar');
    const length = 2 * Math.PI * 52;
    bar.style.strokeDasharray = `${length}`;
    bar.style.strokeDashoffset = `${length * (1 - bingo.shown / data.target)}`;
    el('bg-sub').textContent = draws.length >= data.target
        ? `${data.target}球すべて引き終えました · 12/25 まで公開`
        : `12/23 23:59 までに ${data.target}球 · いまの間隔 ${formatBingoInterval(data.intervalMs)}`;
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
    node.style.setProperty('--h', String(bingoHue(draw.n)));
    node.classList.toggle('is-master', draw.by === 'master');
    node.innerHTML = `<span>${draw.n}</span>`;
}

function renderBingoClock() {
    const clock = el('bg-clock');
    if (!clock || !bingo.data) return;
    const next = bingo.data.nextDrawAt ? Date.parse(bingo.data.nextDrawAt) : null;
    if (!next) {
        clock.textContent = 'COMPLETE';
        el('bg-next-at').textContent = '全150球を引き終えました';
        clock.classList.remove('is-soon');
        return;
    }
    const left = Math.max(0, next - bingoNow());
    const s = Math.floor(left / 1000);
    const hh = Math.floor(s / 3600);
    const mm = Math.floor((s % 3600) / 60);
    const ss = s % 60;
    clock.textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
    clock.classList.toggle('is-soon', left < 60000);
    el('bg-next-at').textContent = left === 0 ? '抽選中…' : `${formatBingoTime(bingo.data.nextDrawAt)} ごろ`;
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
        const wasOpen = cell.classList.contains('is-open');
        cell.classList.toggle('is-open', stats.open[i]);
        cell.classList.toggle('is-line', lineCells.has(i));
        cell.classList.toggle('is-reach', stats.reachCells.has(i));
        if (fresh !== null && Number(cell.dataset.n) === fresh && !wasOpen) {
            cell.classList.remove('is-hit');
            void cell.offsetWidth;
            cell.classList.add('is-hit');
            setTimeout(() => cell.classList.remove('is-hit'), 1200);
        }
    });
    el('bg-opened').textContent = String(stats.opened);
    el('bg-reach').textContent = String(stats.reach);
    el('bg-lines').textContent = String(stats.lines.length);
    renderBingoLines(stats.lines);
    const note = el('bg-card-note');
    note.textContent = stats.lines.length
        ? `${stats.lines.length}本ビンゴ！ カードはこのまま、まだラインを重ねられます`
        : stats.reach ? `リーチ ${stats.reach}本 — 赤く脈打つマスが、あと1つのマス` : `96マスのうち ${stats.opened - 4}マスが開いています`;
}

function renderBingoLines(lines) {
    const svg = el('bg-laser');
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
    map.querySelectorAll('span').forEach(dot => {
        const n = Number(dot.dataset.n);
        dot.classList.toggle('is-drawn', drawn.has(n));
        dot.classList.toggle('is-mine', mine.has(n));
        dot.classList.toggle('is-last', n === last);
    });
}

function renderBingoBoard() {
    const board = el('bg-board');
    const rows = bingo.data.leaderboard || [];
    el('bg-players').textContent = bingo.data.players ? `${bingo.data.players}人` : '';
    board.innerHTML = rows.length ? '' : '<li class="bg-board-empty">まだ誰もいません</li>';
    let myRank = null;
    rows.forEach((row, index) => {
        const li = document.createElement('li');
        const me = row.name === casino.me;
        if (me) myRank = index + 1;
        li.className = `${me ? 'is-me' : ''}${row.lines ? ' has-bingo' : ''}`;
        const badge = row.lines ? `<b class="bg-board-bingo">BINGO ×${row.lines}</b>` : row.reach ? `<b class="bg-board-reach">REACH ${row.reach}</b>` : '';
        const first = row.firstBingo ? `<small>${row.firstBingo}球目で初ビンゴ</small>` : '';
        li.innerHTML = `<span class="bg-board-rank">${index + 1}</span><span class="bg-board-name"></span>${badge}<span class="bg-board-open">${row.opened}<small>/100</small></span>${first}`;
        li.querySelector('.bg-board-name').textContent = row.name;
        board.appendChild(li);
    });
    // 番付は抽選のたびにサーバーが作る。演出の途中 (まだ見せていない球がある) でも順位はそのまま出す
    el('bg-rank').textContent = myRank ? `#${myRank}` : '—';
}

// ------------------------------------------------------------------
// 抽選の演出
// ------------------------------------------------------------------
function enqueueBingoDraws(from, to, missed) {
    for (let k = from; k < to; k += 1) bingo.queue.push(k);
    if (missed > BINGO_ANIMATE_MAX) {
        flashBingoBanner(`+${missed}`, `前に見てから ${missed}球 引かれました`);
    }
    playBingoQueue();
}

async function playBingoQueue() {
    if (bingo.playing) return;
    bingo.playing = true;
    // 組み上がる演出が終わるまで少し待つ
    await bingoWait(bingo.shown === 0 && bingo.queue.length ? 600 : 300);
    while (bingo.open && bingo.queue.length) {
        const index = bingo.queue.shift();
        const draw = bingo.data.draws[index];
        if (!draw) break;
        const before = bingoStats(bingo.card, bingo.data.draws, index);
        const after = bingoStats(bingo.card, bingo.data.draws, index + 1);
        await playBingoDraw(draw, index, before, after, bingo.queue.length);
        bingo.shown = index + 1;
        setBingoSeen(bingo.shown);
        renderBingo();
        renderBingoCardState(draw.n);
        if (after.lines.length > before.lines.length) await celebrateBingo(after.lines.length - before.lines.length);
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

/** 1球ぶんの演出。数字のスロット → 衝撃波 → 当たり/外れ → マスの反転 */
async function playBingoDraw(draw, index, before, after, rest) {
    const reduced = prefersReducedMotion();
    const stage = el('bg-stage');
    const ball = el('bg-stage-ball');
    const num = el('bg-stage-num');
    const caption = el('bg-stage-caption');
    const big = el('bg-stage-big');
    const hit = bingo.card.includes(draw.n);
    const quick = rest > 0;
    stage.classList.remove('hidden', 'is-lock', 'is-hit', 'is-miss', 'is-out');
    stage.style.setProperty('--h', String(bingoHue(draw.n)));
    el('bg-stage-count').textContent = `${index + 1}球目${draw.by === 'master' ? ' · MASTER DRAW' : ''}${rest ? ` · あと${rest}球` : ''}`;
    caption.textContent = '';
    big.textContent = '';
    big.className = 'bg-stage-big';
    ball.classList.remove('is-spin');
    void ball.offsetWidth;
    ball.classList.add('is-spin');
    startBingoFx('warp', bingoHue(draw.n));
    playBingoTone('roll', quick ? 0.6 : 1.4);

    // 数字のスロット (だんだん遅く)
    const rollMs = reduced ? 200 : quick ? 700 : 1600;
    const started = performance.now();
    let skipped = false;
    const prevSkip = bingo.skip;
    bingo.skip = () => { skipped = true; if (prevSkip) prevSkip(); };
    await new Promise(resolve => {
        const step = () => {
            const t = (performance.now() - started) / rollMs;
            if (t >= 1 || skipped || !bingo.open) { resolve(); return; }
            num.textContent = String(1 + Math.floor(Math.random() * 300)).padStart(3, '0');
            setTimeout(step, 30 + t * t * 120);
        };
        step();
    });
    num.textContent = String(draw.n);
    stage.classList.add('is-lock', hit ? 'is-hit' : 'is-miss');
    document.body.classList.remove('bg-shake');
    void document.body.offsetWidth;
    if (!reduced) document.body.classList.add('bg-shake');
    startBingoFx(hit ? 'burst' : 'puff', bingoHue(draw.n));
    playBingoTone(hit ? 'hit' : 'lock');
    const newReach = after.reach > before.reach;
    if (hit) {
        caption.textContent = after.lines.length > before.lines.length ? 'LINE COMPLETE' : newReach ? 'お宝発見！ リーチ！' : 'お宝発見！ あなたのカードに！';
        if (newReach && after.lines.length === before.lines.length) {
            big.textContent = 'REACH';
            big.classList.add('is-reach');
        }
    } else {
        caption.textContent = 'あなたのカードには無い球… 海へ還る';
    }
    if (!skipped) await bingoWait(reduced ? 500 : quick ? 650 : hit ? 1500 : 1100);
    stage.classList.add('is-out');
    await bingoWait(skipped ? 0 : 260);
    stage.classList.add('hidden');
    document.body.classList.remove('bg-shake');
    stopBingoFx();
    bingo.skip = null;
    // カードの当たったマスへ
    if (hit) {
        const cell = el('bg-card').querySelector(`[data-n="${draw.n}"]`);
        if (cell && !quick) cell.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
    }
}

async function celebrateBingo(count) {
    const stage = el('bg-stage');
    const big = el('bg-stage-big');
    stage.classList.remove('hidden', 'is-lock', 'is-hit', 'is-miss', 'is-out');
    stage.classList.add('is-bingo');
    el('bg-stage-count').textContent = '';
    el('bg-stage-caption').textContent = count > 1 ? `YO HO HO！ ${count}本 同時にそろった！` : 'YO HO HO！ ラインがそろった！';
    big.className = 'bg-stage-big is-bingo';
    big.innerHTML = 'BINGO!'.split('').map((ch, i) => `<span style="--i:${i}">${ch}</span>`).join('');
    startBingoFx('confetti', 0);
    playBingoTone('bingo');
    document.body.classList.remove('bg-shake');
    void document.body.offsetWidth;
    if (!prefersReducedMotion()) document.body.classList.add('bg-shake');
    await bingoWait(3200);
    stage.classList.add('is-out');
    await bingoWait(300);
    stage.classList.add('hidden');
    stage.classList.remove('is-bingo');
    big.textContent = '';
    stopBingoFx();
    bingo.skip = null;
}

function flashBingoBanner(head, text) {
    const host = document.body;
    const banner = document.createElement('div');
    banner.className = 'bg-banner';
    banner.innerHTML = '<strong></strong><span></span>';
    banner.querySelector('strong').textContent = head;
    banner.querySelector('span').textContent = text;
    host.appendChild(banner);
    setTimeout(() => banner.remove(), 3200);
}

// ------------------------------------------------------------------
// 背景の夜空 (星と雪) と、演出の火花・紙吹雪 (canvas)
// ------------------------------------------------------------------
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
    const reduced = prefersReducedMotion();
    let last = performance.now();
    const frame = now => {
        if (!bingo.sky) return;
        const dt = Math.min(64, now - last) / 1000;
        last = now;
        const { w, h, ratio } = fitCanvas(canvas);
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
                f.y += f.s * dt * 0.35;
                f.x += Math.sin(now / 1400 + f.w) * dt * 0.012;
                if (f.y > 1.02) { f.y = -0.02; f.x = Math.random(); }
            }
            ctx.fillStyle = 'rgba(235,245,255,0.75)';
            ctx.beginPath();
            ctx.arc(f.x * w, f.y * h, f.r * ratio, 0, Math.PI * 2);
            ctx.fill();
        });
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
    if (!canvas || prefersReducedMotion()) return;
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
        add(320, () => ({ kind: 'confetti', x: Math.random() * w, y: -Math.random() * h * 0.6, vx: (Math.random() - 0.5) * 220, vy: 160 + Math.random() * 380, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 14, hue: BINGO_HUES[Math.floor(Math.random() * 4)], gold: Math.random() < 0.3, life: 1, size: 5 + Math.random() * 7 }));
        add(4, i => ({ kind: 'firework', x: w * (0.2 + 0.2 * i), y: h * (0.25 + Math.random() * 0.2), t: -i * 0.35, hue: BINGO_HUES[i % 4], done: false }));
    }
    let last = performance.now();
    const frame = now => {
        const dt = Math.min(48, now - last) / 1000;
        last = now;
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = fx.mode === 'confetti' ? 'rgba(0,0,0,0)' : 'rgba(4,2,20,0.28)';
        if (fx.mode === 'confetti') ctx.clearRect(0, 0, w, h); else ctx.fillRect(0, 0, w, h);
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
                ctx.fillStyle = p.gold ? `hsl(45,100%,${55 + Math.sin(p.rot * 3) * 20}%)` : `hsl(${p.hue},85%,55%)`;
                ctx.fillRect(-p.size * ratio / 2, -p.size * ratio / 4, p.size * ratio, p.size * ratio / 2 * Math.abs(Math.cos(p.rot * 2)) + 1);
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
    fx.mode = 'fade';
    fx.parts = fx.parts.filter(p => p.kind !== 'streak');
}

// ------------------------------------------------------------------
// 効果音 (Web Audio で作る。最初の操作のあとだけ鳴る)
// ------------------------------------------------------------------
function playBingoTone(kind, seconds = 1) {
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
    try {
        if (kind === 'roll') {
            const ticks = Math.round(seconds * 14);
            for (let i = 0; i < ticks; i += 1) tone(600 + Math.random() * 900, (i / ticks) ** 1.4 * seconds, 0.04, 'square', 0.25);
            tone(80, 0, seconds, 'sawtooth', 0.35, 420);
        } else if (kind === 'lock') {
            tone(180, 0, 0.35, 'triangle', 0.9, 60);
            tone(660, 0, 0.18, 'square', 0.25);
        } else if (kind === 'hit') {
            tone(160, 0, 0.4, 'triangle', 0.9, 50);
            [784, 988, 1319, 1568].forEach((f, i) => tone(f, 0.05 + i * 0.07, 0.45, 'sine', 0.6));
        } else if (kind === 'bingo') {
            [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(f, i * 0.11, 0.5, i % 2 ? 'square' : 'sawtooth', 0.35));
            tone(65, 0, 1.4, 'sawtooth', 0.5, 130);
        } else if (kind === 'pop') {
            tone(1200 + Math.random() * 600, 0, 0.3, 'sine', 0.4, 200);
        } else if (kind === 'build') {
            [392, 523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.09, 0.35, 'triangle', 0.4));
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
    // カードのマスを押すと、その数の抽選マップを光らせる
    el('bg-card').addEventListener('click', event => {
        const cell = event.target.closest('.bg-cell');
        if (!cell || cell.classList.contains('is-free')) return;
        cell.classList.remove('is-poke');
        void cell.offsetWidth;
        cell.classList.add('is-poke');
    });
    document.addEventListener('visibilitychange', () => {
        if (bingo.open && !document.hidden) loadBingo();
    });
    // 最初の操作で AudioContext を起こす (game-sound.js が同じことをするが、効果音のファイルを読まない場面でも鳴らせるように)
    const wake = () => { if (typeof gameSoundContext === 'function') { const ctx = gameSoundContext(); ctx?.resume?.().catch(() => {}); } };
    ['pointerdown', 'keydown'].forEach(type => document.addEventListener(type, wake, { passive: true }));
}
