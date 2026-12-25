// 言語化 (65.0〜) のルールと計算。設計書は docs/verbal-design.md。
//   Firestore には触れない純粋な関数だけを置く (index.js の verbal がトランザクションの中で呼ぶ)。
//   状態は verbal_state/{uid} の1文書 (normalizeVerbalState の形)。
//   「言語化力」は実力の指標で、アプリのレート (通貨) とは別物。通貨は練習の XP から払う (1日の上限は英会話と合わせて RATE_DAILY_CAP)。
//   1回の練習: 書く (write) → 読み手の反応、AI が無ければ自分で点検 (check) → 書き直す (fix) → 見比べる (compare) → 終わり。
//   見本と問いの答えは、見比べる段まで画面に渡さない (先に見ると、自分で考える練習にならない)。

import { QUIZ_BOX_DAYS, jstDay, levelFromXp, rateToday, weekKey } from './english.js';
import { FEATURES, describeFigure, makeFigureTask } from './verbal-figures.js';
import {
  EXERCISES, EXPLAINS, EX_KEYS, FEELING_SETS, LEVELS, OPINIONS, OPINION_CHECKS, PASSAGES, WORDS, maxChars
} from './verbal-tasks.js';

export class VerbalError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const DAY = 86400000;
const MAX_LOG = 60;
const MAX_MEASURES = 1500;
const MAX_WORDS = 300;

export const XP = {
  first: 20, second: 20, sessionsPerDay: 3,   // 1回目 + 書き直しで 40。XP が付くのは1日3回まで
  word: 5, wordsPerSession: 2,
  quiz: 2, quizPerDay: 3,
  read: 10, readsPerDay: 3,
  weekBonus: 50
};
export const XP_LABELS = { session: '練習', word: '言葉の保存', quiz: '言葉クイズ', read: '読み手', weekBonus: '週の目標達成' };

export const AI_SESSIONS_PER_DAY = 12;
export const CONVEYED = 0.75;                 // これ以上なら「伝わった」と数える (予想との照らし合わせ・難しさの上げ下げ)
const CLEAR = 0.95;                           // これ以上なら、書き直しの目標を「短くする」に変える
const LOW = 0.35;
const STREAK = 3;                             // 難しさは、同じ側の結果が3回続いたら1つ動かす
const ALPHA = 0.2;
const REDO_BELOW = 0.5;
const REDO_DAYS = 14;
export const GOAL_DEFAULT = 3;
export const SAYS = { 2: '伝わる', 1: '五分五分', 0: '自信がない' };

const iso = ms => new Date(ms).toISOString();
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const round3 = x => Math.round(x * 1000) / 1000;

