// 英語タブ (64.0〜) のルールと計算。設計書は docs/english-design.md。
//   Firestore には触れない純粋な関数だけを置く (index.js の english がトランザクションの中で呼ぶ)。
//   状態は english_state/{uid} の1文書 (normalizeEnglishState の形)。
//   「英語力」(64.2 までは「英語レート」) は実力の指標で、アプリのレート (通貨) とは別物。通貨は練習の XP から englishRateGrant で払う。

import { BASELINE_TASKS, COMMON_PHRASES, SCENES, TASKS, TEST_PROMPTS, TIERS } from './english-tasks.js';

export class EnglishError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const DAY = 86400000;
const JST = 9 * 3600000;

// ---------------------------------------------------------------
// 1. 換算表と重み (設計書 3.1・3.2)。変えたら TABLE_VERSION を上げ、recalc で履歴を引き直す
// ---------------------------------------------------------------
export const TABLE_VERSION = 1;

export const SUBS = ['speed', 'pause', 'repair', 'accuracy', 'lexis', 'task'];
export const SUB_LABELS = { speed: '速度', pause: '途切れ', repair: '言い直し', accuracy: '正確さ', lexis: '表現', task: '達成' };
export const WEIGHTS = { speed: 0.20, pause: 0.25, repair: 0.10, accuracy: 0.20, lexis: 0.10, task: 0.15 };

// 値が 0 / 1000 / 2000 / 3000 になる指標の値 (区分線形・範囲外は端で打ち切り)
export const TABLE = {
  arate: [2.0, 3.0, 4.0, 5.0],       // 調音速度 (音節/秒)
  midPause: [12, 7, 3, 1],           // 節途中の休止 (回/100音節)
  pauseLen: [1.5, 1.0, 0.6, 0.4],    // 平均休止長 (秒)
  repair: [10, 6, 3, 1],             // 言い直し (回/100音節)
  errorFree: [20, 50, 80, 95],       // 誤りのない節 (%)
  mtld: [20, 40, 70, 100],           // 語彙の多様性 (MTLD)
  formulaic: [5, 15, 25, 35],        // 定型句の使用率 (%、音節比)
  achieve: [20, 50, 80, 100]         // 達成率 (%)
};

export function convert(value, knots) {
  if (value == null || !Number.isFinite(value)) return null;
  const up = knots[3] > knots[0];
  const v = up ? value : -value;
  const k = up ? knots : knots.map(x => -x);
  if (v <= k[0]) return 0;
  if (v >= k[3]) return 3000;
  for (let i = 0; i < 3; i += 1) {
    if (v <= k[i + 1]) return Math.round(1000 * i + 1000 * (v - k[i]) / (k[i + 1] - k[i]));
  }
  return 3000;
}

const mean = list => {
  const xs = list.filter(x => x != null && Number.isFinite(x));
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
};
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const round1 = x => (x == null ? null : Math.round(x * 10) / 10);

// ---------------------------------------------------------------
// 2. 文字起こしからの指標 (音節・MTLD・定型句・繰り返し)
// ---------------------------------------------------------------
const FILLERS = new Set(['uh', 'um', 'er', 'erm', 'ah', 'eh', 'hmm', 'mm', 'uhm']);

