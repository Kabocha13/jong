// 英会話 (63.0〜)。レッスン (動画)・通常テスト・試験・毎日のおすすめのルールと計算。
//   Firestore やレートの書き込みはしない (index.js の english がトランザクションの中でここを呼ぶ)。
//   どの関数も progress (english_progress/{uid} の中身) をその場で書き換え、払うレートは rewards で返す。
//
//   英会話レベル (0〜100): 1問ごとに「そのレベルの人がこの問題に正解する見込み」との差だけ動く (Elo と同じ形)。
//     見込み p = 1 / (1 + e^(−(レベル − 問題の難しさ) / LEVEL_SCALE))、動く量 = K × 勢い × (結果 − p)。
//     いまのレベルから足し引きするので、古い結果ほど効きが薄れ、最近のテストほど重く効く。
//     同じ結果が続くと「勢い」で K を最大 1.4 倍にし、最近の調子をさらに強く映す。
//   試験: 10 の倍数 (10・20…90) のレベルで止まる。試験 (10問・8問正解で合格) に受かるまで、その先には上がらない。
//   毎日のおすすめ: 日ごとにレッスンとテスト (5問・3問正解でクリア) を交互に出す。クリアでレート +500 (1日1回)。
//   通常テスト: 1〜10問を選ぶ。1問正解ごとにレート +50。
import { ENGLISH_LESSONS, englishLessonEstimateMs } from './english-lessons.js';
import { ENGLISH_QUESTIONS } from './english-bank.js';

export const ENGLISH_SOURCE = 'english';
export const ENGLISH_DAILY_REWARD = 500;
export const ENGLISH_CORRECT_REWARD = 50;
export const ENGLISH_TEST_MIN = 1;
export const ENGLISH_TEST_MAX = 10;
export const ENGLISH_DAILY_TEST_COUNT = 5;
export const ENGLISH_DAILY_TEST_PASS = 3;
export const ENGLISH_EXAM_COUNT = 10;
export const ENGLISH_EXAM_PASS = 8;
export const ENGLISH_GATE_STEP = 10;
export const ENGLISH_LEVEL_MAX = 100;
export const ENGLISH_BANDS = 10;
export const ENGLISH_TYPES = ['reply', 'meaning', 'say', 'fill', 'build', 'hear'];
export const ENGLISH_SCENES = [
  'cafe', 'restaurant', 'airport', 'hotel', 'shop', 'station', 'street', 'taxi',
  'office', 'meeting', 'phone', 'clinic', 'party', 'home', 'campus', 'online'
];

const LEVEL_SCALE = 5;          // 見込みの傾き。難しさが自分より 5 上の問題は 27%、同じなら 50%
const K_TEST = 1.8;             // テスト・毎日のテスト 1問ぶん
const K_EXAM = 2.2;             // 試験 1問ぶん
const K_LESSON = 0.8;           // レッスンを初めて最後まで見たとき (そのレッスンの難しさの問題に1問正解した扱い)
const MOMENTUM_STEP = 0.08;     // 同じ結果が続くごとに K を 8% 増やす
const MOMENTUM_MAX_STEPS = 5;   // 最大 1.4 倍
const BREAKTHROUGH_BONUS = 0.5; // 試験に受かったら上限を越えて少しだけ上げる
const MIN_ANSWER_MS = 1200;     // これより速い解答は受け付けない (自動操作よけ)
const LESSON_MIN_RATIO = 0.6;   // レッスンは見込みの長さのこの割合より早く「見終わり」にできない (1.25倍速でも届く)
const LESSON_MIN_MS = 20000;
const LESSON_RUN_TTL_MS = 3 * 60 * 60 * 1000;
const RECENT_LIMIT = 60;
const LEVEL_LOG_LIMIT = 150;
const SESSION_LOG_LIMIT = 40;
const EXAM_LOG_LIMIT = 30;
const MISS_LIMIT = 120;
const REVIEW_SHOW_LIMIT = 16;
const AVOID_RECENT = 40;        // 直近に出したこの数の問題は、ほかに出せるものがあるうちは出さない

export class EnglishError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const QUESTION_BY_ID = new Map(ENGLISH_QUESTIONS.map(question => [question.id, question]));
const LESSON_BY_ID = new Map(ENGLISH_LESSONS.map(lesson => [lesson.id, lesson]));