function shuffle(random, list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
const newId = (prefix, nowMs, random) => `${prefix}${nowMs.toString(36)}${Math.floor(random() * 1e6).toString(36)}`;

// ---------------------------------------------------------------
// 1. 状態
// ---------------------------------------------------------------
export function emptyState(username, nowMs) {
  return {
    v: 1,
    username,
    startedAt: iso(nowMs),
    settings: { weeklyGoal: GOAL_DEFAULT },
    xp: 0,
    xpLog: [],
    exs: {},            // 種目 → { level, n: 終えた回数, up / down: 続いた回数, no: 最後に終えたときの通し番号, lastAt, lastKind }
    measures: [],       // { at, ex, level, v } AI が読んだ、初めてのお題の1回目だけ
    calib: [],          // { at, say, v } 送る前の予想と、読み手に伝わった割合
    seen: {},           // お題の id → { at, v }
    redo: [],           // { id, ex, v, due } うまく伝わらなかったお題。2週間後にもう一度出す
    words: [],          // 自分で保存した言葉 { id, word, yomi, mean, scene, at }
    boxes: {},          // 言葉の id → { b, due, at }
    quiz: null,
    quizDay: null,
    reading: null,
    readDay: null,
    reader: { n: 0, ok: 0 },
    workDay: null,
    aiDay: null,
    week: { key: weekKey(nowMs), sessions: 0, bonus: false },
    weeks: [],
    sessionsTotal: 0,
    lastEx: null,
    current: null,
    log: [],
    rate: null
  };
}

export function normalizeVerbalState(doc, username, nowMs) {
  const base = emptyState(username, nowMs);
  if (!doc || typeof doc !== 'object') return base;
  const state = { ...base, ...doc, settings: { ...base.settings, ...(doc.settings || {}) } };
  ['xpLog', 'measures', 'calib', 'redo', 'words', 'weeks', 'log'].forEach(k => { if (!Array.isArray(state[k])) state[k] = []; });
  ['exs', 'seen', 'boxes'].forEach(k => { if (!state[k] || typeof state[k] !== 'object') state[k] = {}; });
  if (!state.reader || typeof state.reader !== 'object') state.reader = { n: 0, ok: 0 };
  const key = weekKey(nowMs);
  if (!state.week || state.week.key !== key) {
    if (state.week && state.week.key) state.weeks = [...state.weeks, { key: state.week.key, sessions: state.week.sessions || 0, goal: goalOf(state) }].slice(-104);
    state.week = { key, sessions: 0, bonus: false };
  }
  return state;
}

export function goalOf(state) {
  return clamp(Math.round(Number(state.settings.weeklyGoal)) || GOAL_DEFAULT, 2, 7);
}

function exOf(state, ex) {
  state.exs[ex] = { level: 1, n: 0, up: 0, down: 0, no: 0, lastAt: null, lastKind: null, ...(state.exs[ex] || {}) };
  return state.exs[ex];
}

const countToday = (entry, nowMs) => (entry && entry.day === jstDay(nowMs) ? Number(entry.count) || 0 : 0);
const bumpToday = (entry, nowMs) => ({ day: jstDay(nowMs), count: countToday(entry, nowMs) + 1 });

function addXp(state, key, amount, nowMs) {
  if (!(amount > 0)) return 0;
  state.xp += amount;
  state.xpLog = [{ at: iso(nowMs), key, amount }, ...state.xpLog].slice(0, MAX_LOG);
  return amount;
}

// ---------------------------------------------------------------
// 2. 言語化力 (設計書 5章)。measures から毎回計算し直す
// ---------------------------------------------------------------
/** 難しさと伝わった割合 → 1回の出来 (0〜3000) */
export const performance = (level, v) => 1000 * (level - 1) + 1000 * clamp(v, 0, 1);

/** 種目ごとの指数移動平均。5種目がそろってから、その平均を言語化力とする (そろう前は種目が増えるたびに平均が跳ぶため) */
export function replayPower(measures) {
  const ratings = Object.fromEntries(EX_KEYS.map(k => [k, null]));
  const counts = Object.fromEntries(EX_KEYS.map(k => [k, 0]));
  const history = [];
  const total = () => {
    const list = EX_KEYS.map(k => ratings[k]);
    return list.some(x => x == null) ? null : Math.round(list.reduce((a, b) => a + b, 0) / list.length);
  };
  for (const m of measures) {
    if (!EX_KEYS.includes(m.ex)) continue;
    const p = performance(m.level, m.v);
    if (!counts[m.ex]) ratings[m.ex] = p;
    else ratings[m.ex] += (counts[m.ex] < 5 ? ALPHA * 2 : ALPHA) * (p - ratings[m.ex]);
    counts[m.ex] += 1;
    if (total() != null) history.push({ at: m.at, ex: m.ex, total: total() });
  }
  return { ratings: Object.fromEntries(EX_KEYS.map(k => [k, ratings[k] == null ? null : Math.round(ratings[k])])), counts, history, total: total() };
}

/** 6つから1つを選ぶ読み手の結果。ps は6つの確率、当てずっぽう (1/6) を0、確信を1とする */
export function choiceRead(ps, target) {
  const chance = 1 / ps.length;
  const best = Math.max(...ps);
  return {
    by: 'ai',
    v: round3(clamp((ps[target] - chance) / (1 - chance), 0, 1)),
    hit: ps[target] === best && ps.filter(p => p === best).length === 1,
    p: ps.map(round3)
  };
}

/** 問いに答える読み手の結果。got は 0 = 正しい答え、1・2 = ちがう答え、-1 = 書いていない */
export function answerRead(got, question = '') {
  return { by: 'ai', v: round3(got.filter(g => g === 0).length / got.length), got, question };
}

/** 組み立ての点検の結果 (意見) */
export function checkRead(checks, question = '') {
  return { by: 'ai', v: round3(checks.filter(Boolean).length / checks.length), checks, question };
}

// ---------------------------------------------------------------
// 3. お題
// ---------------------------------------------------------------
const BANKS = { summary: PASSAGES, explain: EXPLAINS, opinion: OPINIONS };
const FEELINGS = FEELING_SETS.flatMap(set => set.words.map((word, index) => ({ id: `${set.id}:${word.word}`, level: set.level, set, index })));
const promptsOf = ex => (ex === 'feeling' ? FEELINGS : BANKS[ex] || []);
const findPrompt = (ex, id) => promptsOf(ex).find(p => p.id === id) || null;

/** 今日の練習: 初めは5種目を順に1回ずつ。そのあとは、間が空いたもの・低いものほど先に。同じ種目は続けない */
export function plan(state) {
  const fresh = EX_KEYS.find(k => !exOf(state, k).n);
  if (fresh) return { ex: fresh, why: 'まだやっていない練習です' };
  const { ratings } = replayPower(state.measures);
  const top = Math.max(0, ...EX_KEYS.map(k => ratings[k] ?? 0));
  const [best] = EX_KEYS.filter(k => k !== state.lastEx)
    .map(k => ({ k, ago: state.sessionsTotal - exOf(state, k).no, gap: ratings[k] == null ? 0 : (top - ratings[k]) / 500 }))
    .sort((a, b) => b.ago + b.gap - a.ago - a.gap || EX_KEYS.indexOf(a.k) - EX_KEYS.indexOf(b.k));
  return { ex: best.k, why: best.gap > best.ago ? 'いちばん伸びしろのある練習です' : 'しばらくやっていない練習です' };
}

/** 固定のお題から1つ選ぶ: 2週間たったやり直し (2回は続けない) → まだ出していないもの → いちばん前に出したもの。測定に使うのは初めてのお題だけ */
function pickPrompt(state, ex, level, nowMs, random) {
  const redo = state.redo.find(r => r.ex === ex && Date.parse(r.due) <= nowMs && findPrompt(ex, r.id));
  if (redo && exOf(state, ex).lastKind !== 'redo') return { kind: 'redo', prompt: findPrompt(ex, redo.id) };
  const list = promptsOf(ex).filter(p => p.level === level);
  let fresh = list.filter(p => !state.seen[p.id]);
  if (fresh.length) {
    if (ex === 'feeling') {
      // 同じ6つの言葉が続かないように、いちばん長く使っていない組から選ぶ
      const used = set => Math.max(0, ...set.words.map(w => Date.parse((state.seen[`${set.id}:${w.word}`] || {}).at || 0) || 0));
      const oldest = Math.min(...fresh.map(p => used(p.set)));
      fresh = fresh.filter(p => used(p.set) === oldest);
    }
    return { kind: 'new', prompt: fresh[Math.floor(random() * fresh.length)] };
  }
  const at = p => Date.parse(state.seen[p.id].at) || 0;
  return { kind: 'again', prompt: [...list].sort((a, b) => at(a) - at(b))[0] };
}

/** セッションのお題の中身。図形はセッションの中に、ほかはお題集にある */
function sourceOf(s) {
  if (s.ex === 'figure') return s.figure && Array.isArray(s.figure.items) ? s.figure : null;
  const p = findPrompt(s.ex, s.promptId);
  if (!p) return null;
  if (s.ex !== 'feeling') return p;
  return { word: p.set.words[p.index], words: s.order.map(i => p.set.words[i]), target: s.order.indexOf(p.index), setId: p.set.id };
}

const modelOf = s => (s.ex === 'feeling' ? sourceOf(s).word.model : sourceOf(s).model);
const titleOf = s => (s.ex === 'figure' ? '図形' : s.ex === 'feeling' ? sourceOf(s).word.word : sourceOf(s).title);

// ---------------------------------------------------------------
// 4. 1回の練習
// ---------------------------------------------------------------
export function startSession(state, { ex = '', nowMs, random = Math.random }) {
  if (state.current && state.current.first && sourceOf(state.current)) throw new VerbalError(409, '途中の練習があります。続けるか、やめてから始めてください。');
  const key = ex || plan(state).ex;
  if (!EX_KEYS.includes(key)) throw new VerbalError(400, 'その練習はありません。');
  const { level } = exOf(state, key);
  const base = {
    id: newId('v', nowMs, random), ex: key, level, kind: 'new', promptId: null, startedAt: iso(nowMs),
    stage: 'write', first: null, second: null, goal: null, coach: null, moved: 0, wordsSaved: []
  };
  if (key === 'figure') state.current = { ...base, figure: makeFigureTask(level, random) };
  else {
    const { kind, prompt } = pickPrompt(state, key, level, nowMs, random);
    state.current = { ...base, kind, level: prompt.level, promptId: prompt.id };
    if (key === 'feeling') state.current.order = shuffle(random, prompt.set.words.map((_, i) => i));
  }
  return state.current;
}

export function requireSession(state, sessionId) {
  const s = state.current;
  if (!s || s.id !== sessionId || !sourceOf(s)) throw new VerbalError(409, '練習が見つかりません。最初からやり直してください。');
  return s;
}

/** 字数 (空白と改行は数えない)。画面側の数え方と同じにする */
export const lengthOf = text => [...String(text || '').replace(/\s/g, '')].length;

export function cleanText(text) {
  return String(text || '').slice(0, 2000).replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\n]/gu, ' ').replace(/\n{2,}/g, '\n').trim();
}