export function words(text) {
  return String(text || '').toLowerCase().replace(/[’']/g, "'").match(/[a-z]+(?:'[a-z]+)?/g) || [];
}

/** 英単語の音節数 (発音辞書の代わりの規則。誤差は ±10% 程度で、同じ人の推移を見るには十分) */
export function syllablesOf(word) {
  let w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  if (w.length <= 3) return 1;
  const special = { every: 2, people: 2, business: 2, different: 3, family: 3, interesting: 3, beautiful: 3, area: 3, idea: 3, really: 2, actually: 4, usually: 4, probably: 3, comfortable: 3, vegetable: 3, temperature: 4 };
  if (special[w]) return special[w];
  w = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const groups = w.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

/** 直後の同じ語・同じ2語の繰り返し (I I think / the the) を言い直しとして数え、除いた語列も返す */
export function splitRepeats(list) {
  const kept = [];
  let repeats = 0;
  for (let i = 0; i < list.length; i += 1) {
    const w = list[i];
    if (FILLERS.has(w)) continue;
    if (kept.length && kept[kept.length - 1] === w) { repeats += 1; continue; }
    if (kept.length >= 2 && i + 1 < list.length && kept[kept.length - 2] === w && kept[kept.length - 1] === list[i + 1]) {
      repeats += 1; i += 1; continue;
    }
    kept.push(w);
  }
  return { kept, repeats };
}

function mtldPass(list) {
  let factors = 0;
  let types = new Set();
  let tokens = 0;
  for (const w of list) {
    tokens += 1;
    types.add(w);
    if (types.size / tokens <= 0.72) {
      factors += 1;
      types = new Set();
      tokens = 0;
    }
  }
  if (tokens > 0) factors += (1 - types.size / tokens) / (1 - 0.72);
  return factors > 0 ? list.length / factors : list.length;
}

/** MTLD (McCarthy & Jarvis 2010)。50語未満は信頼できないので null */
export function mtld(list) {
  if (list.length < 50) return null;
  return (mtldPass(list) + mtldPass([...list].reverse())) / 2;
}

export function normalizePhrase(text) {
  return words(text).join(' ');
}

/** 定型句に一致した部分の音節 ÷ 全音節 (%)。重なりは1回だけ数える */
export function formulaicPct(list, phrases) {
  if (!list.length) return null;
  const covered = new Array(list.length).fill(false);
  const sorted = [...new Set(phrases.map(normalizePhrase).filter(Boolean))]
    .map(p => p.split(' ')).sort((a, b) => b.length - a.length);
  for (const p of sorted) {
    for (let i = 0; i + p.length <= list.length; i += 1) {
      let ok = true;
      for (let j = 0; j < p.length; j += 1) if (list[i + j] !== p[j]) { ok = false; break; }
      if (ok) for (let j = 0; j < p.length; j += 1) covered[i + j] = true;
    }
  }
  let hit = 0;
  let all = 0;
  list.forEach((w, i) => { const s = syllablesOf(w); all += s; if (covered[i]) hit += s; });
  return all ? (100 * hit) / all : null;
}

export function containsPhrase(text, phrase) {
  const hay = ` ${words(text).join(' ')} `;
  const needle = normalizePhrase(phrase);
  return Boolean(needle) && hay.includes(` ${needle} `);
}

// ---------------------------------------------------------------
// 3. 1回の発話の指標 (設計書 6.2)
//   raw はクライアントの計測: elapsedSec, targetSec, phonationSec, pauseCount (250ms 以上), pauseTotalSec,
//   nuclei (音節核の数), snrDb, asr (音声認識が動いたか), transcript
//   ai は LLM の注釈 (無ければ null): clauses, errorFreeClauses, repairs, wordsPerClause, achieved[]
//   selfAchieved は AI が無いときの本人のチェック (true/false の配列)
// ---------------------------------------------------------------
export const MIN_SNR_DB = 15;

export function measureUtterance(raw, { phrases = [], ai = null, selfAchieved = null } = {}) {
  const r = raw || {};
  const elapsedSec = Number(r.elapsedSec) || 0;
  const targetSec = Number(r.targetSec) || 0;
  const phonationSec = Number(r.phonationSec) || 0;
  const all = words(r.transcript);
  const { kept, repeats } = splitRepeats(all);
  const asrOk = Boolean(r.asr) && kept.length >= 10;
  const sylFromText = kept.reduce((a, w) => a + syllablesOf(w), 0);
  const syllables = asrOk ? sylFromText : Math.max(0, Number(r.nuclei) || 0);
  const per100 = n => (syllables > 0 ? (100 * n) / syllables : null);

  let invalid = null;
  if (targetSec > 0 && elapsedSec < targetSec * 0.8) invalid = 'short';
  else if (Number.isFinite(Number(r.snrDb)) && Number(r.snrDb) < MIN_SNR_DB) invalid = 'noise';
  else if (phonationSec < 5 || syllables < 15) invalid = 'silent';

  const pauseCount = Math.max(0, Number(r.pauseCount) || 0);
  // 節の数: AI の分割があればそれ、無ければ 7語で1節と見なす。節末の休止は節の境界の6割と仮定して除く (設計書 6.2 の近似)
  const clauses = ai && ai.clauses > 0 ? ai.clauses : Math.max(1, Math.round(kept.length / 7));
  const midPauses = Math.max(0, pauseCount - 0.6 * Math.max(0, clauses - 1));
  const ind = {
    arate: phonationSec > 0 && syllables > 0 ? syllables / phonationSec : null,
    midPause: per100(midPauses),
    pauseLen: pauseCount > 0 ? (Number(r.pauseTotalSec) || 0) / pauseCount : 0.3,
    repair: ai && Number.isFinite(ai.repairs) ? per100(ai.repairs) : (asrOk ? per100(repeats) : null),
    errorFree: ai && ai.clauses > 0 ? (100 * clamp(ai.errorFreeClauses, 0, ai.clauses)) / ai.clauses : null,
    mtld: asrOk ? mtld(kept) : null,
    formulaic: asrOk ? formulaicPct(kept, [...COMMON_PHRASES, ...phrases]) : null,
    achieve: null
  };
  const checks = ai && Array.isArray(ai.achieved) ? ai.achieved : (Array.isArray(selfAchieved) ? selfAchieved : null);
  if (checks && checks.length) ind.achieve = (100 * checks.filter(Boolean).length) / checks.length;
  const wpc = ai && ai.wordsPerClause > 0 ? ai.wordsPerClause : null;
  Object.keys(ind).forEach(k => { if (ind[k] != null) ind[k] = Math.round(ind[k] * 100) / 100; });
  return {
    ind,
    wpc,
    syllables,
    syllableSource: asrOk ? 'text' : 'nuclei',
    words: kept.length,
    elapsedSec: round1(elapsedSec),
    phonationSec: round1(phonationSec),
    invalid,
    aiJudged: Boolean(ai),
    selfJudged: !ai && Boolean(checks)
  };
}

/** 指標 → 下位レートごとの「今回の出来」P (測れない下位レートは null) */
export function performance(ind) {
  return {
    speed: convert(ind.arate, TABLE.arate),
    pause: mean([convert(ind.midPause, TABLE.midPause), convert(ind.pauseLen, TABLE.pauseLen)]),
    repair: convert(ind.repair, TABLE.repair),
    accuracy: convert(ind.errorFree, TABLE.errorFree),
    lexis: mean([convert(ind.mtld, TABLE.mtld), convert(ind.formulaic, TABLE.formulaic)]),
    task: convert(ind.achieve, TABLE.achieve)
  };
}

// ---------------------------------------------------------------
// 4. レートの更新 (設計書 3.3・3.4)
// ---------------------------------------------------------------
export const ALPHA = { transfer: 0.20, newTopic: 0.05, retention: 0.10, baseline: 0.20, baselineRepeat: 0.10 };
export const MEASURE_LABELS = { transfer: '転移テスト', newTopic: '新しい話題の1回目', retention: '保持テスト', baseline: '基準録音', baselineRepeat: '四半期の基準録音' };

export function totalRating(ratings) {
  let sum = 0;
  let w = 0;
  SUBS.forEach(s => { if (ratings[s] != null) { sum += WEIGHTS[s] * ratings[s]; w += WEIGHTS[s]; } });
  return w > 0 ? Math.round(sum / w) : null;
}

/** 歪みを防ぐ規則を当てた P */
export function guardedPerformance(P, { ind, wpc }, ratings, profile) {
  const out = { ...P };
  // 簡単な文だけで正確さを稼ぐ → 節あたりの語数が過去平均の70%未満なら、正確さを過去平均で頭打ち
  if (out.accuracy != null && wpc && profile.wpcAvg && wpc < profile.wpcAvg * 0.7 && profile.accAvg != null) {
    out.accuracy = Math.min(out.accuracy, profile.accAvg);
  }
  // 早口で誤りだらけ → 誤りのない節が30%未満なら、速度を今のレートで頭打ち
  if (out.speed != null && ind.errorFree != null && ind.errorFree < 30 && ratings.speed != null) {
    out.speed = Math.min(out.speed, ratings.speed);
  }
  return out;
}

/** measures (時刻順) から レート・測定回数・履歴・平均を作り直す。換算表を変えたときもこれで引き直す */
export function replayRatings(measures) {
  const ratings = Object.fromEntries(SUBS.map(s => [s, null]));
  const counts = Object.fromEntries(SUBS.map(s => [s, 0]));
  const history = [];
  const profile = { wpcAvg: null, wpcN: 0, accAvg: null, accN: 0 };
  for (const m of measures) {
    const P = guardedPerformance(performance(m.ind), m, ratings, profile);
    const alpha = ALPHA[m.kind] ?? 0;
    if (alpha > 0) {
      SUBS.forEach(s => {
        if (P[s] == null) return;
        if (counts[s] === 0) ratings[s] = P[s];
        else {
          const a = counts[s] < 5 ? Math.min(1, alpha * 2) : alpha;
          ratings[s] = ratings[s] + a * (P[s] - ratings[s]);
        }
        counts[s] += 1;
      });
      history.push({ at: m.at, kind: m.kind, total: totalRating(ratings), sub: Object.fromEntries(SUBS.map(s => [s, ratings[s] == null ? null : Math.round(ratings[s])])) });
    }
    if (m.wpc) { profile.wpcN += 1; profile.wpcAvg = (profile.wpcAvg ?? 0) + (m.wpc - (profile.wpcAvg ?? 0)) / profile.wpcN; }
    if (P.accuracy != null) { profile.accN += 1; profile.accAvg = (profile.accAvg ?? 0) + (P.accuracy - (profile.accAvg ?? 0)) / profile.accN; }
  }
  const rounded = Object.fromEntries(SUBS.map(s => [s, ratings[s] == null ? null : Math.round(ratings[s])]));
  return { ratings: rounded, counts, history, total: totalRating(rounded), profile };
}

// ---------------------------------------------------------------
// 5. レベル (設計書 4.1)
// ---------------------------------------------------------------
export const XP = {
  set: 40, warmup: 10, retry: 15, phraseSave: 5, phraseSaveMax: 3, phraseReuse: 10, phraseReuseMax: 30, roleplay: 20,
  transfer: 30, retention: 30, baseline: 30, weekBonus: 50,
  quiz: 2, quizPerDay: 3, // 定型句クイズ: 正解1問 2 XP、XP が付くのは1日3回まで (64.3〜)
  chat: 10, chatPerDay: 3 // 3分の会話: 発言3回以上で 10 XP、XP が付くのは1日3回まで (64.4〜)
};
export const XP_LABELS = {
  set: '反復セット', warmup: '短い復習', retry: '言い直し', phraseSave: '定型句の保存', phraseReuse: '定型句の再利用', roleplay: 'ロールプレイ達成',
  transfer: '転移テスト', retention: '保持テスト', baseline: '基準録音', pair: 'ペア回', pairCorrection: 'ペア回の訂正', weekBonus: '週の目標達成', quiz: '定型句クイズ', chat: '3分の会話'
};

// 練習で得た XP をアプリのレート (通貨) にして払う (64.2〜)。XP 1 につきレート RATE_PER_XP、1日 (JST) RATE_DAILY_CAP まで。
// 無音・小さすぎる発話のセットには XP が付かないので、レートも付かない。払うのはサーバー (Cloud Function english) だけ
export const RATE_PER_XP = 2;
export const RATE_DAILY_CAP = 800;

/** 今回の XP に対して払うレートを決め、state.rate (今日の支払済み・累計) を進める */
export function englishRateGrant(state, xp, nowMs, { perXp = RATE_PER_XP, cap = RATE_DAILY_CAP } = {}) {
  const day = jstDay(nowMs);
  const prev = state.rate && typeof state.rate === 'object' ? state.rate : {};
  state.rate = { day, paid: prev.day === day ? Number(prev.paid) || 0 : 0, total: Number(prev.total) || 0 };
  const want = Math.floor(Math.max(0, Number(xp) || 0) * perXp);
  const amount = Math.max(0, Math.min(want, cap - state.rate.paid));
  state.rate.paid += amount;
  state.rate.total += amount;
  return amount;
}

/** 画面用: 今日もらったレートと上限 */
export function rateToday(state, nowMs) {
  const r = state.rate && state.rate.day === jstDay(nowMs) ? state.rate : { paid: 0 };
  return { paid: Number(r.paid) || 0, cap: RATE_DAILY_CAP, perXp: RATE_PER_XP, total: Number((state.rate || {}).total) || 0 };
}

export function xpForLevel(n) {
  return 250 + 5 * n;
}

export function levelFromXp(xp) {
  let level = 1;
  let rest = Math.max(0, Math.floor(xp));
  while (rest >= xpForLevel(level)) { rest -= xpForLevel(level); level += 1; }
  return { level, into: rest, need: xpForLevel(level) };
}

// ---------------------------------------------------------------
// 6. 日付 (JST)
// ---------------------------------------------------------------
export function jstDay(ms) {
  return new Date(ms + JST).toISOString().slice(0, 10);
}

/** JST の月曜始まりの週のキー (その週の月曜の日付) */
export function weekKey(ms) {
  const d = new Date(ms + JST);
  const dow = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - dow)).toISOString().slice(0, 10);
}

function daysBetween(aMs, bMs) {
  return Math.floor((bMs - aMs) / DAY);
}

// ---------------------------------------------------------------
// 7. 状態
// ---------------------------------------------------------------
export const REVIEW_DAYS = [1, 4, 14];      // 1回目のセットのあと 1日後 → 4日後 → 2週間後
export const RETENTION_DAYS = 28;          // 2週間後の復習の4週間後に保持テスト (4週間後の復習の代わり)
export const MAINTAIN_DAYS = 56;           // 保持テストのあとは8週間ごとの維持の復習
export const RETENTION_GRACE_DAYS = 28;    // 保持テストの期日から4週間選ばれなかった話題は維持の復習に回す
export const WARMUP_SEC = 60;              // 冒頭の短い復習 (1日後・4日後) は準備なしで1分
export const TIER_UNLOCK = [0, 600, 1100, 1500, 1900]; // 総合レートで tier 1〜5 を開放
const MAX_MEASURES = 3000;
const MAX_PHRASES = 400;
const MAX_LOG = 60;

export function emptyState(username, nowMs) {
  return {
    v: 1,
    username,
    startedAt: new Date(nowMs).toISOString(),
    settings: { scenes: { daily: 50, work: 30, travel: 20 }, weeklyGoal: 4 },
    xp: 0,
    xpLog: [],
    measures: [],
    tableVersion: TABLE_VERSION,
    progress: {},          // taskId → { stage, nextDue, sets: [day], lastDoneAt, stars: {s1..s5}, speed3, seenByTest }
    phrases: [],           // { text, at, taskId, uses, lastUsedAt }
    focus: null,           // { type, label, left, since }
    errorStreak: {},       // type → 連続したセッション数
    asrSuspects: {},       // word → 回数
    drill: null,           // { words: [], reason }
    customTasks: [],
    week: { key: weekKey(nowMs), sessions: 0, transferDone: false, bonus: false },
    weeks: [],             // 過去の週 { key, sessions, goal }
    lastSessionAt: null,
    lastRetentionAt: null,
    baselineAt: [],        // 基準録音の日時 (初回と四半期ごと)
    recordings: [],        // { at, taskId, n, path, kind } 節目の聞き比べ用
    sessionsTotal: 0,
    current: null,
    adapt: { flags: [], since: null },
    log: []
  };
}

export function normalizeEnglishState(doc, username, nowMs) {
  const base = emptyState(username, nowMs);
  if (!doc || typeof doc !== 'object') return base;
  const state = { ...base, ...doc };
  state.settings = { ...base.settings, ...(doc.settings || {}), scenes: { ...base.settings.scenes, ...((doc.settings || {}).scenes || {}) } };
  ['measures', 'phrases', 'customTasks', 'weeks', 'baselineAt', 'recordings', 'log', 'xpLog'].forEach(k => { if (!Array.isArray(state[k])) state[k] = []; });
  ['progress', 'errorStreak', 'asrSuspects'].forEach(k => { if (!state[k] || typeof state[k] !== 'object') state[k] = {}; });
  rollWeek(state, nowMs);
  return state;
}

function rollWeek(state, nowMs) {
  const key = weekKey(nowMs);
  if (!state.week || state.week.key !== key) {
    if (state.week && state.week.key) {
      state.weeks.push({ key: state.week.key, sessions: state.week.sessions || 0, goal: effectiveGoal(state, nowMs) });
      state.weeks = state.weeks.slice(-104);
    }
    state.week = { key, sessions: 0, transferDone: false, bonus: false };
  }
}

export function allTasks(state) {
  return [...TASKS, ...(state.customTasks || [])];
}

export function findTask(state, id) {
  return allTasks(state).find(t => t.id === id) || BASELINE_TASKS.find(t => t.id === id) || TEST_PROMPTS.find(t => t.id === id) || null;
}

function ratingsOf(state) {
  return replayRatings(state.measures);
}

function weeksSinceStart(state, nowMs) {
  return Math.floor(daysBetween(Date.parse(state.startedAt), nowMs) / 7);
}

/** 週の目標。最初の4週は3回、練習が減ったら一時的に2回 (設計書 4.3・8.1・8.3) */
export function effectiveGoal(state, nowMs) {
  if ((state.adapt?.flags || []).includes('lowActivity')) return 2;
  if (weeksSinceStart(state, nowMs) < 4) return Math.min(3, state.settings.weeklyGoal);
  return clamp(Number(state.settings.weeklyGoal) || 4, 2, 7);
}

export function unlockedTier(state, total, nowMs) {
  if (weeksSinceStart(state, nowMs) < 4 || total == null) return 2;
  let tier = 1;
  TIER_UNLOCK.forEach((min, i) => { if (total >= min) tier = i + 1; });
  if ((state.adapt?.flags || []).includes('plateau')) tier = Math.min(5, tier + 1);
  return Math.max(2, tier);
}

/** 3回の発話の時間 (秒)。設計書 5.1 と 8.3 */
export function durations(state, total) {
  const flags = state.adapt?.flags || [];
  const base = total == null || total < 1000 ? [120, 90, 60] : total < 1500 ? [180, 120, 90] : [240, 180, 120];
  if (flags.includes('speedOverAcc')) return [base[0], base[0], base[0]];
  if (flags.includes('accOverSpeed')) return [base[0], Math.round(base[0] * 0.6), Math.round(base[0] * 0.4)];
  return base;
}

// ---------------------------------------------------------------
// 8. スケジューラ (設計書 5.3・7.3)
// ---------------------------------------------------------------
function practicedToday(state, taskId, nowMs) {
  const p = state.progress[taskId];
  return Boolean(p && (p.sets || []).includes(jstDay(nowMs)));
}

function pickScene(state) {
  const weights = state.settings.scenes;
  const counts = { daily: 0, work: 0, travel: 0 };
  Object.entries(state.progress).forEach(([id, p]) => {
    const task = findTask(state, id);
    if (task && counts[task.scene] != null) counts[task.scene] += (p.sets || []).length;
  });
  const totalW = Object.values(weights).reduce((a, b) => a + Math.max(0, b), 0) || 1;
  const totalC = Object.values(counts).reduce((a, b) => a + b, 0) + 1;
  let best = 'daily';
  let bestGap = -Infinity;
  Object.keys(SCENES).forEach(s => {
    const gap = Math.max(0, weights[s]) / totalW - counts[s] / totalC;
    if (gap > bestGap) { bestGap = gap; best = s; }
  });
  return best;
}

/** 転移テストの話題: 練習用とは別の話題集から、まだ出していないものを今の段の1つ下まで */
function testPrompt(state, total, nowMs, random) {
  const top = Math.max(1, unlockedTier(state, total, nowMs) - 1);
  const seen = new Set(state.testSeen || []);
  const fresh = TEST_PROMPTS.filter(t => !seen.has(t.id) && t.tier <= top);
  const near = fresh.filter(t => t.tier >= top - 1);
  const from = near.length ? near : fresh;
  return from.length ? from[Math.floor(random() * from.length)] : null;
}

function newTask(state, total, nowMs, { forTest = false, scene = null, random = Math.random } = {}) {
  const tier = unlockedTier(state, total, nowMs);
  const sceneWanted = scene || pickScene(state);
  const fresh = allTasks(state).filter(t => !state.progress[t.id] && t.tier <= tier);
  const pool = fresh.filter(t => t.scene === sceneWanted);
  const list = pool.length ? pool : fresh;
  if (!list.length) return null;
  // 開放された最上位の段と1つ下を中心に出す。テストは今の段の1つ下まで (練習していない話題で測るのが目的)
  const top = forTest ? Math.max(1, tier - 1) : tier;
  const near = list.filter(t => t.tier >= top - 1 && t.tier <= top);
  const from = near.length ? near : list;
  return from[Math.floor(random() * from.length)];
}

/** 期日の来た復習。short = 短い復習 (1日後・4日後)、full = 反復セットでやる復習 (2週間後・維持) */
function dueReviews(state, nowMs, kind) {
  return Object.entries(state.progress)
    .filter(([id, p]) => {
      if (!p.nextDue || Date.parse(p.nextDue) > nowMs || practicedToday(state, id, nowMs) || !findTask(state, id)) return false;
      if (kind === 'short') return p.stage === 1 || p.stage === 2;
      if (p.stage === 'retention') return Date.parse(p.nextDue) + RETENTION_GRACE_DAYS * DAY <= nowMs; // 保持テストに選ばれなかった話題は維持の復習へ
      return p.stage === 3 || p.stage === 'maintain';
    })
    .sort((a, b) => Date.parse(a[1].nextDue) - Date.parse(b[1].nextDue));
}

function retentionCandidate(state, nowMs) {
  return Object.entries(state.progress)
    .filter(([id, p]) => p.stage === 'retention' && p.nextDue && Date.parse(p.nextDue) <= nowMs && findTask(state, id))
    .sort((a, b) => Date.parse(a[1].nextDue) - Date.parse(b[1].nextDue))[0] || null;
}

/** 今日の練習の予定。measure は先にやる測定 (無ければ null)、session は通常セッション (warmup は冒頭の短い復習) */
export function plan(state, nowMs, random = Math.random) {
  rollWeek(state, nowMs);
  const { total } = ratingsOf(state);
  const notes = [];
  let measure = null;
  const gapDays = state.lastSessionAt ? daysBetween(Date.parse(state.lastSessionAt), nowMs) : 0;

  if (!state.baselineAt.length) {
    measure = { kind: 'baseline', tasks: BASELINE_TASKS.map(t => t.id) };
    notes.push('最初に基準録音 (3話題・各2分) で今の力を測ります。');
  } else if (daysBetween(Date.parse(state.baselineAt[state.baselineAt.length - 1]), nowMs) >= 91) {
    measure = { kind: 'baselineRepeat', tasks: BASELINE_TASKS.map(t => t.id) };
    notes.push('四半期の基準録音の時期です。初回と同じ3話題で録音し直します。');
  } else {
    const ret = retentionCandidate(state, nowMs);
    const monthOk = !state.lastRetentionAt || daysBetween(Date.parse(state.lastRetentionAt), nowMs) >= 28;
    if (ret && monthOk) {
      measure = { kind: 'retention', tasks: [ret[0]] };
      notes.push('月次の保持テスト: 4週間以上前に練習した話題を準備なしで2分。');
    } else if (!state.week.transferDone && (state.week.sessions >= 2 || gapDays >= 28)) {
      const task = testPrompt(state, total, nowMs, random);
      if (task) {
        measure = { kind: 'transfer', tasks: [task.id] };
        notes.push(gapDays >= 28 ? '久しぶりなので、まず転移テストで今の力を測り直します。' : '今週の転移テスト: 練習していない話題で2分。');
      }
    }
  }

  // 本番のセット: 新しい話題と復習を交互に (新1：復習1)。練習の中だけ伸びるときは新しい話題を2回に1回から3回に2回へ
  const fulls = dueReviews(state, nowMs, 'full');
  const shorts = dueReviews(state, nowMs, 'short');
  const flags = state.adapt?.flags || [];
  const lastMain = state.log.find(l => l.mode === 'normal');
  const newStreak = state.log.filter(l => l.mode === 'normal').slice(0, 2).filter(l => !l.review).length;
  const wantReview = fulls.length && lastMain && !lastMain.review && !(flags.includes('transferFlat') && newStreak < 2);
  let session = null;
  if (wantReview) session = { taskId: fulls[0][0], review: true };
  else {
    const task = newTask(state, total, nowMs, { random });
    if (!task) notes.push('今の段で出せる新しい話題を使い切りました。「自分の場面」で追加すると新しい話題が増えます (AI の下書きも使えます)。');
    if (task) session = { taskId: task.id, review: false };
    else if (fulls.length) session = { taskId: fulls[0][0], review: true };
    else {
      const any = allTasks(state).filter(t => state.progress[t.id] && !practicedToday(state, t.id, nowMs))
        .sort((a, b) => Date.parse(state.progress[a.id].lastDoneAt || 0) - Date.parse(state.progress[b.id].lastDoneAt || 0))[0];
      if (any) session = { taskId: any.id, review: true };
    }
  }
  if (session) {
    const warm = shorts.find(([id]) => id !== session.taskId);
    session.warmup = warm ? warm[0] : null;
    if (gapDays >= 14) notes.push('2週間以上空きました。罰はありません。既習の話題の短い復習から始めます。');
  }
  if (state.drill) notes.push(`発音の1分練習: 「${state.drill.word}」が何度も聞き取られていません。冒頭で練習します。`);
  return { measure, session, durations: durations(state, total), notes, total };
}

// ---------------------------------------------------------------
// 9. 星 (設計書 4.2) と場面別レベル
// ---------------------------------------------------------------
export function starCount(p) {
  return p && p.stars ? ['s1', 's2', 's3', 's4', 's5'].filter(k => p.stars[k]).length : 0;
}

/** 場面レベル = 星の合計 ÷ 5 + 1 (24話題 × 5星 = 120 で レベル25) */
export function sceneLevels(state) {
  const out = {};
  Object.keys(SCENES).forEach(s => { out[s] = { stars: 0, level: 1, tasks: 0 }; });
  Object.entries(state.progress).forEach(([id, p]) => {
    const task = findTask(state, id);
    if (!task || !out[task.scene] || id.startsWith('b')) return;
    out[task.scene].stars += starCount(p);
    out[task.scene].tasks += 1;
  });
  Object.values(out).forEach(v => { v.level = Math.floor(v.stars / 5) + 1; });
  return out;
}

// ---------------------------------------------------------------
// 10. セッションの進行
// ---------------------------------------------------------------
function addXp(state, session, key, amount, nowMs) {
  if (!amount) return;
  state.xp += amount;
  session.xp.push({ key, amount });
  state.xpLog.unshift({ at: new Date(nowMs).toISOString(), key, amount });
  state.xpLog = state.xpLog.slice(0, MAX_LOG);
}

export function startSession(state, { kind, nowMs, random = Math.random }) {
  const p = plan(state, nowMs, random);
  let taskIds;
  let mode;
  if (kind === 'measure') {
    if (!p.measure) throw new EnglishError(409, '今は測定の予定がありません。');
    mode = p.measure.kind;
    taskIds = p.measure.tasks;
  } else {
    if (!p.session) throw new EnglishError(409, '出せる話題がありません。自分の場面を追加してください。');
    mode = 'normal';
    taskIds = [p.session.taskId];
  }
  const isMeasure = mode !== 'normal';
  const d = isMeasure ? [120] : p.durations;
  const firstTime = !state.progress[taskIds[0]] || (!(state.progress[taskIds[0]].sets || []).length && !state.progress[taskIds[0]].seenByTest);
  state.current = {
    id: `${nowMs.toString(36)}${Math.floor(random() * 1e6).toString(36)}`,
    mode,
    taskIds,
    review: mode === 'normal' ? Boolean(p.session.review) : false,
    warmup: mode === 'normal' ? (p.session.warmup || null) : null,
    newTopic: mode === 'normal' && firstTime,
    durations: d,
    prepSec: mode === 'retention' ? 0 : 60,
    startedAt: new Date(nowMs).toISOString(),
    utterances: [],
    ai: null,
    self: null,
    retry: 0,
    phrasesSaved: 0,
    roleplay: { turns: [], achieved: false, done: false, startedAt: null },
    drill: mode === 'normal' ? state.drill : null,
    focus: state.focus,
    xp: []
  };
  return state.current;
}

function requireSession(state, sessionId) {
  const s = state.current;
  if (!s || s.id !== sessionId) throw new EnglishError(409, 'セッションが見つかりません。最初からやり直してください。');
  return s;
}

/** 1回の発話を記録する。n は 1〜3 (測定は1。基準録音は 1〜3 がそれぞれ別の話題) */
export function recordUtterance(state, { sessionId, n, raw, audioPath }) {
  const s = requireSession(state, sessionId);
  const idx = Number(n);
  const maxN = s.mode === 'normal' || s.mode === 'baseline' || s.mode === 'baselineRepeat' ? 3 : 1;
  const minN = s.warmup ? 0 : 1;
  if (!Number.isInteger(idx) || idx < minN || idx > maxN) throw new EnglishError(400, '発話の番号が不正です。');
  const isBase = s.mode === 'baseline' || s.mode === 'baselineRepeat';
  const targetSec = idx === 0 ? WARMUP_SEC : isBase || s.mode !== 'normal' ? 120 : s.durations[idx - 1];
  const rawSafe = sanitizeRaw(raw, targetSec);
  const phrases = state.phrases.map(p => p.text);
  const m = measureUtterance(rawSafe, { phrases });
  const u = {
    n: idx,
    taskId: idx === 0 ? s.warmup : isBase ? s.taskIds[idx - 1] : s.taskIds[0],
    transcript: rawSafe.transcript,
    raw: rawSafe,
    m,
    audioPath: typeof audioPath === 'string' && audioPath.startsWith('english/') ? audioPath.slice(0, 200) : null
  };
  s.utterances = s.utterances.filter(x => x.n !== idx);
  s.utterances.push(u);
  s.utterances.sort((a, b) => a.n - b.n);
  return u;
}

export function sanitizeRaw(raw, targetSec) {
  const r = raw || {};
  const num = (v, lo, hi) => { const x = Number(v); return Number.isFinite(x) ? clamp(x, lo, hi) : 0; };
  return {
    elapsedSec: num(r.elapsedSec, 0, 600),
    targetSec,
    phonationSec: num(r.phonationSec, 0, 600),
    pauseCount: Math.round(num(r.pauseCount, 0, 2000)),
    pauseTotalSec: num(r.pauseTotalSec, 0, 600),
    nuclei: Math.round(num(r.nuclei, 0, 5000)),
    snrDb: Number.isFinite(Number(r.snrDb)) ? num(r.snrDb, -20, 120) : null,
    asr: Boolean(r.asr),
    transcript: String(r.transcript || '').slice(0, 8000)
  };
}

/** 測定に使う発話 (通常セッションは1回目、測定は1つ、基準録音は3つ) */
export function ratedUtterances(s) {
  if (s.mode === 'normal') return s.newTopic ? s.utterances.filter(u => u.n === 1) : [];
  // n=0 は冒頭の短い復習 (測定しない)
  return s.utterances;
}

/** AI の注釈を当てて、測定する発話の指標を作り直す */
export function applyAnnotation(state, sessionId, ai) {
  const s = requireSession(state, sessionId);
  s.ai = ai;
  if (ai && Array.isArray(ai.corrections)) addFixes(state, ai.corrections, Date.now());
  const phrases = state.phrases.map(p => p.text);
  s.utterances.forEach(u => {
    const a = ai && ai.byUtterance ? ai.byUtterance[u.n] : null;
    if (a) u.m = measureUtterance(u.raw, { phrases, ai: a });
  });
  return s;
}

/** AI が使えないときの本人の達成チェック (n → [bool]) */
export function applySelfCheck(state, sessionId, checksByN) {
  const s = requireSession(state, sessionId);
  s.self = checksByN || {};
  const phrases = state.phrases.map(p => p.text);
  s.utterances.forEach(u => {
    if (s.ai && s.ai.byUtterance && s.ai.byUtterance[u.n]) return;
    const c = s.self[u.n];
    if (Array.isArray(c)) u.m = measureUtterance(u.raw, { phrases, selfAchieved: c.map(Boolean) });
  });
  return s;
}

export function savePhrase(state, { sessionId, text, nowMs }) {
  const s = sessionId ? requireSession(state, sessionId) : null;
  const clean = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (words(clean).length < 2) throw new EnglishError(400, '2語以上の英語の句を入れてください。');
  const key = normalizePhrase(clean);
  if (state.phrases.some(p => normalizePhrase(p.text) === key)) throw new EnglishError(409, 'すでに保存しています。');
  state.phrases.unshift({ text: clean, at: new Date(nowMs).toISOString(), taskId: s ? s.taskIds[0] : null, uses: 0, lastUsedAt: null });
  state.phrases = state.phrases.slice(0, MAX_PHRASES);
  if (s && s.phrasesSaved < XP.phraseSaveMax) {
    s.phrasesSaved += 1;
    addXp(state, s, 'phraseSave', XP.phraseSave, nowMs);
  }
}

export function deletePhrase(state, text) {
  const key = normalizePhrase(text);
  state.phrases = state.phrases.filter(p => normalizePhrase(p.text) !== key);
}

/** 指摘箇所の言い直し。corrections の正しい形が言い直しの文字起こしに入っていれば付与 (AI が無いときは本人の申告) */
export function recordRetry(state, { sessionId, transcript, nowMs }) {
  const s = requireSession(state, sessionId);
  const fixes = (s.ai && s.ai.corrections) || [];
  let ok = true;
  if (fixes.length && transcript) {
    const hits = fixes.filter(f => containsPhrase(transcript, f.right) || similarity(transcript, f.right) >= 0.7).length;
    ok = hits >= Math.min(2, fixes.length);
  }
  if (ok && !s.retry) {
    s.retry = 1;
    addXp(state, s, 'retry', XP.retry, nowMs);
  }
  return ok;
}

function similarity(text, target) {
  const a = new Set(words(text));
  const b = words(target);
  if (!b.length) return 0;
  return b.filter(w => a.has(w)).length / b.length;
}

// ---------------------------------------------------------------
// 定型句クイズ (64.3〜。設計書 5.7)
//   保存した定型句を、日本語 (無ければ頭文字のヒント) を見て英語で言う。5問・2〜3分。
//   64.4〜: 練習・3分の会話で指摘された誤り (state.fixes) も、正しい形で言い直す問題として混ぜる。
//   句・誤りごとに箱 (0〜4) を持ち、正解で次の箱・不正解で箱0へ。箱ごとの間隔だけ空けてから出す (分散した想起練習)
// ---------------------------------------------------------------
export const QUIZ_SIZE = 5;
export const QUIZ_MIN_PHRASES = 3;
export const QUIZ_BOX_DAYS = [0, 1, 3, 7, 21];
const MAX_FIXES = 200;

/** 頭文字だけ残したヒント。"Would it be possible to …" → "W____ i_ b_ p_______ t_ …" */
export function quizHint(text) {
  return String(text).split(/(\s+)/).map(w => (/^[A-Za-z][A-Za-z']*/.test(w) ? w.replace(/^([A-Za-z])([A-Za-z']*)/, (m, a, b) => a + '_'.repeat(b.length)) : w)).join('');
}

