// ビンゴ (62.0〜。#bingo。2026/12/25 まで)。Firestore や HTTP には触らず、数の計算だけをここに置く (index.js から呼ぶ)。
//
//   カードは 10×10。1〜300 からその人だけの 96個を被りなしで並べ、真ん中の 2×2 (4マス) はフリー (はじめから開いている)。
//   カードは最初に開いたときに1回だけ作り、そのあと作り直さない (ビンゴしても誰のカードもリセットしない)。
//   抽選は 1〜300 から被りなしで、12/23 23:59 (JST) までに合わせて 150個。
//   150個のあとは自動では引かず、マスターだけが公開の終わりまで1つずつ引ける (64.6〜。1〜300 を全部引くまで)。
//   自動抽選は 9:00〜24:00 (JST) だけ (62.2〜)。その時間だけを数えて、
//   次の抽選の時刻 = 最後の抽選 + (締め切り − 最後の抽選) ÷ 残りの個数。マスターが引いたときも最後の抽選になるので、
//   そのたびに残りの間隔が計算し直される (マスターが引いたぶん、自動の間隔が広がる)。
//   ラインは横10・縦10・斜め2 の 22本。1本そろうごとにレート +1,000 (62.1〜。払うのは index.js)。

export const BINGO_SIZE = 10;
export const BINGO_MAX = 300;
export const BINGO_NUMBERS = 96;
export const BINGO_TARGET = 150;
// 真ん中の 2×2 (行と列が 4・5。0 から数える) がフリー
export const BINGO_FREE = [44, 45, 54, 55];
export const BINGO_DEADLINE = Date.parse('2026-12-23T23:59:00+09:00');   // 150個を引き終える時刻
export const BINGO_CLOSE = Date.parse('2026-12-26T00:00:00+09:00');      // 12/25 いっぱいまで公開
const BINGO_LEADERBOARD_LIMIT = 50;
export const BINGO_LINE_REWARD = 1000;                                   // ライン1本ごとのレート (62.1〜)

export class BingoError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** 22本のライン (マスの番号 0〜99 の並び) */
export const BINGO_LINES = (() => {
  const lines = [];
  for (let r = 0; r < BINGO_SIZE; r += 1) lines.push({ id: `r${r}`, cells: Array.from({ length: BINGO_SIZE }, (_, c) => r * BINGO_SIZE + c) });
  for (let c = 0; c < BINGO_SIZE; c += 1) lines.push({ id: `c${c}`, cells: Array.from({ length: BINGO_SIZE }, (_, r) => r * BINGO_SIZE + c) });
  lines.push({ id: 'd0', cells: Array.from({ length: BINGO_SIZE }, (_, i) => i * BINGO_SIZE + i) });
  lines.push({ id: 'd1', cells: Array.from({ length: BINGO_SIZE }, (_, i) => i * BINGO_SIZE + (BINGO_SIZE - 1 - i)) });
  return lines;
})();

/** カードを作る。cells は 100マス (フリーは 0)。randomInt(n) は 0〜n-1 */
export function newBingoCard(randomInt) {
  const pool = Array.from({ length: BINGO_MAX }, (_, i) => i + 1);
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const picks = pool.slice(0, BINGO_NUMBERS);
  const cells = [];
  let k = 0;
  for (let i = 0; i < BINGO_SIZE * BINGO_SIZE; i += 1) cells.push(BINGO_FREE.includes(i) ? 0 : picks[k++]);
  return cells;
}

export function emptyBingoState(nowMs) {
  return { startAt: new Date(nowMs).toISOString(), draws: [], lastDrawAt: new Date(nowMs).toISOString(), leaderboard: [], players: 0, seq: 0 };
}

// 自動抽選をする時間帯 (JST)。9:00〜24:00 (62.2〜)。それ以外の時間は時計を止めて数える
export const BINGO_ACTIVE_START_HOUR = 9;
export const BINGO_ACTIVE_END_HOUR = 24;
const HOUR_MS = 3600000;
const DAY_MS = 24 * HOUR_MS;
const JST_OFFSET_MS = 9 * HOUR_MS;
const ACTIVE_DAY_MS = (BINGO_ACTIVE_END_HOUR - BINGO_ACTIVE_START_HOUR) * HOUR_MS;

/** ms までに過ぎた「抽選をする時間帯」の長さ (JST の日ごとに 9:00〜24:00 だけを足す) */
export function bingoActiveMs(ms) {
  const local = ms + JST_OFFSET_MS;
  const day = Math.floor(local / DAY_MS);
  const inDay = local - day * DAY_MS;
  return day * ACTIVE_DAY_MS + Math.min(ACTIVE_DAY_MS, Math.max(0, inDay - BINGO_ACTIVE_START_HOUR * HOUR_MS));
}

/** bingoActiveMs の逆。時間帯の中の時刻 (ms) を返す */
export function bingoFromActiveMs(active) {
  const day = Math.floor(active / ACTIVE_DAY_MS);
  const rest = active - day * ACTIVE_DAY_MS;
  return day * DAY_MS + BINGO_ACTIVE_START_HOUR * HOUR_MS + rest - JST_OFFSET_MS;
}

/**
 * 次の自動抽選の時刻 (ms)。もう引き終えていれば null。
 * 9:00〜24:00 (JST) の時間だけを数えて「締め切りまでの時間 ÷ 残りの球」を足すので、夜中〜朝 9:00 には引かない
 */
