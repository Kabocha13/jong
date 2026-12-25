import { randomInt } from 'node:crypto';
import admin from 'firebase-admin';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { onRequest } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { BlackjackRuleError } from './blackjack.js';
import { normalizeSlotState, playSlotRound, publicSlotState } from './slot.js';
import { HL_COST, HL_ROUNDS, HL_WINS_FOR_TOKEN, HlError, TOKEN_LUX_FOREVER, TOKEN_PRO_FOREVER, TOKEN_TRUST_MAX, guessHl, isHlFinished, newHlGame, playerTokens, publicHlGame } from './hilo.js';
import { GAPPORI_JACKPOT_PLAY_RATE, GapporiRuleError, gapporiJackpotRate, settleGapporiStampCard } from './gappori.js';
import { NARIAGARI_BETS, playNariagari } from './nariagari.js';
import {
  GAPPORI_RULES_VERSION,
  GapporiTableError,
  advanceGapporiTable,
  buyGapporiTickets,
  resetGapporiBoard,
  chooseGapporiChance,
  createGapporiContext,
  emptyGapporiTable,
  gapporiTableUids,
  isInLiveGapporiRound,
  publicGapporiTable,
  refreshGapporiRules,
  startGapporiNow
} from './gappori-table.js';
import {
  LOAN_SOURCES,
  LoanError,
  applyBorrow,
  applyInterest,
  applyRepay,
  computeLoanLimit,
  dailyDeltasFromEntries,
  loanSettingsFrom,
  normalizeLoanRecord,
  publicLoanRecord,
  validateBorrowAmount,
  validateRepayAmount,
  volatilityOf
} from './loan.js';
import {
  PARTICIPATION_BONUS_SOURCE,
  ParticipationBonusError,
  buildParticipationGrants,
  jstDayRange,
  normalizeBonusUnits,
  participationBonusReason,
  tallyParticipation
} from './participation-bonus.js';
import {
  UNDERGROUND_WORK_SOURCE,
  UndergroundError,
  applyShipmentResult,
  canWorkUnderground,
  generateShipmentItems,
  gradeShipment,
  normalizeUndergroundRecord,
  publicUndergroundRecord,
  undergroundSettingsFrom,
  validateShipmentTiming,
  workRateChange,
  workReason
} from './underground.js';
import {
  WANTED_BOUNTY_SOURCE,
  WANTED_FLIP_COST,
  WANTED_PAIR_REWARD,
  WANTED_PAIRS,
  WANTED_SOURCE,
  WANTED_THRESHOLD,
  WantedError,
  bountyReason,
  canHuntWanted,
  flipWantedCard,
  newWantedBoard,
  normalizeBountyRecord,
  normalizeWantedRecord,
  pickWantedTarget,
  publicWantedBoard,
  wantedFlipDelta,
  wantedLogStep,
  wantedReason
} from './wanted.js';
import {
  CASINO_LOG_GAMES,
  casinoChartKey,
  casinoHeld,
  casinoLogReason,
  casinoLogStep,
  tableHeld
} from './casino-wallet.js';
import {
  TableError,
  createTableContext,
  emptyTable,
  isInLiveRound,
  joinSeat,
  leaveSeat,
  maybeStartRound,
  moveTurn,
  openCards,
  placeBet,
  publicTable,
  seatIndexOf,
  sweepSeats,
  tableUids,
  tickTable,
  vacateSeat
} from './blackjack-table.js';
import {
  BINGO_CLOSE,
  BINGO_LINE_REWARD,
  BINGO_SIZE,
  BingoError,
  advanceBingo,
  bingoCardStats,
  bingoNextDrawMs,
  buildBingoLeaderboard,
  emptyBingoState,
  masterDrawBingo,
  newBingoCard,
  publicBingo
} from './bingo.js';

import {
  EnglishError,
  addCustomTask,
  applyAnnotation,
  applySelfCheck,
  calibrationReport,
  deleteCustomTask,
  deletePhrase,
  findTask,
  finishSession,
  normalizeEnglishState,
  publicTask,
  ratedUtterances,
  recordRetry,
  recordRoleplayTurn,
  recordUtterance,
  replayRatings,
  savePhrase,
  scriptedLine,
  startSession,
  statusView as englishStatusView,
  englishRateGrant,
  startQuiz,
  answerQuiz,
  quizPick,
  phrasesWithoutJa,
  setPhraseJa,
  startChat,
  recordChatTurn,
  finishChat,
  rateToday as studyRateToday,
  requireChat,
  RATE_DAILY_CAP as STUDY_RATE_DAILY_CAP
} from './english.js';
import { SCENES as ENGLISH_SCENES } from './english-tasks.js';
import { ERROR_TYPES, aiEnabled, annotateUtterance, chatTurn, draftTask, feedbackFor, glossPhrases, roleplayTurn } from './english-ai.js';
import {
  POSTS_KEPT,
  POST_DAYS,
  VerbalError,
  answerQuiz as answerVerbalQuiz,
  answerReading,
  claimOther,
  deleteWord,
  finishSession as finishVerbalSession,
  goalOf as verbalGoalOf,
  normalizeVerbalState,
  postOf,
  prepareAttempt,
  publicPost,
  readPost,
  readablePosts,
  recordAttempt,
  recordSelfCheck,
  requireSession as requireVerbalSession,
  saveWord,
  skipSecond,
  startQuiz as startVerbalQuiz,
  startReading,
  startSession as startVerbalSession,
  statusView as verbalStatusView
} from './verbal.js';
import { coachText, readText } from './verbal-ai.js';

const app = admin.initializeApp();
const db = getFirestore(app, 'q-jong');
const MASTER_USERNAME = 'Kabocha';
// 画面から updateAllData で丸ごと書き換えるコレクション。
// スポーツくじ (sports_bets) と就活の投稿 (career_posts) は 63.2 で廃止したので、ここでは読み書きしない
const FIREBASE_COLLECTIONS = {
  scores: 'players',
  speedstorm_records: 'speedstorm_records'
};
// 廃止したコレクションの名前。前の画面は保存のたびにこれを送ってくるので、入っていたら updateAllData が 409 で断る
// (lotteries・gift_codes は 63.1、sports_bets・career_posts は 63.2 で廃止)
const RETIRED_SAVE_KEYS = ['lotteries', 'gift_codes', 'sports_bets', 'career_posts'];
// レート制: 毎日「基準との差」の一定割合が基準へ引き戻されるので、
// 放置すれば全員が RATE_BASELINE_DEFAULT ちょうどに収束する。
const RATE_BASELINE_DEFAULT = 3000;
const RATE_REVERSION_RATE_DEFAULT = 0.13;
const RATE_REVERSION_FLAT_DEFAULT = 10;
const RATE_EXCLUDED_PLAYERS = new Set(['3mahjong']);
// 日次レート補正を済ませた日の記録 (Cloud Functions だけが読み書きする)。同じ日に2回動かさないために見る
const RATE_REVERSION_RUN_COLLECTION = 'rate_reversion_runs';
// レートの貸し出し (借金)。ルールは loan.js。書き込みは Cloud Functions だけ (firestore.rules で write を禁止)
const LOAN_COLLECTION = 'loans';
const DEFAULT_MANABA_BASE_URL = 'https://cit.manaba.jp/ct/home';
const DEFAULT_MANABA_LOGIN_PATH = '/ct/login';
const DEFAULT_MANABA_ASSIGNMENTS_PATH = '/ct/home_library_query';
const ALLOWED_ORIGINS = new Set([
  'https://q-jong.web.app',
  'https://q-jong.firebaseapp.com',
  'http://localhost:5000',
  'http://localhost:5002'
]);