/** 答えの判定: 「…」で区切った各部分が文字起こしに入っているか、語の8割が合っていれば正解 */
export function quizCorrect(answer, text) {
  const parts = String(text).split('…').map(x => x.trim()).filter(x => normalizePhrase(x));
  if (!answer || !parts.length) return false;
  if (parts.every(p => containsPhrase(answer, p))) return true;
  return similarity(answer, parts.join(' ')) >= 0.8;
}

function phraseDue(p, nowMs) {
  return !p.quizDue || Date.parse(p.quizDue) <= nowMs;
}

/** クイズに出せるもの: 定型句 (k 'p') と指摘された誤り (k 'f') */
function quizPool(state) {
  return [
    ...state.phrases.filter(p => normalizePhrase(p.text)).map(ref => ({ k: 'p', ref })),
    ...(state.fixes || []).filter(f => normalizePhrase(f.text)).map(ref => ({ k: 'f', ref }))
  ];
}

function quizRef(state, item) {
  const list = item.k === 'f' ? (state.fixes || []) : state.phrases;
  return list.find(x => x.text === item.text) || null;
}

/** 出す問題を選ぶ: 時期の来たものを箱の小さい順・古い順に。足りなければ時期の近いもので埋める */
export function quizPick(state, nowMs, n = QUIZ_SIZE) {
  const list = quizPool(state);
  const byBox = (a, b) => (a.ref.quizBox || 0) - (b.ref.quizBox || 0) || Date.parse(a.ref.quizAt || a.ref.at) - Date.parse(b.ref.quizAt || b.ref.at);
  const due = list.filter(x => phraseDue(x.ref, nowMs)).sort(byBox);
  const later = list.filter(x => !phraseDue(x.ref, nowMs)).sort((a, b) => Date.parse(a.ref.quizDue) - Date.parse(b.ref.quizDue));
  return [...due, ...later].slice(0, n).map(x => ({ k: x.k, text: x.ref.text }));
}