export function bingoNextDrawMs(state) {
  const remaining = BINGO_TARGET - (state.draws || []).length;
  if (remaining <= 0) return null;
  const base = Date.parse(state.lastDrawAt || state.startAt);
  if (!(base < BINGO_DEADLINE)) return base;
  const from = bingoActiveMs(base);
  const step = (bingoActiveMs(BINGO_DEADLINE) - from) / remaining;
  return Math.min(BINGO_DEADLINE, Math.round(bingoFromActiveMs(from + step)));
}

/** いまの自動抽選の間隔 (ms。9:00〜24:00 の時間だけを数えた長さ) */
export function bingoIntervalMs(state) {
  const next = bingoNextDrawMs(state);
  if (next === null) return null;
  return Math.max(0, bingoActiveMs(next) - bingoActiveMs(Date.parse(state.lastDrawAt || state.startAt)));
}

function drawOne(state, atMs, by, randomInt) {
  const used = new Set((state.draws || []).map(draw => draw.n));
  const left = [];
  for (let n = 1; n <= BINGO_MAX; n += 1) if (!used.has(n)) left.push(n);
  const n = left[randomInt(left.length)];
  const at = new Date(atMs).toISOString();
  state.draws = [...(state.draws || []), { n, at, by }];
  state.lastDrawAt = at;
  return n;
}

/** 時刻が来た自動抽選を引く (締め切りを過ぎていれば残りを全部)。引いた数を返す */
export function advanceBingo(state, nowMs, randomInt) {
  let count = 0;
  for (let guard = 0; guard < BINGO_TARGET; guard += 1) {
    const next = bingoNextDrawMs(state);
    if (next === null || nowMs < next) break;
    drawOne(state, Math.min(next, nowMs), 'auto', randomInt);
    count += 1;
  }
  return count;
}

/** マスターが1つ引く (確認なし)。先に時刻の来た自動抽選を済ませる。自動の 150個が終わったあとも引ける */
export function masterDrawBingo(state, nowMs, randomInt) {
  advanceBingo(state, nowMs, randomInt);
  if ((state.draws || []).length >= BINGO_MAX) throw new BingoError(409, `もう ${BINGO_MAX}個を全部引き終えています。`);
  return drawOne(state, nowMs, 'master', randomInt);
}

/** カードの成績。drawn は引いた数の Set */
export function bingoCardStats(cells, drawn) {
  const open = cells.map(n => n === 0 || drawn.has(n));
  let lines = 0;
  let reach = 0;
  BINGO_LINES.forEach(line => {
    const count = line.cells.filter(i => open[i]).length;
    if (count === BINGO_SIZE) lines += 1;
    else if (count === BINGO_SIZE - 1) reach += 1;
  });
  return { opened: open.filter(Boolean).length, lines, reach };
}

/**
 * 番付を作り直す。cards は [{ name, cells }]。
 * 初めてビンゴした抽選の回 (何個目) も、引いた順に数え直して出す
 */
export function buildBingoLeaderboard(state, cards) {
  const draws = state.draws || [];
  const order = new Map(draws.map((draw, index) => [draw.n, index + 1]));
  const drawn = new Set(draws.map(draw => draw.n));
  const rows = cards.map(card => {
    const stats = bingoCardStats(card.cells, drawn);
    let firstBingo = null;
    if (stats.lines > 0) {
      // そのラインが開いた回 = ラインの中でいちばん遅く引かれた数の回。ラインのうちいちばん早いもの
      BINGO_LINES.forEach(line => {
        const nums = line.cells.map(i => card.cells[i]).filter(n => n !== 0);
        if (!nums.every(n => drawn.has(n))) return;
        const at = Math.max(0, ...nums.map(n => order.get(n)));
        if (firstBingo === null || at < firstBingo) firstBingo = at;
      });
    }
    return { name: card.name, ...stats, firstBingo };
  });
  rows.sort((a, b) => b.lines - a.lines
    || (a.firstBingo ?? Infinity) - (b.firstBingo ?? Infinity)
    || b.reach - a.reach
    || b.opened - a.opened
    || a.name.localeCompare(b.name, 'ja'));
  state.leaderboard = rows.slice(0, BINGO_LEADERBOARD_LIMIT);
  state.players = rows.length;
}

/** 誰でも読める形 */
export function publicBingo(state, nowMs = Date.now()) {
  const next = bingoNextDrawMs(state);
  return {
    startAt: state.startAt,
    deadline: new Date(BINGO_DEADLINE).toISOString(),
    closeAt: new Date(BINGO_CLOSE).toISOString(),
    target: BINGO_TARGET,
    reward: BINGO_LINE_REWARD,
    max: BINGO_MAX,
    size: BINGO_SIZE,
    free: BINGO_FREE,
    draws: state.draws || [],
    nextDrawAt: next === null ? null : new Date(next).toISOString(),
    intervalMs: bingoIntervalMs(state),
    activeHours: [BINGO_ACTIVE_START_HOUR, BINGO_ACTIVE_END_HOUR],
    leaderboard: state.leaderboard || [],
    players: state.players || 0,
    closed: nowMs >= BINGO_CLOSE,
    seq: state.seq || 0
  };
}
