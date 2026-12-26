// Firestore の整理 (63.1・63.2)。廃止した機能の中身を持ち主へ返し、コレクションと、もう読まない項目を消す。
//
//   node tools/cleanup-firestore.mjs           # 確認だけ (何を消すか・返すかを数えて出す。書き込まない)
//   node tools/cleanup-firestore.mjs --apply   # 反映する
//
// 認証は Application Default Credentials を使う
// (gcloud auth application-default login か GOOGLE_APPLICATION_CREDENTIALS=鍵.json)。
// 順番: functions を 63.2 にデプロイ → このスクリプト (確認 → --apply) → hosting → firestore。
//   functions が先なのは、新しいサーバーが lotteries・gift_codes・sports_bets・career_posts を読み書きせず、
//   古い画面からの保存も断るから (hosting を先に出すと、前のサーバーが「sports_bets の無い保存」を受けて
//   くじを全部消してしまい、返す元が無くなる)。
// 63.1 のときに一度走らせていても、もう一度走らせてよい。何度走らせても同じ結果になる
// (返したら宝くじ・航海・スポーツくじのドキュメントに印を付け、二重に返さない)。
// 終わったら管理画面の「📈 レート推移グラフ」から作り直す。
//
// やること
//   1. 廃止した機能の中身を返す
//      宝くじ: 結果発表の前の券は払った額 (売却と同じ。unitPrice × 枚数、unitPrice の無い 57.1 までの券は
//              ticketPrice × いまの会員の割引) を返す。発表のあとで受け取っていない当たりは当せん金を払う。外れは何もしない。
//      航海: 最終秘宝 (treasureCents) と、誰も当てていないジャックポット (jpCents) を、12/22 の山分けと同じく
//            周回数で割って払う (1人ぶんは切り捨て。12/22 の山分けが済んでいたら最終秘宝は払わない)。
//      スポーツくじ: 結果の出ていない投票 (isWin が null。確定 SETTLED のくじは除く) は賭けた額をそのまま返す。
//            当たり (払い済み)・外れは何もしない。
//      players にいない人 (消した人) には払わず、名前と額を出すだけにする。
//   2. 廃止した機能のコレクションを丸ごと消す (OBSOLETE_COLLECTIONS)
//   3. players・casino_accounts から、もう読まない項目を消す (OBSOLETE_FIELDS)
//   4. どれにも当てはまらない知らないコレクションは名前と件数を出すだけ (消さない)

import { createRequire } from 'node:module';

const require = createRequire(new URL('../functions/package.json', import.meta.url));
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');

const PROJECT_ID = 'q-jong';
const DATABASE_ID = 'q-jong';
const APPLY = process.argv.includes('--apply');

// いまのコードが読み書きしているコレクション (消さない)
const KEEP_COLLECTIONS = new Set([
  'players', 'player_secrets', 'player_activity', 'point_history', 'rate_chart', 'settings',
  'speedstorm_records', 'manaba_credentials', 'manaba_assignments',
  'push_tokens', 'attendance_notices', 'bonus_runs', 'rate_reversion_runs', 'loans', 'underground',
  'casino_accounts', 'casino_notices', 'casino_sessions', 'slot_states', 'hl_games',
  'bj_tables', 'bj_public', 'gappori_tables', 'gappori_public', 'bingo_public', 'bingo_cards',
  'wanted_boards', 'wanted_bounties',
  'english_state', 'verbal_state', 'verbal_posts'
]);