/** 指摘された誤りをクイズの材料に足す (同じ正しい形は1つだけ) */
export function addFixes(state, corrections, nowMs) {
  state.fixes = Array.isArray(state.fixes) ? state.fixes : [];
  (corrections || []).forEach(c => {
    const text = String(c.right || '').replace(/\s+/g, ' ').trim().slice(0, 160);
    const wrong = String(c.wrong || '').replace(/\s+/g, ' ').trim().slice(0, 160);
    if (!normalizePhrase(text) || normalizePhrase(text) === normalizePhrase(wrong)) return;
    if (state.fixes.some(f => normalizePhrase(f.text) === normalizePhrase(text))) return;
    state.fixes.unshift({ text, wrong, note: String(c.note || '').slice(0, 200), type: c.type || null, at: new Date(nowMs).toISOString() });
  });
  state.fixes = state.fixes.slice(0, MAX_FIXES);
}

export function startQuiz(state, nowMs) {
  if (quizPool(state).length < QUIZ_MIN_PHRASES) throw new EnglishError(409, `定型句か直す表現が${QUIZ_MIN_PHRASES}つ以上たまると、クイズができます。`);
  const items = quizPick(state, nowMs);
  const day = jstDay(nowMs);
  const count = state.quizDay && state.quizDay.day === day ? state.quizDay.count : 0;
  state.quiz = { id: `q${nowMs.toString(36)}`, at: new Date(nowMs).toISOString(), items, results: [], xp: count < XP.quizPerDay };
  state.quizDay = { day, count: count + 1 };
  return publicQuiz(state);
}