function setCors(req, res) {
  const origin = req.get('origin') || '';
  if (ALLOWED_ORIGINS.has(origin)) {
    res.set('Access-Control-Allow-Origin', origin);
  }
  res.set('Vary', 'Origin');
  res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

function authUidFromUsername(username) {
  return encodeURIComponent(username).replace(/%/g, '_').slice(0, 120);
}

function toDocId(value) {
  const raw = String(value ?? '').trim();
  return encodeURIComponent(raw || `item_${Date.now()}_${Math.random().toString(36).slice(2)}`)
    .replace(/\./g, '%2E')
    .replace(/\//g, '%2F');
}

function getItemDocId(key, item, index) {
  if (key === 'scores') return toDocId(item.name || `player_${index}`);
  if (key === 'speedstorm_records') return toDocId(item.id ?? item.player ?? `speedstorm_${index}`);
  return toDocId(item.id ?? index);
}

async function getVerifiedAuthToken(req) {
  const authHeader = req.get('authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;

  try {
    return await admin.auth().verifyIdToken(match[1]);
  } catch (error) {
    console.warn('IDトークン検証に失敗しました:', error.message);
    return null;
  }
}

async function hasWriteAccess(req, body = {}) {
  // 以前は body.masterPin が固定PINと一致すれば書き込みを許可していたが、
  // そのPINは公開JSに直書きされて配信されていたため廃止した。
  // 書き込みは Firebase の IDトークン検証のみで認可する
  return Boolean(await getVerifiedAuthToken(req));
}

// 管理画面の「ログイン・プレイ時間」用。player_activity/{uid} に最新のログイン・プレイの時刻を残す。
// 読めるのは管理者だけ、書き込みは Cloud Functions だけ (firestore.rules)。失敗しても本来の処理は止めない
const PLAYER_ACTIVITY_COLLECTION = 'player_activity';

async function recordPlayerActivity(username, fields) {
  try {
    await db.collection(PLAYER_ACTIVITY_COLLECTION).doc(authUidFromUsername(username))
      .set({ username, ...fields }, { merge: true });
  } catch (error) {
    console.warn('ログイン・プレイ時間の記録に失敗しました:', error.message);
  }
}

function recordPlayerPlay(username, game) {
  return recordPlayerActivity(username, { lastPlayAt: new Date().toISOString(), lastPlayGame: game });
}

function normalizeReversionRate(value) {
  const rate = Number(value);
  if (!Number.isFinite(rate)) return RATE_REVERSION_RATE_DEFAULT;
  return Math.min(1, Math.max(0, rate));
}

/** レートは整数として扱う。負けが込めばマイナスにもなる (+ 0 は -0 を 0 に揃えるため) */
function normalizeRate(value) {
  const rate = Number(value);
  return Number.isFinite(rate) ? Math.round(rate) + 0 : 0;
}

/**
 * 基準レートへ1日ぶん近づけたときの増減。
 *   1日の補正量 = 基準との差 × rate + flat
 * 固定分があるので差は必ず 0 になり、有限日で基準ちょうどに一致する。
 */
function getRateReversionDelta(currentRate, baseline, rate, flat) {
  const gap = normalizeRate(baseline) - normalizeRate(currentRate);
  if (gap === 0) return 0;
  const gapSize = Math.abs(gap);
  const step = Math.min(gapSize, Math.max(Math.round(gapSize * rate) + flat, 1));
  return gap > 0 ? step : -step;
}

function getJstDateKey(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date);
}

function rateHistoryDocId(playerName, at = new Date().toISOString()) {
  return encodeURIComponent(`ph_${at}_${playerName}_${Math.random().toString(36).slice(2, 8)}`)
    .replace(/\./g, '%2E')
    .replace(/\//g, '%2F');
}

// -----------------------------------------------------------------
// レート推移グラフ用の日別データ
//   point_history (増減ログ) と players の現在値から「その日の終値」を組み立て、
//   rate_chart/daily に1ドキュメントとしてまとめて置く。
//   ホームはこの1件を読むだけでグラフを描けるので、公開ページから
//   point_history を直接読ませる必要がない。
// -----------------------------------------------------------------
const RATE_CHART_DAYS = 13;          // グラフに出す日数 (古い日から消えていく)
const RATE_CHART_START_DATE = '2026-09-22';  // これより前の日はグラフに出さない
const RATE_CHART_START_RATE = 5000;          // 初日は全員この値から始める (実際のログは見ない)
const RATE_CHART_COLLECTION = 'rate_chart';
const RATE_CHART_DOC = 'daily';
// 今日の分だけを持つドキュメント (daily の最後の日と同じ形)。カジノは1回ごとにここだけを動かす (applyRateChartLive)。
// 画面は daily を読んでから、日付が同じなら最後の日をこれで置き換え、変わるたびに描き直す
const RATE_CHART_TODAY_DOC = 'today';

/** 今日を含む直近 days 日ぶん (RATE_CHART_START_DATE 以降) の JST 日付キーを古い順で返す */
function recentJstDateKeys(days = RATE_CHART_DAYS) {
  const keys = [];
  for (let i = days - 1; i >= 0; i--) {
    const key = getJstDateKey(new Date(Date.now() - i * 86400000));
    if (key >= RATE_CHART_START_DATE) keys.push(key);
  }
  return keys;
}

/**
 * その日の終わり時点のレート。
 *   - その日までに増減があれば、最後の増減の afterScore
 *   - まだ何も無ければ、その後に来る最初の増減の beforeScore (= 変わる前の値)
 *   - 増減が1件も無ければ現在値
 * entries は createdAt の古い順。
 */
function rateAtEndOfDay(entries, dateKey, currentRate) {
  let closing = null;
  for (const entry of entries) {
    if (entry.date <= dateKey) {
      closing = entry.afterScore;
    } else if (closing === null) {
      return entry.beforeScore;
    } else {
      break;
    }
  }
  return closing === null ? currentRate : closing;
}

/**
 * その日の終わり時点の借金。借金の出入り (loan_*: 借入・返済・利息) の増減ログだけを見る。
 *   - その日までに出入りがあれば、最後の出入りの debtAfter
 *   - まだ無ければ、その後に来る最初の出入りの debtBefore
 *   - 出入りが1件も無ければ今日なら現在値、過去の日なら 0
 *     (借金が残っている日は必ず 0:05 に利息のログが付くので、期間内にログが無ければ借金も無い)
 */
function debtAtEndOfDay(entries, dateKey, currentDebt, isToday) {
  let closing = null;
  for (const entry of entries) {
    if (entry.debtAfter === null) continue;
    if (entry.date <= dateKey) {
      closing = entry.debtAfter;
    } else if (closing === null) {
      return entry.debtBefore;
    } else {
      break;
    }
  }
  if (closing !== null) return closing;
  return isToday ? currentDebt : 0;
}

const RATE_CHART_EVENT_GAP_MS = 5000;   // 同じ source/reason でこれ以内の増減は1回の出来事とみなす
// 1回ごとに増減ログが残るが、グラフでは続けてやった分を1つにまとめる source → まとめたときの理由。
// 同じ日に同じ人が続け、その間にほかの誰の増減も無ければ1つの出来事にする
// (船底チンチロは 50.5 で休止したが、グラフの期間に残っている分のために置いておく)
const signed = value => `${value >= 0 ? '+' : ''}${value}`;
const RATE_CHART_MERGED_SOURCES = new Map([
  [UNDERGROUND_WORK_SOURCE, (count, delta) => `船底の仕分け (${signed(delta)})`],
  ['underground_chinchiro', (count, delta) => `船底チンチロ ${count}勝 (${signed(delta)})`],
  // 英会話は 63.2 で廃止したが、グラフの期間に残っている分のために置いておく
  ['english', (count, delta) => `英会話 (${signed(delta)})`],
  ['verbal', (count, delta) => `言語化 (${signed(delta)})`]
]);

/** カジノの同じ回の出来事の理由。1人ならその人の増減ログの理由、2人以上なら「ブラックジャック (3人)」 */
function rateChartGroupReason(source, changes, firstReason) {
  if (changes.length <= 1) return firstReason;
  const game = Object.values(CASINO_LOG_GAMES).find(item => item.source === source);
  return `${game ? game.name : 'カジノ'} (${changes.length}人)`;
}

/**
 * 全員の増減ログを時刻順に並べ、同時に保存されたもの (1局ぶん・1回の補正) を1件にまとめる。
 * RATE_CHART_MERGED_SOURCES (船底の仕分けなど) は、同じ人が続けた分も1件にまとめる (「船底の仕分け (+120)」)。
 * 戻り値は JST 日付キー → イベント配列 (古い順)。
 */
function groupRateChartEvents(entriesByPlayer) {
  const all = [];
  entriesByPlayer.forEach((entries, player) => {
    entries.forEach(entry => all.push({ ...entry, player }));
  });
  all.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const eventsByDate = new Map();
  const keyed = new Map();   // chartKey → 出来事 (カジノの同じ回・同じ時に始めた人は1つにまとめる)
  let current = null;
  all.forEach(entry => {
    const time = Date.parse(entry.createdAt);
    const delta = entry.afterScore - entry.beforeScore;
    if (entry.chartKey) {
      const change = { player: entry.player, afterScore: entry.afterScore, debtAfter: entry.debtAfter };
      const existing = keyed.get(entry.chartKey);
      if (existing && existing.date === entry.date) {
        if (!existing.changes.some(item => item.player === entry.player)) existing.changes.push(change);
        existing.reason = rateChartGroupReason(existing.source, existing.changes, existing.firstReason);
        current = null;
        return;
      }
      const event = {
        at: entry.createdAt, date: entry.date, source: entry.source, reason: entry.reason, firstReason: entry.reason,
        key: entry.chartKey, lastTime: time, count: 1, delta, changes: [change]
      };
      keyed.set(entry.chartKey, event);
      if (!eventsByDate.has(entry.date)) eventsByDate.set(entry.date, []);
      eventsByDate.get(entry.date).push(event);
      current = null;
      return;
    }
    const continued = current
      && RATE_CHART_MERGED_SOURCES.has(entry.source)
      && current.source === entry.source
      && current.date === entry.date
      && current.changes.length === 1
      && current.changes[0].player === entry.player;
    if (continued) {
      // 直前の出来事を、この回のあとの値と時刻で上書きする
      current.count += 1;
      current.delta += delta;
      current.at = entry.createdAt;
      current.lastTime = time;
      current.reason = RATE_CHART_MERGED_SOURCES.get(entry.source)(current.count, current.delta);
      current.changes[0] = { player: entry.player, afterScore: entry.afterScore, debtAfter: entry.debtAfter };
      return;
    }
    const sameEvent = current
      && current.date === entry.date
      && current.source === entry.source
      && current.reason === entry.reason
      && time - current.lastTime <= RATE_CHART_EVENT_GAP_MS
      && !current.changes.some(change => change.player === entry.player);
    if (!sameEvent) {
      current = {
        at: entry.createdAt,
        date: entry.date,
        source: entry.source,
        reason: entry.reason,
        lastTime: time,
        count: 1,
        delta,
        changes: []
      };
      if (!eventsByDate.has(entry.date)) eventsByDate.set(entry.date, []);
      eventsByDate.get(entry.date).push(current);
    }
    current.lastTime = time;
    current.changes.push({ player: entry.player, afterScore: entry.afterScore, debtAfter: entry.debtAfter });
  });
  return eventsByDate;
}

/** point_history と現在のレートから rate_chart/daily を作り直す */
async function rebuildRateChartFromHistory() {
  const [playersSnapshot, loansSnapshot] = await Promise.all([
    db.collection('players').get(),
    db.collection(LOAN_COLLECTION).get()
  ]);
  const currentRates = new Map();
  playersSnapshot.docs.forEach(doc => {
    const player = doc.data();
    if (!player || !player.name || RATE_EXCLUDED_PLAYERS.has(player.name)) return;
    currentRates.set(player.name, normalizeRate(player.score));
  });
  // いまの借金 (ランキングと同じく、今日の右端はこの現在値を使う)
  const currentDebts = new Map();
  loansSnapshot.docs.forEach(doc => {
    const loan = normalizeLoanRecord(doc.data());
    if (loan.player && currentRates.has(loan.player)) currentDebts.set(loan.player, loan.debt);
  });

  const dates = recentJstDateKeys();
  // 期間の先頭より1日ぶん多めに取り、期間開始時点の値も beforeScore から拾えるようにする
  const since = new Date(Date.now() - (RATE_CHART_DAYS + 1) * 86400000).toISOString();
  const historySnapshot = await db.collection('point_history')
    .where('createdAt', '>=', since)
    .get();

  const entriesByPlayer = new Map();
  historySnapshot.docs.forEach(doc => {
    const entry = doc.data();
    if (!entry || !entry.player || !currentRates.has(entry.player)) return;
    const createdAt = String(entry.createdAt || '');
    if (!createdAt) return;
    if (!entriesByPlayer.has(entry.player)) entriesByPlayer.set(entry.player, []);
    const source = String(entry.source || '');
    // 借金の出入りだけが debtBefore / debtAfter を持つ。それ以外は借金を変えない (null)
    const isLoan = LOAN_SOURCES.has(source);
    entriesByPlayer.get(entry.player).push({
      createdAt,
      date: getJstDateKey(new Date(createdAt)),
      beforeScore: normalizeRate(entry.beforeScore),
      afterScore: normalizeRate(entry.afterScore),
      debtBefore: isLoan ? Math.max(0, normalizeRate(entry.debtBefore)) : null,
      debtAfter: isLoan ? Math.max(0, normalizeRate(entry.debtAfter)) : null,
      source,
      reason: String(entry.reason || ''),
      chartKey: String(entry.chartKey || '')
    });
  });
  entriesByPlayer.forEach(entries => entries.sort((a, b) => a.createdAt.localeCompare(b.createdAt)));

  const days = dates.map((date, index) => {
    const isToday = index === dates.length - 1;
    const rates = {};
    const debts = {};
    currentRates.forEach((currentRate, name) => {
      const entries = entriesByPlayer.get(name) || [];
      // 今日ぶんは players の現在値をそのまま使う。
      // 増減ログを通さずレートが書き換わった場合でも、グラフの右端が
      // ホームのランキングとずれないようにするため。
      if (date === RATE_CHART_START_DATE && !isToday) {
        rates[name] = RATE_CHART_START_RATE;
        debts[name] = 0;
        return;
      }
      rates[name] = isToday
        ? currentRate
        : rateAtEndOfDay(entries, date, currentRate);
      debts[name] = debtAtEndOfDay(entries, date, currentDebts.get(name) || 0, isToday);
    });
    return { date, rates, debts };
  });

  // 日ごとの変動 (対局1回・日次補正1回 = 1イベント) を、各イベント直後の全員のレートと借金つきで並べる
  const eventsByDate = groupRateChartEvents(entriesByPlayer);
  days.forEach((day, index) => {
    if (day.date === RATE_CHART_START_DATE) {
      day.events = [];
      return;
    }
    const state = { ...(index > 0 ? days[index - 1].rates : day.rates) };
    const debtState = { ...(index > 0 ? days[index - 1].debts : day.debts) };
    if (index === 0) {
      // 先頭の日は前日の終値を知らないので、その日最初の増減の beforeScore から起こす
      currentRates.forEach((currentRate, name) => {
        const entries = entriesByPlayer.get(name) || [];
        const first = entries.find(entry => entry.date >= day.date);
        state[name] = first && first.date === day.date ? first.beforeScore : day.rates[name];
        const firstLoan = entries.find(entry => entry.debtAfter !== null && entry.date >= day.date);
        debtState[name] = firstLoan && firstLoan.date === day.date ? firstLoan.debtBefore : day.debts[name];
      });
      day.open = { ...state };
      day.openDebts = { ...debtState };
    }
    day.events = (eventsByDate.get(day.date) || []).map(event => {
      event.changes.forEach(change => {
        state[change.player] = change.afterScore;
        if (change.debtAfter !== null && change.debtAfter !== undefined) debtState[change.player] = change.debtAfter;
      });
      return {
        at: event.at,
        source: event.source,
        reason: event.reason,
        key: event.key || null,
        members: event.changes.map(change => change.player),
        rates: { ...state },
        debts: { ...debtState }
      };
    });
  });

  const payload = {
    days,
    players: Array.from(currentRates.keys()),
    updatedAt: new Date().toISOString()
  };
  await db.collection(RATE_CHART_COLLECTION).doc(RATE_CHART_DOC).set(payload);
  // 今日の分 (カジノが1回ごとに動かすほう) も同じ中身で書き直す
  const today = days[days.length - 1];
  const yesterday = days.length > 1 ? days[days.length - 2] : null;
  await db.collection(RATE_CHART_COLLECTION).doc(RATE_CHART_TODAY_DOC).set({
    ...today,
    open: today.open || (yesterday ? yesterday.rates : today.rates),
    openDebts: today.openDebts || (yesterday ? yesterday.debts : today.debts),
    players: payload.players,
    updatedAt: payload.updatedAt
  });
  return payload;
}

/**
 * カジノの1回ぶんの変化 (items: [{ key, at, date, source, game, reason, player, afterScore }]) を、
 * 今日のグラフ (rate_chart/today) のその点へ入れる。同じ key の点があればその点 (とそれより後の点) の本人の値を
 * 書き換え、無ければ今日の最後に点を足す。同じ key の点に2人以上いれば、全員がその点で動く。
 * 今日の分がまだ無い・日付が違う・グラフに居ない人がいる・書き込みに失敗したときは、全部を作り直す
 * (それより後の点で本人の値が変わることは無い。ほかでレートが動くと増減ログは次の1件 = 次の点になるため)
 */
async function applyRateChartLive(items) {
  if (!items || !items.length) return;
  let rebuild = false;
  try {
    rebuild = await db.runTransaction(async transaction => {
      const ref = db.collection(RATE_CHART_COLLECTION).doc(RATE_CHART_TODAY_DOC);
      const doc = await transaction.get(ref);
      const todayKey = getJstDateKey();
      if (!doc.exists) return true;
      const day = doc.data();
      if (day.date !== todayKey || items.some(item => item.date !== todayKey)) return true;
      const players = new Set(day.players || []);
      if (items.some(item => !players.has(item.player))) return true;
      const events = Array.isArray(day.events) ? day.events.map(event => ({ ...event })) : [];
      const rates = { ...(day.rates || {}) };
      const groups = new Map();
      items.forEach(item => {
        if (!groups.has(item.key)) groups.set(item.key, []);
        groups.get(item.key).push(item);
      });
      groups.forEach((group, key) => {
        let index = events.findIndex(event => event.key === key);
        if (index < 0) {
          const last = events.length ? events[events.length - 1] : { rates: day.open || {}, debts: day.openDebts || {} };
          events.push({
            key, at: group[0].at, source: group[0].source, reason: group[0].reason, members: [],
            rates: { ...last.rates }, debts: { ...(last.debts || {}) }
          });
          index = events.length - 1;
        }
        const members = new Set(events[index].members || []);
        group.forEach(item => {
          members.add(item.player);
          for (let i = index; i < events.length; i++) events[i].rates = { ...events[i].rates, [item.player]: item.afterScore };
          rates[item.player] = item.afterScore;
        });
        events[index].members = [...members];
        events[index].reason = rateChartGroupReason(group[0].source, events[index].members, group[group.length - 1].reason);
      });
      transaction.set(ref, { ...day, events, rates, updatedAt: new Date().toISOString() });
      return false;
    });
  } catch (error) {
    console.error('レート推移グラフの今日の分の更新に失敗しました:', error);
    rebuild = true;
  }
  if (rebuild) await rebuildRateChartQuietly('casino_live');
}

/** グラフ更新は本体の処理を巻き込んで失敗させない */
async function rebuildRateChartQuietly(context) {
  try {
    await rebuildRateChartFromHistory();
  } catch (error) {
    console.error(`rate_chart の更新に失敗しました (${context}):`, error);
  }
}

/**
 * 人ごとの結果待ちの賭けの額 (日次レート補正で、レートに足して計算する分)。
 *   カジノ: ブラックジャック・宝探しの結果待ちの賭け (押さえている額)
 *   (スポーツくじの結果が出ていない投票は 63.2 でスポーツくじと一緒に数えなくなった)
 */
function pendingStakesByPlayer({ playerNames, casinoTables }) {
  const pending = new Map();
  const add = (name, amount) => {
    const value = Math.max(0, Math.round(Number(amount) || 0));
    if (name && value) pending.set(name, (pending.get(name) || 0) + value);
  };
  new Set(playerNames).forEach(name => add(name, casinoHeld(casinoTables, authUidFromUsername(name))));
  return pending;
}

/**
 * 日次レート補正 (と借金の利息)。毎日 0:05 の collectDailyPointTax からだけ呼ぶ (画面からは呼ばない)。
 * その日に済んだかどうかは rate_reversion_runs/{日付} で見る。settings/app はログインした人なら書けるので、
 * そこの rate_reversion_last_date (表示用) が書き換えられても、同じ日に2回は動かない
 */
async function applyDailyRateReversionForToday() {
  const todayKey = getJstDateKey();
  const settingsRef = db.collection('settings').doc('app');
  const runRef = db.collection(RATE_REVERSION_RUN_COLLECTION).doc(todayKey);

  return db.runTransaction(async transaction => {
    const [settingsDoc, runDoc] = await Promise.all([
      transaction.get(settingsRef),
      transaction.get(runRef)
    ]);
    const settings = settingsDoc.exists ? settingsDoc.data() : {};

    if (runDoc.exists || settings.rate_reversion_last_date === todayKey) {
      return { status: 'skipped', date: todayKey, reason: 'already_applied' };
    }

    const baseline = normalizeRate(settings.rate_baseline ?? RATE_BASELINE_DEFAULT);
    const rate = normalizeReversionRate(settings.rate_reversion_rate);
    const flat = Math.max(0, Math.round(Number(settings.rate_reversion_flat ?? RATE_REVERSION_FLAT_DEFAULT) || 0));
    const [playersSnapshot, loansSnapshot, casinoTables] = await Promise.all([
      transaction.get(db.collection('players')),
      transaction.get(db.collection(LOAN_COLLECTION)),
      readCasinoTables(transaction)
    ]);
    const nowIso = new Date().toISOString();
    // 結果待ちの賭け (56.2〜): 賭けてレートを減らしておけば徴収を逃れられたので、
    // 補正は「レート + 結果待ちの分」で計算し、出た増減をレートに入れる
    const pendingByPlayer = pendingStakesByPlayer({
      playerNames: playersSnapshot.docs.map(doc => doc.data().name),
      casinoTables
    });
    // 借金の利息は補正の直後に別の出来事として残す (グラフで「補正」と「利息」を分けて見せるため)。
    // 同じ時刻だと並び順が定まらないので 1秒だけ後ろにずらす
    const interestIso = new Date(Date.parse(nowIso) + 1000).toISOString();
    const loanSettings = loanSettingsFrom(settings);
    const loansByPlayer = new Map();
    loansSnapshot.docs.forEach(doc => {
      const loan = normalizeLoanRecord(doc.data());
      if (loan.player && loan.debt > 0) loansByPlayer.set(loan.player, { ref: doc.ref, loan });
    });
    let totalMoved = 0;
    let totalInterest = 0;

    playersSnapshot.docs.forEach(doc => {
      const player = doc.data();
      if (RATE_EXCLUDED_PLAYERS.has(player.name)) return;

      // 1. 日次レート補正。借りたレートも通常のレートなので、そのまま含めて補正する。
      //    結果待ちの賭けの分も足した値で計算する (賭けて徴収を逃れられないように)
      const before = normalizeRate(player.score);
      const pending = pendingByPlayer.get(player.name) || 0;
      const delta = getRateReversionDelta(before + pending, baseline, rate, flat);
      const after = normalizeRate(before + delta);
      if (delta !== 0) {
        totalMoved += Math.abs(after - before);
        transaction.set(doc.ref, { ...player, score: after }, { merge: false });
        const historyId = rateHistoryDocId(player.name, nowIso);
        transaction.set(db.collection('point_history').doc(historyId), {
          id: historyId,
          player: player.name,
          beforeScore: before,
          afterScore: after,
          delta: after - before,
          source: 'daily_rate_reversion',
          reason: `日次レート補正 基準${baseline} / ${(rate * 100).toFixed(1).replace(/\.0$/, '')}%`
            + (pending ? ` (結果待ちの賭け ${pending.toLocaleString('ja-JP')} を含めて計算)` : ''),
          actor: 'scheduled_function',
          createdAt: nowIso
        });
      }

      // 2. 借金の利息。返すまで毎日、残っている借金を (1 + 利率) 倍にする (複利)。
      //    レートは動かないが、グラフと履歴のために増減ログにも残す (delta 0、借金の前後つき)。
      //    利息が 0 でも、残っている元本を「日付をまたいだ元本」にするため記録は必ず書く
      const owed = loansByPlayer.get(player.name);
      if (owed) {
        const accrued = applyInterest(owed.loan, loanSettings.interestRate, interestIso);
        if (accrued) transaction.set(owed.ref, accrued.loan);
        if (accrued && accrued.added > 0) {
          totalInterest += accrued.added;
          const historyId = rateHistoryDocId(player.name, interestIso);
          transaction.set(db.collection('point_history').doc(historyId), {
            id: historyId,
            player: player.name,
            beforeScore: after,
            afterScore: after,
            delta: 0,
            source: 'loan_interest',
            reason: `借金の利息 ×${1 + loanSettings.interestRate}`,
            debtBefore: accrued.debtBefore,
            debtAfter: accrued.debtAfter,
            actor: 'scheduled_function',
            createdAt: interestIso
          });
        }
      }
    });

    transaction.set(settingsRef, {
      rate_baseline: baseline,
      rate_reversion_rate: rate,
      rate_reversion_flat: flat,
      rate_reversion_last_date: todayKey,
      rate_reversion_last_run_at: nowIso,
      rate_reversion_last_total: totalMoved,
      loan_interest_last_total: totalInterest,
      updatedAt: nowIso
    }, { merge: true });
    transaction.set(runRef, { date: todayKey, ranAt: nowIso, baseline, rate, flat, totalMoved, totalInterest });

    return { status: 'success', date: todayKey, rate, totalMoved, totalInterest };
  });
}

async function getStoredPassword(playerDoc, player) {
  const secretDoc = await db.collection('player_secrets').doc(playerDoc.id).get();
  if (secretDoc.exists) {
    return String(secretDoc.data().pass || '');
  }

  // 移行期間の後方互換。player_secrets 作成後は players.pass を削除する。
  return String(player.pass || '');
}

function buildUrl(baseUrl, path = '') {
  const base = String(baseUrl || '').trim();
  if (!base) throw new Error('manaba URLが未設定です。');
  const parsedBase = new URL(base);
  const root = `${parsedBase.protocol}//${parsedBase.host}/`;
  return new URL(String(path || ''), root).toString();
}

function parseCookieHeaders(headers) {
  const raw = headers.get('set-cookie');
  if (!raw) return [];
  return raw
    .split(/,\s*(?=[^;,]+=)/)
    .map(cookie => cookie.split(';')[0])
    .filter(Boolean);
}

function mergeCookies(existing, next) {
  const jar = new Map();
  existing.forEach(cookie => {
    const [name] = cookie.split('=');
    if (name) jar.set(name, cookie);
  });
  next.forEach(cookie => {
    const [name] = cookie.split('=');
    if (name) jar.set(name, cookie);
  });
  return [...jar.values()];
}

function decodeHtml(value) {
  return String(value || '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

function stripTags(value) {
  return decodeHtml(String(value || '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function parseAttributes(tag) {
  const attrs = {};
  String(tag || '').replace(/([:\w-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g, (_, key, __, doubleValue, singleValue, bareValue) => {
    attrs[key.toLowerCase()] = decodeHtml(doubleValue ?? singleValue ?? bareValue ?? '');
    return '';
  });
  return attrs;
}

function extractHiddenInputs(html) {
  const params = new URLSearchParams();
  const inputPattern = /<input\b[^>]*>/gi;
  let match;
  while ((match = inputPattern.exec(String(html || '')))) {
    const attrs = parseAttributes(match[0]);
    if (String(attrs.type || '').toLowerCase() !== 'hidden' || !attrs.name) continue;
    params.append(attrs.name, attrs.value || '');
  }
  return params;
}

function findLoginFormAction(html, fallbackUrl) {
  const formMatch = String(html || '').match(/<form\b[^>]*>/i);
  if (!formMatch) return fallbackUrl;
  const attrs = parseAttributes(formMatch[0]);
  if (!attrs.action) return fallbackUrl;
  try {
    return new URL(attrs.action, fallbackUrl).toString();
  } catch {
    return fallbackUrl;
  }
}

function findFirstLink(rowHtml, baseUrl) {
  const match = String(rowHtml || '').match(/<a\b[^>]*href\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i);
  const href = match ? (match[2] || match[3] || match[4] || '') : '';
  if (!href) return '';
  try {
    return new URL(decodeHtml(href), baseUrl).toString();
  } catch {
    return decodeHtml(href);
  }
}

function findLinkByClass(rowHtml, className, baseUrl) {
  const classPattern = String(className || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const containerPattern = new RegExp(`<[^>]*class\\s*=\\s*["'][^"']*${classPattern}[^"']*["'][^>]*>[\\s\\S]*?<\\/[^>]+>`, 'i');
  const containerMatch = String(rowHtml || '').match(containerPattern);
  const targetHtml = containerMatch ? containerMatch[0] : String(rowHtml || '');
  const linkMatch = targetHtml.match(/<a\b[^>]*href\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/i);
  if (!linkMatch) return { text: '', url: '' };
  const href = linkMatch[2] || linkMatch[3] || linkMatch[4] || '';
  let url = '';
  try {
    url = new URL(decodeHtml(href), baseUrl).toString();
  } catch {
    url = decodeHtml(href);
  }
  return { text: stripTags(linkMatch[5] || ''), url };
}

// manaba の見出し・絞り込み UI に出る文言。これらを含む塊は課題ではない
const MANABA_UI_NOISE = /(課題一覧|非表示に設定中|全課題|受付終了まで|絞り込|一覧に戻る|コースメニュー|マイページ)/;

function parseManabaLibraryAssignments(html, baseUrl) {
  if (!/未提出の課題一覧|myassignments-title/.test(String(html || ''))) return [];
  const rows = String(html || '').match(/<tr\b[\s\S]*?<\/tr>/gi) || [];
  const assignments = [];

  rows.forEach((row, index) => {
    if (!/myassignments-title/.test(row)) return;
    const cells = (row.match(/<t[dh]\b[\s\S]*?<\/t[dh]>/gi) || []).map(stripTags);
    const type = cells[0] || '課題';
    const assignment = findLinkByClass(row, 'myassignments-title', baseUrl);
    const course = findLinkByClass(row, 'mycourse-title', baseUrl);
    const periods = (row.match(/<td\b[^>]*class\s*=\s*["'][^"']*td-period[^"']*["'][^>]*>[\s\S]*?<\/td>/gi) || []).map(stripTags);
    const startText = periods[0] || '';
    const deadlineText = periods[1] || '';
    const sourceKey = `${assignment.text}|${course.text}|${deadlineText}|${assignment.url || index}`;

    assignments.push({
      id: `manaba_${Buffer.from(sourceKey).toString('base64url').slice(0, 40)}`,
      title: assignment.text || '名称未取得',
      course: course.text || '',
      type,
      status: '未提出',
      startText,
      deadlineText,
      deadline: normalizeDeadline(deadlineText),
      url: assignment.url,
      courseUrl: course.url,
      source: 'manaba',
      done: false
    });
  });

  return assignments;
}

function findManabaPendingLinks(html, baseUrl) {
  const links = [];
  const seen = new Set();
  const anchorPattern = /<a\b[^>]*href\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi;
  let match;

  while ((match = anchorPattern.exec(String(html || '')))) {
    const rawHref = match[2] || match[3] || match[4] || '';
    const label = stripTags(match[5] || '');
    const href = decodeHtml(rawHref);
    const nearby = stripTags(String(html || '').slice(Math.max(0, match.index - 300), match.index + match[0].length + 300));
    const text = `${label} ${href} ${nearby}`;
    const looksPending = /(未提出|未回答|未解答|未受験|未完了|課題一覧|レポート|小テスト|アンケート)/.test(text);
    if (!href || !looksPending) continue;

    try {
      const url = new URL(href, baseUrl).toString();
      if (!seen.has(url)) {
        seen.add(url);
        links.push(url);
      }
    } catch {
      // Invalid or javascript links cannot be fetched server-side.
    }
  }

  return links.slice(0, 8);
}

function parseManabaAssignmentBlocks(html, baseUrl) {
  const pendingWords = /(未提出|未回答|未解答|未受験|未完了|受付中)/;
  const doneWords = /(提出済|回答済|解答済|完了|採点済)/;
  const blockPattern = /<(li|div|section)\b[^>]*>[\s\S]*?<\/\1>/gi;
  const assignments = [];
  let match;

  while ((match = blockPattern.exec(String(html || '')))) {
    const block = match[0];
    const text = stripTags(block);
    if (text.length < 8 || !pendingWords.test(text) || doneWords.test(text)) continue;
    // 見出しや絞り込みパネルは「未提出の課題一覧」を含むため pendingWords に引っかかる。
    // これを課題として登録しないように、画面部品の文言と長すぎる本文を弾く
    if (MANABA_UI_NOISE.test(text)) continue;
    if (text.length > 200) continue;
    const url = findFirstLink(block, baseUrl);
    if (!url) continue;
    const deadlineText = (text.match(/20\d{2}[\/.-]\d{1,2}[\/.-]\d{1,2}[^\s　]*/)?.[0]) || '';
    // 実際の課題には必ず受付終了日時が入る。日付が取れない塊は課題ではない
    if (!deadlineText) continue;
    const sourceKey = `${text.slice(0, 100)}|${url}`;
    assignments.push({
      id: `manaba_${Buffer.from(sourceKey).toString('base64url').slice(0, 40)}`,
      title: text.replace(deadlineText, '').replace(pendingWords, '').trim().slice(0, 90) || '名称未取得',
      course: '',
      status: (text.match(pendingWords)?.[0]) || '未提出',
      deadlineText,
      deadline: normalizeDeadline(deadlineText),
      url,
      source: 'manaba',
      done: false
    });
  }

  return assignments;
}

function normalizeDeadline(text) {
  const value = String(text || '');
  const match = value.match(/(20\d{2})[\/.-](\d{1,2})[\/.-](\d{1,2})/);
  if (!match) return '';
  const [, year, month, day] = match;
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
}

function parseManabaAssignments(html, baseUrl) {
  const libraryAssignments = parseManabaLibraryAssignments(html, baseUrl);
  if (libraryAssignments.length) return libraryAssignments;

  const rows = String(html || '').match(/<tr\b[\s\S]*?<\/tr>/gi) || [];
  const pendingWords = /(未提出|未回答|未解答|未受験|未完了|未提出課題|受付中)/;
  const doneWords = /(提出済|回答済|解答済|完了|採点済)/;
  const assignments = [];

  rows.forEach((row, index) => {
    const cells = (row.match(/<t[dh]\b[\s\S]*?<\/t[dh]>/gi) || []).map(stripTags).filter(Boolean);
    const text = stripTags(row);
    if (!cells.length || !pendingWords.test(text) || doneWords.test(text)) return;

    const deadlineText = cells.find(cell => /20\d{2}[\/.-]\d{1,2}[\/.-]\d{1,2}/.test(cell)) || '';
    const status = cells.find(cell => pendingWords.test(cell)) || '未提出';
    if (MANABA_UI_NOISE.test(text)) return;
    const title = cells.find(cell => !pendingWords.test(cell) && cell !== deadlineText) || text.slice(0, 80);
    const course = cells.length >= 3 ? cells[0] : '';
    const url = findFirstLink(row, baseUrl);
    const sourceKey = `${title}|${deadlineText}|${url || index}`;

    assignments.push({
      id: `manaba_${Buffer.from(sourceKey).toString('base64url').slice(0, 40)}`,
      title,
      course,
      status,
      deadlineText,
      deadline: normalizeDeadline(deadlineText),
      url,
      source: 'manaba',
      done: false
    });
  });

  const blockAssignments = parseManabaAssignmentBlocks(html, baseUrl);
  const merged = new Map();
  [...assignments, ...blockAssignments].forEach(item => {
    merged.set(item.id, item);
  });
  // 解析漏れの保険。画面部品の文言がタイトルに残っているものは最後に落とす
  return [...merged.values()].filter(item => !MANABA_UI_NOISE.test(item.title));
}

function getHtmlTitle(html) {
  const match = String(html || '').match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  return stripTags(match ? match[1] : '');
}

function getTextPreview(html) {
  return stripTags(html).slice(0, 300);
}

async function scrapeManabaCredential(credentialDoc) {
  const credential = credentialDoc.data();
  const baseUrl = credential.baseUrl || DEFAULT_MANABA_BASE_URL;
  const loginUrl = buildUrl(baseUrl, credential.loginPath || DEFAULT_MANABA_LOGIN_PATH);
  const assignmentsUrl = buildUrl(baseUrl, credential.assignmentsPath || DEFAULT_MANABA_ASSIGNMENTS_PATH);
  const username = String(credential.loginId || '');
  const password = String(credential.password || '');
  const usernameField = credential.usernameField || 'userid';
  const passwordField = credential.passwordField || 'password';
  if (!username || !password) throw new Error('ログインIDまたはパスワードが未設定です。');

  let cookies = [];
  const loginPage = await fetch(loginUrl, {
    method: 'GET',
    redirect: 'manual',
    signal: AbortSignal.timeout(20000)
  });
  cookies = mergeCookies(cookies, parseCookieHeaders(loginPage.headers));
  const loginHtml = await loginPage.text().catch(() => '');
  const body = extractHiddenInputs(loginHtml);
  body.set(usernameField, username);
  body.set(passwordField, password);

  const postUrl = findLoginFormAction(loginHtml, loginUrl);
  const loginResponse = await fetch(postUrl, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Cookie: cookies.join('; ')
    },
    signal: AbortSignal.timeout(20000),
    body
  });
  cookies = mergeCookies(cookies, parseCookieHeaders(loginResponse.headers));

  const assignmentsResponse = await fetch(assignmentsUrl, {
    method: 'GET',
    headers: { Cookie: cookies.join('; ') },
    signal: AbortSignal.timeout(20000)
  });
  let html = await assignmentsResponse.text();
  if (!assignmentsResponse.ok) {
    throw new Error(`課題一覧の取得に失敗しました (${assignmentsResponse.status})。`);
  }

  let assignments = parseManabaAssignments(html, assignmentsUrl);
  const checkedUrls = [assignmentsUrl];

  if (!assignments.length) {
    const candidateUrls = findManabaPendingLinks(html, assignmentsUrl);
    for (const candidateUrl of candidateUrls) {
      const candidateResponse = await fetch(candidateUrl, {
        method: 'GET',
        headers: { Cookie: cookies.join('; ') },
        signal: AbortSignal.timeout(20000)
      });
      const candidateHtml = await candidateResponse.text();
      checkedUrls.push(candidateUrl);
      if (!candidateResponse.ok) continue;
      const candidateAssignments = parseManabaAssignments(candidateHtml, candidateUrl);
      if (candidateAssignments.length) {
        html = candidateHtml;
        assignments = candidateAssignments;
        break;
      }
    }
  }

  await db.collection('manaba_assignments').doc(credentialDoc.id).set({
    owner: credential.owner || '',
    ownerUid: credentialDoc.id,
    assignments,
    lastSyncedAt: new Date().toISOString(),
    lastSyncStatus: 'success',
    lastSyncError: '',
    lastSyncTitle: getHtmlTitle(html),
    lastSyncPreview: assignments.length ? '' : getTextPreview(html),
    lastCheckedUrls: checkedUrls
  }, { merge: true });

  return assignments.length;
}

async function syncManabaCredentialDoc(credentialDoc) {
  try {
    return { uid: credentialDoc.id, count: await scrapeManabaCredential(credentialDoc), status: 'success' };
  } catch (error) {
    await db.collection('manaba_assignments').doc(credentialDoc.id).set({
      ownerUid: credentialDoc.id,
      lastSyncedAt: new Date().toISOString(),
      lastSyncStatus: 'error',
      lastSyncError: error.message
    }, { merge: true });
    return { uid: credentialDoc.id, count: 0, status: 'error', message: error.message };
  }
}

// ------------------------------------------------------------------
// manaba締切プッシュ通知 (締切2日前)
// ------------------------------------------------------------------

// 授業期間だけ使う機能 (manaba の締切通知・出席通知) のスイッチ。false の間は定期実行されても何も送らずに終わる。
// 関数・通知先 (push_tokens)・出席の表示設定は残すので、次の授業が始まったら true にするだけで戻る。
// assets/js/common.js の CLASS_FEATURES_ENABLED と同じ値にすること
const CLASS_FEATURES_ENABLED = false;

const MANABA_REMINDER_DAYS_BEFORE = 2;
const APP_URL = 'https://q-jong.web.app/';

/**
 * 通知1件ぶんの送信内容。ブラウザ・PWA (Web プッシュ) と iOS アプリ (APNs) の両方に届く形にする。
 * 同じ tag の通知は上書きして1つにまとめる (Web は tag、iOS は apns-collapse-id)。
 * iOS アプリは通知をタップすると data.link のページを開く (assets/js/common.js の listenNativeNotificationTaps)
 */
function pushMessage(tokens, { title, body, tag, link = APP_URL }) {
  return {
    tokens,
    notification: { title, body },
    data: { link },
    webpush: {
      fcmOptions: { link },
      // 通知のアイコンは公式キャラ (船長) の顔 (iOS アプリはアプリのアイコンが出る)。
      // 船長を出し始める日時 (assets/js/common.js の CAPTAIN_REVEAL_AT と同じ) より前は、これまでのアイコン
      notification: { icon: Date.now() >= Date.parse('2026-10-04T00:00:00+09:00') ? '/assets/img/captain/icon.png' : '/assets/icon.png', tag }
    },
    apns: {
      headers: { 'apns-collapse-id': String(tag).slice(0, 64) },
      payload: { aps: { sound: 'default', 'thread-id': String(tag) } }
    }
  };
}

/** 送れなかった (失効した) トークンを push_tokens から消す */
async function removeInvalidPushTokens(tokenDoc, tokenEntries, tokens, response) {
  const invalidTokens = new Set();
  response.responses.forEach((sendResult, index) => {
    if (sendResult.success) return;
    const code = String(sendResult.error?.code || '');
    if (code.includes('registration-token-not-registered') || code.includes('invalid-registration-token')) {
      invalidTokens.add(tokens[index]);
    }
  });
  if (invalidTokens.size) {
    await tokenDoc.ref.set({
      tokens: tokenEntries.filter(entry => !invalidTokens.has(String(entry?.token || ''))),
      updatedAt: new Date().toISOString()
    }, { merge: true });
  }
}

// 新しく作られたスポーツくじを全員に知らせる通知 (notifyNewEvents・sendPushToEveryone) は 63.2 でスポーツくじと一緒に無くした

function parseManabaDeadlineDateParts(item) {
  const rawText = String(item?.deadlineText || item?.deadline || '').trim();
  if (!rawText) return null;

  const normalizedText = rawText
    .replace(/[年月]/g, '/')
    .replace(/[日]/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const dateMatch = normalizedText.match(/(20\d{2})[\/.-](\d{1,2})[\/.-](\d{1,2})/);
  if (!dateMatch) return null;

  const [, year, month, day] = dateMatch;
  return { year: Number(year), month: Number(month), day: Number(day) };
}

function getDaysUntilManabaDeadline(item, todayKey) {
  const parts = parseManabaDeadlineDateParts(item);
  if (!parts) return null;
  const [todayYear, todayMonth, todayDay] = String(todayKey).split('-').map(Number);
  const diffMs = Date.UTC(parts.year, parts.month - 1, parts.day)
    - Date.UTC(todayYear, todayMonth - 1, todayDay);
  return Math.round(diffMs / 86400000);
}

function buildDeadlineReminderBody(targets) {
  const lines = targets.slice(0, 4).map(({ item, daysLeft }) => {
    const label = daysLeft <= 0 ? '今日締切' : `あと${daysLeft}日`;
    const course = item.course ? `（${item.course}）` : '';
    return `${label}: ${item.title || '名称未取得'}${course}`;
  });
  if (targets.length > lines.length) {
    lines.push(`ほか${targets.length - lines.length}件`);
  }
  return lines.join('\n');
}

export const sendManabaDeadlineReminders = onSchedule({
  region: 'asia-northeast1',
  schedule: '0 9 * * *',
  timeZone: 'Asia/Tokyo',
  timeoutSeconds: 300
}, async () => {
  if (!CLASS_FEATURES_ENABLED) return;

  const tokensSnapshot = await db.collection('push_tokens').get();
  if (tokensSnapshot.empty) {
    console.log('sendManabaDeadlineReminders: 通知先トークンがないためスキップしました。');
    return;
  }

  // 通知対象ユーザーの課題を最新化してから判定する
  for (const tokenDoc of tokensSnapshot.docs) {
    const credentialDoc = await db.collection('manaba_credentials').doc(tokenDoc.id).get();
    if (credentialDoc.exists) {
      await syncManabaCredentialDoc(credentialDoc);
    }
  }

  const todayKey = getJstDateKey();
  const results = [];

  for (const tokenDoc of tokensSnapshot.docs) {
    const uid = tokenDoc.id;
    const tokenEntries = Array.isArray(tokenDoc.data().tokens) ? tokenDoc.data().tokens : [];
    const tokens = [...new Set(tokenEntries.map(entry => String(entry?.token || '')).filter(Boolean))];
    if (!tokens.length) continue;

    const assignmentsRef = db.collection('manaba_assignments').doc(uid);
    const assignmentsDoc = await assignmentsRef.get();
    if (!assignmentsDoc.exists) continue;

    const record = assignmentsDoc.data();
    const assignments = Array.isArray(record.assignments) ? record.assignments : [];
    const sentMap = record.deadlineRemindersSent || {};

    // 提出済み・消滅した課題の送信記録は掃除する
    const currentIds = new Set(assignments.map(item => item?.id).filter(Boolean));
    const nextSentMap = {};
    Object.entries(sentMap).forEach(([id, at]) => {
      if (currentIds.has(id)) nextSentMap[id] = at;
    });

    const targets = [];
    assignments.forEach(item => {
      if (!item || item.done || !item.id) return;
      const daysLeft = getDaysUntilManabaDeadline(item, todayKey);
      if (daysLeft === null || daysLeft < 0 || daysLeft > MANABA_REMINDER_DAYS_BEFORE) return;
      if (nextSentMap[item.id]) return;
      targets.push({ item, daysLeft });
    });

    if (!targets.length) {
      if (Object.keys(nextSentMap).length !== Object.keys(sentMap).length) {
        await assignmentsRef.set({ deadlineRemindersSent: nextSentMap }, { merge: true });
      }
      continue;
    }

    targets.sort((a, b) => a.daysLeft - b.daysLeft);
    const response = await admin.messaging().sendEachForMulticast(pushMessage(tokens, {
      title: `📚 締切が近い課題が${targets.length}件あります`,
      body: buildDeadlineReminderBody(targets),
      tag: 'manaba-deadline-reminder'
    }));

    // 失効したトークンを削除する
    await removeInvalidPushTokens(tokenDoc, tokenEntries, tokens, response);

    const nowIso = new Date().toISOString();
    targets.forEach(({ item }) => {
      nextSentMap[item.id] = nowIso;
    });
    await assignmentsRef.set({ deadlineRemindersSent: nextSentMap }, { merge: true });

    results.push({
      uid,
      notified: targets.length,
      success: response.successCount,
      failure: response.failureCount
    });
  }

  console.log('sendManabaDeadlineReminders results:', JSON.stringify(results));
});

// ------------------------------------------------------------------
// 出席登録のプッシュ通知 (授業開始時刻)
// ------------------------------------------------------------------

// assets/js/main.js の ATTENDANCE_SCHEDULE / ATTENDANCE_USER_OVERRIDES / ATTENDANCE_USER_CLASSES
// と同じ内容。時間割を変えるときは両方を直すこと。
// 通知を送るレートの下限は settings/app の attendance_min_rate (管理画面で変えられる)。
// 無いときの既定値は assets/js/common.js の ATTENDANCE_MIN_RATE_DEFAULT と揃えること
const ATTENDANCE_MIN_RATE_DEFAULT = 3000;
const ATTENDANCE_SCHEDULE = {
  1: [{ name: 'ネットワーク・データ工学実験', start: '14:00', room: 642 }],
  2: [{ name: '物理の世界と先端技術', start: '15:00', room: 622 }],
  3: [
    { name: '技術者倫理', start: '09:00', room: 647 },
    { name: 'データベース工学', start: '12:00', room: 647 },
    { name: 'デザインプロジェクト設計', start: '14:00', room: 647 }
  ],
  4: [
    { name: 'データマイニング', start: '09:00', room: 611 },
    { name: '国際社会論', start: '11:00', room: 435 }
  ]
};
const ATTENDANCE_USER_OVERRIDES = {
  kosuke: [{ day: 2, from: '14:30', to: '15:30', room: 646 }],
  mahhii: [{ day: 2, from: '14:30', to: '15:30', room: 646 }]
};
// 共通の時間割に無い、その人だけが取っている授業。開始時刻にその人にだけ通知する
const ATTENDANCE_USER_CLASSES = {
  kosuke: [{ day: 1, name: '月曜1・2限', start: '09:00', room: 642 }],
  mahhii: [{ day: 1, name: '月曜1・2限', start: '09:00', room: 642 }]
};
const ATTENDANCE_NOTICE_WINDOW_MINUTES = 5;
const ATTENDANCE_URL_BASE = 'https://attendance.is.chibatech.ac.jp/attendance/class_room/';

function attendanceToMinutes(hhmm) {
  const [hour, minute] = String(hhmm).split(':').map(Number);
  return hour * 60 + minute;
}

/** JST での曜日 (0=日) と、0時からの経過分 */
function getJstDayAndMinutes(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Tokyo',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(date).reduce((acc, part) => {
    acc[part.type] = part.value;
    return acc;
  }, {});

  const dowMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  // ロケールによっては深夜0時が "24" になるため丸める
  const hour = Number(parts.hour) % 24;
  return { dow: dowMap[parts.weekday], minutes: hour * 60 + Number(parts.minute) };
}

/** その人がその時刻に向かう教室。例外設定があれば優先する */
function resolveAttendanceRoom(username, dow, minutes, slot) {
  const overrides = ATTENDANCE_USER_OVERRIDES[String(username || '').toLowerCase()] || [];
  const override = overrides.find(entry =>
    entry.day === dow
    && minutes >= attendanceToMinutes(entry.from)
    && minutes <= attendanceToMinutes(entry.to)
  );
  return override ? override.room : slot.room;
}

/**
 * 1つの授業ぶんの通知を送る。slot.user があればその人だけに送る (ユーザー別の追加授業)。
 * 送る前に attendance_notices に枠を押さえ、再試行で二重に通知しないようにする。
 */
async function sendAttendanceNoticeForSlot(slot, { dow, minutes, todayKey }) {
  const noticeId = `${todayKey}_${slot.start.replace(':', '')}${slot.user ? `_${slot.user}` : ''}`;
  const noticeRef = db.collection('attendance_notices').doc(noticeId);

  const claimed = await db.runTransaction(async transaction => {
    const doc = await transaction.get(noticeRef);
    if (doc.exists) return false;
    transaction.set(noticeRef, {
      course: slot.name,
      start: slot.start,
      ...(slot.user ? { user: slot.user } : {}),
      createdAt: new Date().toISOString()
    });
    return true;
  });
  if (!claimed) return { course: slot.name, user: slot.user, skipped: 'already_sent' };

  const [settingsDoc, tokensSnapshot, playersSnapshot] = await Promise.all([
    db.collection('settings').doc('app').get(),
    db.collection('push_tokens').get(),
    db.collection('players').get()
  ]);

  const allowedUsers = new Set(
    Array.isArray(settingsDoc.data()?.attendance_allowed_users) ? settingsDoc.data().attendance_allowed_users : []
  );
  const minRateSetting = Number(settingsDoc.data()?.attendance_min_rate);
  const minRate = Number.isFinite(minRateSetting) ? Math.max(0, Math.round(minRateSetting)) : ATTENDANCE_MIN_RATE_DEFAULT;
  const rateByName = new Map(playersSnapshot.docs.map(doc => [doc.data().name, normalizeRate(doc.data().score)]));

  let notified = 0;
  let success = 0;
  let failure = 0;

  for (const tokenDoc of tokensSnapshot.docs) {
    const data = tokenDoc.data();
    const owner = String(data.owner || '');

    // 出席ボタンを出していない人には通知しない
    if (!owner || !allowedUsers.has(owner)) continue;

    // その人だけの授業は、本人以外には送らない
    if (slot.user && owner.toLowerCase() !== slot.user) continue;

    // レートが足りない人にも通知しない (画面のボタンと同じ条件)
    const rate = rateByName.get(owner);
    if (rate === undefined || rate < minRate) continue;

    const tokenEntries = Array.isArray(data.tokens) ? data.tokens : [];
    const tokens = [...new Set(tokenEntries.map(entry => String(entry?.token || '')).filter(Boolean))];
    if (!tokens.length) continue;

    const room = slot.user ? slot.room : resolveAttendanceRoom(owner, dow, minutes, slot);
    const response = await admin.messaging().sendEachForMulticast(pushMessage(tokens, {
      title: '📋 出席の時間です',
      body: `${slot.name}（${room}教室）`,
      tag: `attendance-${todayKey}-${slot.start}`,
      link: `${ATTENDANCE_URL_BASE}${room}`
    }));

    notified += 1;
    success += response.successCount;
    failure += response.failureCount;

    // 失効したトークンを削除する
    await removeInvalidPushTokens(tokenDoc, tokenEntries, tokens, response);
  }

  await noticeRef.set({ notified, success, failure }, { merge: true });
  return { course: slot.name, user: slot.user, start: slot.start, notified, success, failure };
}

export const sendAttendanceNotices = onSchedule({
  region: 'asia-northeast1',
  schedule: '0,30 9-18 * * 1-4',
  timeZone: 'Asia/Tokyo',
  timeoutSeconds: 120
}, async () => {
  if (!CLASS_FEATURES_ENABLED) return;

  const { dow, minutes } = getJstDayAndMinutes();
  const isStartingNow = slot => slot.day === undefined || slot.day === dow
    ? Math.abs(minutes - attendanceToMinutes(slot.start)) <= ATTENDANCE_NOTICE_WINDOW_MINUTES
    : false;
  const slots = [
    ...(ATTENDANCE_SCHEDULE[dow] || []).filter(isStartingNow),
    ...Object.entries(ATTENDANCE_USER_CLASSES).flatMap(([user, classes]) =>
      classes.filter(isStartingNow).map(slot => ({ ...slot, user }))
    )
  ];

  // 授業の開始時刻でなければ、DBを一切読まずに終わる
  if (!slots.length) return;

  const context = { dow, minutes, todayKey: getJstDateKey() };
  const results = [];
  for (const slot of slots) {
    results.push(await sendAttendanceNoticeForSlot(slot, context));
  }

  console.log('sendAttendanceNotices results:', JSON.stringify(results));
});

// 関数名は据え置き。リネームすると Cloud Scheduler のジョブが作り直され、
// 旧ジョブが消し漏れると同じ日に二重で補正が走るおそれがあるため。
export const collectDailyPointTax = onSchedule({
  region: 'asia-northeast1',
  schedule: '5 0 * * *',
  timeZone: 'Asia/Tokyo'
}, async () => {
  const result = await applyDailyRateReversionForToday();
  console.log('applyDailyRateReversion result:', result);
  await rebuildRateChartQuietly('daily_rate_reversion');
});

/**
 * クライアントは画面で読み込んだ全データを丸ごと送ってくる。
 * players.score をそのまま書くと、読み込んだあとに入った変化 (カジノの精算、
 * 別の人の送金、日次補正など) を古い値で巻き戻してしまうので、
 * 読み込み時点の値 (_baseScore) との差だけを「今の値」に足す。
 * 増減ログもここで実際の前後の値から作り直し、クライアントの送ってきたログは
 * source / reason / actor / createdAt を借りるだけにする。
 * _baseScore が無い (古いページから送られた) プレイヤーは従来どおり送られた値で上書きする。
 */
function rebasePlayerScores(players, snapshot, clientEntries, fallbackMeta) {
  const currentById = new Map(snapshot.docs.map(doc => [doc.id, doc.data()]));
  const metaByPlayer = new Map();
  clientEntries.forEach(entry => {
    if (entry && entry.player && !metaByPlayer.has(entry.player)) metaByPlayer.set(entry.player, entry);
  });

  const scores = new Map();
  const history = [];
  players.forEach((player, index) => {
    if (!player || !player.name) return;
    const docId = getItemDocId('scores', player, index);
    const current = currentById.get(docId);
    const sent = normalizeRate(player.score);
    if (!current) {
      scores.set(docId, sent);
      return;
    }

    const before = normalizeRate(current.score);
    const base = Number(player._baseScore);
    const after = Number.isFinite(base) ? normalizeRate(before + sent - normalizeRate(base)) : sent;
    scores.set(docId, after);
    if (after === before) return;

    const meta = metaByPlayer.get(player.name) || {};
    const at = String(meta.createdAt || fallbackMeta.at);
    const id = rateHistoryDocId(player.name, at);
    history.push({
      id,
      player: player.name,
      beforeScore: before,
      afterScore: after,
      delta: after - before,
      source: String(meta.source || 'rate_update'),
      reason: String(meta.reason || ''),
      actor: String(meta.actor || fallbackMeta.actor),
      createdAt: at
    });
  });
  return { scores, history };
}

export const updateAllData = onRequest({ region: 'asia-northeast1' }, async (req, res) => {
  setCors(req, res);
  if (req.method === 'OPTIONS') {
    res.status(204).send('');
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ status: 'error', message: 'Method Not Allowed' });
    return;
  }

  try {
    const body = req.body || {};
    const decoded = await getVerifiedAuthToken(req);
    if (!decoded) {
      res.status(401).json({ status: 'error', message: '認証が必要です。' });
      return;
    }

    const data = body.data || {};
    // 廃止した機能が残っている前の画面 (開いたままのタブ) は、送る全データに廃止したコレクションを必ず入れてくる
    // (以前の common.js の createEmptyData にあったため)。そうした古い画面からの保存は受け付けない。
    //   - 63.1 で廃止: lotteries・gift_codes (宝くじ・プレゼントコード・ログインボーナス)。受け付けると、宝くじの代金だけ
    //     引かれて券が残らない・使い切ったプレゼントコードが何度でも使える・ログインボーナスが受け取れ続ける、になるため
    //   - 63.2 で廃止: sports_bets・career_posts (スポーツくじ・レート送金・就活)。受け付けると、くじの賭け金だけ引かれて
    //     投票が残らない・マイページのレート送金ができてしまう、になるため
    if (RETIRED_SAVE_KEYS.some(key => Object.hasOwn(data, key))) {
      res.status(409).json({ status: 'error', message: '画面が古いままです。ページを再読み込みしてから、もう一度操作してください。' });
      return;
    }
    const pointHistoryEntries = Array.isArray(body.pointHistoryEntries) ? body.pointHistoryEntries : [];
    const actor = decoded.username || decoded.uid;
    const nowIso = new Date().toISOString();

    // 廃止した宝くじ (lotteries)・プレゼントコード (gift_codes)・スポーツくじ (sports_bets)・就活の投稿 (career_posts) は
    // FIREBASE_COLLECTIONS に無いので、ここでは読み書きしない (残っている文書も消さない)
    const historyCount = await db.runTransaction(async transaction => {
      const snapshots = new Map();
      for (const [key, collectionName] of Object.entries(FIREBASE_COLLECTIONS)) {
        snapshots.set(key, await transaction.get(db.collection(collectionName)));
      }

      const scoreWrites = rebasePlayerScores(
        Array.isArray(data.scores) ? data.scores : [],
        snapshots.get('scores'),
        pointHistoryEntries,
        { actor, at: nowIso }
      );

      for (const [key, collectionName] of Object.entries(FIREBASE_COLLECTIONS)) {
        const collectionRef = db.collection(collectionName);
        const nextIds = new Set();
        const existingById = new Map(snapshots.get(key).docs.map(doc => [doc.id, doc.data()]));

        (Array.isArray(data[key]) ? data[key] : []).forEach((item, index) => {
          const docId = getItemDocId(key, item, index);
          nextIds.add(docId);
          const payload = { ...item };
          delete payload._docId;
          delete payload._baseScore;
          if (key === 'scores' && scoreWrites.scores.has(docId)) {
            payload.score = scoreWrites.scores.get(docId);
          }
          // 永久Pro会員 (57.5〜。購入で買ったもの (購入は 63.1 で廃止。買った人はそのまま)・58.3〜はトークンを持つ人) は、印を消さず、一般に戻されても Pro のままにする
          if (key === 'scores' && existingById.get(docId)?.proForever === true) {
            payload.proForever = true;
            if (!payload.status || payload.status === 'none') payload.status = 'pro';
          }
          // 永久ラグジュアリー会員 (59.6〜。トークンを3つ以上持つ人) は、ラグジュアリーから下げない
          if (key === 'scores' && existingById.get(docId)?.luxForever === true) {
            payload.luxForever = true;
            payload.status = 'luxury';
          }
          // トークン (58.3〜) は HL でだけ増える。画面から送り直された値では変えない
          if (key === 'scores' && existingById.has(docId)) {
            const tokens = Math.max(0, Math.floor(Number(existingById.get(docId).tokens) || 0));
            if (tokens > 0) payload.tokens = tokens;
            else delete payload.tokens;
          }
          transaction.set(collectionRef.doc(docId), payload);
        });

        snapshots.get(key).docs.forEach(doc => {
          if (!nextIds.has(doc.id)) {
            transaction.delete(doc.ref);
          }
        });
      }

      scoreWrites.history.forEach(entry => {
        transaction.set(db.collection('point_history').doc(entry.id), entry);
      });

      transaction.set(db.collection('settings').doc('app'), {
        attendance_allowed_users: Array.isArray(data.attendance_allowed_users) ? data.attendance_allowed_users : [],
        updatedAt: nowIso
      }, { merge: true });

      return scoreWrites.history.length;
    });

    // レートが動いたときだけグラフ用データを作り直す (失敗しても保存自体は成功扱い)
    if (historyCount > 0) {
      await rebuildRateChartQuietly('updateAllData');
    }

    res.status(200).json({ status: 'success', message: 'データをFirebaseに保存しました。' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ status: 'error', message: `Firebase書き込み失敗: ${error.message}` });
  }
});

export const rebuildRateChart = onRequest({ region: 'asia-northeast1' }, async (req, res) => {
  setCors(req, res);
  if (req.method === 'OPTIONS') {
    res.status(204).send('');
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ status: 'error', message: 'Method Not Allowed' });
    return;
  }

  try {
    if (!await hasWriteAccess(req, req.body || {})) {
      res.status(401).json({ status: 'error', message: '認証が必要です。' });
      return;
    }

    const payload = await rebuildRateChartFromHistory();
    res.status(200).json({
      status: 'success',
      message: `レート推移を${payload.days.length}日ぶん組み立てました。`,
      days: payload.days.length,
      players: payload.players.length
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ status: 'error', message: `レート推移の再構築に失敗しました: ${error.message}` });
  }
});

// -----------------------------------------------------------------
// 参加ボーナス
//   指定した日 (JST) に麻雀・カジノに参加した回数に応じてレートを配る。数え方は participation-bonus.js。
//   管理者 (admin クレーム) だけが呼べる。preview は数えるだけ、grant で配る。
//   同じ日には1回しか配れない (bonus_runs/participation_{日付} に配った内容を残す。rules に無いので画面からは読み書きできない)
// -----------------------------------------------------------------
const BONUS_RUN_COLLECTION = 'bonus_runs';

function participationBonusRunRef(dateKey) {
  return db.collection(BONUS_RUN_COLLECTION).doc(`participation_${dateKey}`);
}

/** その日の増減ログを読んで、人ごとの参加回数を数える */
async function participationCountsOn(dateKey) {
  const { start, end } = jstDayRange(dateKey);
  const snapshot = await db.collection('point_history')
    .where('createdAt', '>=', start)
    .where('createdAt', '<', end)
    .get();
  const entries = snapshot.docs.map(doc => doc.data());
  return tallyParticipation(entries, RATE_EXCLUDED_PLAYERS);
}

async function previewParticipationBonus(dateKey, units) {
  const [counts, playersSnapshot, runDoc] = await Promise.all([
    participationCountsOn(dateKey),
    db.collection('players').get(),
    participationBonusRunRef(dateKey).get()
  ]);
  const knownPlayers = new Set(playersSnapshot.docs.map(doc => doc.data().name));
  const grants = buildParticipationGrants(counts, units, knownPlayers);
  return {
    date: dateKey,
    ...units,
    grants,
    total: grants.reduce((sum, grant) => sum + grant.bonus, 0),
    alreadyGranted: runDoc.exists ? runDoc.data() : null
  };
}

async function grantParticipationBonus(dateKey, units, actor) {
  const counts = await participationCountsOn(dateKey);
  const runRef = participationBonusRunRef(dateKey);
  const result = await db.runTransaction(async transaction => {
    const [runDoc, playersSnapshot] = await Promise.all([
      transaction.get(runRef),
      transaction.get(db.collection('players'))
    ]);
    if (runDoc.exists) {
      const run = runDoc.data();
      throw new ParticipationBonusError(409, `${dateKey} の参加ボーナスは配布済みです (${run.grantedAt} / 合計 ${run.total})。`);
    }
    const playerDocs = new Map(playersSnapshot.docs.map(doc => [doc.data().name, doc]));
    const grants = buildParticipationGrants(counts, units, new Set(playerDocs.keys()));
    if (grants.length === 0) {
      throw new ParticipationBonusError(409, `${dateKey} に麻雀・カジノに参加した人がいません。`);
    }

    const at = new Date().toISOString();
    const applied = grants.map(grant => {
      const playerDoc = playerDocs.get(grant.player);
      const beforeScore = normalizeRate(playerDoc.data().score);
      const afterScore = beforeScore + grant.bonus;
      transaction.update(playerDoc.ref, { score: afterScore });
      const historyId = rateHistoryDocId(grant.player, at);
      transaction.set(db.collection('point_history').doc(historyId), {
        id: historyId,
        player: grant.player,
        beforeScore,
        afterScore,
        delta: grant.bonus,
        source: PARTICIPATION_BONUS_SOURCE,
        reason: participationBonusReason(dateKey, grant),
        actor,
        createdAt: at
      });
      return { ...grant, beforeScore, afterScore };
    });
    const total = applied.reduce((sum, grant) => sum + grant.bonus, 0);
    transaction.set(runRef, { date: dateKey, ...units, grants: applied, total, grantedBy: actor, grantedAt: at });
    return { date: dateKey, ...units, grants: applied, total, grantedAt: at };
  });
  await rebuildRateChartQuietly(PARTICIPATION_BONUS_SOURCE);
  return result;
}

export const participationBonus = onRequest({ region: 'asia-northeast1' }, async (req, res) => {
  setCors(req, res);
  if (req.method === 'OPTIONS') {
    res.status(204).send('');
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ status: 'error', message: 'Method Not Allowed' });
    return;
  }

  try {
    const decoded = await getVerifiedAuthToken(req);
    if (!decoded || decoded.admin !== true) {
      res.status(403).json({ status: 'error', message: '管理者としてログインしてください。' });
      return;
    }
    const body = req.body || {};
    const dateKey = String(body.date || getJstDateKey());
    jstDayRange(dateKey);
    const units = normalizeBonusUnits(body);
    const action = String(body.action || 'preview');
    let payload;
    if (action === 'preview') {
      payload = await previewParticipationBonus(dateKey, units);
    } else if (action === 'grant') {
      payload = await grantParticipationBonus(dateKey, units, String(decoded.username || 'admin'));
    } else {
      throw new ParticipationBonusError(400, '不明な操作です。');
    }
    res.status(200).json({ status: 'success', ...payload });
  } catch (error) {
    if (error instanceof ParticipationBonusError) {
      res.status(error.status).json({ status: 'error', message: error.message });
      return;
    }
    console.error(error);
    res.status(500).json({ status: 'error', message: `参加ボーナスの処理に失敗しました: ${error.message}` });
  }
});

// -----------------------------------------------------------------
// 船底 (レートが低い人の地下労働)
//   ルールは underground.js。積荷を正しい木箱に仕分けるたびにレートが上がる (既定 +1、上限1000まで、時間の制限なし)。
//   積荷は1回ぶん (既定20個) ずつ渡し、答えをまとめて受け取って採点する。次の積荷も1つ先に渡しておくので、
//   画面は答えを送りながら止まらずに続けられる。
//   記録 underground/{player} は Cloud Functions だけが読み書きする (rules で禁止)。
//   数値は settings/app の underground_* で変えられる (管理画面)。チンチロは 50.5 で休止した。
// -----------------------------------------------------------------
const UNDERGROUND_COLLECTION = 'underground';

function undergroundRef(username) {
  return db.collection(UNDERGROUND_COLLECTION).doc(toDocId(username));
}

async function loadUndergroundSettings() {
  const settingsDoc = await db.collection('settings').doc('app').get();
  return undergroundSettingsFrom(settingsDoc.exists ? settingsDoc.data() : {});
}

function newShipment(settings, at) {
  return {
    id: `${Date.now().toString(36)}${randomInt(1e9).toString(36)}`,
    items: generateShipmentItems(randomInt, settings.itemsPerShipment),
    startedAt: at
  };
}

/** 本人のレートと船底の記録をトランザクションで読む (読むのはここだけ。このあとは書くだけにすること) */
async function readUndergroundState(transaction, username) {
  const ref = undergroundRef(username);
  const [undergroundDoc, playerSnapshot] = await Promise.all([
    transaction.get(ref),
    transaction.get(playerQuery(username))
  ]);
  if (playerSnapshot.empty) {
    throw new UndergroundError(404, 'プレイヤーが見つかりません。');
  }
  const playerDoc = playerSnapshot.docs[0];
  return {
    ref,
    playerDoc,
    score: normalizeRate(playerDoc.data().score),
    record: normalizeUndergroundRecord(undergroundDoc.exists ? undergroundDoc.data() : null, username)
  };
}

/** 画面に返す共通の形 */
/**
 * 指名手配の賞金首 (58.0〜)。賞金首がいるあいだは船底を閉じて指名手配だけにし、いないあいだは船底だけにする
 * (ゲーム一覧のカードも同じ。functions/wanted.js の pickWantedTarget)
 */
async function currentWantedTarget() {
  return pickWantedTarget(wantedPlayersFrom(await db.collection('players').get()));
}

function undergroundPayload({ score, record }, settings, wantedTarget = null) {
  return {
    me: record.player,
    score,
    canWork: !wantedTarget && canWorkUnderground(score, settings),
    closedByWanted: wantedTarget ? { name: wantedTarget.name, score: wantedTarget.score } : null,   // 賞金首がいて閉まっている (58.0〜)
    underground: publicUndergroundRecord(record),
    settings,
    now: new Date().toISOString()
  };
}

async function undergroundStatus(username, settings) {
  const [state, wantedTarget] = await Promise.all([
    db.runTransaction(transaction => readUndergroundState(transaction, username)),
    currentWantedTarget()
  ]);
  return undergroundPayload(state, settings, wantedTarget);
}

/** 仕分けを始める。途中の積荷があれば捨てて、いまの積荷と次の積荷を新しく渡す */
async function undergroundStartShipment(username, settings) {
  const at = new Date().toISOString();
  const wantedTarget = await currentWantedTarget();
  if (wantedTarget) {
    throw new UndergroundError(403, `指名手配の賞金首 (${wantedTarget.name}) がいるあいだは、船底は閉まっています。`);
  }
  const state = await db.runTransaction(async transaction => {
    const current = await readUndergroundState(transaction, username);
    if (!canWorkUnderground(current.score, settings)) {
      throw new UndergroundError(403, `船底で仕分けできるのはレートが${settings.maxRate}未満の人だけです。`);
    }
    const record = { ...current.record, shipment: newShipment(settings, at), nextShipment: newShipment(settings, at), updatedAt: at };
    transaction.set(current.ref, record);
    return { ...current, record };
  });
  return undergroundPayload(state, settings);
}

/**
 * 仕分けの答えを受け取って採点し、その場でレートを動かす (上限まで)。
 * body.next が true で、まだ上限に届いていなければ、先に渡してあった次の積荷をいまの積荷に繰り上げ、
 * その次の積荷を新しく渡す。やめるとき・上限に届いたときは両方片付ける
 */
async function undergroundSubmitShipment(username, body, settings) {
  const at = new Date().toISOString();
  // 賞金首が出たら、いま仕分けている積荷までは数え、次の積荷には進ませない (58.0〜)
  const wantedTarget = await currentWantedTarget();
  let grade = null;
  let change = null;
  let rejected = null;
  const state = await db.runTransaction(async transaction => {
    grade = null;
    change = null;
    rejected = null;
    const current = await readUndergroundState(transaction, username);
    const shipment = current.record.shipment;
    if (!shipment || shipment.id !== String(body.shipmentId || '')) {
      throw new UndergroundError(409, 'この積荷はもう片付いています。');
    }
    const answers = Array.isArray(body.answers) ? body.answers.slice(0, shipment.items.length) : [];
    const result = gradeShipment(shipment.items, answers);
    try {
      validateShipmentTiming(Date.parse(at) - Date.parse(shipment.startedAt), result.answered);
    } catch (error) {
      // 速すぎる答えは、この積荷を片付けてレートは動かさない
      rejected = error;
      const record = { ...current.record, shipment: null, nextShipment: null, updatedAt: at };
      transaction.set(current.ref, record);
      return { ...current, record };
    }

    // 上限に届いている人は動かさない (途中で借入などをして上限を超えた場合も)
    const moved = canWorkUnderground(current.score, settings)
      ? workRateChange(current.score, result, settings)
      : { beforeScore: current.score, afterScore: current.score, delta: 0, capped: false };
    if (moved.delta !== 0) {
      transaction.update(current.playerDoc.ref, { score: moved.afterScore });
      const historyId = rateHistoryDocId(username, at);
      transaction.set(db.collection('point_history').doc(historyId), {
        id: historyId,
        player: username,
        beforeScore: moved.beforeScore,
        afterScore: moved.afterScore,
        delta: moved.delta,
        source: UNDERGROUND_WORK_SOURCE,
        reason: workReason(result, moved),
        actor: username,
        createdAt: at
      });
    }
    // 繰り上げた積荷は、いまから仕分け始めたものとして速さを測る (先に渡してあった時間を数えない)
    const keepGoing = body.next && !wantedTarget && canWorkUnderground(moved.afterScore, settings);
    const queued = current.record.nextShipment;
    const shipments = keepGoing
      ? { shipment: queued ? { ...queued, startedAt: at } : newShipment(settings, at), nextShipment: newShipment(settings, at) }
      : { shipment: null, nextShipment: null };
    const record = applyShipmentResult(current.record, result, moved, at, shipments);
    transaction.set(current.ref, record);
    grade = result;
    change = moved;
    return { ...current, score: moved.afterScore, record };
  });
  if (rejected) throw rejected;
  if (change && change.delta !== 0) {
    await rebuildRateChartQuietly(UNDERGROUND_WORK_SOURCE);
  }
  return { ...undergroundPayload(state, settings, wantedTarget), grade, change };
}

const UNDERGROUND_ACTIONS = {
  status: ({ username, settings }) => undergroundStatus(username, settings),
  start: ({ username, settings }) => undergroundStartShipment(username, settings),
  submit: ({ username, body, settings }) => undergroundSubmitShipment(username, body, settings)
};

export const underground = onRequest({ region: 'asia-northeast1' }, async (req, res) => {
  setCors(req, res);
  if (req.method === 'OPTIONS') {
    res.status(204).send('');
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ status: 'error', message: 'Method Not Allowed' });
    return;
  }

  try {
    const decoded = await getVerifiedAuthToken(req);
    const username = decoded && decoded.username;
    if (!username) {
      res.status(401).json({ status: 'error', message: 'ログインが必要です。マイページでログインし直してください。' });
      return;
    }
    if (RATE_EXCLUDED_PLAYERS.has(username)) {
      res.status(403).json({ status: 'error', message: 'このアカウントは船底を利用できません。' });
      return;
    }

    const body = req.body || {};
    const action = String(body.action || 'status');
    if (!Object.hasOwn(UNDERGROUND_ACTIONS, action)) {
      throw new UndergroundError(400, action === 'chinchiro' ? 'チンチロは休止中です。' : '不明な操作です。');
    }
    const settings = await loadUndergroundSettings();
    const played = action !== 'status' ? recordPlayerPlay(username, '船底') : null;
    const payload = await UNDERGROUND_ACTIONS[action]({ username, body, settings });
    await played;
    res.status(200).json({ status: 'success', ...payload });
  } catch (error) {
    if (error instanceof UndergroundError) {
      res.status(error.status).json({ status: 'error', message: error.message });
      return;
    }
    console.error(error);
    res.status(500).json({ status: 'error', message: `船底の処理に失敗しました: ${error.message}` });
  }
});

// 英会話 (63.0〜) は 63.2 で廃止した (english 関数・english.js・english_progress)

// -----------------------------------------------------------------
// 指名手配 (レートが1万を超えた人を賞金首にする神経衰弱)
//   ルールは wanted.js。1枚めくるたびに遊んだ人から賞金首へ 1、1組そろえたら賞金首から遊んだ人へ 50 を
//   その場でレートに反映する。賞金首はめくるたびに、その時点でレートがいちばん高い人 (1万を超えている人) に決め直す。
//   増減ログは1枚ごとには残さず、人ごとに1件へ書き足す (間が30分空いた・日付が変わった・ほかでレートが動いたら次の1件)。
//   盤面 wanted_boards/{uid} と賞金首の記録 wanted_bounties/{player} は Cloud Functions だけが読み書きする (rules で禁止)。
//   レート推移グラフは、めくるたびには作り直さず settleIdleCasinoSessions (10分ごと) が作り直す。
// -----------------------------------------------------------------
const WANTED_BOARDS = 'wanted_boards';
const WANTED_BOUNTIES = 'wanted_bounties';

function wantedBountyRef(name) {
  return db.collection(WANTED_BOUNTIES).doc(toDocId(name));
}

/** レートの対象になっている人 (除外アカウントを除く) の { name, score, doc } */
function wantedPlayersFrom(snapshot) {
  return snapshot.docs
    .map(doc => ({ name: String(doc.data().name || ''), score: normalizeRate(doc.data().score), doc }))
    .filter(player => player.name && !RATE_EXCLUDED_PLAYERS.has(player.name));
}

function publicWantedTarget(target, bounty) {
  if (!target) return null;
  return { name: target.name, score: target.score, paid: bounty ? -bounty.stats.net : 0 };
}

/** 画面に返す共通の形 */
function wantedPayload({ username, score, record, target, bounty }) {
  return {
    me: username,
    score,
    canHunt: Boolean(target) && canHuntWanted(score) && score >= WANTED_FLIP_COST,
    eligible: canHuntWanted(score),
    target: publicWantedTarget(target, bounty),
    board: publicWantedBoard(record.board),
    stats: record.stats,
    rules: { threshold: WANTED_THRESHOLD, flipCost: WANTED_FLIP_COST, pairReward: WANTED_PAIR_REWARD, pairs: WANTED_PAIRS },
    now: new Date().toISOString()
  };
}

async function wantedStatus(uid, username) {
  const [boardDoc, playersSnapshot] = await Promise.all([
    db.collection(WANTED_BOARDS).doc(uid).get(),
    db.collection('players').get()
  ]);
  const players = wantedPlayersFrom(playersSnapshot);
  const me = players.find(player => player.name === username);
  const target = pickWantedTarget(players);
  const bountyDoc = target ? await wantedBountyRef(target.name).get() : null;
  return wantedPayload({
    username,
    score: me ? me.score : 0,
    record: normalizeWantedRecord(boardDoc.exists ? boardDoc.data() : null, username, randomInt),
    target,
    bounty: bountyDoc && bountyDoc.exists ? normalizeBountyRecord(bountyDoc.data(), target.name) : null
  });
}

/** 1枚めくる。代金と懸賞金をその場で本人と賞金首のレートに反映する */
async function wantedFlip(uid, username, rawIndex) {
  const boardRef = db.collection(WANTED_BOARDS).doc(uid);
  return db.runTransaction(async transaction => {
    const [boardDoc, playersSnapshot] = await Promise.all([
      transaction.get(boardRef),
      transaction.get(db.collection('players'))
    ]);
    const players = wantedPlayersFrom(playersSnapshot);
    const me = players.find(player => player.name === username);
    if (!me) throw new WantedError(404, 'プレイヤーが見つかりません。');
    const target = pickWantedTarget(players);
    if (!target) throw new WantedError(409, `いまはレートが${WANTED_THRESHOLD.toLocaleString('ja-JP')}を超えている人がいないので、指名手配は遊べません。`);
    if (!canHuntWanted(me.score)) {
      throw new WantedError(403, `レートが${WANTED_THRESHOLD.toLocaleString('ja-JP')}を超えている人は指名手配を遊べません。`);
    }
    if (me.score < WANTED_FLIP_COST) {
      throw new WantedError(400, `1枚めくるにはレートが${WANTED_FLIP_COST}以上必要です (いま ${me.score})。`);
    }
    const bountyRef = wantedBountyRef(target.name);
    const bountyDoc = await transaction.get(bountyRef);

    const at = new Date().toISOString();
    const date = getJstDateKey(new Date(at));
    const record = normalizeWantedRecord(boardDoc.exists ? boardDoc.data() : null, username, randomInt);
    const bounty = normalizeBountyRecord(bountyDoc.exists ? bountyDoc.data() : null, target.name);
    const flip = flipWantedCard(record.board, rawIndex);
    const delta = wantedFlipDelta(flip);

    // レート (players は2人とも同じ一覧から読んだ値に足す)
    const hunterAfter = me.score + delta.hunter;
    const targetAfter = target.score + delta.bounty;
    const targetDoc = players.find(player => player.name === target.name).doc;
    transaction.update(me.doc.ref, { score: hunterAfter });
    transaction.update(targetDoc.ref, { score: targetAfter });

    // 増減ログ (人ごとに1件へ書き足す)
    const hunterLog = wantedLogStep(record.log, {
      at, date, beforeScore: me.score, afterScore: hunterAfter, pair: flip.pair, with: target.name
    }, () => rateHistoryDocId(username, at));
    const bountyLog = wantedLogStep(bounty.log, {
      at, date, beforeScore: target.score, afterScore: targetAfter, pair: flip.pair, hunter: username
    }, () => rateHistoryDocId(target.name, at));
    const historyEntry = (player, log, source, reason) => ({
      id: log.historyId,
      player,
      beforeScore: log.beforeScore,
      afterScore: log.afterScore,
      delta: log.afterScore - log.beforeScore,
      source,
      reason,
      actor: username,
      createdAt: log.createdAt,
      updatedAt: at
    });
    transaction.set(db.collection('point_history').doc(hunterLog.historyId),
      historyEntry(username, hunterLog, WANTED_SOURCE, wantedReason(hunterLog)));
    transaction.set(db.collection('point_history').doc(bountyLog.historyId),
      historyEntry(target.name, bountyLog, WANTED_BOUNTY_SOURCE, bountyReason(bountyLog)));

    // 盤面 (全部そろったら新しい盤面を配る) と合計
    const nextRecord = {
      ...record,
      board: flip.cleared ? newWantedBoard(randomInt) : flip.board,
      stats: {
        flips: record.stats.flips + 1,
        pairs: record.stats.pairs + (flip.pair ? 1 : 0),
        boards: record.stats.boards + (flip.cleared ? 1 : 0),
        net: record.stats.net + delta.hunter
      },
      log: hunterLog,
      updatedAt: at
    };
    const nextBounty = {
      ...bounty,
      stats: {
        flips: bounty.stats.flips + 1,
        pairs: bounty.stats.pairs + (flip.pair ? 1 : 0),
        net: bounty.stats.net + delta.bounty
      },
      log: bountyLog,
      updatedAt: at
    };
    transaction.set(boardRef, nextRecord);
    transaction.set(bountyRef, nextBounty);

    // 返す賞金首は、払ったあとの値で決め直す (1万を下回ったら null)
    const afterPlayers = players.map(player => (
      player.name === username ? { ...player, score: hunterAfter }
        : player.name === target.name ? { ...player, score: targetAfter } : player
    ));
    const nextTarget = pickWantedTarget(afterPlayers);
    return {
      ...wantedPayload({
        username,
        score: hunterAfter,
        record: nextRecord,
        target: nextTarget,
        bounty: nextTarget && nextTarget.name === target.name ? nextBounty : null
      }),
      flip: {
        index: flip.index,
        face: flip.face,
        first: flip.first,
        firstIndex: flip.first ? null : flip.firstIndex,
        firstFace: flip.first ? null : flip.firstFace,
        pair: flip.pair,
        cleared: flip.cleared,
        delta: delta.hunter,
        target: target.name
      }
    };
  });
}

/** 最近めくられた賞金首がいれば、レート推移グラフを作り直す (settleIdleCasinoSessions から呼ぶ) */
async function rebuildRateChartAfterWanted(sinceMs) {
  const snapshot = await db.collection(WANTED_BOUNTIES)
    .where('updatedAt', '>=', new Date(Date.now() - sinceMs).toISOString())
    .limit(1)
    .get();
  if (!snapshot.empty) await rebuildRateChartQuietly(WANTED_SOURCE);
}

const WANTED_ACTIONS = {
  status: ({ uid, username }) => wantedStatus(uid, username),
  flip: ({ uid, username, body }) => wantedFlip(uid, username, body.index)
};

export const wanted = onRequest({ region: 'asia-northeast1' }, async (req, res) => {
  setCors(req, res);
  if (req.method === 'OPTIONS') {
    res.status(204).send('');
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ status: 'error', message: 'Method Not Allowed' });
    return;
  }

  try {
    const decoded = await getVerifiedAuthToken(req);
    const username = decoded && decoded.username;
    if (!username) {
      res.status(401).json({ status: 'error', message: 'ログインが必要です。マイページでログインし直してください。' });
      return;
    }
    if (RATE_EXCLUDED_PLAYERS.has(username)) {
      res.status(403).json({ status: 'error', message: 'このアカウントは指名手配を利用できません。' });
      return;
    }

    const body = req.body || {};
    const action = String(body.action || 'status');
    if (!Object.hasOwn(WANTED_ACTIONS, action)) {
      throw new WantedError(400, '不明な操作です。');
    }
    const played = action === 'flip' ? recordPlayerPlay(username, '指名手配') : null;
    const payload = await WANTED_ACTIONS[action]({ uid: decoded.uid, username, body });
    await played;
    res.status(200).json({ status: 'success', ...payload });
  } catch (error) {
    if (error instanceof WantedError) {
      res.status(error.status).json({ status: 'error', message: error.message });
      return;
    }
    console.error(error);
    res.status(500).json({ status: 'error', message: `指名手配の処理に失敗しました: ${error.message}` });
  }
});