export function limitsOf(s, n) {
  const max = maxChars(s.ex, s.level);
  return { min: EXERCISES[s.ex].min, max: n === 2 && s.goal ? s.goal.max : max };
}

/** 気持ちの練習で使えない書き方 (6つの言葉と、その言いかえ) */
const bannedOf = s => (s.ex === 'feeling' ? [...new Set(sourceOf(s).words.flatMap(w => w.stems))] : []);

/** 送れない理由 (無ければ '') */
export function textProblem(text, { min, max, ban = [], before = '' }) {
  const n = lengthOf(text);
  if (n < min) return `短すぎます。${min}字以上で書いてください (いま${n}字)。`;
  if (n > max) return `${max}字までにしてください (いま${n}字)。`;
  const chars = [...text.replace(/\s/g, '')];
  const japanese = chars.filter(c => /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}ー、。]/u.test(c)).length;
  if (new Set(chars).size < 6 || japanese < n / 2) return '読んで分かる日本語の文にしてください。';
  const used = ban.find(b => text.includes(b));
  if (used) return `「${used}」は使えません。気持ちの名前を出さずに書いてください。`;
  if (before && before.replace(/\s/g, '') === text.replace(/\s/g, '')) return '1回目と同じ文です。読み手が迷ったところを、1つ変えてみてください。';
  return '';
}

/** 送られた文を確かめる。返り値の ai は、AI に読ませてよいか (1日の上限) */
export function prepareAttempt(state, { sessionId, n, text, nowMs }) {
  const s = requireSession(state, sessionId);
  if (n !== 1 && n !== 2) throw new VerbalError(400, '何回目の文かが正しくありません。');
  if (s.stage !== (n === 1 ? 'write' : 'fix')) throw new VerbalError(409, 'この文はもう送られています。画面を開き直してください。');
  const clean = cleanText(text);
  const problem = textProblem(clean, { ...limitsOf(s, n), ban: bannedOf(s), before: n === 2 ? s.first.text : '' });
  if (problem) throw new VerbalError(400, problem);
  const ai = n === 1 ? countToday(state.aiDay, nowMs) < AI_SESSIONS_PER_DAY : Boolean(s.first.read && s.first.read.by === 'ai');
  return { session: s, source: sourceOf(s), text: clean, ai };
}

function moveLevel(e, v) {
  e.up = v >= CONVEYED ? e.up + 1 : 0;
  e.down = v < LOW ? e.down + 1 : 0;
  const step = e.up >= STREAK && e.level < 3 ? 1 : e.down >= STREAK && e.level > 1 ? -1 : 0;
  if (step) { e.level += step; e.up = 0; e.down = 0; }
  return step;
}