/** 画面に渡す形 (答えは渡さない) */
export function publicQuiz(state) {
  const q = state.quiz;
  if (!q || !Array.isArray(q.items)) return null;
  return {
    id: q.id,
    xp: q.xp,
    items: q.items.map(it => {
      const r = quizRef(state, it) || {};
      return it.k === 'f'
        ? { kind: 'fix', wrong: r.wrong || '', note: r.note || '', hint: quizHint(it.text) }
        : { kind: 'phrase', ja: r.ja || null, hint: quizHint(it.text) };
    }),
    results: q.results
  };
}

/** 1問の答え。self は文字起こしが使えないときの本人の判定 (true/false) */
export function answerQuiz(state, { quizId, index, answer, self = null, nowMs }) {
  const q = state.quiz;
  if (!q || q.id !== quizId || !Array.isArray(q.items)) throw new EnglishError(409, 'クイズが見つかりません。もう一度始めてください。');
  const i = Number(index);
  if (!Number.isInteger(i) || i < 0 || i >= q.items.length) throw new EnglishError(400, '問題の番号が正しくありません。');
  const text = q.items[i].text;
  if (q.results[i]) return { ...q.results[i], text };
  const clean = String(answer || '').slice(0, 400);
  const correct = clean.trim() ? quizCorrect(clean, text) : self === true;
  const r = quizRef(state, q.items[i]);
  if (r) {
    r.quizBox = correct ? Math.min(QUIZ_BOX_DAYS.length - 1, (r.quizBox || 0) + 1) : 0;
    r.quizDue = new Date(nowMs + QUIZ_BOX_DAYS[r.quizBox] * DAY).toISOString();
    r.quizAt = new Date(nowMs).toISOString();
  }
  q.results[i] = { correct, answer: clean };
  if (correct && q.xp) {
    state.xp += XP.quiz;
    state.xpLog.unshift({ at: new Date(nowMs).toISOString(), key: 'quiz', amount: XP.quiz });
    state.xpLog = state.xpLog.slice(0, MAX_LOG);
  }
  if (q.results.filter(Boolean).length >= q.items.length) state.quiz = null;
  return { correct, answer: clean, text, note: r && q.items[i].k === 'f' ? r.note || '' : '' };
}