// -----------------------------------------------------------------
// AIカンカク (54.16 で入れ、55.1 で削除)。精算していない問題 (aikankaku_days の settled が false) に BET していた人へ、
// その BET を全額レートへ返す。カジノの操作の前 (このインスタンスで1回) と10分ごとの定期処理で呼ぶ。
// 返したら settled: true・refunded: true にするので、2回呼ばれても二重には返さない。
// aikankaku_days・aikankaku_players は残す (rules で読み書きとも禁止のまま)
// -----------------------------------------------------------------
const AIKANKAKU_DAYS = 'aikankaku_days';
let aikankakuRefundChecked = false;

async function refundAikankakuBets() {
  if (aikankakuRefundChecked) return;
  const snapshot = await db.collection(AIKANKAKU_DAYS).where('settled', '==', false).get();
  if (snapshot.empty) {
    aikankakuRefundChecked = true;
    return;
  }
  let refunded = 0;
  for (const doc of snapshot.docs) {
    try {
      refunded += await db.runTransaction(async transaction => {
        const dayDoc = await transaction.get(doc.ref);
        if (!dayDoc.exists || dayDoc.data().settled) return 0;
        const day = dayDoc.data();
        const entries = Object.values(day.bets || {})
          .filter(entry => entry && entry.player)
          .map(entry => {
            const picks = Object.entries(entry.picks || {})
              .map(([number, amount]) => [Number(number), Math.max(0, normalizeRate(amount))])
              .filter(([, amount]) => amount > 0)
              .sort((a, b) => a[0] - b[0]);
            return { player: String(entry.player), picks, total: picks.reduce((sum, [, amount]) => sum + amount, 0) };
          })
          .filter(entry => entry.total > 0);
        const snapshots = await Promise.all(entries.map(entry => transaction.get(playerQuery(entry.player))));
        const at = new Date().toISOString();
        let count = 0;
        entries.forEach((entry, index) => {
          if (snapshots[index].empty) {
            console.warn(`AIカンカク ${doc.id}: ${entry.player} が見つからないので BET ${entry.total} を返せませんでした`);
            return;
          }
          const playerDoc = snapshots[index].docs[0];
          const beforeScore = normalizeRate(playerDoc.data().score);
          const afterScore = beforeScore + entry.total;
          transaction.update(playerDoc.ref, { score: afterScore });
          const historyId = rateHistoryDocId(entry.player, at);
          const numbers = entry.picks.map(([number]) => number);
          transaction.set(db.collection('point_history').doc(historyId), {
            id: historyId,
            player: entry.player,
            beforeScore,
            afterScore,
            delta: entry.total,
            source: 'aikankaku',
            reason: `AIカンカク 終了のため第${day.no || '?'}問の BET を返却 (${numbers.length <= 6 ? numbers.join('・') : `${numbers.slice(0, 5).join('・')} ほか${numbers.length - 5}個`})`,
            actor: 'aikankaku_refund',
            createdAt: at
          });
          count += 1;
        });
        transaction.update(doc.ref, { settled: true, refunded: true, settledAt: at });
        return count;
      });
    } catch (error) {
      console.error(`aikankaku_days/${doc.id} の返却に失敗しました:`, error);
    }
  }
  console.log('AIカンカクの BET の返却:', refunded, '人');
  if (refunded) await rebuildRateChartQuietly('aikankaku_refund');
}