/** 書き直しの目標。ぜんぶ伝わっていたら、同じ内容を短くする (見本の長さより短くはしない) */
function goalAfter(s) {
  const { min, max } = limitsOf(s, 1);
  if (s.first.read.v < CLEAR || (s.ex === 'opinion' && s.first.read.question)) return { kind: 'fix', max };
  const len = lengthOf(s.first.text);
  const shorter = Math.max(min, Math.floor((len * 0.75) / 5) * 5, Math.ceil(lengthOf(modelOf(s)) / 5) * 5);
  return shorter <= len * 0.9 ? { kind: 'shorter', max: shorter } : { kind: 'free', max };
}

/** 1回目を読み終えたとき: 測定・難しさ・予想との照らし合わせは、ここで記録する (途中でやめても残る) */
function afterFirstRead(state, s, nowMs) {
  const { read, say } = s.first;
  const at = iso(nowMs);
  if (s.promptId) state.seen[s.promptId] = { at, v: read.v };
  if (read.by === 'ai') {
    if (s.kind === 'new') state.measures = [...state.measures, { at, ex: s.ex, level: s.level, v: read.v }].slice(-MAX_MEASURES);
    if (say != null) state.calib = [...state.calib, { at, say, v: read.v }].slice(-120);
  }
  if (s.kind === 'new') s.moved = moveLevel(exOf(state, s.ex), read.v);
  s.goal = goalAfter(s);
  s.stage = 'fix';
}

/** 1回目・2回目の文を記録する。read は AI の読み手の結果 (使えなかったときは null → 1回目は自分で点検) */
export function recordAttempt(state, { sessionId, n, text, say = null, read = null, coach = null, nowMs }) {
  const { session: s, text: clean } = prepareAttempt(state, { sessionId, n, text, nowMs });
  if (n === 2) {
    s.second = { text: clean, read };
    s.coach = coach;
    s.stage = 'compare';
    return s;
  }
  s.first = { text: clean, read, say: Object.hasOwn(SAYS, String(say)) ? Number(say) : null };
  if (s.promptId) {
    s.before = (state.seen[s.promptId] || {}).v ?? null;
    state.seen[s.promptId] = { at: iso(nowMs), v: null };
    state.redo = state.redo.filter(r => r.id !== s.promptId);
  }
  if (read) {
    state.aiDay = bumpToday(state.aiDay, nowMs);
    afterFirstRead(state, s, nowMs);
  } else s.stage = 'check';
  return s;
}

/** 自分で点検する項目 (AI の読み手が使えないとき) */
export function checklistOf(s) {
  const src = sourceOf(s);
  if (s.ex === 'figure') return src.needs.map(k => ({ label: `${FEATURES[k]}を書いた`, tip: `${FEATURES[k]}が書かれていないと、1つに決まりません。` }));
  if (s.ex === 'feeling') {
    return [
      { label: '何が起きたかが、場面として目に浮かぶ', tip: 'いつ・どこで・だれと・何が、のうち足りないものを1つ足してみてください。' },
      { label: '体の反応か、思わずした行動がある', tip: '手・足・目・声・息のどれかが、そのときどうなったかを書いてみてください。' },
      { label: `「${src.word.near}」と読みちがえられない`, tip: `「${src.word.word}」は${src.word.mean}気持ち。そのとき頭に浮かんだ考えを書くと、区別がつきます。` }
    ];
  }
  if (s.ex === 'opinion') return OPINION_CHECKS.map(c => ({ label: c.label, tip: c.key === 'counter' ? `「${src.counter}」と言う人に、何と答えますか？` : c.ask }));
  return src.questions.map(q => ({ label: `「${q.ask}」に、この文だけで答えられる`, tip: q.ask }));
}

export function recordSelfCheck(state, { sessionId, checks, nowMs }) {
  const s = requireSession(state, sessionId);
  if (s.stage !== 'check') throw new VerbalError(409, 'いまは点検の番ではありません。画面を開き直してください。');
  const list = checklistOf(s).map((_, i) => Boolean((checks || [])[i]));
  s.first.read = { by: 'self', v: round3(list.filter(Boolean).length / list.length), checks: list };
  afterFirstRead(state, s, nowMs);
  return s;
}

/** 書き直しをせずに見比べへ進む */
export function skipSecond(state, { sessionId }) {
  const s = requireSession(state, sessionId);
  if (s.stage !== 'fix') throw new VerbalError(409, 'いまは進めません。画面を開き直してください。');
  s.stage = 'compare';
  return s;
}

export function finishSession(state, { sessionId, nowMs }) {
  const s = requireSession(state, sessionId);
  if (s.stage !== 'compare') throw new VerbalError(409, 'まだ終わっていません。画面を開き直してください。');
  const xp = [];
  const give = (key, amount) => { if (addXp(state, key, amount, nowMs)) xp.push({ key, amount }); };
  if (countToday(state.workDay, nowMs) < XP.sessionsPerDay) give('session', XP.first + (s.second ? XP.second : 0));
  state.workDay = bumpToday(state.workDay, nowMs);

  const e = exOf(state, s.ex);
  state.sessionsTotal += 1;
  Object.assign(e, { n: e.n + 1, no: state.sessionsTotal, lastAt: iso(nowMs), lastKind: s.kind });
  state.lastEx = s.ex;
  state.week.sessions += 1;
  if (!state.week.bonus && state.week.sessions >= goalOf(state)) {
    state.week.bonus = true;
    give('weekBonus', XP.weekBonus);
  }
  const v1 = s.first.read.v;
  if (s.promptId && s.kind !== 'redo' && v1 < REDO_BELOW) state.redo = [...state.redo, { id: s.promptId, ex: s.ex, v: v1, due: iso(nowMs + REDO_DAYS * DAY) }].slice(-40);
  const entry = {
    at: iso(nowMs), ex: s.ex, level: s.level, title: titleOf(s), kind: s.kind, by: s.first.read.by,
    v1, v2: s.second && s.second.read ? s.second.read.v : null, before: s.kind === 'new' ? null : s.before ?? null
  };
  // 気持ちの文は私的な内容になりやすく、図形の文は図が無いと読み返せないので、どちらも残さない
  if (BANKS[s.ex]) entry.text = (s.second || s.first).text;
  state.log = [entry, ...state.log].slice(0, MAX_LOG);
  state.current = null;
  return { xp, moved: s.moved, level: e.level, ex: s.ex, weekDone: xp.some(x => x.key === 'weekBonus'), kind: s.kind, before: entry.before, v1, v2: entry.v2, by: entry.by };
}