/** 日本語訳の無い定型句 (AI で付ける対象) */
export function phrasesWithoutJa(state, items) {
  return items.filter(it => it.k === 'p').map(it => it.text).filter(t => { const p = state.phrases.find(x => x.text === t); return p && !p.ja; });
}

export function setPhraseJa(state, pairs) {
  (pairs || []).forEach(({ text, ja }) => {
    const p = state.phrases.find(x => x.text === text);
    if (p && ja) p.ja = String(ja).slice(0, 120);
  });
}

// ---------------------------------------------------------------
// 3分の会話 (64.4〜。設計書 5.9)
//   AI が相手役の雑談。学習者の誤りは言い直し (recast) で自然に返し、言い直した箇所はクイズの材料 (fixes) に足す。
//   AI が使えるときだけ。学習者の発言が3回以上で XP、XP が付くのは1日3回まで
// ---------------------------------------------------------------
export const CHAT_SEC = 180;
export const CHAT_MIN_TURNS = 3;
export const CHAT_TOPICS = [
  '週末の予定', '最近食べたもの', '好きな季節', '最近見た映画や動画', '仕事や学校の一日', '行ってみたい場所',
  '子どものころの思い出', '最近買ったもの', '休みの日の過ごし方', '好きな音楽', 'よく使うアプリ', '最近うれしかったこと',
  '地元のおすすめ', '料理', 'スポーツ', '朝の習慣', '旅行の失敗談', '最近覚えたこと'
];

export function startChat(state, nowMs, random = Math.random) {
  const recent = new Set((state.chatTopics || []).slice(-6));
  const pool = CHAT_TOPICS.filter(t => !recent.has(t));
  const topic = (pool.length ? pool : CHAT_TOPICS)[Math.floor(random() * (pool.length ? pool : CHAT_TOPICS).length)];
  state.chatTopics = [...(state.chatTopics || []), topic].slice(-20);
  state.chat = { id: `c${nowMs.toString(36)}`, at: new Date(nowMs).toISOString(), topic, turns: [], recasts: [] };
  return state.chat;
}

export function requireChat(state, chatId) {
  if (!state.chat || state.chat.id !== chatId) throw new EnglishError(409, '会話が見つかりません。もう一度始めてください。');
  return state.chat;
}

/** 1往復を記録する (userText が空なら AI の最初のひと言だけ) */
export function recordChatTurn(state, { chatId, userText, reply, recast }) {
  const c = requireChat(state, chatId);
  if (c.turns.length >= 40) throw new EnglishError(409, 'この会話はここまでです。終えてください。');
  if (userText) c.turns.push({ who: 'me', text: String(userText).slice(0, 600) });
  if (reply) c.turns.push({ who: 'ai', text: String(reply).slice(0, 600) });
  if (recast && recast.right && recast.wrong) c.recasts.push({ wrong: String(recast.wrong).slice(0, 160), right: String(recast.right).slice(0, 160), note: String(recast.note || '').slice(0, 200) });
  return c;
}

export function finishChat(state, { chatId, nowMs }) {
  const c = requireChat(state, chatId);
  const mine = c.turns.filter(t => t.who === 'me').length;
  const day = jstDay(nowMs);
  const count = state.chatDay && state.chatDay.day === day ? state.chatDay.count : 0;
  let xp = 0;
  if (mine >= CHAT_MIN_TURNS && count < XP.chatPerDay) {
    xp = XP.chat;
    state.chatDay = { day, count: count + 1 };
    state.xp += xp;
    state.xpLog.unshift({ at: new Date(nowMs).toISOString(), key: 'chat', amount: xp });
    state.xpLog = state.xpLog.slice(0, MAX_LOG);
  }
  addFixes(state, c.recasts, nowMs);
  state.chat = null;
  return { xp, turns: mine, recasts: c.recasts, topic: c.topic };
}

export function recordRoleplayTurn(state, { sessionId, userText, reply, achieved, done, nowMs }) {
  const s = requireSession(state, sessionId);
  const rp = s.roleplay;
  if (!rp.startedAt) rp.startedAt = new Date(nowMs).toISOString();
  if (userText) rp.turns.push({ who: 'me', text: String(userText).slice(0, 1200) });
  if (reply) rp.turns.push({ who: 'ai', text: String(reply).slice(0, 600) });
  rp.turns = rp.turns.slice(-40);
  if (Array.isArray(achieved)) rp.checks = achieved.map(Boolean);
  if (achieved === true || (Array.isArray(achieved) && achieved.length && achieved.every(Boolean))) rp.achieved = true;
  const elapsed = (nowMs - Date.parse(rp.startedAt)) / 1000;
  if (done || elapsed >= 240) rp.done = true;
  return rp;
}

/** 台本のロールプレイ (AI が無いとき)。相手の n 番目のせりふ */
export function scriptedLine(task, turnIndex) {
  const lines = [
    task.opener,
    task.twist || 'I see. Could you tell me a bit more?',
    'Okay. Is there anything else I should know?',
    'Alright. So what do you suggest we do now?',
    'Got it. Let me just confirm what we agreed on.'
  ];
  return lines[Math.min(turnIndex, lines.length - 1)];
}