// -----------------------------------------------------------------
// レートの貸し出し (借金)
//   ルールは loan.js。誰でも借りられ、上限 (信用枠) は「日付をまたいでから返した元本」「付いた利息」「レートの変動の大きさ」で決まる。
//   借りた額はそのままレートに足し (以後は通常のレートと同じ扱い)、同じ額を借金として記録する。
//   利息は日付をまたぐたびに日次補正 (applyDailyRateReversionForToday) で付く。自動では徴収せず、自分で返すまで残る。
//   数値 (利率・基本枠・上限など) は settings/app の loan_* で変えられる (管理画面)。
//   貸し出し記録 loans/{player} は誰でも読める (ランキングとグラフに出す) が、書くのはここだけ。
// -----------------------------------------------------------------
function loanRef(username) {
  return db.collection(LOAN_COLLECTION).doc(toDocId(username));
}

async function loadLoanSettings() {
  const settingsDoc = await db.collection('settings').doc('app').get();
  return loanSettingsFrom(settingsDoc.exists ? settingsDoc.data() : {});
}

/** 次に利息が付く時刻 (日付が変わった後の日次補正。定時は 0:05 JST) */
function nextLoanInterestAt(now = new Date()) {
  const todayKey = getJstDateKey(now);
  const todayRun = Date.parse(`${todayKey}T00:05:00+09:00`);
  const next = todayRun > now.getTime() ? todayRun : todayRun + 86400000;
  return new Date(next).toISOString();
}

/**
 * 直近 volatilityDays 日の増減ログから、その人の「1日の変動の大きさ」(標準偏差) を求める。
 * player と createdAt の複合インデックスを要らなくするため、期間で絞ってから本人の分だけ拾う。
 */
async function loanVolatilityOf(username, settings) {
  const days = settings.volatilityDays;
  const dateKeys = [];
  for (let i = days - 1; i >= 0; i--) {
    dateKeys.push(getJstDateKey(new Date(Date.now() - i * 86400000)));
  }
  const since = new Date(Date.now() - (days + 1) * 86400000).toISOString();
  const snapshot = await db.collection('point_history').where('createdAt', '>=', since).get();
  const entries = [];
  snapshot.docs.forEach(doc => {
    const entry = doc.data();
    if (!entry || entry.player !== username || !entry.createdAt) return;
    const delta = Number.isFinite(Number(entry.delta))
      ? Number(entry.delta)
      : normalizeRate(entry.afterScore) - normalizeRate(entry.beforeScore);
    entries.push({
      date: getJstDateKey(new Date(String(entry.createdAt))),
      delta,
      source: String(entry.source || '')
    });
  });
  return volatilityOf(dailyDeltasFromEntries(entries, dateKeys));
}

/** トークンの特典 (59.0〜): トークンを TOKEN_TRUST_MAX (2) つ以上持つ人は、借金の信用 MAX (信用枠がいつも上限) */
function loanTrustOptions(player) {
  return { trustMax: playerTokens(player) >= TOKEN_TRUST_MAX };
}

/** 画面に返す共通の項目 (利率などの設定と、次に利息が付く時刻) */
function loanEnvelope(settings) {
  return {
    settings,
    nextInterestAt: nextLoanInterestAt(),
    now: new Date().toISOString()
  };
}