// ---------------------------------------------------------------
// 5. 画面に渡す形 (見本・問いの答えは見比べる段まで渡さない)
// ---------------------------------------------------------------
const publicItems = items => items.map(it => ({ prims: it.prims }));
const publicWord = w => ({ word: w.word, mean: w.mean });

function publicPrompt(s, src) {
  if (s.ex === 'figure') return { items: publicItems(src.items), target: src.target };
  if (s.ex === 'feeling') return { words: src.words.map(publicWord), target: src.target, ban: bannedOf(s) };
  if (s.ex === 'summary') return { title: src.title, text: src.text };
  if (s.ex === 'explain') return { title: src.title, to: src.to };
  return { title: src.title, side: src.side || null };
}

/** 書き直しの手がかり (3つまで)。どこが伝わらなかったかだけを言い、書き直しの例は出さない */
export function hintsOf(s) {
  const src = sourceOf(s);
  const { read } = s.first;
  if (!read) return [];
  if (read.by === 'self') return checklistOf(s).filter((_, i) => !read.checks[i]).slice(0, 3).map(c => ({ t: 'tip', text: c.tip }));
  if (s.ex === 'figure' || s.ex === 'feeling') {
    const rivals = read.p.map((p, i) => ({ p, i })).filter(x => x.i !== src.target && x.p >= 0.08).sort((a, b) => b.p - a.p).slice(0, 2);
    if (s.ex === 'figure') return rivals.map(({ p, i }) => ({ t: 'figure', i, p, diff: src.items[i].diff.map(k => FEATURES[k]) }));
    return rivals.map(({ p, i }) => ({ t: 'word', p, ...publicWord(src.words[i]) }));
  }
  if (s.ex === 'opinion') {
    const missing = OPINION_CHECKS.filter((_, i) => !read.checks[i]).map(c => (c.key === 'counter' ? { t: 'counter', label: c.label, text: src.counter } : { t: 'check', label: c.label, ask: c.ask }));
    return read.question ? [...missing.slice(0, 2), { t: 'question', text: read.question }] : missing.slice(0, 3);
  }
  const missed = src.questions.map((q, i) => ({ q, got: read.got[i] })).filter(x => x.got !== 0)
    .map(({ q, got }) => ({ t: 'ask', ask: q.ask, took: got > 0 ? q.wrong[got - 1] : null }));
  return [...missed, ...(read.question ? [{ t: 'question', text: read.question }] : [])].slice(0, 3);
}

function compareOf(s, src) {
  const out = { model: modelOf(s), coach: s.coach ? { good: s.coach.good, next: s.coach.next } : null, words: (s.coach ? s.coach.words : []).map((w, i) => ({ ...w, saved: s.wordsSaved.includes(i) })) };
  const both = pick => [s.first, s.second].map(a => (a && a.read ? pick(a.read) : null));
  if (s.ex === 'figure') out.needs = src.needs.map(k => FEATURES[k]);
  else if (s.ex === 'feeling') out.near = publicWord(src.words.find(w => w.word === src.word.near));
  else if (s.ex === 'opinion') out.rows = OPINION_CHECKS.map((c, i) => ({ label: c.label, ok: both(r => Boolean(r.checks && r.checks[i])) }));
  else out.rows = src.questions.map((q, i) => ({ label: q.ask, right: q.right, ok: both(r => (r.got ? r.got[i] === 0 : Boolean(r.checks && r.checks[i]))) }));
  return out;
}

const publicRead = r => (r ? { by: r.by, v: r.v, hit: r.hit ?? null, p: r.p || null, ok: r.got ? r.got.filter(g => g === 0).length : r.checks ? r.checks.filter(Boolean).length : null, of: (r.got || r.checks || []).length || null } : null);

export function publicSession(state) {
  const s = state.current;
  const src = s && sourceOf(s);
  if (!src) return null;
  const { n } = exOf(state, s.ex);
  return {
    id: s.id, ex: s.ex, level: s.level, levelLabel: LEVELS[s.level], kind: s.kind, stage: s.stage,
    strategy: n < 3 ? 'full' : n < 6 ? 'steps' : 'folded',
    limits: [limitsOf(s, 1), limitsOf(s, 2)],
    prompt: publicPrompt(s, src),
    first: s.first ? { text: s.first.text, say: s.first.say, read: publicRead(s.first.read) } : null,
    second: s.second ? { text: s.second.text, read: publicRead(s.second.read) } : null,
    goal: s.goal,
    checklist: s.stage === 'check' ? checklistOf(s).map(c => c.label) : null,
    hints: s.stage === 'fix' || s.stage === 'compare' ? hintsOf(s) : null,
    compare: s.stage === 'compare' ? compareOf(s, src) : null,
    shareable: s.ex === 'figure' || s.ex === 'feeling'
  };
}