/** セッションを終える。レート・XP・星・週・自動調整をまとめて更新し、結果を返す */
export function finishSession(state, { sessionId, nowMs, selfRoleplay = null }) {
  const s = requireSession(state, sessionId);
  const at = new Date(nowMs).toISOString();
  const before = ratingsOf(state);
  const result = { mode: s.mode, measured: [], invalid: [], stars: [], phraseReuse: [] };

  // --- 測定 (レート) ---
  const kindOf = s.mode === 'normal' ? 'newTopic' : s.mode;
  ratedUtterances(s).forEach(u => {
    if (u.m.invalid) { result.invalid.push({ n: u.n, reason: u.m.invalid }); return; }
    state.measures.push({ at, kind: kindOf, taskId: u.taskId, ind: u.m.ind, wpc: u.m.wpc, src: u.m.syllableSource, ai: u.m.aiJudged });
    result.measured.push(u.n);
  });
  state.measures = state.measures.slice(-MAX_MEASURES);
  state.tableVersion = TABLE_VERSION;
  const after = ratingsOf(state);

  // --- XP・星・復習の予定 ---
  const p0 = s.taskIds[0];
  const progressOf = id => { state.progress[id] = state.progress[id] || { stage: 0, nextDue: null, sets: [], stars: {} }; return state.progress[id]; };
  const today = jstDay(nowMs);
  if (s.mode === 'normal') {
    const main = s.utterances.filter(u => u.n >= 1);
    const complete = main.length >= 3 && main.every(u => !u.m.invalid || u.m.invalid === 'noise');
    const p = progressOf(p0);
    if (complete) {
      addXp(state, s, 'set', XP.set, nowMs);
      const firstSet = !(p.sets || []).length;
      const prevDay = (p.sets || [])[p.sets.length - 1];
      const u1 = s.utterances.find(u => u.n === 1);
      const u3 = s.utterances.find(u => u.n === 3);
      if (!p.stars.s1) { p.stars.s1 = at; result.stars.push('s1'); }
      if (!firstSet && prevDay && prevDay !== today && !p.stars.s2) { p.stars.s2 = at; result.stars.push('s2'); }
      if (!firstSet && p.lastDoneAt && daysBetween(Date.parse(p.lastDoneAt), nowMs) >= 14 && p.speed3 && u1?.m.ind.arate && u1.m.ind.arate >= p.speed3 * 0.9 && !p.stars.s4) {
        p.stars.s4 = at; result.stars.push('s4');
      }
      p.sets = [...(p.sets || []), today].slice(-30);
      p.lastDoneAt = at;
      if (u3?.m.ind.arate) p.speed3 = u3.m.ind.arate;
      advanceStage(p, nowMs, 'full');
    }
    // 冒頭の短い復習 (1日後・4日後)。1分の発話が有効なら次の段へ
    const w = s.utterances.find(u => u.n === 0);
    if (w && s.warmup && (!w.m.invalid || w.m.invalid === 'noise')) {
      const pw = progressOf(s.warmup);
      pw.sets = [...(pw.sets || []), today].slice(-30);
      if (!pw.stars.s2 && (pw.sets || []).some(d => d !== today)) { pw.stars.s2 = at; result.stars.push('s2'); }
      advanceStage(pw, nowMs, 'short');
      addXp(state, s, 'warmup', XP.warmup, nowMs);
    }
    const rpOk = s.roleplay.achieved || (selfRoleplay === true && !s.ai);
    if (rpOk) {
      addXp(state, s, 'roleplay', XP.roleplay, nowMs);
      if (!p.stars.s3) { p.stars.s3 = at; result.stars.push('s3'); }
    }
    // 定型句の再利用: このセッションより前に別の話題で保存した句を使ったら 1つ10 (上限30)
    const text = [...s.utterances.map(u => u.transcript), ...s.roleplay.turns.filter(t => t.who === 'me').map(t => t.text)].join(' ');
    let reuse = 0;
    state.phrases.forEach(ph => {
      if (ph.taskId === p0 || Date.parse(ph.at) >= Date.parse(s.startedAt)) return;
      if (!containsPhrase(text, ph.text)) return;
      ph.uses = (ph.uses || 0) + 1;
      ph.lastUsedAt = at;
      if (reuse < XP.phraseReuseMax) { reuse += XP.phraseReuse; result.phraseReuse.push(ph.text); }
    });
    if (reuse) addXp(state, s, 'phraseReuse', reuse, nowMs);
    state.week.sessions += 1;
    state.sessionsTotal += 1;
    state.lastSessionAt = at;
    updateFocus(state, s);
    updateAsr(state, s);
    state.drill = s.drill && s.drill === state.drill ? null : state.drill;
  } else {
    // 測定 (転移・保持・基準録音) は受けたことに XP (結果に関係なく)。ただし全部が無効 (短すぎ・雑音・無音) なら受けていない扱いで、予定も残す
    if (!result.measured.length) {
      state.current = null;
      return { ...result, xp: [], xpGained: 0, level: levelFromXp(state.xp), ratingsBefore: before.ratings, ratingsAfter: after.ratings, totalBefore: before.total, totalAfter: after.total, compare: null, utterances: [], adapt: state.adapt, goal: effectiveGoal(state, nowMs), week: state.week, retake: true };
    }
    {
      const key = s.mode === 'transfer' ? 'transfer' : s.mode === 'retention' ? 'retention' : 'baseline';
      addXp(state, s, key, XP[key], nowMs);
    }
    if (s.mode === 'transfer') {
      state.week.transferDone = true;
      state.testSeen = [...(state.testSeen || []), ...s.taskIds].slice(-500);
    }
    if (s.mode === 'retention') {
      state.lastRetentionAt = at;
      const p = progressOf(p0);
      const u = s.utterances[0];
      if (u && u.m.ind.achieve != null && u.m.ind.achieve >= 80 && !u.m.invalid && !p.stars.s5) { p.stars.s5 = at; result.stars.push('s5'); }
      p.stage = 'maintain';
      p.nextDue = new Date(nowMs + MAINTAIN_DAYS * DAY).toISOString();
    }
    if (s.mode === 'baseline' || s.mode === 'baselineRepeat') state.baselineAt.push(at);
  }

  // 録音の索引 (基準録音・各セッションの1回目と3回目)
  s.utterances.forEach(u => {
    if (!u.audioPath) return;
    if (s.mode === 'normal' && u.n === 2) return;
    state.recordings.push({ at, taskId: u.taskId, n: u.n, path: u.audioPath, kind: s.mode });
  });

  // --- 週の目標 ---
  const goal = effectiveGoal(state, nowMs);
  if (!state.week.bonus && state.week.sessions >= goal) {
    state.week.bonus = true;
    addXp(state, s, 'weekBonus', XP.weekBonus, nowMs);
  }

  // --- 自動調整 (設計書 8.3) ---
  state.adapt = adaptFlags(state, nowMs, after);

  const xpGained = s.xp.reduce((a, b) => a + b.amount, 0);
  const u1 = s.utterances.find(u => u.n === 1);
  const u3 = s.utterances.find(u => u.n === 3);
  const summary = {
    at,
    mode: s.mode,
    taskId: p0,
    review: s.review,
    xp: xpGained,
    totalBefore: before.total,
    totalAfter: after.total,
    measured: result.measured.length > 0,
    speed1: u1?.m.ind.arate ?? null,
    speed3: s.mode === 'normal' ? (u3?.m.ind.arate ?? null) : null
  };
  state.log.unshift(summary);
  state.log = state.log.slice(0, MAX_LOG);
  state.current = null;
  return {
    ...result,
    xp: s.xp,
    xpGained,
    level: levelFromXp(state.xp),
    ratingsBefore: before.ratings,
    ratingsAfter: after.ratings,
    totalBefore: before.total,
    totalAfter: after.total,
    compare: s.mode === 'normal' && u1 && u3 ? { first: u1.m, third: u3.m } : null,
    utterances: s.utterances.map(u => ({ n: u.n, taskId: u.taskId, m: u.m, P: performance(u.m.ind) })),
    adapt: state.adapt,
    goal,
    week: state.week
  };
}

/** 復習の段を進める。0 →(1日後) 1 →(4日後) 2 →(2週間後) 3 →(4週間後に保持テスト) retention → 以後8週間ごとの maintain */
export function advanceStage(p, nowMs, how) {
  const due = days => new Date(nowMs + days * DAY).toISOString();
  const stage = p.stage;
  if (stage === 'retention' || stage === 'maintain') { p.stage = 'maintain'; p.nextDue = due(MAINTAIN_DAYS); return; }
  const n = typeof stage === 'number' ? stage : 0;
  if (n === 0) {
    if (how === 'short') return;
    p.stage = 1; p.nextDue = due(REVIEW_DAYS[0]); return;
  }
  if (n === 1) { p.stage = 2; p.nextDue = due(REVIEW_DAYS[1]); return; }
  if (n === 2) { p.stage = 3; p.nextDue = due(REVIEW_DAYS[2]); return; }
  p.stage = 'retention'; p.nextDue = due(RETENTION_DAYS);
}

function updateFocus(state, s) {
  const types = new Set(((s.ai && s.ai.errorTypes) || []).map(String));
  Object.keys(state.errorStreak).forEach(k => { if (!types.has(k)) delete state.errorStreak[k]; });
  types.forEach(k => { state.errorStreak[k] = (state.errorStreak[k] || 0) + 1; });
  if (state.focus) {
    state.focus.left -= 1;
    if (state.focus.left <= 0) state.focus = null;
  }
  if (!state.focus) {
    const hit = Object.entries(state.errorStreak).find(([, c]) => c >= 3);
    if (hit) {
      // 重点項目は4〜6セッション。速度だけ高い人は1つに絞る (8.3) ので最長の6
      state.focus = { type: hit[0], left: (state.adapt?.flags || []).includes('speedOverAcc') ? 6 : 5, since: new Date().toISOString() };
      delete state.errorStreak[hit[0]];
    }
  }
}

function updateAsr(state, s) {
  ((s.ai && s.ai.asrSuspects) || []).forEach(w => {
    const k = String(w).toLowerCase().slice(0, 30);
    if (!k) return;
    state.asrSuspects[k] = (state.asrSuspects[k] || 0) + 1;
  });
  const hit = Object.entries(state.asrSuspects).find(([, c]) => c >= 3);
  if (hit && !state.drill) {
    state.drill = { word: hit[0], words: (s.ai && s.ai.drillWords && s.ai.drillWords[hit[0]]) || [hit[0]] };
    delete state.asrSuspects[hit[0]];
  }
}

