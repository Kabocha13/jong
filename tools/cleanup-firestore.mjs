// Firestore の整理 (63.1)。廃止した機能のコレクションと、もう読まない項目を消す。
//
//   node tools/cleanup-firestore.mjs           # 確認だけ (何を消すか・返すかを数えて出す。書き込まない)
//   node tools/cleanup-firestore.mjs --apply   # 反映する
//
// 認証は Application Default Credentials を使う
// (gcloud auth application-default login か GOOGLE_APPLICATION_CREDENTIALS=鍵.json)。
// 先に functions を 63.1 にデプロイしてから走らせる (古いサーバーが消したコレクションへ書き戻さないように)。
// 何度走らせても同じ結果になる (返金は point_history の印で二重に返さない)。
//
// やること
//   1. 廃止した機能の中身を返す (__REFUNDS__)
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
  'sports_bets', 'speedstorm_records', 'career_posts', 'manaba_credentials', 'manaba_assignments',
  'push_tokens', 'attendance_notices', 'bonus_runs', 'rate_reversion_runs', 'loans', 'underground',
  'casino_accounts', 'casino_notices', 'casino_sessions', 'slot_states', 'hl_games',
  'bj_tables', 'bj_public', 'gappori_tables', 'gappori_public', 'bingo_public', 'bingo_cards',
  'wanted_boards', 'wanted_bounties', 'english_progress'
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
  ['aikankaku_days', 'AIカンカク (55.1 で廃止。精算していない日が残っていたら消さない)']
  /* __OBSOLETE_63_1__ */
];

// もう読まない項目。{ コレクション: [項目] }
const OBSOLETE_FIELDS = {
  casino_accounts: ['skRounds', 'skRecent', 'qzRounds', 'qzCorrect', 'qzRecent']
  /* __FIELDS_63_1__ */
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

/* __REFUNDS__ */

async function main() {
  log(APPLY ? '★ 反映します (--apply)' : '確認だけです。反映するときは --apply を付けてください。');

  /* __REFUND_CALLS__ */

  log('\n[2] 廃止した機能のコレクション');
  const aikankakuOk = await guardAikankaku();
  for (const [name, why] of OBSOLETE_COLLECTIONS) {
    if (name === 'aikankaku_days' && !aikankakuOk) continue;
    const count = await deleteCollection(name);
    log(`  ${name}: ${count} 件${count ? (APPLY ? 'を消しました' : 'を消します') : ' (ありません)'}  … ${why}`);
  }

  log('\n[3] もう読まない項目');
  await cleanFields();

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