async function loanStatus(username) {
  const settings = await loadLoanSettings();
  const [loanDoc, playerSnapshot, volatility] = await Promise.all([
    loanRef(username).get(),
    playerQuery(username).get(),
    loanVolatilityOf(username, settings)
  ]);
  const loan = normalizeLoanRecord(loanDoc.exists ? loanDoc.data() : null, username);
  const player = playerSnapshot.empty ? null : playerSnapshot.docs[0].data();
  return {
    me: username,
    score: player ? normalizeRate(player.score) : 0,
    loan: publicLoanRecord(loan),
    ...computeLoanLimit(loan, volatility, settings, loanTrustOptions(player)),
    ...loanEnvelope(settings)
  };
}

/** 借りる。レートに足し、同じ額を借金に乗せる (利息は日付をまたいだときに付く) */
async function loanBorrow(username, rawAmount) {
  const settings = await loadLoanSettings();
  const volatility = await loanVolatilityOf(username, settings);
  const ref = loanRef(username);
  const result = await db.runTransaction(async transaction => {
    const [loanDoc, playerSnapshot] = await Promise.all([
      transaction.get(ref),
      transaction.get(playerQuery(username))
    ]);
    if (playerSnapshot.empty) {
      throw new LoanError(404, 'プレイヤーが見つかりません。');
    }
    const loan = normalizeLoanRecord(loanDoc.exists ? loanDoc.data() : null, username);
    const trustOptions = loanTrustOptions(playerSnapshot.docs[0].data());
    const limit = computeLoanLimit(loan, volatility, settings, trustOptions);
    const amount = validateBorrowAmount(rawAmount, limit.available);
    const at = new Date().toISOString();
    const borrowed = applyBorrow(loan, amount, at);

    const playerDoc = playerSnapshot.docs[0];
    const beforeScore = normalizeRate(playerDoc.data().score);
    const afterScore = normalizeRate(beforeScore + amount);
    transaction.update(playerDoc.ref, { score: afterScore });
    const historyId = rateHistoryDocId(username, at);
    transaction.set(db.collection('point_history').doc(historyId), {
      id: historyId,
      player: username,
      beforeScore,
      afterScore,
      delta: afterScore - beforeScore,
      source: 'loan_borrow',
      reason: `レート借入 ${amount} (借金 ${borrowed.debtAfter})`,
      debtBefore: borrowed.debtBefore,
      debtAfter: borrowed.debtAfter,
      actor: username,
      createdAt: at
    });
    transaction.set(ref, borrowed.loan);
    return {
      amount,
      score: afterScore,
      loan: publicLoanRecord(borrowed.loan),
      ...computeLoanLimit(borrowed.loan, volatility, settings, trustOptions)
    };
  });
  await rebuildRateChartQuietly('loan_borrow');
  return { ...result, ...loanEnvelope(settings) };
}

/** 自分で返す。手持ちのレートから引き、借金を減らす (返した元本は信用の実績になる) */
async function loanRepay(username, rawAmount) {
  const settings = await loadLoanSettings();
  const volatility = await loanVolatilityOf(username, settings);
  const ref = loanRef(username);
  const result = await db.runTransaction(async transaction => {
    const [loanDoc, playerSnapshot] = await Promise.all([
      transaction.get(ref),
      transaction.get(playerQuery(username))
    ]);
    if (playerSnapshot.empty) {
      throw new LoanError(404, 'プレイヤーが見つかりません。');
    }
    const loan = normalizeLoanRecord(loanDoc.exists ? loanDoc.data() : null, username);
    const playerDoc = playerSnapshot.docs[0];
    const beforeScore = normalizeRate(playerDoc.data().score);
    const amount = validateRepayAmount(rawAmount, loan.debt, beforeScore);
    const at = new Date().toISOString();
    const repaid = applyRepay(loan, amount, at);

    const afterScore = normalizeRate(beforeScore - amount);
    transaction.update(playerDoc.ref, { score: afterScore });
    const historyId = rateHistoryDocId(username, at);
    transaction.set(db.collection('point_history').doc(historyId), {
      id: historyId,
      player: username,
      beforeScore,
      afterScore,
      delta: afterScore - beforeScore,
      source: 'loan_repay',
      reason: `借金の返済 ${amount}${repaid.debtAfter > 0 ? ` (残り ${repaid.debtAfter})` : ' (完済)'}`,
      debtBefore: repaid.debtBefore,
      debtAfter: repaid.debtAfter,
      actor: username,
      createdAt: at
    });
    transaction.set(ref, repaid.loan);
    return {
      amount,
      score: afterScore,
      loan: publicLoanRecord(repaid.loan),
      ...computeLoanLimit(repaid.loan, volatility, settings, loanTrustOptions(playerDoc.data()))
    };
  });
  await rebuildRateChartQuietly('loan_repay');
  return { ...result, ...loanEnvelope(settings) };
}

const LOAN_ACTIONS = {
  status: ({ username }) => loanStatus(username),
  borrow: ({ username, body }) => loanBorrow(username, body.amount),
  repay: ({ username, body }) => loanRepay(username, body.amount)
};

export const loan = onRequest({ region: 'asia-northeast1' }, async (req, res) => {
  setCors(req, res);
  if (req.method === 'OPTIONS') {
    res.status(204).send('');
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ status: 'error', message: 'Method Not Allowed' });
    return;
  }

  try {
    const decoded = await getVerifiedAuthToken(req);
    const username = decoded && decoded.username;
    if (!username) {
      res.status(401).json({ status: 'error', message: 'ログインが必要です。マイページでログインし直してください。' });
      return;
    }
    if (RATE_EXCLUDED_PLAYERS.has(username)) {
      res.status(403).json({ status: 'error', message: 'このアカウントは貸し出しを利用できません。' });
      return;
    }

    const body = req.body || {};
    const action = String(body.action || 'status');
    if (!Object.hasOwn(LOAN_ACTIONS, action)) {
      throw new LoanError(400, '不明な操作です。');
    }
    const payload = await LOAN_ACTIONS[action]({ username, body });
    res.status(200).json({ status: 'success', ...payload });
  } catch (error) {
    if (error instanceof LoanError) {
      res.status(error.status).json({ status: 'error', message: error.message });
      return;
    }
    console.error(error);
    res.status(500).json({ status: 'error', message: `貸し出しの処理に失敗しました: ${error.message}` });
  }
});

// -----------------------------------------------------------------
// カジノ (ブラックジャック・スロット・宝探し・成り上がり。ルーレットとテキサスホールデムは 52.0、沈没は 60.0、航海は 63.1 で廃止)
//   55.0 で持ち込み・精算を無くした。賭けはレートから直接で、賭けられるのは
//   「使えるレート = レート − 結果待ちの賭け (押さえている額)」まで (計算は casino-wallet.js)。
//   スロット・成り上がりは1回ごとに、ブラックジャック・宝探しは結果が出たときに、
//   差し引き (払い戻し − 賭け) だけをレートに反映する (賭けたときはレートを動かさず、押さえておく)。
//   増減ログは同じゲームを続けているあいだ1件に書き足し (casinoLogStep)、レート推移グラフは1回ごとに
//   今日の分 (rate_chart/today) のその点だけを動かす (applyRateChartLive)。同じ回の卓の人は同じ点で動く。
//   遊んだ回数・直近の結果・まとめている途中の増減ログは casino_accounts/{uid} (Cloud Functions だけ) に置く。
//   54.x までの持ち込みの財布 (casino_sessions) が残っていたら、最初の操作で精算して消す
//   (migrateLegacyCasinoSessions。卓に置いたままの賭けは押さえている額として引き継ぐ)。
//   乱数・配当・残高はすべてここで決め、ブラウザからは賭け方と操作しか受け取らない。
//
//   ブラックジャックは全員共通の1卓 (最大4席)。ルールは blackjack.js、卓の進め方は
//   blackjack-table.js にあり、ここでは卓と財布の読み書きだけを行う。
//   卓の中身 (ディーラーの裏札を含む) は bj_tables/main に置き、誰でも読める形に直したものを
//   bj_public/main に置く。画面は bj_public を読み直して、ほかの人の操作を反映する。
//
//   スロットのルール (リールの並び・ライン・配当) は slot.js にある。
//   成り上がり (5段のルーレット) のルールは nariagari.js にある。1回ぶんを最初に最後の弾まで決めて払い戻し、
//   画面は順に回して見せる。
//
//   宝探しも全員共通の1卓。ルールは gappori.js、卓の進め方は gappori-table.js。
//   卓の中身は gappori_tables/main、誰でも読める形は gappori_public/main に置く。
// -----------------------------------------------------------------
const CASINO_SESSIONS = 'casino_sessions';   // 54.x までの持ち込みの財布。55.0 で廃止 (残っていたら精算して消す)
const CASINO_ACCOUNTS = 'casino_accounts';   // 人ごとの遊んだ回数・直近の結果・まとめている途中の増減ログ
// スロットのジャックポットタイムの状態 (人ごと。Cloud Functions だけが読み書きする)
const SLOT_STATES = 'slot_states';
const CASINO_RECENT_LIMIT = 12;
const CASINO_NOTICES = 'casino_notices';     // 持ち込みの財布を精算した結果を、本人の次の画面で1回だけ見せる
const BJ_TABLE_ID = 'main';                  // ブラックジャックの卓は1つだけ
const GAPPORI_TABLE_ID = 'main';             // 宝探しの卓も1つだけ
// 口座に持つ、遊んだ回数と直近の結果の項目 (沈没の skRounds・skRecent は 60.0 で廃止)
// gpStamps・gpHaku は宝探しのスタンプカード (押したスタンプの数・ハクを使える回数。55.19〜)
// gpResetUsed は宝探しの盤面のリセットを使ったか (1 = 使った。券を買うと 0 に戻る。56.4〜)
// 早押しクイズ (61.0〜) の qzRounds・qzCorrect・qzRecent は 62.0、航海 (54.1〜) の vgRolls・vgRecent は 63.1 で廃止
const CASINO_ACCOUNT_COUNTS = ['bjHands', 'slotSpins', 'gpRounds', 'nrSpins', 'wagered', 'gpStamps', 'gpHaku', 'gpResetUsed'];
const CASINO_ACCOUNT_RECENTS = ['bjRecent', 'slotRecent', 'gpRecent', 'nrRecent'];

class CasinoError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// 1日のプレイ回数の上限 (55.26〜)。スロット1回転・成り上がり1回・ブラックジャック1ハンド・
// 宝探し1回 (券を買った回) を、どれも1回と数える。会員の種類 (players の status) で決まる (ラグジュアリーは上限なし)
const CASINO_DAILY_PLAY_LIMITS = { none: 100, pro: 1000, luxury: Infinity };

function casinoDailyPlayLimit(status) {
  return CASINO_DAILY_PLAY_LIMITS[status] ?? CASINO_DAILY_PLAY_LIMITS.none;
}

/** 今日 (JST) 遊んだ回数 (結果まで済んだもの) */
function casinoPlaysToday(account, todayKey = getJstDateKey()) {
  return account && account.playDate === todayKey ? account.playCount || 0 : 0;
}

/**
 * 新しく遊び始めてよいか確かめる。今日遊んだ回数 + いま結果待ちの卓の数 (game の卓は除く。同じ卓で賭け足すのは同じ1回) が
 * 上限に届いていたら断る。tables は2つの卓 (操作の前)
 */
function assertCasinoPlayAllowed(origin, tables, game, uid) {
  if (!origin) return;
  const pending = ['blackjack', 'gappori']
    .filter(name => name !== game && tableHeld(name, tables[name], uid) > 0).length;
  const limit = casinoDailyPlayLimit(origin.status);
  if (casinoPlaysToday(origin.account) + pending >= limit) {
    throw new CasinoError(429, `今日のプレイ回数の上限 (${limit.toLocaleString('ja-JP')}回) に達しました。0:00 (日本時間) からまた遊べます。${origin.status === 'none' || !origin.status ? ' (プロ会員は1日1,000回まで)' : ''}`);
  }
}

/** blackjack.js に渡す乱数 (0〜n-1) */
function casinoRandom(n) {
  return randomInt(n);
}

function playerQuery(name) {
  return db.collection('players').where('name', '==', name).limit(1);
}

function casinoAccountRef(uid) {
  return db.collection(CASINO_ACCOUNTS).doc(uid);
}

/** 口座の中身を、欠けている項目を埋めた形にする */
function normalizeCasinoAccount(value, player) {
  const source = value && typeof value === 'object' ? value : {};
  const account = { player: String(source.player || player || '') };
  CASINO_ACCOUNT_COUNTS.forEach(key => { account[key] = Math.max(0, normalizeRate(source[key])); });
  CASINO_ACCOUNT_RECENTS.forEach(key => { account[key] = Array.isArray(source[key]) ? source[key] : []; });
  account.nrLast = source.nrLast || null;
  account.logs = source.logs && typeof source.logs === 'object' ? source.logs : {};
  // 1日のプレイ回数 (55.26〜。playDate の日 (JST) に遊んだ回数。日付が変わったら 0 から)
  account.playDate = source.playDate ? String(source.playDate) : null;
  account.playCount = Math.max(0, normalizeRate(source.playCount));
  account.updatedAt = source.updatedAt ? String(source.updatedAt) : null;
  return account;
}

/**
 * 画面に返す財布。chips は使えるレート (レート − 押さえている額)、held は押さえている額。
 * 形は 54.x の持ち込みの財布に合わせてある (buyIn・expiresAt は無い)
 */
function publicCasinoSession(wallet, held, limit = casinoDailyPlayLimit('none')) {
  return {
    chips: wallet.chips,
    playsToday: casinoPlaysToday(wallet),
    playLimit: Number.isFinite(limit) ? limit : null,   // 上限なし (ラグジュアリー) は null
    held,
    score: wallet.chips + held,
    buyIn: null,
    bjHands: wallet.bjHands || 0,
    slotSpins: wallet.slotSpins || 0,
    gpRounds: wallet.gpRounds || 0,
    nrSpins: wallet.nrSpins || 0,
    startedAt: null,
    lastActionAt: wallet.updatedAt || null,
    expiresAt: null,
    blackjack: { recent: wallet.bjRecent || [] },
    slot: { recent: wallet.slotRecent || [] },
    gappori: { recent: wallet.gpRecent || [], stamps: wallet.gpStamps || 0, haku: wallet.gpHaku || 0, resetUsed: Boolean(wallet.gpResetUsed) },
    nariagari: {
      recent: wallet.nrRecent || [],
      // 最後の1回 (第4弾以上まで行った回を、画面を開き直したときに続きから見せるため)
      last: wallet.nrLast || null
    }
  };
}

/**
 * 54.x の精算の増減ログに残していた遊んだ内容。1種類だけならそのゲームの名前で、2種類以上なら「カジノ」でまとめる
 * (持ち込みの財布を精算するときだけ使う)
 */
function casinoPlayLog(session) {
  const plays = [
    { source: 'casino_blackjack', name: 'ブラックジャック', count: session.bjHands || 0 },
    { source: 'casino_slot', name: 'スロット', count: session.slotSpins || 0 },
    { source: 'casino_gappori', name: '宝探し', count: session.gpRounds || 0 },
    { source: 'casino_nariagari', name: '成り上がり', count: session.nrSpins || 0 },
    { source: 'casino_voyage', name: '航海', count: session.vgRolls || 0 },
    { source: 'casino_sink', name: '沈没', count: session.skRounds || 0 }
  ].filter(play => play.count > 0);
  if (plays.length === 0) return { source: 'casino', label: 'カジノ 0回' };
  if (plays.length === 1) return { source: plays[0].source, label: `${plays[0].name} ${plays[0].count}回` };
  return { source: 'casino', label: `カジノ ${plays.map(play => `${play.name}${play.count}回`).join('・')}` };
}

function blackjackTableRefs() {
  return {
    tableRef: db.collection('bj_tables').doc(BJ_TABLE_ID),
    publicRef: db.collection('bj_public').doc(BJ_TABLE_ID)
  };
}

function gapporiTableRefs() {
  return {
    tableRef: db.collection('gappori_tables').doc(GAPPORI_TABLE_ID),
    publicRef: db.collection('gappori_public').doc(GAPPORI_TABLE_ID)
  };
}

/** 卓の進め方が財布を触ったときに呼ぶ関数。55.0 で期限を無くしたので何もしない */
function touchCasinoWallet() {}

/**
 * 2つの卓 (押さえている額を数えるため) をトランザクションの中で読む。
 * known は読み済みの卓 ({ blackjack: 卓 } など)。無い卓は null
 */
async function readCasinoTables(transaction, known = {}) {
  const refs = {
    blackjack: blackjackTableRefs().tableRef,
    gappori: gapporiTableRefs().tableRef
  };
  const games = Object.keys(refs).filter(game => !Object.hasOwn(known, game));
  const docs = games.length ? await transaction.getAll(...games.map(game => refs[game])) : [];
  const tables = { ...known };
  games.forEach((game, index) => { tables[game] = docs[index].exists ? docs[index].data() : null; });
  return tables;
}

/** 卓に関わる人の uid → 名前 (席・勝負・券の人と、操作した本人) */
function casinoTableNames(game, table, actorUid, actorName) {
  const names = new Map();
  const add = (uid, name) => { if (uid && name && !names.has(uid)) names.set(uid, String(name)); };
  if (game === 'blackjack') {
    (table.seats || []).forEach(seat => seat && add(seat.uid, seat.name));
    (table.round?.players || []).forEach(player => add(player.uid, player.name));
  } else if (game === 'gappori') {
    (table.tickets || []).forEach(ticket => add(ticket.uid, ticket.name));
  }
  add(actorUid, actorName);
  return names;
}

/**
 * 財布を読む (トランザクションの中)。names は uid → 名前、tables は2つの卓 (操作の前)、game はこの操作のゲーム。
 * 口座と players のレートを読み、卓に渡す財布 (口座の中身 + chips = 使えるレート) と、書き戻しに使う元の値を返す。
 * プレイヤーが見つからない人の財布は null (卓の進め方はその人へのお金を orphanPayouts に回すが、渡す先が無いので捨てる)
 */
async function readCasinoWallets(transaction, names, tables, game) {
  const uids = [...names.keys()];
  const accountDocs = uids.length ? await transaction.getAll(...uids.map(casinoAccountRef)) : [];
  const playerSnapshots = await Promise.all(uids.map((uid, index) => {
    const stored = accountDocs[index].exists ? accountDocs[index].data().player : null;
    return transaction.get(playerQuery(stored || names.get(uid)));
  }));
  const wallets = new Map();
  const origins = new Map();
  uids.forEach((uid, index) => {
    const snapshot = playerSnapshots[index];
    if (snapshot.empty) {
      wallets.set(uid, null);
      return;
    }
    const playerDoc = snapshot.docs[0];
    const name = String(playerDoc.data().name || names.get(uid));
    const account = normalizeCasinoAccount(accountDocs[index].exists ? accountDocs[index].data() : null, name);
    // スタンプカードの決まり (57.7〜は5つでハク1回) より多く貯まっていたら数え直す (56.3 で 10個 → 3つにしたため)。変われば書き戻される
    const walletAccount = JSON.parse(JSON.stringify(account));
    settleGapporiStampCard(walletAccount);
    const score = normalizeRate(playerDoc.data().score);
    const held = casinoHeld(tables, uid);
    wallets.set(uid, { ...walletAccount, chips: score - held });
    const status = String(playerDoc.data().status || 'none');
    origins.set(uid, { account, score, held, heldHere: tableHeld(game, tables[game], uid), playerRef: playerDoc.ref, name, status });
  });
  return { wallets, origins };
}

/**
 * 財布を書き戻す (トランザクションの中。読み込みはすべて済ませてから呼ぶ)。
 * レートの増減 = chips の増減 + この卓 (game) で押さえている額の増減 (賭けたときは 0、決着で差し引き)。
 * レートが動いたか遊んだ回数が増えたら、増減ログをまとめて書き足す。
 * 返り値: { chart (グラフに足す変化 [{ key, at, date, source, reason, player, afterScore }]), held (uid → 操作のあとの押さえている額) }
 */
function writeCasinoWallets(transaction, { wallets, origins }, game, tableAfter, nowIso) {
  const info = CASINO_LOG_GAMES[game];
  const date = getJstDateKey(new Date(nowIso));
  const chart = [];
  const heldAfter = new Map();
  origins.forEach((origin, uid) => {
    const wallet = wallets.get(uid);
    if (!wallet) return;
    const heldHereAfter = tableHeld(game, tableAfter, uid);
    const held = origin.held - origin.heldHere + heldHereAfter;
    heldAfter.set(uid, held);
    const afterScore = wallet.chips + held;
    const delta = afterScore - origin.score;
    const plays = (wallet[info.plays] || 0) - (origin.account[info.plays] || 0);
    const wagered = (wallet.wagered || 0) - (origin.account.wagered || 0);
    const { chips, ...next } = wallet;
    // 早押しクイズ (noLimit) は1日のプレイ回数に数えない
    if (plays > 0 && !info.noLimit) {
      // 今日 (JST) の回数を足す (日付が変わっていたら 0 から)
      next.playCount = (next.playDate === date ? next.playCount || 0 : 0) + plays;
      next.playDate = date;
      // 返事の財布 (publicCasinoSession) にも足したあとの回数を出す
      wallet.playCount = next.playCount;
      wallet.playDate = next.playDate;
    }
    if (delta !== 0) transaction.update(origin.playerRef, { score: afterScore });
    if (delta !== 0 || plays > 0) {
      const log = casinoLogStep(origin.account.logs[game], {
        at: nowIso, date, beforeScore: origin.score, afterScore, plays, wagered
      }, () => rateHistoryDocId(origin.name, nowIso));
      const key = casinoChartKey(game, log);
      const reason = casinoLogReason(game, log);
      transaction.set(db.collection('point_history').doc(log.historyId), {
        id: log.historyId,
        player: origin.name,
        beforeScore: log.beforeScore,
        afterScore: log.afterScore,
        delta: log.afterScore - log.beforeScore,
        source: info.source,
        reason,
        actor: origin.name,
        chartKey: key,
        createdAt: log.createdAt,
        updatedAt: nowIso
      });
      next.logs = { ...next.logs, [game]: log };
      chart.push({ key, at: log.createdAt, date: log.date, source: info.source, game, reason, player: origin.name, afterScore });
    }
    if (JSON.stringify(next) !== JSON.stringify(origin.account)) {
      transaction.set(casinoAccountRef(uid), { ...next, player: origin.name, updatedAt: nowIso });
    }
  });
  const limits = new Map([...origins.entries()].map(([uid, origin]) => [uid, casinoDailyPlayLimit(origin.status)]));
  return { chart, held: heldAfter, limits };
}

// -----------------------------------------------------------------
// 54.x までの持ち込みの財布 (casino_sessions) の後始末
// -----------------------------------------------------------------
let legacyCasinoSessionsCleared = false;   // このインスタンスで、もう残っていないと確かめたか (55.0 からは作られない)

/**
 * 持ち込みの財布を1つ精算して消す。レートの増減 = 手元のチップ + 卓に置いたままの賭け − 持ち込み
 * (卓に置いたままの賭けは、このあと押さえている額として引き継ぎ、結果が出たときに差し引きをレートへ入れる)。
 * 遊んだ回数と直近の結果は口座へ引き継ぐ。結果は casino_notices に残し、本人が次に画面を開いたときに見せる
 */
async function settleLegacyCasinoSession(uid) {
  const sessionRef = db.collection(CASINO_SESSIONS).doc(uid);
  return db.runTransaction(async transaction => {
    const sessionDoc = await transaction.get(sessionRef);
    if (!sessionDoc.exists) return null;
    const session = sessionDoc.data();
    const tables = await readCasinoTables(transaction);
    const [playerSnapshot, accountDoc] = await Promise.all([
      transaction.get(playerQuery(session.player)),
      transaction.get(casinoAccountRef(uid))
    ]);
    const at = new Date().toISOString();
    const buyIn = normalizeRate(session.buyIn);
    const chips = normalizeRate(session.chips);
    const held = casinoHeld(tables, uid);
    let beforeScore = null;
    let afterScore = null;
    if (!playerSnapshot.empty) {
      const playerDoc = playerSnapshot.docs[0];
      beforeScore = normalizeRate(playerDoc.data().score);
      afterScore = beforeScore + chips + held - buyIn;
      if (afterScore !== beforeScore) {
        transaction.update(playerDoc.ref, { score: afterScore });
        const historyId = rateHistoryDocId(session.player, at);
        const play = casinoPlayLog(session);
        transaction.set(db.collection('point_history').doc(historyId), {
          id: historyId,
          player: session.player,
          beforeScore,
          afterScore,
          delta: afterScore - beforeScore,
          source: play.source,
          reason: `${play.label} (持込${buyIn} → ${chips}${held ? `・卓の賭け ${held} は引き継ぎ` : ''}。55.0 で持ち込みを無くしたので精算)`,
          actor: 'casino_v55',
          createdAt: at
        });
      }
    }
    if (!accountDoc.exists) {
      const account = normalizeCasinoAccount(session, session.player);
      transaction.set(casinoAccountRef(uid), { ...account, logs: {}, updatedAt: at });
    }
    transaction.delete(sessionRef);
    const settled = {
      player: session.player,
      buyIn,
      chips,
      held,
      beforeScore,
      afterScore,
      delta: beforeScore === null ? 0 : afterScore - beforeScore,
      auto: true,
      reason: 'v55'
    };
    transaction.set(db.collection(CASINO_NOTICES).doc(uid), { settled, createdAt: at });
    return settled;
  });
}