// ---------------------------------------------------------------
// 6. 言葉帳と言葉クイズ (設計書 4.6)
//   意味と場面を見て言葉を思い出す。箱 (0〜4) が上がるほど間隔を空ける。
//   思い出せないまま長く粘ると、次も思い出しにくくなる (Warriner & Humphreys 2008) ので、手がかりと答えは早めに出す
// ---------------------------------------------------------------
export const QUIZ_SIZE = 5;
const QUIZ_REVIEWS = 3;

const kana = text => String(text || '').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60)).replace(/[\s、。・,.!?「」『』()]/g, '');
const ENDINGS = new Set(['な', 'に', 'だ', 'の', 'と', 'を', 'する', 'した', 'して', 'です', 'である']);

/** 言葉が合っているか。読み・別の書き方・「〜な」「〜する」などの付いた形も正解にする */
export function wordMatches(answer, w) {
  const a = kana(answer);
  if (!a) return false;
  return [w.word, w.yomi, ...(w.alts || [])].map(kana).filter(Boolean).some(x => a === x || (a.startsWith(x) && ENDINGS.has(a.slice(x.length))) || (x.startsWith(a) && ENDINGS.has(x.slice(a.length))));
}

const findWord = (state, id) => state.words.find(w => w.id === id) || WORDS.find(w => w.id === id) || null;
const isDue = (box, nowMs) => Date.parse(box.due) <= nowMs;

/** 5問: 時期の来た復習を3つまで、残りは新しい言葉 (自分で保存した言葉が先)。足りなければ復習で埋める */
export function quizPick(state, nowMs, random = Math.random) {
  const all = [...state.words, ...WORDS];
  const box = w => state.boxes[w.id];
  const byBox = (a, b) => box(a).b - box(b).b || Date.parse(box(a).at) - Date.parse(box(b).at);
  const known = all.filter(box);
  const due = known.filter(w => isDue(box(w), nowMs)).sort(byBox);
  const later = known.filter(w => !isDue(box(w), nowMs)).sort((a, b) => Date.parse(box(a).due) - Date.parse(box(b).due));
  const fresh = [...state.words.filter(w => !box(w)), ...shuffle(random, WORDS.filter(w => !box(w)))];
  const picked = [...due.slice(0, QUIZ_REVIEWS), ...fresh].slice(0, QUIZ_SIZE);
  return [...picked, ...due.slice(QUIZ_REVIEWS), ...later].slice(0, QUIZ_SIZE).map(w => w.id);
}

export function startQuiz(state, { nowMs, random = Math.random }) {
  state.quiz = { id: newId('q', nowMs, random), ids: quizPick(state, nowMs, random), results: [], xp: countToday(state.quizDay, nowMs) < XP.quizPerDay };
  state.quizDay = bumpToday(state.quizDay, nowMs);
  return publicQuiz(state);
}

export function publicQuiz(state) {
  const q = state.quiz;
  if (!q || q.done || !Array.isArray(q.ids) || q.ids.some(id => !findWord(state, id))) return null;
  return {
    id: q.id,
    xp: q.xp,
    items: q.ids.map(id => {
      const w = findWord(state, id);
      const read = [...(w.yomi || w.word)];
      return { mean: w.mean, scene: w.scene || '', head: read[0], length: read.length, own: state.words.some(x => x.id === id) };
    }),
    results: q.results
  };
}

/** 出したクイズの、その番号の言葉。無ければ例外 */
function quizWord(state, quizId, index) {
  const q = state.quiz;
  const i = Number(index);
  if (!q || q.id !== quizId || !Array.isArray(q.ids)) throw new VerbalError(409, 'クイズが見つかりません。もう一度始めてください。');
  if (!Number.isInteger(i) || i < 0 || i >= q.ids.length || i > q.results.length) throw new VerbalError(400, '問題の番号が正しくありません。');
  const w = findWord(state, q.ids[i]);
  if (!w) throw new VerbalError(409, 'クイズが見つかりません。もう一度始めてください。');
  return { q, i, w };
}

/** 1問の答え。answer が空なら「出てこない」 */
export function answerQuiz(state, { quizId, index, answer, nowMs }) {
  const { q, i, w } = quizWord(state, quizId, index);
  if (q.results[i]) return { ...q.results[i], xp: 0 };
  const text = String(answer || '').trim().slice(0, 40);
  const ok = wordMatches(text, w) ? 'ok' : 'miss';
  const was = (state.boxes[w.id] || { b: 0 }).b;
  const b = ok === 'ok' ? Math.min(QUIZ_BOX_DAYS.length - 1, was + 1) : 0;
  state.boxes[w.id] = { b, due: iso(nowMs + QUIZ_BOX_DAYS[b] * DAY), at: iso(nowMs) };
  const result = { ok, answer: text, word: w.word, yomi: w.yomi || '', was };
  q.results = [...q.results, result];
  q.done = q.results.length >= q.ids.length;
  return { ...result, xp: ok === 'ok' && q.xp ? addXp(state, 'quiz', XP.quiz, nowMs) : 0 };
}

/** 答えを見たあとの「同じ意味の、別の言葉だった」。箱を元に戻し、間を空けてもう一度出す。XP は付かない */
export function claimOther(state, { quizId, index, nowMs }) {
  const { q, i, w } = quizWord(state, quizId, index);
  const was = q.results[i];
  if (!was || was.ok !== 'miss' || !was.answer) throw new VerbalError(409, 'この問題では選べません。');
  const result = { ...was, ok: 'other' };
  q.results = q.results.map((r, k) => (k === i ? result : r));
  state.boxes[w.id] = { b: was.was, due: iso(nowMs + Math.max(1, QUIZ_BOX_DAYS[was.was]) * DAY), at: iso(nowMs) };
  return { ...result, xp: 0 };
}