// 廃止した機能のコレクション (丸ごと消す)。[名前, いつ廃止したか]
const OBSOLETE_COLLECTIONS = [
  ['holdem_tables', 'テキサスホールデム (52.0 で廃止)'],
  ['holdem_public', 'テキサスホールデム (52.0 で廃止)'],
  ['sink_tables', '沈没 (60.0 で廃止)'],
  ['sink_public', '沈没 (60.0 で廃止)'],
  ['quiz_tables', '早押しクイズ (62.0 で廃止)'],
  ['quiz_public', '早押しクイズ (62.0 で廃止)'],
  ['aikankaku_players', 'AIカンカク (55.1 で廃止)'],
  ['aikankaku_days', 'AIカンカク (55.1 で廃止。精算していない日が残っていたら消さない)'],
  ['holdem_hole', 'テキサスホールデム (52.0 で廃止)'],
  ['voyage_notices', '航海の章の知らせ (54.2 から使っていない)'],
  ['voyage_public', '航海 (63.1 で廃止。払い終えてから消す)'],
  ['voyage_players', '航海 (63.1 で廃止。払い終えてから消す)'],
  ['lotteries', '宝くじ (63.1 で廃止。返し終えてから消す)'],
  ['gift_codes', 'プレゼントコード (63.1 で廃止。残高は持たない)'],
  ['sports_bets', 'スポーツくじ (63.2 で廃止。返し終えてから消す)'],
  ['career_posts', '就活の投稿 (63.2 で廃止。どこにも出していなかった)'],
  ['english_progress', '英会話の学習の記録 (63.2 で廃止。もらったレートはそのまま)']
];

// もう読まない項目。{ コレクション: [項目] }
const OBSOLETE_FIELDS = {
  casino_accounts: ['skRounds', 'skRecent', 'qzRounds', 'qzCorrect', 'qzRecent', 'vgRolls', 'vgRecent'],
  // ログインボーナス (63.1 で廃止)
  players: ['lastBonusDate', 'lastBonusTime', 'dailyProbability', 'accumulatedProbability', 'dailyPressCount']
};

initializeApp({ projectId: PROJECT_ID });
const db = getFirestore(DATABASE_ID);

const log = (...args) => console.log(...args);

async function countDocs(ref) {
  const snapshot = await ref.count().get();
  return snapshot.data().count;
}

/** コレクションを (下のサブコレクションごと) 消す。消した件数を返す */
async function deleteCollection(name) {
  const ref = db.collection(name);
  const count = await countDocs(ref);
  if (!APPLY || !count) return count;
  await db.recursiveDelete(ref);
  return count;
}

async function guardAikankaku() {
  const unsettled = await countDocs(db.collection('aikankaku_days').where('settled', '==', false));
  if (unsettled) log(`  ⚠ aikankaku_days に精算していない日が ${unsettled} 件あるので消しません (サーバーの返却を待つ)`);
  return unsettled === 0;
}

async function cleanFields() {
  for (const [collection, fields] of Object.entries(OBSOLETE_FIELDS)) {
    const snapshot = await db.collection(collection).get();
    let touched = 0;
    let writer = APPLY ? db.bulkWriter() : null;
    snapshot.docs.forEach(doc => {
      const data = doc.data();
      const present = fields.filter(field => Object.hasOwn(data, field));
      if (!present.length) return;
      touched += 1;
      if (writer) writer.update(doc.ref, Object.fromEntries(present.map(field => [field, FieldValue.delete()])));
    });
    if (writer) await writer.close();
    log(`  ${collection}: ${touched} / ${snapshot.size} 件から ${fields.join('・')} を${APPLY ? '消しました' : '消します'}`);
  }
}

const ACTOR = 'cleanup_63';
const RATE_EXCLUDED_PLAYERS = new Set(['3mahjong']);
let refundFailures = 0;
let knownPlayers = null;   // players にいる人の名前 (main の最初に読む)
let unknownWagers = 0;     // 結果の欄 (isWin) の無いスポーツくじの投票。あれば sports_bets を消さない

/** 払わない理由 (無ければ '')。レート対象外の人と、players にいない人には払わない */
function skipReason(player) {
  if (RATE_EXCLUDED_PLAYERS.has(player)) return 'レート対象外なので払わない';
  if (!knownPlayers.has(player)) return '⚠ players にいないので払わない';
  return '';
}

function normalizeRate(value) {
  const number = Number(value);
  return Math.max(0, Math.round(Number.isFinite(number) ? number : 0));
}

