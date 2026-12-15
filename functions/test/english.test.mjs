// node --test functions/test  (英語タブの計算の確認)
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../english.js';

const DAY = 86400000;
const T0 = Date.UTC(2027, 0, 4, 3); // 月曜 12:00 JST

function raw(sec, { words = 'I think the city is a really nice place to live because there are a lot of shops and the trains are very convenient', rate = 3.5, pauses = 6 } = {}) {
  const transcript = Array.from({ length: Math.ceil(sec / 8) }, () => words).join(' ');
  const syl = transcript.split(' ').reduce((a, w) => a + E.syllablesOf(w), 0);
  return { elapsedSec: sec, phonationSec: syl / rate, pauseCount: pauses, pauseTotalSec: pauses * 0.7, nuclei: syl, snrDb: 30, asr: true, transcript };
}

test('換算表は区分線形で端を打ち切る', () => {
  assert.equal(E.convert(3.5, E.TABLE.arate), 1500);
  assert.equal(E.convert(1, E.TABLE.arate), 0);
  assert.equal(E.convert(9, E.TABLE.arate), 3000);
  assert.equal(E.convert(5, E.TABLE.midPause), 1500); // 下がるほど良い指標
});

test('音節・繰り返し・MTLD', () => {
  assert.equal(E.syllablesOf('interesting'), 3);
  assert.equal(E.syllablesOf('cat'), 1);
  const { kept, repeats } = E.splitRepeats(E.words('I I think um the the city'));
  assert.deepEqual(kept, ['i', 'think', 'the', 'city']);
  assert.equal(repeats, 2);
  assert.equal(E.mtld(['a', 'b']), null);
});

test('XP とレベル: 250 + 5n', () => {
  assert.deepEqual(E.levelFromXp(0), { level: 1, into: 0, need: 255 });
  assert.equal(E.levelFromXp(255).level, 2);
});

test('最初は基準録音、その後に通常セッション、短すぎる発話は無効', () => {
  const st = E.emptyState('u', T0);
  const p = E.plan(st, T0, () => 0.1);
  assert.equal(p.measure.kind, 'baseline');
  const s = E.startSession(st, { kind: 'measure', nowMs: T0, random: () => 0.1 });
  [1, 2, 3].forEach(n => E.recordUtterance(st, { sessionId: s.id, n, raw: raw(120) }));
  const r = E.finishSession(st, { sessionId: s.id, nowMs: T0 + 1000 });
  assert.equal(r.measured.length, 3);
  assert.ok(r.totalAfter > 0);
  assert.equal(st.xp, E.XP.baseline);

  const p2 = E.plan(st, T0 + 2000, () => 0.1);
  assert.equal(p2.measure, null);
  assert.ok(p2.session && !p2.session.review);
  const n = E.startSession(st, { kind: 'normal', nowMs: T0 + 3000, random: () => 0.1 });
  assert.deepEqual(n.durations, [120, 90, 60].map((x, i) => n.durations[i]));
  E.recordUtterance(st, { sessionId: n.id, n: 1, raw: raw(n.durations[0]) });
  E.recordUtterance(st, { sessionId: n.id, n: 2, raw: raw(n.durations[1], { rate: 3.9 }) });
  const short = E.recordUtterance(st, { sessionId: n.id, n: 3, raw: raw(10) });
  assert.equal(short.m.invalid, 'short');
  E.recordUtterance(st, { sessionId: n.id, n: 3, raw: raw(n.durations[2], { rate: 4.2 }) });
  const rn = E.finishSession(st, { sessionId: n.id, nowMs: T0 + 4000 });
  assert.ok(rn.stars.includes('s1'));
  assert.equal(rn.measured.length, 1); // 新しい話題の1回目だけ
  const prog = st.progress[n.taskIds[0]];
  assert.equal(prog.stage, 1);
  assert.equal(Date.parse(prog.nextDue), T0 + 4000 + DAY);
});

test('復習: 1日後と4日後は冒頭の短い復習、2週間後は反復セット、その後に保持テスト', () => {
  const st = E.emptyState('u', T0);
  st.baselineAt = [new Date(T0).toISOString()];
  let now = T0;
  const runNormal = () => {
    const s = E.startSession(st, { kind: 'normal', nowMs: now, random: () => 0.3 });
    if (s.warmup) E.recordUtterance(st, { sessionId: s.id, n: 0, raw: raw(60) });
    s.durations.forEach((d, i) => E.recordUtterance(st, { sessionId: s.id, n: i + 1, raw: raw(d) }));
    E.finishSession(st, { sessionId: s.id, nowMs: now });
    return s;
  };
  const first = runNormal();
  const id = first.taskIds[0];
  // 週4回ペースで続けると、最初の話題は 短い復習2回 → 2週間後の反復セット → 保持テスト待ち と進む
  const seen = [];
  for (let day = 1; day <= 60 && st.progress[id].stage !== 'retention' && st.progress[id].stage !== 'maintain'; day += 1) {
    now = T0 + day * DAY;
    if (day % 7 === 5 || day % 7 === 6 || day % 7 === 0) continue;
    const s = runNormal();
    if (s.warmup === id) seen.push(['short', day]);
    if (s.taskIds[0] === id) seen.push(['full', day]);
  }
  assert.deepEqual(seen.map(x => x[0]), ['short', 'short', 'full']);
  assert.ok(seen[2][1] - seen[1][1] >= 14);
  assert.equal(st.progress[id].stage, 'retention');
});