const line = (x, max) => String(x || '').replace(/\s+/g, ' ').trim().slice(0, max);

/** 言葉帳に入れる。index があれば練習のあとの提案から (XP あり)、無ければ手で入力したもの */
export function saveWord(state, { sessionId = '', index = null, word = {}, nowMs, random = Math.random }) {
  let src = word;
  if (index != null) {
    const s = requireSession(state, sessionId);
    src = s.coach && s.coach.words[index];
    if (!src || s.wordsSaved.includes(index)) throw new VerbalError(409, 'その言葉はもう保存しています。');
  }
  const w = { word: line(src.word, 20), yomi: line(src.yomi, 30), mean: line(src.mean, 60), scene: line(src.scene, 80) };
  if (!w.word || !w.mean) throw new VerbalError(400, '言葉と意味を入れてください。');
  // 意味や場面に答えが出ていると、クイズにならない
  if (w.mean.includes(w.word)) throw new VerbalError(400, '意味は、その言葉を使わずに書いてください。');
  w.scene = w.scene.split(w.word).join('＿＿');
  const same = x => kana(x.word) === kana(w.word);
  if (state.words.some(same)) throw new VerbalError(409, 'その言葉はもう言葉帳にあります。');
  if (state.words.length >= MAX_WORDS) throw new VerbalError(409, `言葉帳は${MAX_WORDS}語までです。使わない言葉を消してください。`);
  state.words = [{ id: newId('m', nowMs, random), ...w, at: iso(nowMs) }, ...state.words];
  if (index == null) return 0;
  const { wordsSaved } = state.current;
  state.current.wordsSaved = [...wordsSaved, index];
  return wordsSaved.length < XP.wordsPerSession ? addXp(state, 'word', XP.word, nowMs) : 0;
}

export function deleteWord(state, id) {
  state.words = state.words.filter(w => w.id !== id);
  delete state.boxes[id];
  if (state.quiz && state.quiz.ids.includes(id)) state.quiz = null;
}

// ---------------------------------------------------------------
// 7. 読み手になる (設計書 4.7)
//   ほかの人の文と、作った文を読んで選ぶ。作った文の半分は、わざと特徴を1つ抜いてある (答えは「決められない」)
// ---------------------------------------------------------------
export const READ_SIZE = 3;
export const UNDECIDED = 6;
const POSTS_PER_RUN = 2;
export const POST_DAYS = 30;
export const POSTS_KEPT = 20;

function sampleFigure(level, vague, random) {
  const t = makeFigureTask(level, random);
  const omit = vague ? t.needs[Math.floor(random() * t.needs.length)] : null;
  const fits = t.items.map((it, i) => ({ it, i })).filter(({ it }) => it.diff.every(k => k === omit)).map(x => x.i);
  return { src: 'sample', ex: 'figure', items: publicItems(t.items), target: t.target, text: describeFigure(t.figure, omit ? [omit] : []), answer: omit ? UNDECIDED : t.target, lack: omit, fits };
}

function sampleFeeling(p, random) {
  const order = shuffle(random, p.set.words.map((_, i) => i));
  const target = order.indexOf(p.index);
  return { src: 'sample', ex: 'feeling', words: order.map(i => publicWord(p.set.words[i])), target, text: p.set.words[p.index].model, answer: target };
}

/** posts は、本人以外の・まだ読んでいない・隠されていないもの (index.js が選んで渡す) */
export function startReading(state, { posts = [], nowMs, random = Math.random }) {
  const items = posts.filter(isReadable).slice(0, POSTS_PER_RUN).map(p => ({
    src: 'post', postId: p.id, ex: p.ex, text: p.text, target: p.target, answer: p.target, ...(p.ex === 'figure' ? { items: publicItems(p.items) } : { words: p.words })
  }));
  // 気持ちの見本は、もう練習した言葉だけ (先に見ると、自分で考える練習にならない)
  const known = shuffle(random, FEELINGS.filter(p => state.seen[p.id] && !(state.current && state.current.promptId === p.id)));
  let vague = random() < 0.5;
  while (items.length < READ_SIZE) {
    if (known.length && items.every(it => it.ex !== 'feeling') && random() < 0.4) { items.push(sampleFeeling(known.pop(), random)); continue; }
    items.push(sampleFigure(exOf(state, 'figure').level, vague, random));
    vague = !vague;
  }
  state.reading = { id: newId('r', nowMs, random), items: shuffle(random, items), results: [], xp: countToday(state.readDay, nowMs) < XP.readsPerDay };
  return publicReading(state);
}

export function publicReading(state) {
  const r = state.reading;
  if (!r || !Array.isArray(r.items)) return null;
  return {
    id: r.id, xp: r.xp, results: r.results,
    items: r.items.map(it => ({ src: it.src, postId: it.postId || null, ex: it.ex, text: it.text, items: it.items || null, words: it.words || null }))
  };
}