/** functions/index.js の rateHistoryDocId と同じ形 */
function rateHistoryDocId(playerName, at) {
  return encodeURIComponent(`ph_${at}_${playerName}_${Math.random().toString(36).slice(2, 8)}`)
    .replace(/\./g, '%2E')
    .replace(/\//g, '%2F');
}

const yen = n => n.toLocaleString('ja-JP');

/**
 * 1人ぶんを払う。markRef のドキュメントの markField.<key> が付いていれば払わない (2回目は何もしない)。
 * 払ったら players の score・point_history・印をまとめて1つのトランザクションで書く
 */
async function payOne({ player, amount, source, reason, markRef, markField, key }) {
  if (!APPLY || amount <= 0) return;
  try {
    await db.runTransaction(async transaction => {
      const [markDoc, playerSnapshot] = await Promise.all([
        transaction.get(markRef),
        transaction.get(db.collection('players').where('name', '==', player).limit(1))
      ]);
      const marks = (markDoc.exists && markDoc.get(markField)) || {};
      if (marks[key]) return;
      if (playerSnapshot.empty) throw new Error(`players に ${player} がいません`);
      const playerDoc = playerSnapshot.docs[0];
      const beforeScore = normalizeRate(playerDoc.data().score);
      const afterScore = beforeScore + amount;
      const at = new Date().toISOString();
      const id = rateHistoryDocId(player, at);
      transaction.update(playerDoc.ref, { score: afterScore });
      transaction.set(db.collection('point_history').doc(id), {
        id, player, beforeScore, afterScore, delta: amount, source, reason, actor: ACTOR, createdAt: at
      });
      transaction.set(markRef, { [markField]: { [key]: { amount, at } } }, { merge: true });
    });
  } catch (error) {
    refundFailures += 1;
    log(`  ❌ ${player} に ${yen(amount)} を払えませんでした: ${error.message}`);
  }
}

/** 宝くじ: 発表前の券は払った額を返し、発表後に受け取っていない当たりは当せん金を払う */
async function refundLotteries() {
  log('\n[1-a] 宝くじ (lotteries)');
  const snapshot = await db.collection('lotteries').get();
  if (snapshot.empty) return log('  ありません');
  const players = await db.collection('players').get();
  const statusOf = new Map(players.docs.map(doc => [String(doc.get('name') || ''), doc.get('status')]));
  const now = Date.now();
  let total = 0;
  for (const doc of snapshot.docs) {
    const lottery = doc.data();
    const announced = Date.parse(lottery.resultAnnounceDate) <= now;
    const owed = new Map();   // player -> { price, prize }
    (Array.isArray(lottery.tickets) ? lottery.tickets : []).forEach(group => {
      if (!group || !group.player || group.isClaimed) return;
      const count = Math.max(0, Number(group.count) || 0);
      if (!count) return;
      const entry = owed.get(group.player) || { price: 0, prize: 0 };
      if (!announced) {
        const discount = statusOf.get(group.player) === 'luxury' ? 0.8 : 1;
        const unit = Number.isFinite(Number(group.unitPrice)) ? Number(group.unitPrice) : Number(lottery.ticketPrice || 0) * discount;
        entry.price += unit * count;
      } else {
        entry.prize += Math.max(0, Number(group.prizeAmount) || 0) * count;
      }
      owed.set(group.player, entry);
    });
    log(`  「${lottery.name || doc.id}」 ${announced ? '発表済み → 受け取っていない当たりを払う' : '発表前 → 払った額を返す'}`);
    const done = doc.get('refund63') || {};
    for (const [player, { price, prize }] of owed) {
      const amount = Math.floor(price) + Math.round(prize);
      if (amount <= 0) continue;
      const skip = skipReason(player);
      if (skip) { log(`    ${player}: ${yen(amount)} (${skip})`); continue; }
      const reason = announced
        ? `宝くじ「${lottery.name || doc.id}」終了のため、受け取っていない当せん金を払い戻し`
        : `宝くじ「${lottery.name || doc.id}」終了のため、購入額を返却`;
      log(`    ${player}: +${yen(amount)}${done[player] ? ' (返し済み)' : ''}`);
      if (!done[player]) total += amount;
      await payOne({ player, amount, source: 'lottery', reason, markRef: doc.ref, markField: 'refund63', key: player });
    }
  }
  log(`  合計 +${yen(total)} ${APPLY ? 'を払いました' : 'を払います'}`);
}

/** 航海: 最終秘宝と残っているジャックポットを周回数で山分けする (functions/voyage.js の splitVoyageTreasure と同じ式) */
async function payVoyagePool() {
  log('\n[1-b] 航海 (voyage_public/main の最終秘宝・ジャックポット)');
  const publicRef = db.collection('voyage_public').doc('main');
  const publicDoc = await publicRef.get();
  if (!publicDoc.exists) return log('  ありません');
  const data = publicDoc.data();
  const treasure = data.final ? 0 : Math.floor(Math.max(0, Number(data.treasureCents) || 0) / 100);
  const jackpot = Math.floor(Math.max(0, Number(data.jpCents) || 0) / 100);
  const pool = treasure + jackpot;
  log(`  最終秘宝 ${yen(treasure)}${data.final ? ' (12/22 の山分けは済んでいる)' : ''} + ジャックポット ${yen(jackpot)} = ${yen(pool)}`);
  if (pool <= 0) return;
  const players = await db.collection('voyage_players').get();
  const shares = players.docs
    .map(doc => ({ player: String(doc.get('player') || ''), laps: Number.isFinite(doc.get('laps')) ? Math.max(0, doc.get('laps')) : 0 }))
    .filter(entry => entry.player && !RATE_EXCLUDED_PLAYERS.has(entry.player));
  shares.filter(entry => entry.laps > 0 && !knownPlayers.has(entry.player)).forEach(entry => {
    log(`    ${entry.player}: ${entry.laps}周 (⚠ players にいないので山分けに入れない)`);
  });
  shares.splice(0, shares.length, ...shares.filter(entry => knownPlayers.has(entry.player)));
  const totalLaps = shares.reduce((sum, entry) => sum + entry.laps, 0);
  if (totalLaps <= 0) return log('  周回した人がいないので払えません (残します)');
  const winners = shares
    .map(entry => ({ ...entry, amount: Math.floor((pool * entry.laps) / totalLaps) }))
    .filter(entry => entry.amount > 0)
    .sort((a, b) => b.amount - a.amount || a.player.localeCompare(b.player));
  const done = data.payout63 || {};
  let paid = 0;
  for (const winner of winners) {
    log(`    ${winner.player}: +${yen(winner.amount)} (${winner.laps}周)${done[winner.player] ? ' (払い済み)' : ''}`);
    if (!done[winner.player]) paid += winner.amount;
    await payOne({
      player: winner.player, amount: winner.amount, source: 'casino_voyage',
      reason: `大海賊の秘宝 山分け (${winner.laps}周・航海の終了のため)`,
      markRef: publicRef, markField: 'payout63', key: winner.player
    });
  }
  log(`  ${winners.length}人に合計 +${yen(paid)} ${APPLY ? 'を払いました' : 'を払います'} (周回の合計 ${totalLaps}周)`);
}

/**
 * スポーツくじ: 結果の出ていない投票は賭けた額を返す。
 * 投票したとき、画面は賭けた額 (wager.amount) をそのままレートから引いていた。
 * 当たりは確定のときに amount × 倍率 を払い済み、外れは返さない。確定 (SETTLED) のくじに結果待ちは残らない
 */
async function refundSportsBets() {
  log('\n[1-c] スポーツくじ (sports_bets)');
  const snapshot = await db.collection('sports_bets').get();
  if (snapshot.empty) return log('  ありません');
  let total = 0;
  for (const doc of snapshot.docs) {
    const bet = doc.data();
    const label = bet.matchName || doc.id;
    const wagers = Array.isArray(bet.wagers) ? bet.wagers : [];
    if (bet.status === 'SETTLED') { log(`  「${label}」 確定済み → 何もしない`); continue; }
    const owed = new Map();   // player -> 額
    const unknown = [];
    wagers.forEach(wager => {
      if (!wager || !wager.player) return;
      if (wager.isWin === undefined) { unknown.push(wager); return; }
      if (wager.isWin !== null) return;
      const amount = Math.max(0, Math.round(Number(wager.amount) || 0));
      if (amount) owed.set(wager.player, (owed.get(wager.player) || 0) + amount);
    });
    log(`  「${label}」 ${bet.status || '(状態なし)'} → 結果待ちの投票を返す (${owed.size}人)`);
    unknown.forEach(wager => log(`    ⚠ 結果の欄 (isWin) の無い投票: ${wager.player} ${yen(Number(wager.amount) || 0)} (返しません)`));
    unknownWagers += unknown.length;
    const done = doc.get('refund63') || {};
    for (const [player, amount] of owed) {
      const skip = skipReason(player);
      if (skip) { log(`    ${player}: ${yen(amount)} (${skip})`); continue; }
      log(`    ${player}: +${yen(amount)}${done[player] ? ' (返し済み)' : ''}`);
      if (!done[player]) total += amount;
      await payOne({
        player, amount, source: 'retired_refund',
        reason: `スポーツくじ「${label}」終了のため、結果の出ていない賭け金を返却`,
        markRef: doc.ref, markField: 'refund63', key: player
      });
    }
  }
  log(`  合計 +${yen(total)} ${APPLY ? 'を返しました' : 'を返します'}`);
}

/** players にある項目の名前を全部出す (ほかに使っていない項目がないか見るため) */
async function listPlayerFields() {
  log('\n[参考] players にある項目');
  const snapshot = await db.collection('players').get();
  const counts = new Map();
  snapshot.docs.forEach(doc => Object.keys(doc.data()).forEach(key => counts.set(key, (counts.get(key) || 0) + 1)));
  log('  ' + [...counts].sort((a, b) => a[0].localeCompare(b[0])).map(([key, n]) => `${key}(${n})`).join(' '));
}

async function main() {
  log(APPLY ? '★ 反映します (--apply)' : '確認だけです。反映するときは --apply を付けてください。');

  knownPlayers = new Set((await db.collection('players').get()).docs.map(doc => String(doc.get('name') || '')));
  await refundLotteries();
  await payVoyagePool();
  await refundSportsBets();
  if (refundFailures) {
    log(`\n払えなかった人が ${refundFailures} 人いるので、コレクションは何も消さずに止めます。直してからもう一度走らせてください。`);
    process.exitCode = 1;
    return;
  }

  log('\n[2] 廃止した機能のコレクション');
  const aikankakuOk = await guardAikankaku();
  for (const [name, why] of OBSOLETE_COLLECTIONS) {
    if (name === 'aikankaku_days' && !aikankakuOk) continue;
    if (name === 'sports_bets' && unknownWagers) {
      log(`  ⚠ sports_bets に結果の欄 (isWin) の無い投票が ${unknownWagers} 件あるので消しません (中身を確かめて、返すなら手で返してから消す)`);
      continue;
    }
    const count = await deleteCollection(name);
    log(`  ${name}: ${count} 件${count ? (APPLY ? 'を消しました' : 'を消します') : ' (ありません)'}  … ${why}`);
  }

  log('\n[3] もう読まない項目');
  await cleanFields();

  await listPlayerFields();

  log('\n[4] 知らないコレクション (消しません)');
  const known = new Set([...KEEP_COLLECTIONS, ...OBSOLETE_COLLECTIONS.map(([name]) => name)]);
  const unknown = (await db.listCollections()).filter(ref => !known.has(ref.id));
  if (!unknown.length) log('  ありません');
  for (const ref of unknown) log(`  ${ref.id}: ${await countDocs(ref)} 件`);
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