/** 持ち込みの財布が残っていれば、すべて精算して消す (カジノの操作の前と定期処理で呼ぶ) */
async function migrateLegacyCasinoSessions() {
  if (legacyCasinoSessionsCleared) return;
  const snapshot = await db.collection(CASINO_SESSIONS).limit(50).get();
  if (snapshot.empty) {
    legacyCasinoSessionsCleared = true;
    return;
  }
  let changed = false;
  for (const doc of snapshot.docs) {
    try {
      const settled = await settleLegacyCasinoSession(doc.id);
      if (settled && settled.delta !== 0) changed = true;
    } catch (error) {
      console.error(`casino_sessions/${doc.id} の精算 (55.0 の移行) に失敗しました:`, error);
    }
  }
  if (changed) await rebuildRateChartQuietly('casino_v55_settle');
}

/** 持ち込みの財布を精算した結果が残っていれば、1回だけ取り出す */
async function takeCasinoNotice(uid) {
  const noticeRef = db.collection(CASINO_NOTICES).doc(uid);
  const noticeDoc = await noticeRef.get();
  if (!noticeDoc.exists) return null;
  await noticeRef.delete();
  return noticeDoc.data().settled || null;
}

/** いまの財布 (トランザクションの外で読む。画面を開いたとき用) */
async function readCasinoSession(uid, username) {
  const [accountDoc, playerSnapshot, bjDoc, gpDoc] = await Promise.all([
    casinoAccountRef(uid).get(),
    playerQuery(username).get(),
    blackjackTableRefs().tableRef.get(),
    gapporiTableRefs().tableRef.get()
  ]);
  const score = playerSnapshot.empty ? 0 : normalizeRate(playerSnapshot.docs[0].data().score);
  const tables = {
    blackjack: bjDoc.exists ? bjDoc.data() : null,
    gappori: gpDoc.exists ? gpDoc.data() : null
  };
  const held = casinoHeld(tables, uid);
  const account = normalizeCasinoAccount(accountDoc.exists ? accountDoc.data() : null, username);
  settleGapporiStampCard(account);   // 画面に出す分も数え直す (書き戻すのは次の操作のとき)
  const status = playerSnapshot.empty ? 'none' : String(playerSnapshot.docs[0].data().status || 'none');
  return { score, session: publicCasinoSession({ ...account, chips: score - held }, held, casinoDailyPlayLimit(status)) };
}

// -----------------------------------------------------------------
// HL (ハイアンドロー。58.3〜)。1回 300,000 のレートで、10回のうち5回以上当てたらトークンを1つ (ルールは hilo.js)。
//   トークンは players の tokens に持ち、ランキングでレートの左に出す。トークンを1つ以上持つ人は永久Pro会員 (proForever)。
//   山札は hl_games/{uid} (Cloud Functions だけが読み書きする) に持つ
// -----------------------------------------------------------------
const HL_GAMES = 'hl_games';
const HL_SOURCE = 'casino_hl';

/**
 * トークンの数で付く会員の特典。players に書く項目を返す。
 *   1つ以上: 永久Pro会員 (ラグジュアリー会員は status をそのままにして印だけ付ける)
 *   3つ以上: 永久ラグジュアリー会員 (59.6〜。luxForever を付けて status をラグジュアリーに)
 */
function tokenPerks(player, tokens) {
  const update = { tokens };
  if (tokens >= TOKEN_PRO_FOREVER) {
    update.proForever = true;
    if (!player.status || player.status === 'none') update.status = 'pro';
  }
  if (tokens >= TOKEN_LUX_FOREVER) {
    update.luxForever = true;
    update.status = 'luxury';
  }
  return update;
}

function hlPayload(game, player, chips) {
  return {
    hl: publicHlGame(game),
    tokens: Math.max(0, Math.floor(Number(player?.tokens) || 0)),
    rules: { cost: HL_COST, rounds: HL_ROUNDS, need: HL_WINS_FOR_TOKEN },
    chips: chips ?? null
  };
}

async function casinoHlStatus(uid, username) {
  const [gameDoc, playerSnapshot] = await Promise.all([
    db.collection(HL_GAMES).doc(uid).get(),
    playerQuery(username).get()
  ]);
  return hlPayload(gameDoc.exists ? gameDoc.data() : null, playerSnapshot.empty ? null : playerSnapshot.docs[0].data());
}

/** 1回始める。代金 (HL_COST) を使えるレート (レート − 結果待ちの賭け) から払い、その場でレートから引く */
async function casinoHlStart(uid, username) {
  const gameRef = db.collection(HL_GAMES).doc(uid);
  const done = await db.runTransaction(async transaction => {
    const tables = await readCasinoTables(transaction);
    const gameDoc = await transaction.get(gameRef);
    const loaded = await readCasinoWallets(transaction, new Map([[uid, username]]), tables, 'hl');
    const wallet = loaded.wallets.get(uid);
    const origin = loaded.origins.get(uid);
    if (!wallet || !origin) throw new CasinoError(404, 'プレイヤーが見つかりません。');
    const current = gameDoc.exists ? gameDoc.data() : null;
    if (current && !isHlFinished(current)) throw new HlError(409, '遊んでいる途中の High&Low があります。続きから遊んでください。');
    if (wallet.chips < HL_COST) {
      throw new HlError(400, `High&Low は1回 ${HL_COST.toLocaleString('ja-JP')} です。使えるレート (${wallet.chips.toLocaleString('ja-JP')}) が足りません。`);
    }
    const playerData = (await transaction.get(origin.playerRef)).data();   // トークンの数を返すため (書き込みより先に読む)
    const nowIso = new Date().toISOString();
    const game = newHlGame(casinoRandom, nowIso);
    const afterScore = origin.score - HL_COST;
    transaction.update(origin.playerRef, { score: afterScore });
    transaction.set(gameRef, { ...game, player: origin.name, updatedAt: nowIso });
    const historyId = rateHistoryDocId(origin.name, nowIso);
    const reason = `High&Low 1回 (トークン獲得のゲーム。代金 ${HL_COST.toLocaleString('ja-JP')})`;
    transaction.set(db.collection('point_history').doc(historyId), {
      id: historyId,
      player: origin.name,
      beforeScore: origin.score,
      afterScore,
      delta: -HL_COST,
      source: HL_SOURCE,
      reason,
      actor: origin.name,
      chartKey: `hl:${historyId}`,
      createdAt: nowIso,
      updatedAt: nowIso
    });
    const chart = [{ key: `hl:${historyId}`, at: nowIso, date: getJstDateKey(new Date(nowIso)), source: HL_SOURCE, reason, player: origin.name, afterScore }];
    return { game, player: playerData, chips: wallet.chips - HL_COST, score: afterScore, chart };
  });
  await applyRateChartLive(done.chart);
  return { ...hlPayload(done.game, done.player, done.chips), score: done.score };
}

/** 1回当てる。10回当て終わったら、5回以上当てていればトークンを1つ渡す */
async function casinoHlGuess(uid, username, rawGuess) {
  const gameRef = db.collection(HL_GAMES).doc(uid);
  return db.runTransaction(async transaction => {
    const [gameDoc, playerSnapshot] = await Promise.all([
      transaction.get(gameRef),
      transaction.get(playerQuery(username))
    ]);
    if (playerSnapshot.empty) throw new CasinoError(404, 'プレイヤーが見つかりません。');
    const playerDoc = playerSnapshot.docs[0];
    let player = playerDoc.data();
    const nowIso = new Date().toISOString();
    const game = guessHl(gameDoc.exists ? gameDoc.data() : null, rawGuess);
    if (isHlFinished(game)) {
      game.finishedAt = nowIso;
      if (game.token) {
        const update = tokenPerks(player, Math.max(0, Math.floor(Number(player.tokens) || 0)) + 1);
        transaction.update(playerDoc.ref, update);
        player = { ...player, ...update };
      }
    }
    transaction.set(gameRef, { ...game, player: String(player.name || username), updatedAt: nowIso });
    return hlPayload(game, player);
  });
}

async function readPublicBlackjackTable() {
  const publicDoc = await blackjackTableRefs().publicRef.get();
  return publicDoc.exists ? publicDoc.data() : publicTable(emptyTable());
}

/**
 * 宝探しの卓 (誰でも読める形)。まだ卓が無いか、ルールを変える前の盤面のままなら、
 * 卓を動かして (作るか、受付中で券が無ければ新しい作り方の盤面にして) から返す
 */
async function readPublicGapporiTable() {
  const publicDoc = await gapporiTableRefs().publicRef.get();
  if (publicDoc.exists && publicDoc.data().rulesVersion === GAPPORI_RULES_VERSION) return publicDoc.data();
  const ctx = await runGapporiTable(null, () => {});
  return publicGapporiTable(ctx.table);
}

async function casinoStatus(uid, username) {
  const [wallet, table, gappori, autoSettled, slotStateDoc, hlDoc, bingo] = await Promise.all([
    readCasinoSession(uid, username),
    readPublicBlackjackTable(),
    readPublicGapporiTable(),
    takeCasinoNotice(uid),
    db.collection(SLOT_STATES).doc(uid).get(),
    db.collection(HL_GAMES).doc(uid).get(),
    readPublicBingo()
  ]);
  return {
    me: username,
    score: wallet.score,
    session: wallet.session,
    slot: publicSlotState(slotStateDoc.exists ? slotStateDoc.data() : null),
    table,
    gappori,
    bingo,
    // HL を遊んでいる途中か (58.9〜。使えるレートが 300,000 に届かなくても、途中ならゲーム一覧に HL を出して続きに戻れるようにする)
    hlPlaying: hlDoc.exists && !isHlFinished(hlDoc.data()),
    autoSettled,
    now: new Date().toISOString()
  };
}

/**
 * ブラックジャック・スロット・成り上がりで賭けた額 wagered の GAPPORI_JACKPOT_PLAY_RATE を、宝探しのジャックポットに足す (61.11〜)。
 * gappori は同じトランザクションで読んだ宝探しの卓 (無ければ何もしない)。公開の写しも同時に直す
 */
function addPlayToGapporiJackpot(transaction, gappori, wagered, nowIso) {
  if (!gappori || !(wagered > 0)) return;
  const { tableRef, publicRef } = gapporiTableRefs();
  const table = {
    ...gappori,
    jackpot: (gappori.jackpot || 0) + wagered * GAPPORI_JACKPOT_PLAY_RATE,
    seq: (gappori.seq || 0) + 1,
    updatedAt: nowIso
  };
  transaction.update(tableRef, { jackpot: table.jackpot, seq: table.seq, updatedAt: table.updatedAt });
  transaction.set(publicRef, publicGapporiTable(table));
}

/**
 * 1人で1回ずつ遊ぶゲーム (スロット・成り上がり) の1回。トランザクションの中で
 * 2つの卓 (押さえている額のため)・財布・extraRefs を読み、play(wallet, extraDocs) で財布を書き換えてから書き戻す。
 * play は { result, wagered (賭けた額。宝探しのジャックポットに一部を足す), ...そのほか返したいもの } を返し、
 * ほかの書き込みは write(transaction, played) で行う
 */
async function runSoloCasinoPlay(game, uid, username, { extraRefs = [], play, write = () => {} }) {
  const done = await db.runTransaction(async transaction => {
    const tables = await readCasinoTables(transaction);
    const extraDocs = extraRefs.length ? await transaction.getAll(...extraRefs) : [];
    const loaded = await readCasinoWallets(transaction, new Map([[uid, username]]), tables, game);
    const wallet = loaded.wallets.get(uid);
    if (!wallet) throw new CasinoError(404, 'プレイヤーが見つかりません。');
    assertCasinoPlayAllowed(loaded.origins.get(uid), tables, game, uid);
    const nowIso = new Date().toISOString();
    const played = play(wallet, extraDocs, nowIso);
    write(transaction, played, nowIso);
    addPlayToGapporiJackpot(transaction, tables.gappori, played.wagered, nowIso);
    const written = writeCasinoWallets(transaction, loaded, game, null, nowIso);
    return { played, wallet, held: written.held.get(uid) || 0, limit: written.limits.get(uid), chart: written.chart };
  });
  await applyRateChartLive(done.chart);
  return { ...done.played, session: publicCasinoSession(done.wallet, done.held, done.limit) };
}

/**
 * スロットを1回まわす。bet は5本のラインすべてにかかる賭け金。
 * ジャックポットタイム中は賭け金が固定なので、送られてきた bet は使わない (ルールは slot.js)
 */
async function casinoSlotSpin(uid, username, rawBet) {
  const requestedBet = Number(rawBet);
  const slotStateRef = db.collection(SLOT_STATES).doc(uid);
  const spun = await runSoloCasinoPlay('slot', uid, username, {
    extraRefs: [slotStateRef],
    play: (wallet, [slotStateDoc], now) => {
      const slotState = normalizeSlotState(slotStateDoc.exists ? slotStateDoc.data() : null);
      if (slotState.mode === 'normal') {
        if (!Number.isSafeInteger(requestedBet) || requestedBet < 1) {
          throw new CasinoError(400, '賭け金は1以上の整数にしてください。');
        }
        if (requestedBet > wallet.chips) {
          throw new CasinoError(400, `使えるレート (${wallet.chips}) を超えて賭けることはできません。`);
        }
      } else if (wallet.chips < 1) {
        throw new CasinoError(400, `使えるレート (${wallet.chips}) が足りません。`);
      }
      const round = playSlotRound(slotState, requestedBet, wallet.chips, casinoRandom);
      const outcome = round.outcome;
      // 直近の一覧には、いちばん高い当たりの絵柄だけ残す
      const best = outcome.lines.reduce((top, line) => (!top || line.multiplier > top.multiplier ? line : top), null);
      const summary = {
        bet: round.bet,
        returned: outcome.returned,
        multiplier: outcome.multiplier,
        symbol: best ? best.symbol : null,
        mode: outcome.mode,
        at: now
      };
      wallet.chips = wallet.chips - round.bet + outcome.returned;
      wallet.slotSpins = (wallet.slotSpins || 0) + 1;
      wallet.wagered = (wallet.wagered || 0) + round.bet;
      wallet.slotRecent = [summary, ...(wallet.slotRecent || [])].slice(0, CASINO_RECENT_LIMIT);
      return { result: { ...outcome, at: now, entered: round.entered, finished: round.finished }, state: round.state, wagered: round.bet };
    },
    write: (transaction, played, now) => transaction.set(slotStateRef, { ...played.state, updatedAt: now })
  });
  return { result: spun.result, session: spun.session, slot: publicSlotState(spun.state) };
}

/**
 * 成り上がりを1回まわす。bet は NARIAGARI_BETS のどれか、layout は画面が見せている第1弾の並び
 * (中身と並べ方が正しければそのまま使う。止まるマスはここで等確率に決めるので、並びを選べても有利にはならない)。
 * 最後の弾まで決めて払い戻しまで済ませ、画面は返した stages を順に回して見せる。
 */
async function casinoNariagariSpin(uid, username, rawBet, rawLayout) {
  const bet = Number(rawBet);
  if (!NARIAGARI_BETS.includes(bet)) {
    throw new CasinoError(400, `賭け金は ${NARIAGARI_BETS.join('・')} のどれかにしてください。`);
  }
  const layout = Array.isArray(rawLayout) ? rawLayout.map(String) : null;
  const spun = await runSoloCasinoPlay('nariagari', uid, username, {
    play: (wallet, _docs, now) => {
      if (bet > wallet.chips) {
        throw new CasinoError(400, `使えるレート (${wallet.chips}) を超えて賭けることはできません。`);
      }
      const play = playNariagari(bet, casinoRandom, layout);
      const id = `${Date.now().toString(36)}${randomInt(36 ** 4).toString(36)}`;
      const last = { id, bet, ...play, at: now };
      const summary = { bet, returned: play.payout, multiplier: play.multiplier, top: play.top, at: now };
      wallet.chips = wallet.chips - bet + play.payout;
      wallet.nrSpins = (wallet.nrSpins || 0) + 1;
      wallet.wagered = (wallet.wagered || 0) + bet;
      wallet.nrRecent = [summary, ...(wallet.nrRecent || [])].slice(0, CASINO_RECENT_LIMIT);
      wallet.nrLast = last;
      return { result: last, wagered: bet };
    }
  });
  return { result: spun.result, session: spun.session };
}

/** 卓の進め方がお金を返そうとした相手のプレイヤーが見つからないとき (消されたなど)。渡す先が無いので記録だけ残す */
function warnCasinoOrphans(game, payouts) {
  if (payouts.length) console.warn(`${game}: プレイヤーが見つからず渡せなかった払い戻し:`, JSON.stringify(payouts));
}

/**
 * 卓を1回動かす。卓・ほかの2つの卓 (押さえている額のため)・卓に関わる人 (と操作した本人) の財布を
 * トランザクションで読み、mutate(ctx) で書き換えたあと、全員が賭けていれば配ってから書き戻す。
 * レートは決着した人だけ差し引きで動く (賭けただけでは動かない)
 */
async function runBlackjackTable(actorUid, mutate, actorName = null) {
  const { tableRef, publicRef } = blackjackTableRefs();
  const done = await db.runTransaction(async transaction => {
    const tableDoc = await transaction.get(tableRef);
    const table = tableDoc.exists ? tableDoc.data() : emptyTable();
    const tables = await readCasinoTables(transaction, { blackjack: table });
    const loaded = await readCasinoWallets(transaction, casinoTableNames('blackjack', table, actorUid, actorName), tables, 'blackjack');
    const context = createTableContext({
      table,
      wallets: loaded.wallets,
      now: Date.now(),
      randomInt: casinoRandom,
      touchWallet: touchCasinoWallet
    });
    sweepSeats(context);
    // 新しく遊び始める操作 (賭ける・券を買う・乗る) の前に、1日のプレイ回数を確かめる (この卓で賭け足すのは同じ1回)
    context.assertPlayAllowed = uid => {
      if (tableHeld('blackjack', context.table, uid) > 0) return;
      assertCasinoPlayAllowed(loaded.origins.get(uid), tables, 'blackjack', uid);
    };
    mutate(context);
    maybeStartRound(context);

    if (context.changed) {
      context.table.seq = (context.table.seq || 0) + 1;
      context.table.updatedAt = context.nowIso;
      transaction.set(tableRef, context.table);
      transaction.set(publicRef, publicTable(context.table));
    }
    addPlayToGapporiJackpot(transaction, tables.gappori, context.wagered, context.nowIso);
    const written = writeCasinoWallets(transaction, loaded, 'blackjack', context.table, context.nowIso);
    return { context, written };
  });
  warnCasinoOrphans('blackjack', done.context.orphanPayouts);
  await applyRateChartLive(done.written.chart);
  return { ...done.context, heldAfter: done.written.held, limits: done.written.limits };
}

/** 卓の操作の返事: 卓の様子と本人の財布 */
async function blackjackTableAction(uid, username, mutate) {
  const ctx = await runBlackjackTable(uid, mutate, username);
  const wallet = ctx.wallets.get(uid);
  return {
    me: username,
    table: publicTable(ctx.table),
    session: wallet ? publicCasinoSession(wallet, ctx.heldAfter.get(uid) || 0, ctx.limits?.get(uid)) : null,
    now: new Date().toISOString()
  };
}

/**
 * 宝探しの卓を1回動かす。ブラックジャックと同じく、卓・ほかの2つの卓・券を買った人 (と操作した本人) の財布を
 * トランザクションで読み、mutate(ctx) で書き換えたあと、締め切りを過ぎた段階を先へ進めて書き戻す。
 * レートは結果が出た回の人だけ差し引きで動く (券を買っただけでは動かない)
 */
async function runGapporiTable(actorUid, mutate, actorName = null) {
  const { tableRef, publicRef } = gapporiTableRefs();
  const done = await db.runTransaction(async transaction => {
    const tableDoc = await transaction.get(tableRef);
    const table = tableDoc.exists ? tableDoc.data() : emptyGapporiTable(casinoRandom);
    const tables = await readCasinoTables(transaction, { gappori: tableDoc.exists ? table : null });
    const loaded = await readCasinoWallets(transaction, casinoTableNames('gappori', table, actorUid, actorName), tables, 'gappori');
    const context = createGapporiContext({
      table,
      wallets: loaded.wallets,
      now: Date.now(),
      randomInt: casinoRandom,
      touchWallet: touchCasinoWallet
    });
    if (!tableDoc.exists) context.changed = true;
    refreshGapporiRules(context);
    // 新しく遊び始める操作 (賭ける・券を買う・乗る) の前に、1日のプレイ回数を確かめる (この卓で賭け足すのは同じ1回)
    context.assertPlayAllowed = uid => {
      if (tableHeld('gappori', context.table, uid) > 0) return;
      assertCasinoPlayAllowed(loaded.origins.get(uid), tables, 'gappori', uid);
    };
    mutate(context);
    advanceGapporiTable(context);

    if (context.changed) {
      context.table.seq = (context.table.seq || 0) + 1;
      context.table.updatedAt = context.nowIso;
      transaction.set(tableRef, context.table);
      transaction.set(publicRef, publicGapporiTable(context.table));
    }
    const written = writeCasinoWallets(transaction, loaded, 'gappori', context.table, context.nowIso);
    return { context, written };
  });
  warnCasinoOrphans('gappori', done.context.orphanPayouts);
  await applyRateChartLive(done.written.chart);
  return { ...done.context, heldAfter: done.written.held, limits: done.written.limits };
}

/** 宝探しの操作の返事: 卓の様子と本人の財布 */
async function gapporiTableAction(uid, username, mutate) {
  const ctx = await runGapporiTable(uid, mutate, username);
  const wallet = ctx.wallets.get(uid);
  return {
    me: username,
    gappori: publicGapporiTable(ctx.table),
    session: wallet ? publicCasinoSession(wallet, ctx.heldAfter.get(uid) || 0, ctx.limits?.get(uid)) : null,
    now: new Date().toISOString()
  };
}

// -----------------------------------------------------------------
// ビンゴ (62.0〜。2026/12/25 まで)。ルールと計算は bingo.js。
//   抽選の様子 (引いた数・次の抽選の時刻・番付) は bingo_public/main (誰でも読める)、
//   人ごとのカード (10×10。1〜300 から 96個) は bingo_cards/{uid} (Cloud Functions だけ) に置く。
//   自動抽選は、画面を開いた人の読み込みと10分ごとの定期処理で、時刻が来ていれば引く (引いた時刻は予定の時刻)。
//   マスターは管理画面から1つ引ける (bingoAdmin の draw)。そのたびに残りの間隔を計算し直す。150球のあとも引ける (64.6〜)。
//   ラインが1本そろうごとにレート +BINGO_LINE_REWARD (62.1〜)。カードの paidLines に払った本数を持ち、
//   抽選のあとに「そろった本数 − 払った本数」をその人のトランザクションで払う (二重に払わない)。増減ログは source 'bingo'。
// -----------------------------------------------------------------
const BINGO_PUBLIC = 'bingo_public';
const BINGO_CARDS = 'bingo_cards';
const BINGO_DOC_ID = 'main';

function bingoRef() {
  return db.collection(BINGO_PUBLIC).doc(BINGO_DOC_ID);
}

/**
 * ビンゴを1回動かす (トランザクション)。全員のカードを読み、mutate(state, cards, nowMs) のあと時刻の来た抽選を引き、
 * 何か変わっていれば番付を作り直して書く。cards は uid → { name, cells, paidLines }。
 * 球を引いたら、そろったラインのレートを払う
 */
async function runBingo(mutate = () => false) {
  let drew = 0;
  const result = await db.runTransaction(async transaction => {
    drew = 0;
    const nowMs = Date.now();
    const [stateDoc, cardDocs] = await Promise.all([
      transaction.get(bingoRef()),
      transaction.get(db.collection(BINGO_CARDS))
    ]);
    const state = stateDoc.exists ? stateDoc.data() : emptyBingoState(nowMs);
    const cards = new Map(cardDocs.docs.map(doc => [doc.id, {
      name: String(doc.data().player || ''),
      cells: doc.data().cells || [],
      paidLines: Number(doc.data().paidLines) || 0
    }]));
    let changed = !stateDoc.exists;
    // mutate より前に数える (マスターが引いた球も drew に入れて、そろったラインをその場で払う)
    const before = (state.draws || []).length;
    if (mutate(state, cards, nowMs, transaction)) changed = true;
    if (advanceBingo(state, nowMs, casinoRandom) > 0) changed = true;
    drew = (state.draws || []).length - before;
    if (changed) {
      buildBingoLeaderboard(state, [...cards.values()]);
      state.seq = (state.seq || 0) + 1;
      state.updatedAt = new Date(nowMs).toISOString();
      transaction.set(bingoRef(), state);
    }
    return { state, cards, nowMs };
  });
  if (drew > 0) await payBingoLines(result.state, result.cards);
  return result;
}

/**
 * そろったのにまだ払っていないラインのレートを払う。1人ずつのトランザクションでカードを読み直して払った本数を確かめる。
 * 払った人がいればレート推移グラフを作り直す
 */