// ------------------------------------------------------------------
// 小物
// ------------------------------------------------------------------
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const round4 = value => Math.round(value * 10000) / 10000;
const toInt = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Math.trunc(Number(value)) : fallback);
const toNum = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const isObj = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export function jstDateKey(ms = Date.now()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(ms));
}

function previousDateKey(dateKey) {
  const ms = Date.parse(`${dateKey}T12:00:00+09:00`) - 24 * 60 * 60 * 1000;
  return jstDateKey(ms);
}

/** 文字列の 32bit ハッシュ (FNV-1a)。毎日のおすすめを人と日付で決めるのに使う */
export function hash32(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** 表示用のレベル (小数点第一位まで。切り捨てなので 9.96 は 9.9。上限の 10.0 はちょうど届いたときだけ出る) */
export function displayLevel(level) {
  return Math.floor(round4(level) * 10 + 1e-6) / 10;
}

export function levelBand(level) {
  return clamp(Math.floor(round4(level) / 10), 0, ENGLISH_BANDS - 1);
}

export function levelCap(passedGate) {
  return Math.min(ENGLISH_LEVEL_MAX, toInt(passedGate) + ENGLISH_GATE_STEP);
}

export function questionDifficulty(question) {
  return question.band * 10 + 5;
}

export function expectedCorrect(level, difficulty) {
  return 1 / (1 + Math.exp(-(level - difficulty) / LEVEL_SCALE));
}

/**
 * 1問ぶんレベルを動かす。streak は「この結果を含めて同じ結果が何問続いたか」(1 以上)。上限 cap・下限 0 で止める
 */
export function nextLevel(level, { difficulty, correct, k, streak = 1, cap = ENGLISH_LEVEL_MAX }) {
  const p = expectedCorrect(level, difficulty);
  const momentum = 1 + MOMENTUM_STEP * clamp(streak - 1, 0, MOMENTUM_MAX_STEPS);
  return round4(clamp(level + k * momentum * ((correct ? 1 : 0) - p), 0, cap));
}

/** 試験を受けられる状態か (上限に届いたら立ち、受かるまで下がっても立ったまま) */
function refreshExamReady(progress) {
  const cap = levelCap(progress.passedGate);
  if (cap < ENGLISH_LEVEL_MAX && progress.level >= cap - 1e-9) progress.examReady = true;
  if (progress.passedGate >= ENGLISH_LEVEL_MAX - ENGLISH_GATE_STEP) progress.examReady = false;
}

function setLevel(progress, value) {
  progress.level = round4(clamp(value, 0, levelCap(progress.passedGate)));
  progress.peakLevel = round4(Math.max(progress.peakLevel || 0, progress.level));
  refreshExamReady(progress);
}

function pushLevelLog(progress, nowMs, kind, from = null) {
  // 最初の1点は出発点 (始める前のレベル) も入れておく (推移グラフが1点だけにならないように)
  if (!progress.levelLog.length && from !== null) {
    progress.levelLog.push({ at: new Date(nowMs - 1).toISOString(), l: round4(from), k: 'start' });
  }
  progress.levelLog.push({ at: new Date(nowMs).toISOString(), l: round4(progress.level), k: kind });
  if (progress.levelLog.length > LEVEL_LOG_LIMIT) progress.levelLog.splice(0, progress.levelLog.length - LEVEL_LOG_LIMIT);
}

function bump(map, key, ok) {
  const current = Array.isArray(map[key]) ? map[key] : [0, 0];
  map[key] = [toInt(current[0]) + 1, toInt(current[1]) + (ok ? 1 : 0)];
}

// ------------------------------------------------------------------
// 保存の形
// ------------------------------------------------------------------
function emptyProgress(username) {
  return {
    player: username,
    level: 0,
    peakLevel: 0,
    passedGate: 0,
    examReady: false,
    stats: {
      answered: 0, correct: 0, rateEarned: 0, answerMs: 0, bestCombo: 0,
      tests: 0, exams: 0, examsPassed: 0, lessonsDone: 0, dailyClears: 0,
      byType: {}, byScene: {}, byBand: {}
    },
    qstat: {},       // 問題ID → [出た回数, 正解の回数]
    misses: {},      // 間違えた問題ID → { n: 間違えた回数, at, fixed: そのあと正解したか }
    recent: [],      // 直近の解答 (新しい順)
    levelLog: [],    // レベルの推移 (古い順)
    sessions: [],    // 終わったテスト・試験 (新しい順)
    exams: [],       // 試験の記録 (新しい順)
    lessons: {},     // レッスンID → { views, done, first, last }
    lessonRun: null, // 見ている途中のレッスン
    daily: null,     // 今日のおすすめ
    streak: { days: 0, last: '' },
    session: null,   // 解いている途中のテスト・試験
    createdAt: null
  };
}

export function normalizeEnglishProgress(raw, username, nowMs = Date.now()) {
  const base = emptyProgress(username);
  if (!isObj(raw)) return { ...base, createdAt: new Date(nowMs).toISOString() };
  const stats = isObj(raw.stats) ? raw.stats : {};
  return {
    ...base,
    player: username,
    level: round4(clamp(toNum(raw.level), 0, ENGLISH_LEVEL_MAX)),
    peakLevel: round4(clamp(toNum(raw.peakLevel), 0, ENGLISH_LEVEL_MAX)),
    passedGate: clamp(Math.floor(toInt(raw.passedGate) / ENGLISH_GATE_STEP) * ENGLISH_GATE_STEP, 0, ENGLISH_LEVEL_MAX - ENGLISH_GATE_STEP),
    examReady: Boolean(raw.examReady),
    stats: {
      ...base.stats,
      ...Object.fromEntries(Object.keys(base.stats).filter(key => !isObj(base.stats[key])).map(key => [key, toNum(stats[key])])),
      byType: isObj(stats.byType) ? stats.byType : {},
      byScene: isObj(stats.byScene) ? stats.byScene : {},
      byBand: isObj(stats.byBand) ? stats.byBand : {}
    },
    qstat: isObj(raw.qstat) ? raw.qstat : {},
    misses: isObj(raw.misses) ? raw.misses : {},
    recent: Array.isArray(raw.recent) ? raw.recent.slice(0, RECENT_LIMIT) : [],
    levelLog: Array.isArray(raw.levelLog) ? raw.levelLog.slice(-LEVEL_LOG_LIMIT) : [],
    sessions: Array.isArray(raw.sessions) ? raw.sessions.slice(0, SESSION_LOG_LIMIT) : [],
    exams: Array.isArray(raw.exams) ? raw.exams.slice(0, EXAM_LOG_LIMIT) : [],
    lessons: isObj(raw.lessons) ? raw.lessons : {},
    lessonRun: isObj(raw.lessonRun) ? raw.lessonRun : null,
    daily: isObj(raw.daily) ? raw.daily : null,
    streak: isObj(raw.streak) ? { days: toInt(raw.streak.days), last: String(raw.streak.last || '') } : base.streak,
    session: isObj(raw.session) ? raw.session : null,
    createdAt: raw.createdAt || new Date(nowMs).toISOString()
  };
}

// ------------------------------------------------------------------
// 毎日のおすすめ
// ------------------------------------------------------------------
/** その人のいまのレベルに合ったレッスンを1つ選ぶ。まだ見ていないもの → レベルの帯に近いもの → 人と日付のハッシュの順 */
export function pickDailyLesson(progress, seed) {
  const band = levelBand(progress.level);
  const closeness = lessonBand => (lessonBand === band ? 0 : lessonBand === band + 1 ? 1 : lessonBand === band - 1 ? 2 : 3 + Math.abs(lessonBand - band));
  const ranked = ENGLISH_LESSONS
    .map(lesson => ({
      lesson,
      done: toInt(progress.lessons[lesson.id]?.done),
      near: closeness(lesson.band),
      mix: hash32(`${seed}:${lesson.id}`)
    }))
    .sort((a, b) => (Math.min(a.done, 1) - Math.min(b.done, 1)) || (a.near - b.near) || (a.done - b.done) || (a.mix - b.mix));
  return ranked.length ? ranked[0].lesson.id : null;
}

/** 日付が変わっていたら今日のおすすめを作る。作ったら true */
export function ensureEnglishDaily(progress, { uid, nowMs }) {
  const date = jstDateKey(nowMs);
  if (progress.daily && progress.daily.date === date) return false;
  const previous = progress.daily;
  // 前回のおすすめと交互に出す (初めての日はレッスン)。前回をクリアしていなければ、同じ種類をもう一度出す
  let kind = 'lesson';
  if (previous) kind = previous.cleared ? (previous.kind === 'lesson' ? 'test' : 'lesson') : previous.kind;
  const seed = `${uid}:${date}`;
  const lessonId = kind === 'lesson' ? pickDailyLesson(progress, seed) : null;
  progress.daily = {
    date,
    kind: lessonId || kind === 'test' ? kind : 'test',
    lessonId,
    cleared: false,
    clearedAt: null,
    attempts: 0,
    best: 0
  };
  return true;
}

function clearDaily(progress, nowMs, rewards, detail) {
  const daily = progress.daily;
  if (!daily || daily.cleared) return false;
  daily.cleared = true;
  daily.clearedAt = new Date(nowMs).toISOString();
  const yesterday = previousDateKey(daily.date);
  progress.streak = {
    days: progress.streak.last === yesterday ? progress.streak.days + 1 : progress.streak.last === daily.date ? progress.streak.days : 1,
    last: daily.date
  };
  progress.stats.dailyClears += 1;
  progress.stats.rateEarned += ENGLISH_DAILY_REWARD;
  rewards.push({ delta: ENGLISH_DAILY_REWARD, reason: `英会話 今日のおすすめクリア (${detail})` });
  return true;
}

// ------------------------------------------------------------------
// 出題
// ------------------------------------------------------------------
function randomPick(list, random) {
  return list[random(list.length)];
}

function shuffled(list, random) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** 通常テスト・毎日のテストで、いまの帯・1つ上・1つ下から出す割合 */
function bandWeights(band) {
  const weights = new Map([[band, 55], [band + 1, 25], [band - 1, 20]]);
  return [...weights].filter(([b]) => b >= 0 && b < ENGLISH_BANDS);
}

function weightedBand(weights, random) {
  const total = weights.reduce((sum, [, w]) => sum + w, 0);
  let roll = random(total);
  for (const [band, weight] of weights) {
    if (roll < weight) return band;
    roll -= weight;
  }
  return weights[0][0];
}

/**
 * 出す問題を選ぶ。試験はその帯だけから、なるべく種類をばらけさせる。
 * テストは帯の重み (いまの帯 55%・上 25%・下 20%) で選び、5問に1問は前に間違えた問題 (まだ取り返していないもの) を復習に出す
 */
export function pickEnglishQuestions(progress, { mode, count, random, examBand = null }) {
  const recentIds = new Set(progress.recent.slice(0, AVOID_RECENT).map(item => item.id));
  const chosen = [];
  const taken = new Set();
  const take = question => {
    chosen.push(question);
    taken.add(question.id);
  };
  const fresh = list => {
    const notRecent = list.filter(question => !taken.has(question.id) && !recentIds.has(question.id));
    return notRecent.length ? notRecent : list.filter(question => !taken.has(question.id));
  };

  if (mode === 'exam') {
    const pool = ENGLISH_QUESTIONS.filter(question => question.band === examBand);
    // 種類ごとに順番に1問ずつ取り、種類がばらけるようにする
    const byType = ENGLISH_TYPES.map(type => shuffled(fresh(pool.filter(question => question.type === type)), random));
    let round = 0;
    while (chosen.length < count && byType.some(list => list.length > round)) {
      byType.forEach(list => {
        if (chosen.length < count && list[round]) take(list[round]);
      });
      round += 1;
    }
    return shuffled(chosen, random);
  }

  const band = levelBand(progress.level);
  const reviewCount = count >= 3 ? Math.max(1, Math.floor(count / 5)) : 0;
  const reviewPool = Object.entries(progress.misses)
    .filter(([id, miss]) => !miss.fixed && QUESTION_BY_ID.has(id) && QUESTION_BY_ID.get(id).band <= band + 1)
    .map(([id]) => QUESTION_BY_ID.get(id));
  shuffled(fresh(reviewPool), random).slice(0, reviewCount).forEach(take);

  const weights = bandWeights(band);
  let guard = 0;
  while (chosen.length < count && guard++ < 200) {
    const targetBand = weightedBand(weights, random);
    const pool = fresh(ENGLISH_QUESTIONS.filter(question => question.band === targetBand));
    if (!pool.length) continue;
    // まだ出していない問題を優先する
    const unseen = pool.filter(question => !progress.qstat[question.id]);
    take(randomPick(unseen.length ? unseen : pool, random));
  }
  return shuffled(chosen, random);
}

/** 画面に音声の文を渡すときの軽い目くらまし (セッションIDとの XOR → base64)。開発者ツールで答えが丸見えにならない程度 */
export function maskText(text, key) {
  const data = Buffer.from(String(text), 'utf8');
  const keyBytes = Buffer.from(String(key), 'utf8');
  for (let i = 0; i < data.length; i++) data[i] ^= keyBytes[i % keyBytes.length];
  return data.toString('base64');
}

/** 1問ぶんの出題の形 (答えは入れない)。order は選択肢・タイルの並べ替え */
function publicQuestion(question, order, key, index) {
  const view = {
    i: index,
    type: question.type,
    band: question.band,
    scene: question.scene,
    prompt: question.prompt || ''
  };
  if (question.audio) view.audio = maskText(question.audio, key);
  if (question.dialog) view.dialog = question.dialog.map(turn => ({ s: turn.s, en: turn.en }));
  if (question.type === 'build') {
    const tiles = [...question.tiles, ...(question.extra || [])];
    view.tiles = order.map(n => tiles[n]);
    view.slots = question.tiles.length;
  } else {
    view.choices = order.map(n => question.choices[n]);
  }
  return view;
}

function questionOrder(question, random) {
  const size = question.type === 'build' ? question.tiles.length + (question.extra || []).length : question.choices.length;
  return shuffled([...Array(size).keys()], random);
}

function newId(nowMs, random) {
  return `${nowMs.toString(36)}${random(1e9).toString(36)}`;
}

function sessionView(session) {
  if (!session) return null;
  return {
    id: session.id,
    mode: session.mode,
    gate: session.gate || null,
    idx: session.idx,
    total: session.qids.length,
    correct: session.correct,
    streak: session.streak,
    startedAt: session.startedAt,
    results: session.results.map(result => ({ ok: result.ok })),
    questions: session.qids.map((id, index) => publicQuestion(QUESTION_BY_ID.get(id), session.orders[index], session.id, index))
  };
}

/** テスト・毎日のテスト・試験を始める。途中のものがあれば捨てる */
export function startEnglishSession(progress, { mode, count, nowMs, random }) {
  if (!['test', 'daily', 'exam'].includes(mode)) throw new EnglishError(400, '不明なテストです。');
  let total = clamp(toInt(count, 5), ENGLISH_TEST_MIN, ENGLISH_TEST_MAX);
  let examBand = null;
  let gate = null;
  if (mode === 'daily') {
    const daily = progress.daily;
    if (!daily || daily.kind !== 'test') throw new EnglishError(409, '今日のおすすめはテストではありません。');
    if (daily.cleared) throw new EnglishError(409, '今日のおすすめはクリア済みです。');
    total = ENGLISH_DAILY_TEST_COUNT;
    daily.attempts = toInt(daily.attempts) + 1;
  }
  if (mode === 'exam') {
    if (!progress.examReady) throw new EnglishError(403, `試験はレベル ${levelCap(progress.passedGate)} に届くと受けられます。`);
    gate = levelCap(progress.passedGate);
    examBand = clamp(gate / ENGLISH_GATE_STEP, 0, ENGLISH_BANDS - 1);
    total = ENGLISH_EXAM_COUNT;
  }
  const questions = pickEnglishQuestions(progress, { mode, count: total, random, examBand });
  if (!questions.length) throw new EnglishError(500, '問題を用意できませんでした。');
  const at = new Date(nowMs).toISOString();
  progress.session = {
    id: newId(nowMs, random),
    mode,
    gate,
    qids: questions.map(question => question.id),
    orders: questions.map(question => questionOrder(question, random)),
    idx: 0,
    correct: 0,
    streak: 0,
    results: [],
    reward: 0,
    levelStart: progress.level,
    startedAt: at,
    lastAt: at
  };
  return { payload: { session: sessionView(progress.session) } };
}

/** 選んだ答えが合っているか。build は並べた文字が正しい順と同じなら正解 (同じ単語が2枚あっても入れ替えは問わない) */
function gradeAnswer(question, order, body) {
  if (question.type === 'build') {
    const tiles = [...question.tiles, ...(question.extra || [])];
    const picked = Array.isArray(body.order) ? body.order.slice(0, 20).map(n => toInt(n, -1)) : [];
    if (picked.some(n => n < 0 || n >= order.length) || new Set(picked).size !== picked.length) {
      throw new EnglishError(400, '並べ方が正しくありません。');
    }
    const text = picked.map(n => tiles[order[n]]).join(' ');
    return { ok: text === question.tiles.join(' '), given: text };
  }
  const choice = toInt(body.choice, -1);
  if (choice < 0 || choice >= order.length) throw new EnglishError(400, '選択肢を選んでください。');
  return { ok: order[choice] === 0, given: question.choices[order[choice]] };
}

function answerReveal(question, order) {
  const reveal = { explain: question.explain || '' };
  if (question.audio) reveal.transcript = question.audio;
  if (question.type === 'build') reveal.answer = question.tiles.join(' ');
  else {
    reveal.answerIndex = order.indexOf(0);
    reveal.answer = question.choices[0];
  }
  return reveal;
}

/**
 * 1問に答える。index は解いている問題の番号 (順番どおりにしか答えられない)。
 * 通常テストの正解はその場で +50。最後の問題なら、毎日のテストのクリア・試験の合否を決めてセッションを閉じる
 */
export function answerEnglishQuestion(progress, { body, nowMs }) {
  const session = progress.session;
  if (!session || session.id !== String(body.sessionId || '')) throw new EnglishError(409, 'このテストはもう終わっています。');
  const index = toInt(body.index, -1);
  if (index !== session.idx) throw new EnglishError(409, 'この問題にはもう答えています。');
  const elapsed = nowMs - Date.parse(session.lastAt);
  if (elapsed < MIN_ANSWER_MS) throw new EnglishError(429, '解答が速すぎます。問題をよく聞いてから答えてください。');

  const question = QUESTION_BY_ID.get(session.qids[index]);
  if (!question) throw new EnglishError(500, '問題が見つかりません。');
  const order = session.orders[index];
  const { ok, given } = gradeAnswer(question, order, body);
  const rewards = [];

  // レベル: 同じ結果の続いた数 (勢い) を数えてから動かす
  session.streak = ok ? Math.max(0, session.streak) + 1 : Math.min(0, session.streak) - 1;
  const levelBefore = progress.level;
  const cap = levelCap(progress.passedGate);
  setLevel(progress, nextLevel(progress.level, {
    difficulty: questionDifficulty(question),
    correct: ok,
    k: session.mode === 'exam' ? K_EXAM : K_TEST,
    streak: Math.abs(session.streak),
    cap
  }));

  // 記録
  const stats = progress.stats;
  stats.answered += 1;
  if (ok) stats.correct += 1;
  stats.answerMs += Math.min(elapsed, 120000);
  bump(stats.byType, question.type, ok);
  bump(stats.byScene, question.scene, ok);
  bump(stats.byBand, String(question.band), ok);
  bump(progress.qstat, question.id, ok);
  if (ok) stats.bestCombo = Math.max(stats.bestCombo, session.streak);
  const atIso = new Date(nowMs).toISOString();
  if (!ok) {
    const miss = progress.misses[question.id] || { n: 0 };
    progress.misses[question.id] = { n: toInt(miss.n) + 1, at: atIso, fixed: false };
  } else if (progress.misses[question.id]) {
    progress.misses[question.id] = { ...progress.misses[question.id], fixed: true };
  }
  trimMisses(progress);
  progress.recent.unshift({ id: question.id, t: question.type, s: question.scene, b: question.band, ok, ms: Math.min(elapsed, 120000), at: atIso, m: session.mode });
  progress.recent.length = Math.min(progress.recent.length, RECENT_LIMIT);

  if (ok) session.correct += 1;
  if (ok && session.mode === 'test') {
    session.reward += ENGLISH_CORRECT_REWARD;
    stats.rateEarned += ENGLISH_CORRECT_REWARD;
    rewards.push({ delta: ENGLISH_CORRECT_REWARD, reason: '英会話テスト 正解' });
  }
  session.results.push({ ok, ms: Math.min(elapsed, 120000) });
  session.idx += 1;
  session.lastAt = atIso;

  const result = {
    index,
    ok,
    given,
    ...answerReveal(question, order),
    combo: Math.max(0, session.streak),
    levelBefore: round4(levelBefore),
    levelAfter: progress.level,
    reward: ok && session.mode === 'test' ? ENGLISH_CORRECT_REWARD : 0
  };

  let summary = null;
  if (session.idx >= session.qids.length) summary = finishSession(progress, session, nowMs, rewards);
  return { rewards, rebuild: Boolean(summary), payload: { answer: result, summary, session: summary ? null : { id: session.id, idx: session.idx } } };
}

function finishSession(progress, session, nowMs, rewards) {
  const total = session.qids.length;
  const summary = {
    mode: session.mode,
    total,
    correct: session.correct,
    levelFrom: round4(session.levelStart),
    levelTo: progress.level,
    reward: session.reward,
    dailyCleared: false,
    dailyReward: 0,
    exam: null
  };
  if (session.mode === 'test') progress.stats.tests += 1;
  if (session.mode === 'daily') {
    progress.stats.tests += 1;
    const daily = progress.daily;
    if (daily) daily.best = Math.max(toInt(daily.best), session.correct);
    if (session.correct >= ENGLISH_DAILY_TEST_PASS && clearDaily(progress, nowMs, rewards, `テスト ${session.correct}/${total}`)) {
      summary.dailyCleared = true;
      summary.dailyReward = ENGLISH_DAILY_REWARD;
    }
  }
  if (session.mode === 'exam') {
    const passed = session.correct >= ENGLISH_EXAM_PASS;
    progress.stats.exams += 1;
    if (passed) {
      progress.stats.examsPassed += 1;
      progress.passedGate = session.gate;
      progress.examReady = false;
      setLevel(progress, Math.max(progress.level, session.gate) + BREAKTHROUGH_BONUS);
      summary.levelTo = progress.level;
    }
    progress.exams.unshift({ gate: session.gate, correct: session.correct, total, passed, at: new Date(nowMs).toISOString() });
    progress.exams.length = Math.min(progress.exams.length, EXAM_LOG_LIMIT);
    summary.exam = { gate: session.gate, passed, need: ENGLISH_EXAM_PASS, nextCap: levelCap(progress.passedGate) };
  }
  pushLevelLog(progress, nowMs, session.mode, session.levelStart);
  progress.sessions.unshift({
    mode: session.mode, total, correct: session.correct,
    from: round4(session.levelStart), to: progress.level,
    rate: session.reward + summary.dailyReward,
    gate: session.gate || null,
    at: new Date(nowMs).toISOString()
  });
  progress.sessions.length = Math.min(progress.sessions.length, SESSION_LOG_LIMIT);
  progress.session = null;
  return summary;
}

function trimMisses(progress) {
  const entries = Object.entries(progress.misses);
  if (entries.length <= MISS_LIMIT) return;
  // 取り返した古いものから消す
  entries.sort((a, b) => (Number(b[1].fixed) - Number(a[1].fixed)) || String(a[1].at).localeCompare(String(b[1].at)));
  entries.slice(0, entries.length - MISS_LIMIT).forEach(([id]) => delete progress.misses[id]);
}

export function abandonEnglishSession(progress, { body }) {
  if (progress.session && progress.session.id === String(body.sessionId || '')) progress.session = null;
  return { payload: {} };
}

// ------------------------------------------------------------------
// レッスン (動画)
// ------------------------------------------------------------------
export function lessonMinWatchMs(lesson) {
  return Math.max(LESSON_MIN_MS, Math.round(englishLessonEstimateMs(lesson) * LESSON_MIN_RATIO));
}

export function startEnglishLesson(progress, { body, nowMs, random }) {
  const lesson = LESSON_BY_ID.get(String(body.lessonId || ''));
  if (!lesson) throw new EnglishError(404, 'レッスンが見つかりません。');
  const at = new Date(nowMs).toISOString();
  progress.lessonRun = { id: newId(nowMs, random), lessonId: lesson.id, startedAt: at };
  const record = progress.lessons[lesson.id] || {};
  progress.lessons[lesson.id] = { views: toInt(record.views) + 1, done: toInt(record.done), first: record.first || null, last: record.last || null };
  return { payload: { run: { id: progress.lessonRun.id, lessonId: lesson.id, minMs: lessonMinWatchMs(lesson) } } };
}

/** 最後まで見た。始めてから見込みの長さの 6 割より早いと受け付けない。初めて見終えたらレベルを少し上げる */
export function finishEnglishLesson(progress, { body, nowMs }) {
  const run = progress.lessonRun;
  if (!run || run.id !== String(body.runId || '') || run.lessonId !== String(body.lessonId || '')) {
    throw new EnglishError(409, 'このレッスンの再生は記録されていません。もう一度再生してください。');
  }
  const lesson = LESSON_BY_ID.get(run.lessonId);
  const elapsed = nowMs - Date.parse(run.startedAt);
  if (!lesson || elapsed > LESSON_RUN_TTL_MS) throw new EnglishError(409, '再生から時間が経ちすぎました。もう一度再生してください。');
  if (elapsed < lessonMinWatchMs(lesson)) throw new EnglishError(409, '最後まで見てから完了してください。');

  const rewards = [];
  const atIso = new Date(nowMs).toISOString();
  const record = progress.lessons[lesson.id] || { views: 1, done: 0 };
  const firstTime = toInt(record.done) === 0;
  progress.lessons[lesson.id] = { views: Math.max(1, toInt(record.views)), done: toInt(record.done) + 1, first: record.first || atIso, last: atIso };
  progress.lessonRun = null;
  progress.stats.lessonsDone += 1;

  const levelBefore = progress.level;
  if (firstTime) {
    setLevel(progress, nextLevel(progress.level, {
      difficulty: lesson.band * 10 + 5, correct: true, k: K_LESSON, cap: levelCap(progress.passedGate)
    }));
  }
  let dailyCleared = false;
  const daily = progress.daily;
  if (daily && daily.kind === 'lesson' && daily.lessonId === lesson.id && !daily.cleared) {
    dailyCleared = clearDaily(progress, nowMs, rewards, `レッスン「${lesson.titleJa}」`);
  }
  pushLevelLog(progress, nowMs, 'lesson', levelBefore);
  return {
    rewards,
    rebuild: rewards.length > 0,
    payload: {
      lessonDone: {
        lessonId: lesson.id,
        firstTime,
        levelBefore: round4(levelBefore),
        levelAfter: progress.level,
        dailyCleared,
        dailyReward: dailyCleared ? ENGLISH_DAILY_REWARD : 0
      }
    }
  };
}

// ------------------------------------------------------------------
// 画面に返す形
// ------------------------------------------------------------------
function reviewList(progress) {
  return Object.entries(progress.misses)
    .filter(([id, miss]) => !miss.fixed && QUESTION_BY_ID.has(id))
    .sort((a, b) => String(b[1].at).localeCompare(String(a[1].at)))
    .slice(0, REVIEW_SHOW_LIMIT)
    .map(([id, miss]) => {
      const question = QUESTION_BY_ID.get(id);
      return {
        type: question.type,
        scene: question.scene,
        band: question.band,
        prompt: question.prompt || '',
        audio: question.audio || '',
        dialog: question.dialog ? question.dialog.map(turn => turn.en).join(' / ') : '',
        answer: question.type === 'build' ? question.tiles.join(' ') : question.choices[0],
        explain: question.explain || '',
        n: toInt(miss.n),
        at: miss.at || null
      };
    });
}

export function englishStatusView(progress, { nowMs, score, username }) {
  const cap = levelCap(progress.passedGate);
  const daily = progress.daily ? { ...progress.daily } : null;
  if (daily && daily.lessonId) {
    const lesson = LESSON_BY_ID.get(daily.lessonId);
    daily.lesson = lesson ? { id: lesson.id, title: lesson.title, titleJa: lesson.titleJa, band: lesson.band, scene: lesson.scene } : null;
  }
  const bankByBand = Array.from({ length: ENGLISH_BANDS }, (_, band) => ENGLISH_QUESTIONS.filter(question => question.band === band).length);
  return {
    me: username,
    score,
    now: new Date(nowMs).toISOString(),
    rules: {
      correctReward: ENGLISH_CORRECT_REWARD,
      dailyReward: ENGLISH_DAILY_REWARD,
      testMin: ENGLISH_TEST_MIN,
      testMax: ENGLISH_TEST_MAX,
      dailyCount: ENGLISH_DAILY_TEST_COUNT,
      dailyPass: ENGLISH_DAILY_TEST_PASS,
      examCount: ENGLISH_EXAM_COUNT,
      examPass: ENGLISH_EXAM_PASS,
      gateStep: ENGLISH_GATE_STEP
    },
    level: {
      value: progress.level,
      display: displayLevel(progress.level),
      peak: displayLevel(progress.peakLevel),
      band: levelBand(progress.level),
      cap,
      passedGate: progress.passedGate,
      examReady: progress.examReady,
      atCap: progress.level >= cap - 1e-9
    },
    daily,
    streak: progress.streak,
    stats: progress.stats,
    qstatCount: Object.keys(progress.qstat).length,
    recent: progress.recent.slice(0, 30),
    levelLog: progress.levelLog,
    sessions: progress.sessions.slice(0, 20),
    exams: progress.exams.slice(0, 10),
    lessons: progress.lessons,
    review: reviewList(progress),
    session: sessionView(progress.session),
    bank: { total: ENGLISH_QUESTIONS.length, byBand: bankByBand },
    createdAt: progress.createdAt
  };
}

export function englishContentCounts() {
  return { lessons: ENGLISH_LESSONS.length, questions: ENGLISH_QUESTIONS.length };
}