test('歪みの防止: 誤りが多い回は速度を今のレートで頭打ち', () => {
  const ratings = { speed: 1000 };
  const P = E.guardedPerformance({ speed: 2500, accuracy: 100 }, { ind: { errorFree: 20 }, wpc: null }, ratings, {});
  assert.equal(P.speed, 1000);
});

test('自動調整: 速度だけ高いと 3回とも同じ時間', () => {
  const st = E.emptyState('u', T0);
  st.adapt = { flags: ['speedOverAcc'] };
  assert.deepEqual(E.durations(st, 1200), [180, 180, 180]);
});

test('練習の XP からアプリのレートを払う (1日の上限つき)', async () => {
  const { englishRateGrant, emptyState, RATE_DAILY_CAP, RATE_PER_XP } = await import('../english.js');
  const st = emptyState('t', Date.parse('2026-12-15T03:00:00Z'));
  const day1 = Date.parse('2026-12-15T03:00:00Z');
  assert.equal(englishRateGrant(st, 170, day1), 170 * RATE_PER_XP);
  assert.equal(englishRateGrant(st, 170, day1), 170 * RATE_PER_XP);
  assert.equal(englishRateGrant(st, 170, day1), RATE_DAILY_CAP - 340 * RATE_PER_XP);
  assert.equal(englishRateGrant(st, 50, day1), 0);
  assert.equal(englishRateGrant(st, -5, day1), 0);
  const day2 = Date.parse('2026-12-16T03:00:00Z');
  assert.equal(englishRateGrant(st, 30, day2), 30 * RATE_PER_XP);
  assert.equal(st.rate.total, RATE_DAILY_CAP + 30 * RATE_PER_XP);
});

test('定型句クイズ: 判定・箱・XP の上限', () => {
  const t0 = Date.parse('2026-12-15T03:00:00Z');
  const st = E.emptyState('t', t0);
  assert.throws(() => E.startQuiz(st, t0));
  ['Would it be possible to …', 'There is a … next to the …', 'To be honest, …', 'I was wondering if …'].forEach((text, i) => E.savePhrase(st, { sessionId: null, text, nowMs: t0 + i }));
  const q = E.startQuiz(st, t0);
  assert.equal(q.items.length, 4);
  assert.ok(q.items.every(it => it.hint && !('text' in it)));
  const xp0 = st.xp;
  const target = st.quiz.items[0].text;
  const ok = E.answerQuiz(st, { quizId: q.id, index: 0, answer: target.replace('…', 'come tomorrow'), nowMs: t0 });
  assert.equal(ok.correct, true);
  assert.equal(st.xp, xp0 + E.XP.quiz);
  const p = st.phrases.find(x => x.text === target);
  assert.equal(p.quizBox, 1);
  const ng = E.answerQuiz(st, { quizId: q.id, index: 1, answer: 'something else entirely', nowMs: t0 });
  assert.equal(ng.correct, false);
  assert.equal(st.phrases.find(x => x.text === st.quiz.items[1].text).quizBox, 0);
  // 正解した句は1日後まで後回し
  assert.notEqual(E.quizPick(st, t0 + 1000)[0].text, target);
  // 4回目以降のクイズは XP なし
  E.startQuiz(st, t0); E.startQuiz(st, t0);
  const q4 = E.startQuiz(st, t0);
  assert.equal(q4.xp, false);
});

test('指摘された誤りがクイズに入り、3分の会話の言い直しも足される', () => {
  const t0 = Date.parse('2026-12-15T03:00:00Z');
  const st = E.emptyState('t', t0);
  E.addFixes(st, [{ wrong: 'I go there yesterday', right: 'I went there yesterday', note: '過去のことは過去形', type: 'verb_form' }, { wrong: 'same', right: 'same' }], t0);
  E.addFixes(st, [{ wrong: 'x', right: 'I went there yesterday.' }], t0);
  assert.equal(st.fixes.length, 1);
  const c = E.startChat(st, t0, () => 0);
  E.recordChatTurn(st, { chatId: c.id, reply: 'Hi! What did you do last weekend?' });
  ['I goed to Kyoto', 'It was fun', 'I eat many food'].forEach((t, i) => E.recordChatTurn(st, { chatId: c.id, userText: t, reply: 'Nice.', recast: i === 0 ? { wrong: 'I goed to Kyoto', right: 'I went to Kyoto', note: 'go の過去形は went' } : null }));
  const r = E.finishChat(st, { chatId: c.id, nowMs: t0 });
  assert.equal(r.xp, E.XP.chat);
  assert.equal(st.fixes.length, 2);
  assert.equal(st.chat, null);
  const q = E.startQuiz(Object.assign(st, { phrases: [{ text: 'To be honest, …', at: new Date(t0).toISOString() }] }), t0);
  assert.equal(q.items.length, 3);
  const fix = q.items.find(it => it.kind === 'fix');
  assert.ok(fix.wrong && fix.hint);
});