/** 1つ読んで選ぶ。返り値の postId があれば、呼び出し側がその文の「読んだ人・当たった人」を進める */
export function answerReading(state, { readingId, index, pick, nowMs }) {
  const r = state.reading;
  const i = Number(index);
  const choice = Number(pick);
  if (!r || r.id !== readingId) throw new VerbalError(409, '読む文が見つかりません。もう一度始めてください。');
  if (i !== r.results.length || !r.items[i]) throw new VerbalError(409, 'その文はもう答えています。画面を開き直してください。');
  if (!Number.isInteger(choice) || choice < 0 || choice > UNDECIDED) throw new VerbalError(400, '選んだ番号が正しくありません。');
  const it = r.items[i];
  const ok = choice === it.answer;
  const result = { pick: choice, ok, answer: it.answer, target: it.target, lack: it.lack ? FEATURES[it.lack] : null, fits: it.fits || null };
  r.results = [...r.results, result];
  if (it.src === 'sample') state.reader = { n: state.reader.n + 1, ok: state.reader.ok + (ok ? 1 : 0) };
  const done = r.results.length >= r.items.length;
  let xp = 0;
  if (done) {
    if (r.xp) xp = addXp(state, 'read', XP.read, nowMs);
    state.readDay = bumpToday(state.readDay, nowMs);
    state.reading = null;
  }
  return { ...result, postId: it.postId || null, done, xp };
}

/** ほかの人に読んでもらう文 (本人が選んだときだけ作る。名前は入れない) */
export function postOf(s, { uid, nowMs }) {
  const src = sourceOf(s);
  if (!src || s.stage !== 'compare' || (s.ex !== 'figure' && s.ex !== 'feeling')) throw new VerbalError(400, 'この練習の文は、ほかの人に出せません。');
  const base = { ex: s.ex, level: s.level, text: (s.second || s.first).text, target: src.target, uid, at: iso(nowMs), hidden: false, reads: 0, hits: 0, undecided: 0, readers: {} };
  return s.ex === 'figure' ? { ...base, items: publicItems(src.items) } : { ...base, words: src.words.map(publicWord) };
}

function isReadable(p) {
  const list = p && (p.ex === 'figure' ? p.items : p.words);
  return Boolean(p && p.id && p.text && Array.isArray(list) && list.length === 6 && Number.isInteger(p.target));
}

/** uid の人がこれから読める文 (自分の文・読んだ文・隠された文・古い文を除く) */
export function readablePosts(posts, uid, nowMs) {
  return posts.filter(p => isReadable(p) && p.uid !== uid && !p.hidden && !(p.readers && Object.hasOwn(p.readers, uid)) && nowMs - Date.parse(p.at) < POST_DAYS * DAY);
}

/** 読んだ人の結果を足した文。同じ人の2回目は数えない (null) */
export function readPost(post, uid, pick) {
  const readers = post.readers || {};
  if (Object.hasOwn(readers, uid)) return null;
  return { ...post, readers: { ...readers, [uid]: pick }, reads: (post.reads || 0) + 1, hits: (post.hits || 0) + (pick === post.target ? 1 : 0), undecided: (post.undecided || 0) + (pick === UNDECIDED ? 1 : 0) };
}

export const publicPost = p => ({ id: p.id, ex: p.ex, text: p.text, at: p.at, reads: p.reads || 0, hits: p.hits || 0, undecided: p.undecided || 0, hidden: Boolean(p.hidden) });

// ---------------------------------------------------------------
// 8. 画面全体の状態
// ---------------------------------------------------------------
/** 送る前の予想ごとの、伝わった回数 (直近60回) */
export function calibration(state) {
  const recent = state.calib.slice(-60);
  return [2, 1, 0].map(say => {
    const list = recent.filter(c => c.say === say);
    return { say, label: SAYS[say], n: list.length, ok: list.filter(c => c.v >= CONVEYED).length };
  });
}

export function statusView(state, { nowMs, aiEnabled, username }) {
  const power = replayPower(state.measures);
  const box = Object.entries(state.boxes).filter(([id]) => findWord(state, id));
  return {
    username,
    aiEnabled,
    aiLeft: aiEnabled ? Math.max(0, AI_SESSIONS_PER_DAY - countToday(state.aiDay, nowMs)) : 0,
    level: levelFromXp(state.xp),
    xp: state.xp,
    xpLog: state.xpLog.slice(0, 20),
    xpLeft: { session: Math.max(0, XP.sessionsPerDay - countToday(state.workDay, nowMs)), quiz: Math.max(0, XP.quizPerDay - countToday(state.quizDay, nowMs)), read: Math.max(0, XP.readsPerDay - countToday(state.readDay, nowMs)) },
    rate: rateToday(state, nowMs),
    power: { total: power.total, history: power.history.slice(-200), missing: EX_KEYS.filter(k => !power.counts[k]).length },
    exercises: EX_KEYS.map(k => {
      const e = exOf(state, k);
      const { label, skill, minutes, aim, strategy } = EXERCISES[k];
      return { key: k, label, skill, minutes, aim, strategy, level: e.level, levelLabel: LEVELS[e.level], n: e.n, rating: power.ratings[k], measured: power.counts[k] };
    }),
    plan: plan(state),
    week: state.week,
    weeks: state.weeks.slice(-12),
    goal: goalOf(state),
    calib: calibration(state),
    quiz: { current: publicQuiz(state), due: box.filter(([, b]) => isDue(b, nowMs)).length, learned: box.filter(([, b]) => b.b >= 3).length, total: WORDS.length + state.words.length },
    words: state.words.map(w => ({ id: w.id, word: w.word, yomi: w.yomi, mean: w.mean, scene: w.scene })),
    reading: { current: publicReading(state), ...state.reader },
    current: publicSession(state),
    log: state.log.slice(0, 30),
    sessionsTotal: state.sessionsTotal,
    startedAt: state.startedAt,
    labels: { xp: XP_LABELS, says: SAYS }
  };
}