async function payBingoLines(state, cards) {
  const drawn = new Set((state.draws || []).map(draw => draw.n));
  const due = [...cards.entries()].filter(([, card]) => bingoCardStats(card.cells, drawn).lines > (card.paidLines || 0));
  let paid = 0;
  for (const [uid, card] of due) {
    try {
      const amount = await db.runTransaction(async transaction => {
        const cardRef = db.collection(BINGO_CARDS).doc(uid);
        const cardDoc = await transaction.get(cardRef);
        if (!cardDoc.exists) return 0;
        const data = cardDoc.data();
        const lines = bingoCardStats(data.cells || [], drawn).lines;
        const already = Number(data.paidLines) || 0;
        if (lines <= already) return 0;
        const playerSnapshot = await transaction.get(playerQuery(data.player || card.name));
        const reward = (lines - already) * BINGO_LINE_REWARD;
        const at = new Date().toISOString();
        if (!playerSnapshot.empty) {
          const playerDoc = playerSnapshot.docs[0];
          const beforeScore = normalizeRate(playerDoc.data().score);
          const afterScore = beforeScore + reward;
          transaction.update(playerDoc.ref, { score: afterScore });
          const historyId = rateHistoryDocId(data.player, at);
          transaction.set(db.collection('point_history').doc(historyId), {
            id: historyId,
            player: data.player,
            beforeScore,
            afterScore,
            delta: reward,
            source: 'bingo',
            reason: `ビンゴ ${lines - already}ライン (合計 ${lines}ライン)`,
            actor: 'bingo',
            createdAt: at
          });
        }
        transaction.update(cardRef, { paidLines: lines, paidAt: at });
        card.paidLines = lines;
        return playerSnapshot.empty ? 0 : reward;
      });
      paid += amount;
    } catch (error) {
      console.error(`ビンゴのレートを ${card.name} へ払えませんでした:`, error);
    }
  }
  if (paid > 0) {
    console.log('bingo paid:', JSON.stringify({ players: due.length, paid }));
    await rebuildRateChartQuietly('bingo');
  }
}

/** 誰でも読める形。時刻の来た抽選があれば引いてから返す */
async function readPublicBingo() {
  const doc = await bingoRef().get();
  const nowMs = Date.now();
  if (doc.exists) {
    const next = bingoNextDrawMs(doc.data());
    if (next === null || nowMs < next) return publicBingo(doc.data(), nowMs);
  }
  const { state } = await runBingo();
  return publicBingo(state, nowMs);
}

/** 10分ごとの定期処理から。時刻が来ていなければ書かない */
async function advanceBingoIfDue() {
  if (Date.now() >= BINGO_CLOSE) return;
  await readPublicBingo();
}

/** 画面から。本人のカードが無ければ作る (1人1枚。作り直さない)。払い漏れのラインがあれば払う */
async function bingoStatus(uid, username) {
  const nowMs = Date.now();
  const [stateDoc, cardDoc] = await Promise.all([bingoRef().get(), db.collection(BINGO_CARDS).doc(uid).get()]);
  const due = !stateDoc.exists || (() => {
    const next = bingoNextDrawMs(stateDoc.data());
    return next !== null && nowMs >= next;
  })();
  const closed = nowMs >= BINGO_CLOSE;
  const view = (state, card) => ({
    me: username,
    reward: BINGO_LINE_REWARD,
    bingo: publicBingo(state, Date.now()),
    card: card ? { cells: card.cells, createdAt: card.createdAt || null, paidLines: Number(card.paidLines) || 0 } : null
  });
  if (cardDoc.exists && (!due || closed)) {
    const state = stateDoc.exists ? stateDoc.data() : emptyBingoState(nowMs);
    const card = { ...cardDoc.data() };
    const drawn = new Set((state.draws || []).map(draw => draw.n));
    if (bingoCardStats(card.cells || [], drawn).lines > (Number(card.paidLines) || 0)) {
      const cards = new Map([[uid, { name: username, cells: card.cells, paidLines: Number(card.paidLines) || 0 }]]);
      await payBingoLines(state, cards);
      card.paidLines = cards.get(uid).paidLines;
    }
    return view(state, card);
  }
  if (closed && !cardDoc.exists) return view(stateDoc.exists ? stateDoc.data() : emptyBingoState(nowMs), null);
  let created = null;
  const { state, cards } = await runBingo((draft, cardsMap, now, transaction) => {
    if (cardsMap.has(uid)) return false;
    created = { player: username, cells: newBingoCard(casinoRandom), createdAt: new Date(now).toISOString(), paidLines: 0 };
    transaction.set(db.collection(BINGO_CARDS).doc(uid), created);
    cardsMap.set(uid, { name: username, cells: created.cells, paidLines: 0 });
    return true;
  });
  const mine = cards.get(uid);
  return {
    ...view(state, mine ? { ...mine, createdAt: created?.createdAt || cardDoc.data()?.createdAt } : null),
    created: Boolean(created)
  };
}

/**
 * 番付から開く、ほかの人のカード (63.4〜)。名前と 100マスの数だけを返す (払った本数・作った時刻は出さない)。
 * カードは作ったあと変わらず、球はサーバーが引くので、ほかの人のカードが見えても有利・不利は無い。
 * 開いたマス・ライン・リーチは画面が引いた球から数える
 */
async function bingoPeekCard(name) {
  const player = String(name || '').trim().slice(0, 64);
  if (!player) throw new BingoError(400, 'カードを見る人を選んでください。');
  const snapshot = await db.collection(BINGO_CARDS).where('player', '==', player).limit(1).get();
  if (snapshot.empty) throw new BingoError(404, `${player} さんのカードはありません。`);
  const cells = snapshot.docs[0].data().cells;
  if (!Array.isArray(cells) || cells.length !== BINGO_SIZE * BINGO_SIZE) throw new BingoError(404, `${player} さんのカードを読めませんでした。`);
  return { player, cells };
}

/** 管理画面の「1マス引く」(確認なし)。時刻の来た自動抽選を済ませてから1つ引き、残りの間隔を計算し直す */
export const bingoAdmin = onRequest({ region: 'asia-northeast1' }, async (req, res) => {
  setCors(req, res);
  if (req.method === 'OPTIONS') {
    res.status(204).send('');
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ status: 'error', message: 'Method Not Allowed' });
    return;
  }
  try {
    const decoded = await getVerifiedAuthToken(req);
    if (!decoded || decoded.admin !== true) {
      res.status(403).json({ status: 'error', message: '管理者としてログインしてください。' });
      return;
    }
    const action = String((req.body || {}).action || 'status');
    let drawn = null;
    let result;
    if (action === 'status') result = await runBingo();
    else if (action === 'draw') {
      if (Date.now() >= BINGO_CLOSE) throw new BingoError(409, 'ビンゴは終わりました。');
      result = await runBingo((state, cards, nowMs) => {
        drawn = masterDrawBingo(state, nowMs, casinoRandom);
        return true;
      });
      console.log('bingo master draw:', JSON.stringify({ n: drawn, by: decoded.username || 'admin', count: result.state.draws.length }));
    } else throw new BingoError(400, '不明な操作です。');
    res.status(200).json({ status: 'success', drawn, bingo: publicBingo(result.state, Date.now()) });
  } catch (error) {
    if (error instanceof BingoError) {
      res.status(error.status).json({ status: 'error', message: error.message });
      return;
    }
    console.error(error);
    res.status(500).json({ status: 'error', message: `ビンゴの処理に失敗しました: ${error.message}` });
  }
});

// -----------------------------------------------------------------
// 宝探しのジャックポット (管理画面から見る・書き換える。管理者だけ)
//   書き換えは卓のトランザクション (runGapporiTable) の中で行い、公開の写しも同時に直す。
//   抽選の途中でも書き換えられ、その回の船長チャンスには書き換えたあとの額が使われる。
//   最後に書き換えた内容は卓の jackpotAdjust に残す (公開の写しには出さない)。
// -----------------------------------------------------------------
const GAPPORI_JACKPOT_ADMIN_MAX = 100000000;

class GapporiAdminError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function gapporiJackpotInfo(table) {
  return {
    jackpot: Math.floor(Number(table.jackpot) || 0),
    jackpotRate: gapporiJackpotRate(table.jackpot),   // いまの額で JP ルーレットを回したら JP が出る確率 (1/16〜4/16)
    phase: table.phase || null,
    roundNo: table.roundNo || 0,
    lastAdjust: table.jackpotAdjust || null
  };
}

async function gapporiAdminStatus() {
  const { tableRef } = gapporiTableRefs();
  const doc = await tableRef.get();
  return gapporiJackpotInfo(doc.exists ? doc.data() : { jackpot: 0 });
}

async function gapporiAdminSetJackpot(rawAmount, actor) {
  const amount = Number(rawAmount);
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > GAPPORI_JACKPOT_ADMIN_MAX) {
    throw new GapporiAdminError(400, `ジャックポットは 0〜${GAPPORI_JACKPOT_ADMIN_MAX.toLocaleString('ja-JP')} の整数で入力してください。`);
  }
  let before = 0;
  const ctx = await runGapporiTable(null, context => {
    before = Math.floor(Number(context.table.jackpot) || 0);
    context.table.jackpot = amount;
    context.table.jackpotAdjust = { before, after: amount, by: actor, at: context.nowIso };
    context.changed = true;
  });
  console.log('gappori jackpot set:', JSON.stringify({ before, after: amount, by: actor }));
  return { before, ...gapporiJackpotInfo(ctx.table) };
}

/**
 * ハクを全員 (レートの対象のプレイヤー) に count 回ずつ配る (管理者だけ。テストや配布用)。
 * 口座 casino_accounts/{uid} の gpHaku に足す (口座がまだ無い人は作る)。uid はログインと同じくプレイヤー名から決まる
 */
const GAPPORI_HAKU_GRANT_MAX = 10;
async function gapporiAdminGrantHaku(rawCount) {
  const count = Number(rawCount);
  if (!Number.isSafeInteger(count) || count < 1 || count > GAPPORI_HAKU_GRANT_MAX) {
    throw new GapporiAdminError(400, `配る回数は 1〜${GAPPORI_HAKU_GRANT_MAX} の整数で入力してください。`);
  }
  const playersSnapshot = await db.collection('players').get();
  const names = playersSnapshot.docs
    .map(doc => String(doc.data().name || ''))
    .filter(name => name && !RATE_EXCLUDED_PLAYERS.has(name));
  const at = new Date().toISOString();
  const batch = db.batch();
  names.forEach(name => {
    batch.set(casinoAccountRef(authUidFromUsername(name)), {
      player: name,
      gpHaku: FieldValue.increment(count),
      updatedAt: at
    }, { merge: true });
  });
  await batch.commit();
  console.log('gappori haku granted:', JSON.stringify({ count, players: names.length }));
  return { granted: { count, players: names } };
}

export const gapporiAdmin = onRequest({ region: 'asia-northeast1' }, async (req, res) => {
  setCors(req, res);
  if (req.method === 'OPTIONS') {
    res.status(204).send('');
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ status: 'error', message: 'Method Not Allowed' });
    return;
  }

  try {
    const decoded = await getVerifiedAuthToken(req);
    if (!decoded || decoded.admin !== true) {
      res.status(403).json({ status: 'error', message: '管理者としてログインしてください。' });
      return;
    }
    const body = req.body || {};
    const action = String(body.action || 'status');
    let payload;
    if (action === 'status') payload = await gapporiAdminStatus();
    else if (action === 'setJackpot') payload = await gapporiAdminSetJackpot(body.amount, String(decoded.username || 'admin'));
    else if (action === 'grantHaku') payload = await gapporiAdminGrantHaku(body.count);
    else throw new GapporiAdminError(400, '不明な操作です。');
    res.status(200).json({ status: 'success', ...payload });
  } catch (error) {
    if (error instanceof GapporiAdminError) {
      res.status(error.status).json({ status: 'error', message: error.message });
      return;
    }
    console.error(error);
    res.status(500).json({ status: 'error', message: `宝探しのジャックポットの処理に失敗しました: ${error.message}` });
  }
});

const CASINO_ACTIONS = {
  status: ({ uid, username }) => casinoStatus(uid, username),
  hlStatus: ({ uid, username }) => casinoHlStatus(uid, username),
  hlStart: ({ uid, username }) => casinoHlStart(uid, username),
  hlGuess: ({ uid, username, body }) => casinoHlGuess(uid, username, body.guess),
  // 持ち込み・精算は 55.0 で無くした (開いたままの古い画面から呼ばれたときは読み込み直してもらう)
  enter: () => { throw new CasinoError(410, '55.0 で持ち込みは無くなりました (レートからそのまま賭けられます)。画面を読み込み直してください。'); },
  settle: () => { throw new CasinoError(410, '55.0 で精算は無くなりました (結果はそのままレートに入ります)。画面を読み込み直してください。'); },
  shopStatus: () => { throw new CasinoError(410, '63.1 で「購入」は無くなりました。画面を読み込み直してください。'); },
  shopBuy: () => { throw new CasinoError(410, '63.1 で「購入」は無くなりました。画面を読み込み直してください。'); },
  vgStatus: () => { throw new CasinoError(410, '63.1 で航海は終わりました。画面を読み込み直してください。'); },
  vgRoll: () => { throw new CasinoError(410, '63.1 で航海は終わりました。画面を読み込み直してください。'); },
  slotSpin: ({ uid, username, body }) => casinoSlotSpin(uid, username, body.bet),
  nrSpin: ({ uid, username, body }) => casinoNariagariSpin(uid, username, body.bet, body.layout),
  bjJoin: ({ uid, username, body }) => blackjackTableAction(uid, username, ctx => joinSeat(ctx, uid, username, body.seat)),
  bjLeave: ({ uid, username }) => blackjackTableAction(uid, username, ctx => leaveSeat(ctx, uid)),
  bjBet: ({ uid, username, body }) => blackjackTableAction(uid, username, ctx => {
    if (Number(body.amount) > 0) ctx.assertPlayAllowed(uid);
    placeBet(ctx, uid, body.amount, body.squeeze);
  }),
  bjMove: ({ uid, username, body }) => blackjackTableAction(uid, username, ctx => moveTurn(ctx, uid, body.move, body.seq)),
  bjOpen: ({ uid, username, body }) => blackjackTableAction(uid, username, ctx => openCards(ctx, uid, body.no, body.hands)),
  bjTick: ({ uid, username }) => blackjackTableAction(uid, username, tickTable),
  // tickets: [{ picks, units }] をまとめて買う (古い画面の { picks, units } 1枚も受け付ける)
  gpBuy: ({ uid, username, body }) => gapporiTableAction(uid, username, ctx => {
    ctx.assertPlayAllowed(uid);
    buyGapporiTickets(ctx, uid, username, Array.isArray(body.tickets) ? body.tickets : [{ picks: body.picks, units: body.units }]);
  }),
  gpChance: ({ uid, username, body }) => gapporiTableAction(uid, username, ctx => chooseGapporiChance(ctx, uid, body.ticket, body.kind)),
  gpStart: ({ uid, username }) => gapporiTableAction(uid, username, ctx => startGapporiNow(ctx, uid)),
  // 盤面のリセット (1人1回。券を買うとまた使える)
  gpReset: ({ uid, username }) => gapporiTableAction(uid, username, ctx => resetGapporiBoard(ctx, uid, username)),
  gpTick: ({ uid, username }) => gapporiTableAction(uid, username, () => {}),
  // ビンゴ (62.0〜)。開くとカードを作る (1人1枚。作り直さない)
  bgStatus: async ({ uid, username }) => ({ ...(await bingoStatus(uid, username)), now: new Date().toISOString() }),
  bgCard: async ({ body }) => ({ card: await bingoPeekCard(body.player) })
};

// 遊んだとみなす操作と、管理画面に出すゲーム名 (状態の読み込み・席を立つ・時間切れの確認は数えない)
const CASINO_PLAY_GAMES = {
  hlStart: 'HL',
  hlGuess: 'HL',
  slotSpin: 'スロット',
  nrSpin: '成り上がり',
  bjBet: 'ブラックジャック',
  bjMove: 'ブラックジャック',
  gpBuy: '宝探し',
  gpChance: '宝探し'
};

async function handleCasinoRequest(req, res) {
  setCors(req, res);
  if (req.method === 'OPTIONS') {
    res.status(204).send('');
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ status: 'error', message: 'Method Not Allowed' });
    return;
  }

  try {
    const decoded = await getVerifiedAuthToken(req);
    const username = decoded && decoded.username;
    if (!username) {
      res.status(401).json({ status: 'error', message: 'ログインが必要です。マイページでログインし直してください。' });
      return;
    }
    if (RATE_EXCLUDED_PLAYERS.has(username)) {
      res.status(403).json({ status: 'error', message: 'このアカウントはカジノを利用できません。' });
      return;
    }

    const body = req.body || {};
    const action = String(body.action || 'status');
    if (!Object.hasOwn(CASINO_ACTIONS, action)) {
      throw new CasinoError(400, '不明な操作です。');
    }
    // 54.x の持ち込みの財布が残っていれば、操作より先に精算して消す (卓の賭けを二重に数えないため)
    // (AIカンカクの BET の返却はそれとは関係ないので同時に進める。どちらもインスタンスごとに最初の1回だけ読む)
    await Promise.all([migrateLegacyCasinoSessions(), refundAikankakuBets()]);
    // 遊んだ時刻の記録 (管理画面用) は操作と同時に書く (61.9〜。順番に待つと返事が1往復ぶん遅れる。失敗しても操作は止めない)
    const played = Object.hasOwn(CASINO_PLAY_GAMES, action) ? recordPlayerPlay(username, CASINO_PLAY_GAMES[action]) : null;
    const payload = await CASINO_ACTIONS[action]({ uid: decoded.uid, username, body, admin: Boolean(decoded.admin) });
    await played;
    res.status(200).json({ status: 'success', ...payload });
  } catch (error) {
    if (error instanceof CasinoError || error instanceof TableError || error instanceof GapporiTableError || error instanceof GapporiRuleError || error instanceof HlError || error instanceof BingoError) {
      res.status(error.status).json({ status: 'error', message: error.message });
      return;
    }
    if (error instanceof BlackjackRuleError) {
      res.status(409).json({ status: 'error', message: error.message });
      return;
    }
    console.error(error);
    res.status(500).json({ status: 'error', message: `カジノの処理に失敗しました: ${error.message}` });
  }
}

export const casino = onRequest({ region: 'asia-northeast1' }, handleCasinoRequest);

// 45.x のゲーム画面 (ルーレットのみ) が呼んでいた入口。名前はそのころのまま (ルーレットは 52.0 で廃止)。
// 更新前から開いたままのタブでも精算できるよう、同じ処理のまま残している
export const casinoRoulette = onRequest({ region: 'asia-northeast1' }, handleCasinoRequest);

// 10分ごと。ブラックジャック・宝探しの卓が、誰も画面を開いていないまま時間切れで止まっていれば先へ進める。
// 指名手配でこの10分にめくられた賞金首がいれば、レート推移グラフもここで作り直す。AIカンカク (55.1 で削除) の残りの BET も返す。
// 関数名は 54.x (持ち込みの財布の自動精算) のまま (変えると Cloud Scheduler のジョブが作り直されるため)
export const settleIdleCasinoSessions = onSchedule({
  region: 'asia-northeast1',
  schedule: 'every 10 minutes',
  timeZone: 'Asia/Tokyo'
}, async () => {
  try {
    // 54.x の持ち込みの財布が残っていれば精算して消す (55.0 からは作られない)。卓を進めるより先に (卓の賭けを二重に数えないため)
    legacyCasinoSessionsCleared = false;
    await migrateLegacyCasinoSessions();
  } catch (error) {
    console.error('持ち込みの財布の精算 (55.0 の移行) に失敗しました:', error);
  }
  try {
    await runBlackjackTable(null, tickTable);
  } catch (error) {
    console.error('ブラックジャックの卓の時間切れ処理に失敗しました:', error);
  }
  try {
    await runGapporiTable(null, () => {});
  } catch (error) {
    console.error('宝探しの卓の時間切れ処理に失敗しました:', error);
  }
  try {
    // ビンゴの自動抽選 (時刻が来ていれば引く。画面を開いた人がいればその時点でも引く)
    await advanceBingoIfDue();
  } catch (error) {
    console.error('ビンゴの抽選に失敗しました:', error);
  }
  try {
    await rebuildRateChartAfterWanted(10 * 60 * 1000);
  } catch (error) {
    console.error('指名手配のあとのレート推移グラフの作り直しに失敗しました:', error);
  }
  try {
    // AIカンカク (55.1 で削除) の精算していない BET が残っていれば返す
    aikankakuRefundChecked = false;
    await refundAikankakuBets();
  } catch (error) {
    console.error('AIカンカクの BET の返却に失敗しました:', error);
  }
});

// 学食のメニュー (大学のサイトの PDF) を中継する。大学のサイトは CORS のヘッダーを返さないので、
// ホームの画面 (PDF.js で絵にして横幅いっぱいに出す) はここから読む。毎回取り直し、画面側で10分だけ使い回させる
const CAFETERIA_MENU_PDF_URL = 'https://www.cit-s.com/wp/wp-content/themes/cit/syokudo/t.pdf';
const CAFETERIA_MENU_MAX_BYTES = 15 * 1024 * 1024;

export const cafeteriaMenu = onRequest({ region: 'asia-northeast1' }, async (req, res) => {
  setCors(req, res);
  res.set('Access-Control-Allow-Methods', 'GET, OPTIONS');
  if (req.method === 'OPTIONS') {
    res.status(204).send('');
    return;
  }
  if (req.method !== 'GET') {
    res.status(405).json({ status: 'error', message: 'Method Not Allowed' });
    return;
  }
  try {
    const response = await fetch(`${CAFETERIA_MENU_PDF_URL}?t=${Date.now()}`, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`大学のサイトが ${response.status} を返しました`);
    const body = Buffer.from(await response.arrayBuffer());
    if (!String(response.headers.get('content-type') || '').includes('pdf') || body.length > CAFETERIA_MENU_MAX_BYTES) {
      throw new Error('メニューの PDF ではありませんでした');
    }
    res.set('Content-Type', 'application/pdf');
    res.set('Cache-Control', 'public, max-age=600');
    res.status(200).send(body);
  } catch (error) {
    console.error('学食のメニューの取得に失敗しました:', error);
    res.status(502).json({ status: 'error', message: `学食のメニューを取得できませんでした: ${error.message}` });
  }
});

export const qjongLogin = onRequest({ region: 'asia-northeast1' }, async (req, res) => {
  setCors(req, res);
  if (req.method === 'OPTIONS') {
    res.status(204).send('');
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ status: 'error', message: 'Method Not Allowed' });
    return;
  }

  try {
    const { username, password } = req.body || {};
    const cleanUsername = String(username || '').trim();
    const cleanPassword = String(password || '');

    if (!cleanUsername || !cleanPassword) {
      res.status(400).json({ status: 'error', message: 'ユーザー名とパスワードを入力してください。' });
      return;
    }

    const snapshot = await db.collection('players').where('name', '==', cleanUsername).limit(1).get();
    if (snapshot.empty) {
      res.status(401).json({ status: 'error', message: 'ユーザー名またはパスワードが違います。' });
      return;
    }

    const playerDoc = snapshot.docs[0];
    const player = playerDoc.data();
    const storedPassword = await getStoredPassword(playerDoc, player);
    if (storedPassword !== cleanPassword) {
      res.status(401).json({ status: 'error', message: 'ユーザー名またはパスワードが違います。' });
      return;
    }

    const isAdmin = cleanUsername === MASTER_USERNAME;
    const uid = authUidFromUsername(cleanUsername);
    const token = await admin.auth().createCustomToken(uid, {
      username: cleanUsername,
      admin: isAdmin
    });
    await recordPlayerActivity(cleanUsername, { lastLoginAt: new Date().toISOString() });

    res.status(200).json({
      status: 'success',
      token,
      user: {
        name: player.name,
        score: player.score || 0,
        status: player.status || 'none',
        admin: isAdmin
      }
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ status: 'error', message: `Firebase認証エラー: ${error.message}` });
  }
});

export const syncManabaNow = onRequest({ region: 'asia-northeast1' }, async (req, res) => {
  setCors(req, res);
  if (req.method === 'OPTIONS') {
    res.status(204).send('');
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ status: 'error', message: 'Method Not Allowed' });
    return;
  }

  try {
    const token = String(req.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!token) {
      res.status(401).json({ status: 'error', message: '認証が必要です。' });
      return;
    }
    const decoded = await admin.auth().verifyIdToken(token);
    const credentialDoc = await db.collection('manaba_credentials').doc(decoded.uid).get();
    if (!credentialDoc.exists) {
      res.status(404).json({ status: 'error', message: 'manaba認証情報が保存されていません。' });
      return;
    }

    const result = await syncManabaCredentialDoc(credentialDoc);
    if (result.status === 'error') {
      res.status(502).json({ status: 'error', message: result.message });
      return;
    }
    res.status(200).json({ status: 'success', count: result.count });
  } catch (error) {
    console.error(error);
    res.status(500).json({ status: 'error', message: error.message });
  }
});

// -----------------------------------------------------------------
// 英語 (64.0〜)
//   ルールと計算は english.js、タスク集は english-tasks.js、LLM は english-ai.js。設計書は docs/english-design.md。
//   記録は english_state/{uid} (Cloud Functions だけが読み書き)。ペア回 (english_pairs) は 64.3 で廃止。
//   英語力 (実力の指標) はアプリのレートとは別物。練習で得た XP の分だけアプリのレート (players.score) を払い、増減ログ (source english) に残す。
//   LLM の呼び出しは遅いのでトランザクションの外で行い、結果だけをトランザクションで書く。
// -----------------------------------------------------------------
const ENGLISH_STATE = 'english_state';
const VERBAL_STATE = 'verbal_state';   // 言語化 (65.0〜) の記録。使うのはこの下の「言語化」
const RECORDING_KEEP_DAYS = 180;