/** 伸びが止まったときの自動調整 (設計書 8.3)。条件を満たす間だけ有効 */
export function adaptFlags(state, nowMs, rated) {
  const flags = [];
  const reasons = {};
  const r = rated.ratings;
  const enough = s => rated.counts[s] >= 5;
  if (r.speed != null && r.accuracy != null && enough('speed') && enough('accuracy')) {
    if (r.speed - r.accuracy >= 500) { flags.push('speedOverAcc'); reasons.speedOverAcc = '速度は高いが正確さが低い → 3回とも同じ時間・重点項目を1つに'; }
    if (r.accuracy - r.speed >= 500) { flags.push('accOverSpeed'); reasons.accOverSpeed = '正確さは高いが速度が伸びない → 時間短縮を強め、定型句の再利用を課題に'; }
  }
  const since = nowMs - 56 * DAY;
  const recent = rated.history.filter(h => Date.parse(h.at) >= since && h.total != null);
  if (recent.length >= 6 && weeksSinceStart(state, nowMs) >= 12) {
    const totals = recent.map(h => h.total);
    if (Math.max(...totals) - Math.min(...totals) < 40) { flags.push('plateau'); reasons.plateau = '8週間横ばい → 一段上の話題を開放、定型句クイズを毎日に'; }
    const tr = recent.filter(h => h.kind === 'transfer');
    const gains = state.log.filter(l => l.mode === 'normal' && l.speed1 && l.speed3 && Date.parse(l.at) >= since).map(l => l.speed3 / l.speed1);
    if (tr.length >= 4 && tr[tr.length - 1].total <= tr[0].total && gains.length >= 4 && mean(gains) >= 1.1) {
      flags.push('transferFlat');
      reasons.transferFlat = '練習の中では伸びるが転移テストが伸びない → 新しい話題を増やす';
    }
  }
  const twoWeeks = (state.weeks.slice(-2).reduce((a, w) => a + (w.sessions || 0), 0));
  if (state.weeks.length >= 2 && weeksSinceStart(state, nowMs) >= 4 && twoWeeks < Math.max(2, (state.settings.weeklyGoal || 4))) {
    flags.push('lowActivity');
    reasons.lowActivity = '練習が減った → 週の目標を一時的に2回へ';
  }
  const prev = state.adapt || { flags: [] };
  const same = flags.length === prev.flags.length && flags.every(f => prev.flags.includes(f));
  return { flags, reasons, since: same ? prev.since : (flags.length ? new Date(nowMs).toISOString() : null) };
}

// ---------------------------------------------------------------
// 11. 自分の場面 (設計書 5.4 の聞き取り)
// ---------------------------------------------------------------
export function addCustomTask(state, input, nowMs) {
  const str = (v, n) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);
  const scene = Object.hasOwn(SCENES, input.scene) ? input.scene : 'daily';
  const tier = clamp(Math.round(Number(input.tier) || 3), 1, 5);
  const checks = (Array.isArray(input.checks) ? input.checks : String(input.checks || '').split('\n')).map(c => str(c, 60)).filter(Boolean).slice(0, 5);
  const phrases = (Array.isArray(input.phrases) ? input.phrases : String(input.phrases || '').split('\n')).map(c => str(c, 80)).filter(Boolean).slice(0, 5);
  const task = {
    id: `c${nowMs.toString(36)}`,
    scene,
    tier,
    title: str(input.title, 30),
    situation: str(input.situation, 160),
    instruction: str(input.instruction, 160),
    checks,
    opener: str(input.opener, 200) || 'Hello. What can I do for you?',
    twist: str(input.twist, 200) || 'Hmm, I am not sure that is possible.',
    phrases,
    custom: true
  };
  if (!task.title || !task.situation || !task.instruction) throw new EnglishError(400, '題名・状況・指示を入れてください。');
  if (checks.length < 2) throw new EnglishError(400, '達成チェックを2つ以上入れてください。');
  if (state.customTasks.length >= 60) throw new EnglishError(409, '自分の場面は60個までです。');
  state.customTasks.push(task);
  return task;
}

export function deleteCustomTask(state, id) {
  state.customTasks = state.customTasks.filter(t => t.id !== id);
  delete state.progress[id];
}

// ---------------------------------------------------------------
// 12. 画面に返す形
// ---------------------------------------------------------------
export function publicTask(task) {
  if (!task) return null;
  return { ...task, sceneLabel: SCENES[task.scene], tierLabel: TIERS[task.tier] };
}

export function statusView(state, { nowMs, aiEnabled, username }) {
  const rated = ratingsOf(state);
  const lv = levelFromXp(state.xp);
  const p = plan(state, nowMs);
  const tasks = allTasks(state).map(t => {
    const pr = state.progress[t.id];
    return { id: t.id, scene: t.scene, tier: t.tier, title: t.title, custom: Boolean(t.custom), stars: starCount(pr), starFlags: pr?.stars ? Object.keys(pr.stars) : [], nextDue: pr?.nextDue || null, stage: pr?.stage ?? null, sets: (pr?.sets || []).length };
  });
  const current = state.current ? {
    ...state.current,
    tasks: state.current.taskIds.map(id => publicTask(findTask(state, id))),
    utterances: state.current.utterances.map(u => ({ n: u.n, taskId: u.taskId, m: u.m, transcript: u.transcript }))
  } : null;
  return {
    username,
    aiEnabled,
    tableVersion: TABLE_VERSION,
    ratings: rated.ratings,
    counts: rated.counts,
    total: rated.total,
    history: rated.history.slice(-200),
    level: lv,
    xp: state.xp,
    rate: rateToday(state, nowMs),
    quiz: {
      current: publicQuiz(state),
      due: quizPool(state).filter(x => phraseDue(x.ref, nowMs)).length,
      pool: quizPool(state).length,
      fixes: (state.fixes || []).length,
      min: QUIZ_MIN_PHRASES,
      xpLeft: Math.max(0, XP.quizPerDay - (state.quizDay && state.quizDay.day === jstDay(nowMs) ? state.quizDay.count : 0))
    },
    chat: {
      sec: CHAT_SEC,
      xpLeft: Math.max(0, XP.chatPerDay - (state.chatDay && state.chatDay.day === jstDay(nowMs) ? state.chatDay.count : 0))
    },
    xpLog: state.xpLog.slice(0, 20),
    week: state.week,
    weeks: state.weeks.slice(-12),
    goal: effectiveGoal(state, nowMs),
    scenes: sceneLevels(state),
    settings: state.settings,
    plan: {
      measure: p.measure ? { ...p.measure, label: MEASURE_LABELS[p.measure.kind], tasks: p.measure.tasks.map(id => publicTask(findTask(state, id))) } : null,
      session: p.session ? { ...p.session, task: publicTask(findTask(state, p.session.taskId)) } : null,
      durations: p.durations,
      notes: p.notes,
      tier: unlockedTier(state, rated.total, nowMs)
    },
    tasks,
    phrases: state.phrases,
    focus: state.focus,
    drill: state.drill,
    adapt: state.adapt,
    log: state.log.slice(0, 30),
    recordings: state.recordings.slice(-120),
    baselineAt: state.baselineAt,
    startedAt: state.startedAt,
    sessionsTotal: state.sessionsTotal,
    current,
    labels: { subs: SUB_LABELS, xp: XP_LABELS, scenes: SCENES, tiers: TIERS, measures: MEASURE_LABELS },
    weights: WEIGHTS
  };
}

// ---------------------------------------------------------------
// 13. 校正の点検 (設計書 8.2)。全員の measures から指標ごとの張りつき・突出を調べる
// ---------------------------------------------------------------
export function calibrationReport(states) {
  const keys = Object.keys(TABLE);
  const report = {};
  keys.forEach(k => {
    const values = [];
    states.forEach(st => (st.measures || []).forEach(m => { if (m.ind && m.ind[k] != null) values.push(m.ind[k]); }));
    const conv = values.map(v => convert(v, TABLE[k]));
    const n = values.length;
    const sorted = [...values].sort((a, b) => a - b);
    const q = f => (n ? sorted[Math.min(n - 1, Math.floor(f * n))] : null);
    const atEdge = n ? conv.filter(c => c === 0 || c === 3000).length / n : 0;
    const spread = n ? Math.max(...conv) - Math.min(...conv) : 0;
    let advice = null;
    if (n >= 20 && atEdge >= 0.5) advice = `半数以上が端に張りついている。換算範囲を実測の 10〜90% (${round1(q(0.1))}〜${round1(q(0.9))}) に合わせて広げる`;
    else if (n >= 20 && spread < 400) advice = '全員ほぼ同じ値。換算範囲を狭めて差が見えるようにする';
    report[k] = { n, p10: round1(q(0.1)), p50: round1(q(0.5)), p90: round1(q(0.9)), atEdge: Math.round(atEdge * 100), advice };
  });
  // 下位レートの1つだけが突出して動く → 重みの見直し
  const moves = Object.fromEntries(SUBS.map(s => [s, []]));
  states.forEach(st => {
    const h = replayRatings(st.measures || []).history;
    if (h.length < 2) return;
    SUBS.forEach(s => { const a = h[0].sub[s]; const b = h[h.length - 1].sub[s]; if (a != null && b != null) moves[s].push(Math.abs(b - a)); });
  });
  const avgMove = Object.fromEntries(SUBS.map(s => [s, Math.round(mean(moves[s]) || 0)]));
  const all = Object.values(avgMove).filter(Boolean);
  const overall = mean(all) || 0;
  const outliers = SUBS.filter(s => overall > 0 && avgMove[s] > overall * 2.5);
  return { indicators: report, avgMove, outliers, users: states.length, tableVersion: TABLE_VERSION };
}