function englishStateRef(uid) {
  return db.collection(ENGLISH_STATE).doc(uid);
}

async function readEnglish(uid, username) {
  const doc = await englishStateRef(uid).get();
  return normalizeEnglishState(doc.exists ? doc.data() : null, username, Date.now());
}

// 学習タブの2つの練習 (英会話・言語化)。XP で払うレートの1日の上限は2つの合計なので、払うときは相手の記録も読む (65.0〜)
const STUDY = {
  english: { collection: ENGLISH_STATE, other: VERBAL_STATE, normalize: normalizeEnglishState, label: '英語の練習' },
  verbal: { collection: VERBAL_STATE, other: ENGLISH_STATE, normalize: normalizeVerbalState, label: '言語化の練習' }
};

/** もう片方の練習で今日払ったレート */
function studyPaidToday(otherDoc, nowMs) {
  return studyRateToday({ rate: otherDoc.exists ? otherDoc.get('rate') : null }, nowMs).paid;
}

async function readOtherPaid(kind, uid) {
  return studyPaidToday(await db.collection(STUDY[kind].other).doc(uid).get(), Date.now());
}

/** 1回の操作を記録に書く。step(state, nowMs, tx) が返したものを out として返す */
async function runStudyStep(kind, uid, username, step) {
  const study = STUDY[kind];
  const ref = db.collection(study.collection).doc(uid);
  const r = await db.runTransaction(async tx => {
    const doc = await tx.get(ref);
    const otherDoc = await tx.get(db.collection(study.other).doc(uid));
    const playerSnap = await tx.get(playerQuery(username));
    const nowMs = Date.now();
    const otherPaid = studyPaidToday(otherDoc, nowMs);
    const state = study.normalize(doc.exists ? doc.data() : null, username, nowMs);
    const xpBefore = state.xp;
    const out = await step(state, nowMs, tx);
    const paid = payStudyRate(tx, playerSnap, state, username, state.xp - xpBefore, nowMs, { kind, otherPaid });
    tx.set(ref, JSON.parse(JSON.stringify({ ...state, updatedAt: new Date(nowMs).toISOString() })));
    return { state, nowMs, out, paid, otherPaid };
  });
  if (r.paid > 0) await rebuildRateChartQuietly(kind);
  return r;
}

function runEnglishStep(uid, username, step) {
  return runStudyStep('english', uid, username, step);
}

/**
 * 練習で増えた XP をレート (アプリの通貨) にして players へ足し、増減ログを残す (64.2〜)。
 * 量と1日の上限は english.js の englishRateGrant。トランザクションの中で、読み込み (playerSnap) を済ませてから呼ぶ
 */
function payStudyRate(tx, playerSnap, state, username, xpDelta, nowMs, { kind, otherPaid }) {
  if (!(xpDelta > 0) || !playerSnap || playerSnap.empty) return 0;
  const amount = englishRateGrant(state, xpDelta, nowMs, { cap: STUDY_RATE_DAILY_CAP - otherPaid });
  if (!amount) return 0;
  const playerDoc = playerSnap.docs[0];
  const name = playerDoc.get('name') || username;
  const beforeScore = normalizeRate(playerDoc.get('score'));
  const afterScore = beforeScore + amount;
  const at = new Date(nowMs).toISOString();
  tx.update(playerDoc.ref, { score: afterScore });
  const historyId = rateHistoryDocId(name, at);
  tx.set(db.collection('point_history').doc(historyId), {
    id: historyId,
    player: name,
    beforeScore,
    afterScore,
    delta: amount,
    source: kind,
    reason: `${STUDY[kind].label} ${xpDelta} XP`,
    actor: kind,
    createdAt: at
  });
  return amount;
}

/** 画面の「今日のレート」は、上限と比べられるように2つの練習の合計にする */
function withSharedRate(view, otherPaid) {
  return { ...view, rate: { ...view.rate, paid: view.rate.paid + otherPaid } };
}

function englishView(state, nowMs, username, otherPaid) {
  return withSharedRate({ ...englishStatusView(state, { nowMs, aiEnabled: aiEnabled(), username }), errorTypes: ERROR_TYPES }, otherPaid);
}

/** 保存期間を過ぎた録音を消す (基準録音は残す)。失敗しても本来の処理は止めない */
async function pruneEnglishRecordings(uid, username) {
  try {
    const cutoff = Date.now() - RECORDING_KEEP_DAYS * 86400000;
    const state = await readEnglish(uid, username);
    const old = state.recordings.filter(r => Date.parse(r.at) < cutoff && r.kind !== 'baseline' && r.kind !== 'baselineRepeat');
    if (!old.length) return;
    const bucket = admin.storage().bucket();
    await Promise.all(old.map(r => bucket.file(r.path).delete().catch(() => null)));
    await runEnglishStep(uid, username, s => {
      const gone = new Set(old.map(r => r.path));
      s.recordings = s.recordings.filter(r => !gone.has(r.path));
    });
  } catch (error) {
    console.warn('英語の録音の整理に失敗しました:', error.message);
  }
}

/** 事後フィードバック。AI があれば注釈 (測定する発話と3回目) → 指摘・言い方・定型句。無ければ本人のチェック用の項目だけ返す */
async function englishFeedback(uid, username, body) {
  const state = await readEnglish(uid, username);
  const s = state.current;
  if (!s || s.id !== String(body.sessionId || '')) throw new EnglishError(409, 'セッションが見つかりません。');
  if (!aiEnabled()) return { ai: false };
  if (s.ai && s.ai.feedback) return { ai: true, feedback: s.ai.feedback };
  const targets = new Map();
  ratedUtterances(s).forEach(u => targets.set(u.n, u));
  if (s.mode === 'normal') {
    const u3 = s.utterances.find(u => u.n === 3);
    const u1 = s.utterances.find(u => u.n === 1);
    if (u3) targets.set(3, u3);
    if (u1) targets.set(1, u1);
  }
  const byUtterance = {};
  await Promise.all([...targets.values()].map(async u => {
    if (!u.transcript || u.transcript.split(/\s+/).length < 8) return;
    const task = findTask(state, u.taskId);
    byUtterance[u.n] = await annotateUtterance({ task, transcript: u.transcript });
  }));
  const errors = Object.values(byUtterance).flatMap(a => a.errors);
  const asrSuspects = [...new Set(Object.values(byUtterance).flatMap(a => a.asrSuspects))];
  const mainTask = findTask(state, s.taskIds[0]);
  const fb = await feedbackFor({
    task: mainTask,
    transcripts: s.utterances.filter(u => u.n >= 1 && u.taskId === s.taskIds[0]).map(u => u.transcript),
    errors,
    focusType: s.focus ? s.focus.type : null,
    savedPhrases: state.phrases.map(p => p.text),
    drillWord: asrSuspects[0] || null
  });
  const ai = {
    byUtterance,
    corrections: fb.corrections,
    errorTypes: [...new Set(errors.map(e => e.type))],
    asrSuspects,
    drillWords: asrSuspects[0] ? { [asrSuspects[0].toLowerCase()]: fb.drillWords } : {},
    feedback: { corrections: fb.corrections, stuck: fb.stuck, phraseCandidates: fb.phraseCandidates, achieved: Object.fromEntries(Object.entries(byUtterance).map(([n, a]) => [n, a.achieved])) }
  };
  await runEnglishStep(uid, username, st => applyAnnotation(st, s.id, ai));
  return { ai: true, feedback: ai.feedback };
}

async function englishRoleplay(uid, username, body) {
  const state = await readEnglish(uid, username);
  const s = state.current;
  if (!s || s.id !== String(body.sessionId || '')) throw new EnglishError(409, 'セッションが見つかりません。');
  const task = findTask(state, s.taskIds[0]);
  const userText = String(body.text || '').slice(0, 1200);
  const turns = [...s.roleplay.turns];
  if (!turns.length) {
    // 最初の1ターンは相手役から
    const r = await runEnglishStep(uid, username, st => recordRoleplayTurn(st, { sessionId: s.id, reply: task.opener, nowMs: Date.now() }));
    return { reply: task.opener, roleplay: r.state.current.roleplay, ai: aiEnabled() };
  }
  if (!userText.trim()) throw new EnglishError(400, '返事が空です。');
  turns.push({ who: 'me', text: userText });
  let reply;
  let achieved = null;
  let done = false;
  if (aiEnabled()) {
    const twistUsed = turns.filter(t => t.who === 'ai').length >= 2;
    const out = await roleplayTurn({ task, turns, savedPhrases: state.phrases.map(p => p.text), twistUsed, phraseScenes: Math.max(0, turns.filter(t => t.who === 'ai').length - 1) });
    reply = out.reply;
    achieved = out.achieved;
    done = out.done;
  } else {
    const aiTurns = turns.filter(t => t.who === 'ai').length;
    reply = scriptedLine(task, aiTurns);
    done = aiTurns >= 4;
  }
  const r = await runEnglishStep(uid, username, st => recordRoleplayTurn(st, { sessionId: s.id, userText, reply, achieved, done, nowMs: Date.now() }));
  return { reply, roleplay: r.state.current.roleplay, ai: aiEnabled() };
}

export const english = onRequest({ region: 'asia-northeast1', timeoutSeconds: 120, memory: '512MiB' }, async (req, res) => {
  setCors(req, res);
  if (req.method === 'OPTIONS') {
    res.status(204).send('');
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ status: 'error', message: 'Method Not Allowed' });
    return;
  }
  try {
    const decoded = await getVerifiedAuthToken(req);
    const username = decoded && decoded.username;
    if (!username) {
      res.status(401).json({ status: 'error', message: 'ログインが必要です。マイページでログインし直してください。' });
      return;
    }
    const uid = decoded.uid;
    const body = req.body || {};
    const action = String(body.action || 'status');
    let payload = {};
    let write = null;
    switch (action) {
      case 'status': {
        const [state, otherPaid] = await Promise.all([readEnglish(uid, username), readOtherPaid('english', uid)]);
        res.status(200).json({ status: 'success', ...englishView(state, Date.now(), username, otherPaid) });
        return;
      }
      case 'settings':
        write = st => {
          const scenes = body.scenes || {};
          Object.keys(ENGLISH_SCENES).forEach(k => {
            const v = Math.round(Number(scenes[k]));
            if (Number.isFinite(v)) st.settings.scenes[k] = Math.min(100, Math.max(0, v));
          });
          if (body.weeklyGoal != null) st.settings.weeklyGoal = Math.min(7, Math.max(2, Math.round(Number(body.weeklyGoal)) || 4));
        };
        break;
      case 'start':
        write = (st, nowMs) => { startSession(st, { kind: body.kind === 'measure' ? 'measure' : 'normal', nowMs, random: () => randomInt(1e9) / 1e9 }); };
        break;
      case 'abandon':
        write = st => { st.current = null; };
        break;
      case 'utterance':
        write = st => { payload.utterance = recordUtterance(st, { sessionId: String(body.sessionId || ''), n: body.n, raw: body.raw, audioPath: body.audioPath }); };
        break;
      case 'feedback':
        payload = await englishFeedback(uid, username, body);
        break;
      case 'selfcheck':
        write = st => { applySelfCheck(st, String(body.sessionId || ''), body.checks || {}); };
        break;
      case 'retry':
        write = (st, nowMs) => { payload.ok = recordRetry(st, { sessionId: String(body.sessionId || ''), transcript: String(body.transcript || '').slice(0, 4000), nowMs }); };
        break;
      case 'phrase':
        write = (st, nowMs) => { savePhrase(st, { sessionId: body.sessionId ? String(body.sessionId) : null, text: body.text, nowMs }); };
        break;
      case 'phraseDelete':
        write = st => { deletePhrase(st, String(body.text || '')); };
        break;
      case 'roleplay':
        payload = await englishRoleplay(uid, username, body);
        break;
      case 'finish':
        write = (st, nowMs) => { payload.result = finishSession(st, { sessionId: String(body.sessionId || ''), nowMs, selfRoleplay: body.selfRoleplay === true }); };
        break;
      case 'quizStart': {
        // 日本語の問題文が無い句は、AI があれば先に付ける (遅いのでトランザクションの外で)
        let glosses = [];
        if (aiEnabled()) {
          const now = await readEnglish(uid, username);
          const need = phrasesWithoutJa(now, quizPick(now, Date.now()));
          if (need.length) glosses = await glossPhrases(need).catch(error => { console.warn('定型句の日本語を作れませんでした:', error.message); return []; });
        }
        write = (st, nowMs) => { setPhraseJa(st, glosses); payload.quiz = startQuiz(st, nowMs); };
        break;
      }
      case 'chatStart': {
        // 3分の会話 (設計書 5.9)。AI の最初のひと言を作ってから記録する
        if (!aiEnabled()) throw new EnglishError(409, 'AI が設定されていないので、3分の会話は使えません。');
        let chat = null;
        await runEnglishStep(uid, username, (st, nowMs) => { chat = startChat(st, nowMs, () => randomInt(1e9) / 1e9); });
        const first = await chatTurn({ topic: chat.topic, turns: [] });
        write = st => { payload.chat = recordChatTurn(st, { chatId: chat.id, reply: first.reply }); };
        break;
      }
      case 'chatTurn': {
        if (!aiEnabled()) throw new EnglishError(409, 'AI が設定されていません。');
        const text = String(body.text || '').replace(/\s+/g, ' ').trim().slice(0, 600);
        if (!text) throw new EnglishError(400, '何か話してください。');
        const now = await readEnglish(uid, username);
        const chat = requireChat(now, String(body.chatId || ''));
        const r = await chatTurn({ topic: chat.topic, turns: [...chat.turns, { who: 'me', text }] });
        write = st => { payload.chat = recordChatTurn(st, { chatId: chat.id, userText: text, reply: r.reply, recast: r.recast }); payload.recast = r.recast; };
        break;
      }
      case 'chatEnd':
        write = (st, nowMs) => { payload.chatResult = finishChat(st, { chatId: String(body.chatId || ''), nowMs }); };
        break;
      case 'quizAnswer':
        write = (st, nowMs) => { payload.answer = answerQuiz(st, { quizId: String(body.quizId || ''), index: body.index, answer: body.answer, self: body.self === true ? true : body.self === false ? false : null, nowMs }); };
        break;
      case 'taskAdd':
        write = (st, nowMs) => { payload.task = publicTask(addCustomTask(st, body.task || {}, nowMs)); };
        break;
      case 'taskDelete':
        write = st => { deleteCustomTask(st, String(body.id || '')); };
        break;
      case 'taskDraft': {
        if (!aiEnabled()) throw new EnglishError(409, 'AI が設定されていないので下書きは作れません。手で入力してください。');
        const description = String(body.description || '').slice(0, 400);
        if (description.trim().length < 4) throw new EnglishError(400, '困る場面を一言で入れてください。');
        payload.draft = await draftTask({ description, scene: ENGLISH_SCENES[body.scene] || '日常' });
        break;
      }
      case 'recalc':
        // 換算表を変えたとき: 保存してある生の指標から履歴を引き直す (measures は指標のまま持っているので、読み直すだけで新しい表になる)
        write = st => { payload.recalc = replayRatings(st.measures).total; };
        break;
      case 'calibration': {
        if (decoded.admin !== true) throw new EnglishError(403, '管理者だけが使えます。');
        const snap = await db.collection(ENGLISH_STATE).get();
        payload.calibration = calibrationReport(snap.docs.map(d => d.data()));
        res.status(200).json({ status: 'success', ...payload });
        return;
      }
      default:
        throw new EnglishError(400, '不明な操作です。');
    }
    if (!['feedback', 'roleplay', 'chatTurn'].includes(action)) recordPlayerPlay(username, '英語').catch(() => null);
    let state;
    let otherPaid;
    let nowMs = Date.now();
    if (write) {
      const r = await runEnglishStep(uid, username, write);
      ({ state, nowMs, otherPaid } = r);
      if (r.paid) payload.ratePaid = r.paid;
    } else {
      [state, otherPaid] = await Promise.all([readEnglish(uid, username), readOtherPaid('english', uid)]);
    }
    if (action === 'finish') await pruneEnglishRecordings(uid, username);
    res.status(200).json({ status: 'success', ...englishView(state, nowMs, username, otherPaid), ...payload });
  } catch (error) {
    if (error instanceof EnglishError) {
      res.status(error.status).json({ status: 'error', message: error.message });
      return;
    }
    console.error(error);
    res.status(500).json({ status: 'error', message: `英語の処理に失敗しました: ${error.message}` });
  }
});

// -----------------------------------------------------------------
// 言語化 (学習タブ。65.0〜)
//   ルールと計算は verbal.js、お題は verbal-tasks.js、図形は verbal-figures.js、AI の読み手は verbal-ai.js。設計書は docs/verbal-design.md。
//   記録は verbal_state/{uid}、ほかの人に読んでもらう文は verbal_posts/{id} (どちらも Cloud Functions だけが読み書き)。
//   言語化力 (実力の指標) はアプリのレートとは別物。XP の分だけ払うレートは英会話と同じ仕組み (runStudyStep)。
//   AI の呼び出しは遅いのでトランザクションの外で行い、結果だけをトランザクションで書く。AI が使えなければ、自分で点検する流れになる。
// -----------------------------------------------------------------
const VERBAL_POSTS = 'verbal_posts';
const VERBAL_POSTS_SCAN = 80;

const studyRandom = () => randomInt(1e9) / 1e9;

async function readVerbal(uid, username) {
  const doc = await db.collection(VERBAL_STATE).doc(uid).get();
  return normalizeVerbalState(doc.exists ? doc.data() : null, username, Date.now());
}

const postsOf = snapshot => snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id }));

/** 自分が出した文 (新しい順)。古いもの・多すぎるものは、ここで消す。失敗しても本来の処理は止めない */
async function ownVerbalPosts(uid) {
  try {
    const posts = postsOf(await db.collection(VERBAL_POSTS).where('uid', '==', uid).get()).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    const keep = posts.filter((p, i) => i < POSTS_KEPT && Date.now() - Date.parse(p.at) < POST_DAYS * 86400000);
    await Promise.all(posts.filter(p => !keep.includes(p)).map(p => db.collection(VERBAL_POSTS).doc(p.id).delete()));
    return keep.map(publicPost);
  } catch (error) {
    console.warn('言語化の文の一覧を読めませんでした:', error.message);
    return [];
  }
}

/** 文を AI の読み手に渡し、結果を記録する。AI が無い・失敗したときは read が null のまま (1回目は自分で点検する) */
async function submitVerbal(uid, username, body) {
  const n = Number(body.n);
  const now = await readVerbal(uid, username);
  const input = { sessionId: String(body.sessionId || ''), n, text: body.text };
  const { session, source, text, ai } = prepareAttempt(now, { ...input, nowMs: Date.now() });
  let read = null;
  let coach = null;
  let aiFailed = false;
  if (ai && aiEnabled()) {
    const quietly = (label, promise) => promise.catch(error => { console.warn(`言語化の${label}に失敗しました:`, error.message); return null; });
    const title = session.ex === 'figure' ? '図形の説明' : session.ex === 'feeling' ? `「${source.word.word}」という気持ち` : source.title;
    [read, coach] = await Promise.all([
      quietly('AI の読み取り', readText({ ex: session.ex, source, text, random: studyRandom })),
      n === 2 ? quietly('ひとこと', coachText({ ex: session.ex, title, first: session.first.text, second: text })) : null
    ]);
    aiFailed = !read;
  }
  return { aiFailed, write: (st, nowMs) => { recordAttempt(st, { ...input, say: body.say ?? null, read, coach, nowMs }); } };
}

export const verbal = onRequest({ region: 'asia-northeast1', timeoutSeconds: 120, memory: '512MiB' }, async (req, res) => {
  setCors(req, res);
  if (req.method === 'OPTIONS') {
    res.status(204).send('');
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ status: 'error', message: 'Method Not Allowed' });
    return;
  }
  try {
    const decoded = await getVerifiedAuthToken(req);
    const username = decoded && decoded.username;
    if (!username) {
      res.status(401).json({ status: 'error', message: 'ログインが必要です。マイページでログインし直してください。' });
      return;
    }
    const uid = decoded.uid;
    const body = req.body || {};
    const action = String(body.action || 'status');
    const sessionId = String(body.sessionId || '');
    const payload = {};
    let write = null;
    let withPosts = false;
    switch (action) {
      case 'status':
        withPosts = true;
        break;
      case 'settings':
        write = st => { st.settings.weeklyGoal = verbalGoalOf({ settings: { weeklyGoal: body.weeklyGoal } }); };
        break;
      case 'start':
        write = (st, nowMs) => { startVerbalSession(st, { ex: String(body.ex || ''), nowMs, random: studyRandom }); };
        break;
      case 'abandon':
        write = st => { st.current = null; };
        break;
      case 'submit': {
        const job = await submitVerbal(uid, username, body);
        payload.aiFailed = job.aiFailed;
        write = job.write;
        break;
      }
      case 'selfcheck':
        write = (st, nowMs) => { recordSelfCheck(st, { sessionId, checks: Array.isArray(body.checks) ? body.checks : [], nowMs }); };
        break;
      case 'skip':
        write = st => { skipSecond(st, { sessionId }); };
        break;
      case 'finish':
        write = (st, nowMs, tx) => {
          const post = body.share === true ? postOf(requireVerbalSession(st, sessionId), { uid, nowMs }) : null;
          payload.result = finishVerbalSession(st, { sessionId, nowMs });
          if (post) tx.set(db.collection(VERBAL_POSTS).doc(), post);
        };
        withPosts = body.share === true;
        break;
      case 'wordSave':
        write = (st, nowMs) => { saveWord(st, { sessionId, index: body.index == null ? null : Number(body.index), word: body.word || {}, nowMs, random: studyRandom }); };
        break;
      case 'wordDelete':
        write = st => { deleteWord(st, String(body.id || '')); };
        break;
      case 'quizStart':
        write = (st, nowMs) => { startVerbalQuiz(st, { nowMs, random: studyRandom }); };
        break;
      case 'quizAnswer':
        write = (st, nowMs) => { payload.answer = answerVerbalQuiz(st, { quizId: String(body.quizId || ''), index: body.index, answer: body.answer, nowMs }); };
        break;
      case 'quizOther':
        write = (st, nowMs) => { payload.answer = claimOther(st, { quizId: String(body.quizId || ''), index: body.index, nowMs }); };
        break;
      case 'readStart': {
        const recent = postsOf(await db.collection(VERBAL_POSTS).orderBy('at', 'desc').limit(VERBAL_POSTS_SCAN).get());
        const posts = readablePosts(recent, uid, Date.now());
        write = (st, nowMs) => { startReading(st, { posts, nowMs, random: studyRandom }); };
        break;
      }
      case 'readAnswer':
        write = async (st, nowMs, tx) => {
          const answer = answerReading(st, { readingId: String(body.readingId || ''), index: body.index, pick: body.pick, nowMs });
          payload.answer = answer;
          if (!answer.postId) return;
          const ref = db.collection(VERBAL_POSTS).doc(answer.postId);
          const doc = await tx.get(ref);
          const next = doc.exists ? readPost(doc.data(), uid, answer.pick) : null;
          if (next) tx.set(ref, next);
        };
        break;
      case 'readReport': {
        // 報告された文は、すぐに読み手へ出さなくする。報告できるのは、自分に出された文だけ
        const postId = String(body.postId || '');
        const now = await readVerbal(uid, username);
        const shown = now.reading && now.reading.items.some(it => it.postId === postId);
        const ref = postId && !postId.includes('/') ? db.collection(VERBAL_POSTS).doc(postId) : null;
        const doc = ref ? await ref.get() : null;
        if (!doc || !doc.exists || !(shown || Object.hasOwn(doc.get('readers') || {}, uid))) throw new VerbalError(404, 'その文は見つかりません。');
        await ref.update({ hidden: true, reportedBy: uid, reportedAt: new Date().toISOString() });
        break;
      }
      case 'postDelete': {
        const postId = String(body.id || '');
        const ref = postId && !postId.includes('/') ? db.collection(VERBAL_POSTS).doc(postId) : null;
        const doc = ref ? await ref.get() : null;
        if (!doc || !doc.exists || doc.get('uid') !== uid) throw new VerbalError(404, 'その文は見つかりません。');
        await ref.delete();
        withPosts = true;
        break;
      }
      default:
        throw new VerbalError(400, '不明な操作です。');
    }
    if (['start', 'finish', 'quizStart', 'readStart'].includes(action)) recordPlayerPlay(username, '言語化').catch(() => null);
    let state;
    let otherPaid;
    let nowMs = Date.now();
    if (write) {
      const r = await runStudyStep('verbal', uid, username, write);
      ({ state, nowMs, otherPaid } = r);
      if (r.paid) payload.ratePaid = r.paid;
    } else {
      [state, otherPaid] = await Promise.all([readVerbal(uid, username), readOtherPaid('verbal', uid)]);
    }
    if (withPosts) payload.posts = await ownVerbalPosts(uid);
    const view = withSharedRate(verbalStatusView(state, { nowMs, aiEnabled: aiEnabled(), username }), otherPaid);
    res.status(200).json({ status: 'success', ...view, ...payload });
  } catch (error) {
    if (error instanceof VerbalError) {
      res.status(error.status).json({ status: 'error', message: error.message });
      return;
    }
    console.error(error);
    res.status(500).json({ status: 'error', message: `言語化の処理に失敗しました: ${error.message}` });
  }
});
