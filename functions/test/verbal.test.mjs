// node --test functions/test/*.test.mjs  (言語化のお題・図形・計算・AI の読み手の確認)
import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import * as V from '../verbal.js';
import * as F from '../verbal-figures.js';
import * as T from '../verbal-tasks.js';
import { coachText, quoted, readText } from '../verbal-ai.js';
import { RATE_DAILY_CAP, englishRateGrant } from '../english.js';

const DAY = 86400000;
const T0 = Date.UTC(2027, 0, 4, 3); // 月曜 12:00 JST

/** 決まった順の乱数 (同じ種なら同じ結果) */
function seeded(seed) {
  let s = seed;
  return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
}
const len = V.lengthOf;
const GOOD = {
  figure: '大きな白い丸の右上に、小さな黒い三角がくっついている。',
  summary: '図書館が朝早く開くようになり、仕事の前に寄れるので、使う人が増えたという話。',
  opinion: '私はそう思います。相手の都合がよいときに読めるからです。たとえば会議の途中でも、あとで返せます。急ぐ話だけは電話を使えば、困ることはありません。だからこのやり方がよいです。',
  explain: '二人以上で勝ち負けを決める遊びです。合図で全員が同時に手を出します。石ははさみに、はさみは紙に、紙は石に勝ちます。同じ手ならもう一度やります。'
};
const aiRead = v => ({ by: 'ai', v, hit: v > 0.5, p: [0.1, 0.1, 0.1, 0.1, 0.1, 0.5] });

/** 1回の練習を最後まで進める */
function practice(st, { ex, v = null, nowMs = T0, second = null, random = seeded(3), say = 2 }) {
  const s = V.startSession(st, { ex, nowMs, random });
  const text = ex === 'feeling' ? '手が止まり、息をのんだまま、しばらく窓の外を見て立っていた。' : GOOD[ex];
  const source = V.prepareAttempt(st, { sessionId: s.id, n: 1, text, nowMs }).source;
  let read = null;
  if (v != null) {
    if (ex === 'figure' || ex === 'feeling') read = V.choiceRead([0, 1, 2, 3, 4, 5].map(i => (i === source.target ? 1 / 6 + (5 / 6) * v : (1 - (1 / 6 + (5 / 6) * v)) / 5)), source.target);
    else if (ex === 'opinion') read = V.checkRead([0, 1, 2, 3, 4].map(i => i < Math.round(v * 5)));
    else read = V.answerRead(source.questions.map((_, i) => (i < Math.round(v * source.questions.length) ? 0 : -1)));
  }
  V.recordAttempt(st, { sessionId: s.id, n: 1, text, say, read, nowMs });
  if (!read) V.recordSelfCheck(st, { sessionId: s.id, checks: [true], nowMs });
  if (second) V.recordAttempt(st, { sessionId: s.id, n: 2, text: second, read: v == null ? null : read, nowMs });
  else V.skipSecond(st, { sessionId: s.id });
  return V.finishSession(st, { sessionId: s.id, nowMs });
}

// ---------------------------------------------------------------
// お題
// ---------------------------------------------------------------
test('お題: 見本は字数におさまり、気持ちの見本は6つの言葉を使っていない', () => {
  T.FEELING_SETS.forEach(set => {
    assert.equal(set.words.length, 6, set.id);
    const stems = set.words.flatMap(w => w.stems);
    set.words.forEach(w => {
      assert.equal(V.textProblem(w.model, { min: T.EXERCISES.feeling.min, max: T.maxChars('feeling', set.level), ban: stems }), '', `${set.id} ${w.word}`);
      assert.ok(set.words.some(o => o.word === w.near && o !== w), `${set.id} ${w.word} の near`);
      assert.ok(w.stems.some(s => w.word.includes(s)), `${set.id} ${w.word} の言葉そのものが使えてしまう`);
    });
  });
  [['summary', T.PASSAGES], ['explain', T.EXPLAINS], ['opinion', T.OPINIONS]].forEach(([ex, list]) => list.forEach(p => {
    assert.equal(V.textProblem(p.model, { min: T.EXERCISES[ex].min, max: T.maxChars(ex, p.level) }), '', p.id);
    if (p.questions) p.questions.forEach(q => assert.equal(new Set([q.right, ...q.wrong]).size, 3, `${p.id} ${q.ask}`));
  }));
});

test('お題: id は重ならず、どの難しさにもある', () => {
  const ids = [...T.FEELING_SETS, ...T.PASSAGES, ...T.EXPLAINS, ...T.OPINIONS, ...T.WORDS].map(x => x.id);
  assert.equal(new Set(ids).size, ids.length);
  [T.FEELING_SETS, T.PASSAGES, T.EXPLAINS, T.OPINIONS].forEach(list => [1, 2, 3].forEach(l => assert.ok(list.some(p => p.level === l))));
});

test('言葉クイズ: 問題の文に答えが出ていない', () => {
  T.WORDS.forEach(w => {
    assert.ok(w.scene.includes('＿＿'), w.word);
    assert.ok(!w.scene.includes(w.word) && !w.mean.includes(w.word) && !w.mean.includes(w.yomi), w.word);
    assert.match(w.yomi, /^[ぁ-んー]+$/, w.word);
    assert.ok(V.wordMatches(w.word, w) && V.wordMatches(w.yomi, w), w.word);
  });
});

// ---------------------------------------------------------------
// 図形
// ---------------------------------------------------------------
test('図形: 6つとも違う絵で、見本の文は字数におさまり、特徴を抜くと1つに決まらない', () => {
  const random = seeded(11);
  [1, 2, 3].forEach(level => {
    for (let i = 0; i < 60; i += 1) {
      const t = F.makeFigureTask(level, random);
      assert.equal(t.items.length, 6);
      assert.equal(new Set(t.items.map(it => JSON.stringify(it.prims))).size, 6);
      assert.equal(t.items.filter(it => it.diff.length === 0).length, 1);
      assert.equal(t.items[t.target].diff.length, 0);
      assert.equal(V.textProblem(t.model, { min: T.EXERCISES.figure.min, max: T.maxChars('figure', level) }), '', t.model);
      t.needs.forEach(k => {
        assert.ok(t.items.some(it => it.diff.length === 1 && it.diff[0] === k), `${k} だけが違う図形が無い`);
        assert.notEqual(F.describeFigure(t.figure, [k]), t.model);
      });
      t.items.forEach(it => it.prims.forEach(p => {
        const xs = p.t === 'c' ? [p.x - p.r, p.x + p.r, p.y - p.r, p.y + p.r] : p.t === 'l' ? [p.x1, p.x2, p.y1, p.y2] : p.p;
        assert.ok(xs.every(x => x >= 2 && x <= 98), 'はみ出している');
      }));
    }
  });
});

test('図形: PNG は読める形で、黒と白の両方がある', () => {
  const png = F.figurePng(F.makeFigureTask(2, seeded(5)).items[0].prims, 64);
  assert.deepEqual([...png.subarray(0, 4)], [137, 80, 78, 71]);
  assert.equal(png.readUInt32BE(16), 64);
  const at = png.indexOf('IDAT');
  const raw = inflateSync(png.subarray(at + 4, at + 4 + png.readUInt32BE(at - 4)));
  assert.equal(raw.length, 64 * (64 * 3 + 1));
  assert.ok(raw.includes(0) && raw.includes(255));
});

// ---------------------------------------------------------------
// 文の確認
// ---------------------------------------------------------------
test('文の確認: 短い・長い・同じ字の羅列・使えない言葉・1回目と同じ文は送れない', () => {
  const rule = { min: 12, max: 40 };
  assert.match(V.textProblem('丸がある', rule), /短すぎます/);
  assert.match(V.textProblem('白い丸の右に黒い三角がある。'.repeat(4), rule), /40字まで/);
  assert.match(V.textProblem('ああああああああああああああ', rule), /日本語の文/);
  assert.match(V.textProblem('white circle and triangle', rule), /日本語の文/);
  assert.match(V.textProblem('とても嬉しくて、道で飛び跳ねてしまった。', { ...rule, ban: ['嬉し'] }), /「嬉し」は使えません/);
  assert.match(V.textProblem('白い丸の右に 黒い三角がある。', { ...rule, before: '白い丸の右に黒い三角がある。' }), /1回目と同じ/);
  assert.equal(V.textProblem('白い丸の右に、黒い三角がある。', rule), '');
  assert.equal(len('白い　丸\n です'), 5);
  assert.equal(V.cleanText('  白い\u0007丸\r\n\r\nです  '), '白い 丸\nです');
});

// ---------------------------------------------------------------
// 1回の練習
// ---------------------------------------------------------------
test('見本・正解・問いは、見比べる段まで画面に渡らない', () => {
  T.EX_KEYS.forEach(ex => {
    const st = V.emptyState('u', T0);
    const s = V.startSession(st, { ex, nowMs: T0, random: seeded(2) });
    const text = ex === 'feeling' ? '手が止まり、息をのんだまま、しばらく窓の外を見て立っていた。' : GOOD[ex];
    const { source } = V.prepareAttempt(st, { sessionId: s.id, n: 1, text, nowMs: T0 });
    const model = ex === 'feeling' ? source.word.model : source.model;
    const rights = (source.questions || []).map(q => q.ask);
    let view = JSON.stringify(V.publicSession(st));
    assert.ok(!view.includes(model) && !view.includes('diff') && !view.includes('"near"'), `${ex} write`);
    rights.forEach(ask => assert.ok(!view.includes(ask), ask));
    V.recordAttempt(st, { sessionId: s.id, n: 1, text, say: 1, read: null, nowMs: T0 });
    assert.equal(st.current.stage, 'check');
    assert.ok(V.publicSession(st).checklist.length >= 2);
    V.recordSelfCheck(st, { sessionId: s.id, checks: [], nowMs: T0 });
    view = JSON.stringify(V.publicSession(st));
    assert.ok(!view.includes(model), `${ex} fix`);
    assert.ok(V.publicSession(st).hints.length >= 2 && V.publicSession(st).hints.length <= 3, ex);
    V.skipSecond(st, { sessionId: s.id });
    assert.equal(V.publicSession(st).compare.model, model);
    JSON.parse(JSON.stringify(st)); // Firestore に書ける形
  });
});

test('順番どおりでない操作・二度送りは断る', () => {
  const st = V.emptyState('u', T0);
  const s = V.startSession(st, { ex: 'figure', nowMs: T0, random: seeded(2) });
  const id = s.id;
  assert.throws(() => V.recordAttempt(st, { sessionId: 'x', n: 1, text: GOOD.figure, nowMs: T0 }), { status: 409 });
  assert.throws(() => V.recordAttempt(st, { sessionId: id, n: 2, text: GOOD.figure, nowMs: T0 }), { status: 409 });
  assert.throws(() => V.finishSession(st, { sessionId: id, nowMs: T0 }), { status: 409 });
  V.recordAttempt(st, { sessionId: id, n: 1, text: GOOD.figure, read: aiRead(0.2), nowMs: T0 });
  assert.throws(() => V.recordAttempt(st, { sessionId: id, n: 1, text: GOOD.figure, nowMs: T0 }), { status: 409 });
  assert.throws(() => V.startSession(st, { ex: 'figure', nowMs: T0 }), { status: 409 });
  assert.throws(() => V.recordAttempt(st, { sessionId: id, n: 2, text: GOOD.figure, nowMs: T0 }), { status: 400 });
  st.current = null;
  assert.throws(() => V.startSession(st, { ex: 'nothing', nowMs: T0 }), { status: 400 });
});

test('全部伝わったら、書き直しの目標は「短くする」。見本より短くはしない', () => {
  const st = V.emptyState('u', T0);
  const s = V.startSession(st, { ex: 'explain', nowMs: T0, random: seeded(2) });
  const long = `${GOOD.explain}友だちどうしで順番を決めるときや、おやつを分けるときに、よく使います。`;
  V.recordAttempt(st, { sessionId: s.id, n: 1, text: long, read: V.answerRead([0, 0, 0, 0]), nowMs: T0 });
  assert.ok(['shorter', 'free'].includes(st.current.goal.kind));
  assert.ok(st.current.goal.max <= 140);
  const st2 = V.emptyState('u', T0);
  const s2 = V.startSession(st2, { ex: 'explain', nowMs: T0, random: seeded(2) });
  V.recordAttempt(st2, { sessionId: s2.id, n: 1, text: long, read: V.answerRead([0, 0, -1, 1]), nowMs: T0 });
  assert.deepEqual(st2.current.goal, { kind: 'fix', max: 140 });
  const hints = V.publicSession(st2).hints;
  assert.equal(hints.length, 2);
  assert.equal(hints[0].took, null);
  assert.ok(hints[1].took);
});

test('意見: 反対の意見に答えていなければ、その意見を見せる。読み手の質問も合わせて3つまで', () => {
  const st = V.emptyState('u', T0);
  const s = V.startSession(st, { ex: 'opinion', nowMs: T0, random: seeded(2) });
  V.recordAttempt(st, { sessionId: s.id, n: 1, text: GOOD.opinion, read: V.checkRead([true, true, false, true, false], 'なぜ朝に多いのですか？'), nowMs: T0 });
  assert.deepEqual(V.publicSession(st).hints.map(h => h.t), ['check', 'counter', 'question']);
  assert.equal(st.current.first.read.v, 0.6);
});

// ---------------------------------------------------------------
// 言語化力・難しさ・報酬
// ---------------------------------------------------------------
test('6つから選ぶ読み手: 当てずっぽうは 0、確信は 1', () => {
  assert.equal(V.choiceRead([1 / 6, 1 / 6, 1 / 6, 1 / 6, 1 / 6, 1 / 6], 0).v, 0);
  assert.equal(V.choiceRead([1 / 6, 1 / 6, 1 / 6, 1 / 6, 1 / 6, 1 / 6], 0).hit, false);
  assert.equal(V.choiceRead([0, 1, 0, 0, 0, 0], 1).v, 1);
  assert.equal(V.choiceRead([0.5, 0.5, 0, 0, 0, 0], 1).v, 0.4);
});

test('言語化力: 5種目がそろうまで出さない。測るのは AI が読んだ初めてのお題の1回目だけ', () => {
  const st = V.emptyState('u', T0);
  T.EX_KEYS.forEach((ex, i) => {
    assert.equal(V.plan(st).ex, ex); // 初めは5種目を順に
    practice(st, { ex, v: 1, nowMs: T0 + i * DAY });
    assert.equal(V.replayPower(st.measures).total, i < 4 ? null : 1000);
  });
  practice(st, { ex: 'summary', v: null, nowMs: T0 + 6 * DAY });
  assert.equal(st.measures.length, 5); // 自分の点検では動かない
  assert.equal(st.log[0].by, 'self');
  const { ratings } = V.replayPower([{ at: '', ex: 'figure', level: 1, v: 0 }, { at: '', ex: 'figure', level: 2, v: 0.5 }]);
  assert.equal(ratings.figure, 600); // 0 → 0 + 0.4 × 1500
});

test('難しさ: よい結果が3回続くと上がり、低い結果が3回続くと下がる', () => {
  const st = V.emptyState('u', T0);
  [1, 2].forEach(i => practice(st, { ex: 'figure', v: 0.9, nowMs: T0 + i * DAY }));
  assert.equal(st.exs.figure.level, 1);
  assert.equal(practice(st, { ex: 'figure', v: 0.9, nowMs: T0 + 3 * DAY }).moved, 1);
  assert.equal(st.exs.figure.level, 2);
  [4, 5].forEach(i => practice(st, { ex: 'figure', v: 0.1, nowMs: T0 + i * DAY }));
  practice(st, { ex: 'figure', v: 0.5, nowMs: T0 + 6 * DAY });          // 続きが切れる
  practice(st, { ex: 'figure', v: 0.1, nowMs: T0 + 7 * DAY });
  assert.equal(st.exs.figure.level, 2);
  [8, 9].forEach(i => practice(st, { ex: 'figure', v: 0.1, nowMs: T0 + i * DAY }));
  assert.equal(st.exs.figure.level, 1);
});

test('XP: 書き直すと 40、書き直さなければ 20。1日3回まで。週の目標で 50', () => {
  const st = V.emptyState('u', T0);
  assert.deepEqual(practice(st, { ex: 'figure', v: 0.2 }).xp, [{ key: 'session', amount: 20 }]);
  const again = '大きな白い丸の右上に、小さな黒い三角が重なっている。';
  assert.deepEqual(practice(st, { ex: 'figure', v: 0.2, second: again }).xp, [{ key: 'session', amount: 40 }]);
  const third = practice(st, { ex: 'figure', v: 0.2, second: again });
  assert.deepEqual(third.xp.map(x => x.key), ['session', 'weekBonus']);
  assert.equal(third.weekDone, true);
  assert.deepEqual(practice(st, { ex: 'figure', v: 0.2 }).xp, []);
  assert.equal(st.xp, 20 + 40 + 40 + 50);
  assert.deepEqual(practice(st, { ex: 'figure', v: 0.2, nowMs: T0 + DAY }).xp, [{ key: 'session', amount: 20 }]);
  const next = V.normalizeVerbalState(JSON.parse(JSON.stringify(st)), 'u', T0 + 7 * DAY);
  assert.equal(next.week.sessions, 0);
  assert.deepEqual(next.weeks.map(w => w.sessions), [5]);
});

test('レート: 英会話で払った分を引いた残りまでしか払わない', () => {
  const st = V.emptyState('u', T0);
  assert.equal(englishRateGrant(st, 40, T0, { cap: RATE_DAILY_CAP - 760 }), 40);
  assert.equal(englishRateGrant(st, 40, T0, { cap: RATE_DAILY_CAP - 760 }), 0);
  assert.equal(englishRateGrant(st, 40, T0, { cap: RATE_DAILY_CAP - 900 }), 0);
  assert.equal(englishRateGrant(st, 40, T0 + DAY, { cap: RATE_DAILY_CAP }), 80);
});

test('固定のお題: 使い切るまで重ならず、低かったものは2週間後にもう一度。気持ちは同じ組が続かない', () => {
  const st = V.emptyState('u', T0);
  const ids = [];
  const sets = [];
  for (let i = 0; i < 5; i += 1) {
    const s = V.startSession(st, { ex: 'summary', nowMs: T0, random: seeded(i + 1) });
    ids.push(s.promptId);
    V.recordAttempt(st, { sessionId: s.id, n: 1, text: GOOD.summary, read: V.answerRead(i ? [0, 0, -1] : [-1, -1, 0]), nowMs: T0 + i * 1000 });
    V.skipSecond(st, { sessionId: s.id });
    V.finishSession(st, { sessionId: s.id, nowMs: T0 + i * 1000 });
  }
  assert.equal(new Set(ids).size, 5);
  assert.equal(st.redo.length, 1);
  const again = V.startSession(st, { ex: 'summary', nowMs: T0 + DAY, random: seeded(1) });
  assert.equal(again.kind, 'again');           // 使い切ったので、いちばん前に出したもの
  assert.equal(again.promptId, ids[0]);
  const redo = V.startSession(st, { ex: 'summary', nowMs: T0 + 15 * DAY, random: seeded(1) });
  assert.deepEqual([redo.kind, redo.promptId], ['redo', ids[0]]);
  const before = st.measures.length;
  V.recordAttempt(st, { sessionId: redo.id, n: 1, text: GOOD.summary, read: V.answerRead([0, 0, 0]), nowMs: T0 + 15 * DAY });
  assert.equal(st.measures.length, before);    // 二度目は測らない
  assert.equal(st.redo.length, 0);
  V.skipSecond(st, { sessionId: redo.id });
  const r = V.finishSession(st, { sessionId: redo.id, nowMs: T0 + 15 * DAY });
  assert.deepEqual([r.before, r.v1], [0.333, 1]);
  for (let i = 0; i < 4; i += 1) {
    const s = V.startSession(st, { ex: 'feeling', nowMs: T0 + i * DAY, random: seeded(i + 9) });
    sets.push(s.promptId.split(':')[0]);
    V.recordAttempt(st, { sessionId: s.id, n: 1, text: '手が止まり、息をのんだまま、しばらく窓の外を見て立っていた。', read: null, nowMs: T0 + i * DAY });
    V.recordSelfCheck(st, { sessionId: s.id, checks: [true, true], nowMs: T0 + i * DAY });
    V.skipSecond(st, { sessionId: s.id });
    V.finishSession(st, { sessionId: s.id, nowMs: T0 + i * DAY });
  }
  assert.equal(new Set(sets.slice(0, 3)).size, 3);
  assert.equal(sets[3], sets[0]);
});

test('練習の順: 一回りしたあとは、低い種目・間の空いた種目が先。同じ種目は続かない', () => {
  const st = V.emptyState('u', T0);
  T.EX_KEYS.forEach((ex, i) => practice(st, { ex, v: ex === 'opinion' ? 0 : 1, nowMs: T0 + i * DAY }));
  for (let i = 0; i < 12; i += 1) {
    const p = V.plan(st);
    assert.notEqual(p.ex, st.lastEx);
    practice(st, { ex: p.ex, v: 0.6, nowMs: T0 + (6 + i) * DAY });
  }
  T.EX_KEYS.forEach(ex => assert.ok(st.exs[ex].n >= 2, ex));
});

test('予想との照らし合わせと、文を残す種目', () => {
  const st = V.emptyState('u', T0);
  practice(st, { ex: 'figure', v: 0.1, say: 2 });
  practice(st, { ex: 'figure', v: 1, say: 2, random: seeded(8) });
  practice(st, { ex: 'summary', v: 1, say: 0 });
  practice(st, { ex: 'feeling', v: 1, say: 9 });
  assert.deepEqual(V.calibration(st).map(c => [c.n, c.ok]), [[2, 1], [0, 0], [1, 1]]);
  assert.deepEqual(st.log.map(l => [l.ex, Boolean(l.text)]), [['feeling', false], ['summary', true], ['figure', false], ['figure', false]]);
});

test('1日12回を超えたら AI には読ませない', () => {
  const st = V.emptyState('u', T0);
  st.aiDay = { day: '2027-01-04', count: V.AI_SESSIONS_PER_DAY };
  const s = V.startSession(st, { ex: 'figure', nowMs: T0, random: seeded(2) });
  assert.equal(V.prepareAttempt(st, { sessionId: s.id, n: 1, text: GOOD.figure, nowMs: T0 }).ai, false);
  assert.equal(V.prepareAttempt(st, { sessionId: s.id, n: 1, text: GOOD.figure, nowMs: T0 + DAY }).ai, true);
});

test('壊れた記録・無くなったお題でも画面は出る', () => {
  const st = V.normalizeVerbalState({ xp: 10, exs: null, measures: 'x', current: { id: 'a', ex: 'summary', promptId: 'gone', stage: 'write' }, quiz: { id: 'q', ids: ['gone'], results: [] } }, 'u', T0);
  const view = V.statusView(st, { nowMs: T0, aiEnabled: false, username: 'u' });
  assert.equal(view.current, null);
  assert.equal(view.quiz.current, null);
  assert.equal(view.exercises.length, 5);
  assert.throws(() => V.prepareAttempt(st, { sessionId: 'a', n: 1, text: GOOD.summary, nowMs: T0 }), { status: 409 });
  assert.ok(V.startSession(st, { ex: 'figure', nowMs: T0 }));
});

// ---------------------------------------------------------------
// 言葉クイズ・読み手
// ---------------------------------------------------------------
test('言葉の判定: 読み・別の書き方・「〜な」「〜する」は正解。別の言葉は不正解', () => {
  const w = T.WORDS.find(x => x.word === '曖昧');
  ['曖昧', 'あいまい', 'アイマイ', ' 曖昧な ', 'あいまいだ'].forEach(a => assert.ok(V.wordMatches(a, w), a));
  ['', 'あい', '微妙'].forEach(a => assert.ok(!V.wordMatches(a, w), a));
  assert.ok(V.wordMatches('じれったい', T.WORDS.find(x => x.word === 'もどかしい')));
});

test('言葉クイズ: 答えを渡さず、正解で間隔が伸び、間違いで戻る。XP は1日3回分', () => {
  const st = V.emptyState('u', T0);
  const q = V.startQuiz(st, { nowMs: T0, random: seeded(1) });
  assert.equal(q.items.length, 5);
  const words = st.quiz.ids.map(id => T.WORDS.find(w => w.id === id));
  words.forEach(w => assert.ok(!JSON.stringify(q).includes(`"${w.word}"`)));
  const a = V.answerQuiz(st, { quizId: q.id, index: 0, answer: words[0].yomi, nowMs: T0 });
  assert.deepEqual([a.ok, a.word, a.xp], ['ok', words[0].word, 2]);
  assert.equal(V.answerQuiz(st, { quizId: q.id, index: 0, answer: '', nowMs: T0 }).ok, 'ok'); // 答え直しはできない
  assert.throws(() => V.answerQuiz(st, { quizId: q.id, index: 3, answer: 'x', nowMs: T0 }), { status: 400 });
  [1, 2, 3, 4].forEach(i => assert.equal(V.answerQuiz(st, { quizId: q.id, index: i, answer: i === 1 ? '別の言葉' : '', nowMs: T0 }).ok, 'miss'));
  assert.equal(V.publicQuiz(st), null); // 5問で終わり
  assert.equal(st.xp, 2);
  assert.deepEqual([st.boxes[words[0].id].b, st.boxes[words[1].id].b, st.boxes[words[2].id].b], [1, 0, 0]);
  const next = V.quizPick(st, T0 + 2 * DAY, seeded(1));
  assert.equal(next.filter(id => st.boxes[id]).length, 3); // 復習は3つまで、残りは新しい言葉
  assert.deepEqual([1, 2, 3].map(() => V.startQuiz(st, { nowMs: T0 }).xp), [true, true, false]);
});

test('言葉クイズ: 「別の言葉だった」は、答えを書いて外れた問題だけ。箱を元に戻し、次の日にまた出す', () => {
  const st = V.emptyState('u', T0);
  st.boxes[T.WORDS[0].id] = { b: 3, due: new Date(T0).toISOString(), at: new Date(T0 - 7 * DAY).toISOString() };
  const { id: quizId } = V.startQuiz(st, { nowMs: T0, random: seeded(1) });
  assert.equal(st.quiz.ids[0], T.WORDS[0].id);
  assert.throws(() => V.claimOther(st, { quizId, index: 0, nowMs: T0 }), { status: 409 });
  V.answerQuiz(st, { quizId, index: 0, answer: '別の言葉', nowMs: T0 });
  assert.equal(st.boxes[T.WORDS[0].id].b, 0);
  assert.deepEqual([V.claimOther(st, { quizId, index: 0, nowMs: T0 }).ok, st.boxes[T.WORDS[0].id].b, st.xp], ['other', 3, 0]);
  assert.throws(() => V.claimOther(st, { quizId, index: 0, nowMs: T0 }), { status: 409 });
  V.answerQuiz(st, { quizId, index: 1, answer: '', nowMs: T0 });
  assert.throws(() => V.claimOther(st, { quizId, index: 1, nowMs: T0 }), { status: 409 });
  [2, 3, 4].forEach(i => V.answerQuiz(st, { quizId, index: i, answer: 'ちがう', nowMs: T0 }));
  assert.equal(V.claimOther(st, { quizId, index: 4, nowMs: T0 }).ok, 'other'); // 最後の問題でも選べる
  assert.equal(Date.parse(st.boxes[st.quiz.ids[4]].due), T0 + DAY);
});

test('言葉帳: 提案からの保存は XP 5、手で入れた言葉は XP なし。クイズに先に出る', () => {
  const st = V.emptyState('u', T0);
  const s = V.startSession(st, { ex: 'summary', nowMs: T0, random: seeded(2) });
  V.recordAttempt(st, { sessionId: s.id, n: 1, text: GOOD.summary, read: V.answerRead([0, -1, 0]), nowMs: T0 });
  const coach = { good: 'よくなった', next: '次', words: [{ word: '前倒し', yomi: 'まえだおし', mean: '予定より早くする', scene: '開店を＿＿する。' }] };
  V.recordAttempt(st, { sessionId: s.id, n: 2, text: `${GOOD.summary}夕方は早く閉まる。`, read: V.answerRead([0, 0, 0]), coach, nowMs: T0 });
  assert.equal(V.saveWord(st, { sessionId: s.id, index: 0, nowMs: T0 }), 5);
  assert.throws(() => V.saveWord(st, { sessionId: s.id, index: 0, nowMs: T0 }), { status: 409 });
  assert.equal(V.publicSession(st).compare.words[0].saved, true);
  assert.equal(V.saveWord(st, { word: { word: '潮目', mean: '物事の流れが変わる境', scene: '潮目が変わった。' }, nowMs: T0 + 1 }), 0);
  assert.equal(st.words[0].scene, '＿＿が変わった。'); // クイズに出したとき、答えが見えないように
  assert.throws(() => V.saveWord(st, { word: { word: ' 潮目 ', mean: 'x' }, nowMs: T0 }), { status: 409 });
  assert.throws(() => V.saveWord(st, { word: { word: '', mean: 'x' }, nowMs: T0 }), { status: 400 });
  assert.throws(() => V.saveWord(st, { word: { word: '融通', mean: '融通がきくこと' }, nowMs: T0 }), { status: 400 });
  assert.ok(V.quizPick(st, T0, seeded(1)).slice(0, 2).every(id => id.startsWith('m')));
  const id = st.words[0].id;
  V.startQuiz(st, { nowMs: T0, random: seeded(1) });
  V.deleteWord(st, id);
  assert.ok(!st.words.some(w => w.id === id) && st.quiz === null);
});

test('読み手: 半分は「決められない」が答え。理由と、当てはまる図形を返す', () => {
  const st = V.emptyState('u', T0);
  let vague = 0;
  let total = 0;
  for (let run = 0; run < 12; run += 1) {
    const r = V.startReading(st, { nowMs: T0 + run * DAY, random: seeded(run + 1) });
    assert.equal(r.items.length, 3);
    assert.ok(!JSON.stringify(r).includes('"target"') && !JSON.stringify(r).includes('"lack"'));
    [0, 1, 2].forEach(i => {
      const it = st.reading.items[i];
      const a = V.answerReading(st, { readingId: r.id, index: i, pick: it.answer, nowMs: T0 + run * DAY });
      assert.equal(a.ok, true);
      total += 1;
      if (it.answer === V.UNDECIDED) {
        vague += 1;
        assert.ok(a.lack && a.fits.length >= 2 && a.fits.includes(a.target));
      } else assert.deepEqual(a.fits, [a.target]);
      assert.equal(a.done, i === 2);
      assert.equal(a.xp, i === 2 ? 10 : 0);
    });
  }
  assert.ok(vague > total * 0.3 && vague < total * 0.7, `${vague}/${total}`);
  assert.deepEqual(st.reader, { n: 36, ok: 36 });
});

test('ほかの人の文: 自分の文・読んだ文・隠された文・古い文は出ない。結果は1人1回だけ数える', () => {
  const author = V.emptyState('a', T0);
  const s = V.startSession(author, { ex: 'feeling', nowMs: T0, random: seeded(4) });
  assert.throws(() => V.postOf(s, { uid: 'a', nowMs: T0 }), { status: 400 });
  V.recordAttempt(author, { sessionId: s.id, n: 1, text: '手が止まり、息をのんだまま、しばらく窓の外を見て立っていた。', read: null, nowMs: T0 });
  V.recordSelfCheck(author, { sessionId: s.id, checks: [true, true, true], nowMs: T0 });
  V.skipSecond(author, { sessionId: s.id });
  const post = { ...V.postOf(author.current, { uid: 'a', nowMs: T0 }), id: 'p1' };
  assert.ok(!JSON.stringify(post).includes('model'));
  assert.equal(V.readablePosts([post], 'a', T0).length, 0);
  assert.equal(V.readablePosts([post, { ...post, id: 'p2', hidden: true }, { ...post, id: 'p3', words: null }], 'b', T0).length, 1);
  assert.equal(V.readablePosts([post], 'b', T0 + 31 * DAY).length, 0);

  const reader = V.emptyState('b', T0);
  const r = V.startReading(reader, { posts: [post], nowMs: T0, random: seeded(4) });
  const index = r.items.findIndex(it => it.src === 'post');
  assert.ok(index >= 0);
  assert.ok(!JSON.stringify(r).includes('"uid"'));
  for (let i = 0; i < index; i += 1) V.answerReading(reader, { readingId: r.id, index: i, pick: 0, nowMs: T0 });
  const a = V.answerReading(reader, { readingId: r.id, index, pick: post.target, nowMs: T0 });
  assert.deepEqual([a.ok, a.postId], [true, 'p1']);
  const after = V.readPost(post, 'b', a.pick);
  assert.deepEqual([after.reads, after.hits, after.undecided], [1, 1, 0]);
  assert.equal(V.readPost(after, 'b', 0), null);
  assert.deepEqual(V.readPost(after, 'c.d', V.UNDECIDED).undecided, 1);
  assert.equal(V.readablePosts([after], 'b', T0).length, 0);
  assert.ok(!('readers' in V.publicPost(after)));
});

// ---------------------------------------------------------------
// AI の読み手 (返事は偽物。並べ替えて渡し、元の番号に戻せているか)
// ---------------------------------------------------------------
test('AI: 図形は絵と番号を交互に渡し、並べ替えても正解に戻る', async () => {
  const task = F.makeFigureTask(2, seeded(6));
  const target = F.figurePng(task.items[task.target].prims).toString('base64');
  const orders = [];
  const call = async ({ user, schema }) => {
    assert.equal(user.filter(b => b.type === 'image').length, 6);
    assert.ok(user.at(-1).text.includes('黒い三角'));
    const k = user.filter(b => b.type === 'image').findIndex(b => b.source.data === target);
    orders.push(k);
    return Object.fromEntries(schema.required.map((key, i) => [key, i === k ? 80 : 4]));
  };
  const read = await readText({ ex: 'figure', source: task, text: '黒い三角のとなりに丸', random: seeded(1), call });
  assert.equal(orders.length, 2);
  assert.equal(read.hit, true);
  assert.equal(read.p[task.target], 0.8);
  assert.equal(read.v, 0.76);
});

test('AI: 問いの答えは、本文に根拠があるものだけを数える', async () => {
  const source = T.PASSAGES[0];
  const text = '図書館が朝七時に開くようになり、使う人が増えた。';
  const call = async ({ user }) => {
    const blocks = user.split('問い').slice(1);
    const letter = (i, want) => 'ABC'[blocks[i].split('\n').slice(1, 4).findIndex(l => l.slice(3) === want)];
    return {
      answers: [
        { choice: letter(0, source.questions[0].right), evidence: '朝七時に開くように' },
        { choice: letter(1, source.questions[1].right), evidence: '仕事の前に寄りたいという声' }, // 本文に無い
        { choice: letter(2, source.questions[2].wrong[0]), evidence: '使う人が…増えた' }
      ],
      question: ' なぜ朝に\n早めたのですか？ '
    };
  };
  const read = await readText({ ex: 'summary', source, text, random: seeded(1), call });
  assert.deepEqual(read.got, [0, -1, 1]);
  assert.equal(read.v, 0.333);
  assert.equal(read.question, 'なぜ朝に 早めたのですか？');
  assert.ok(quoted('朝、七時に 開く。', '朝七時に開く') && !quoted('朝に開く', '') && !quoted('朝に開く', '夜'));
});

test('AI: 意見は2回とも「ある」とされ、本文に根拠がある項目だけを数える', async () => {
  let n = 0;
  const text = GOOD.opinion;
  const call = async () => {
    n += 1;
    const yes = evidence => ({ ok: true, evidence });
    return {
      claim: yes('私はそう思います'), reason: yes('読めるからです'), deeper: n === 1 ? yes('読めるからです') : { ok: false, evidence: '' },
      example: yes('昨日の駅で'), counter: yes('急ぐ話だけは電話を使えば'), question: '急ぐかどうかは、だれが決めるのですか？'
    };
  };
  const read = await readText({ ex: 'opinion', source: T.OPINIONS[0], text, call });
  assert.deepEqual(read.checks, [true, true, false, false, true]);
  assert.equal(read.v, 0.6);
});

test('AI: ひとことの言葉は、文にあるもの・意味に答えが出ているものを除く', async () => {
  const w = (word, mean, scene) => ({ word, yomi: '', mean, scene });
  const call = async () => ({ good: ' よく なった ', next: 'x'.repeat(200), words: [w('同時', '同じ時', ''), w('偏る', '偏ること', ''), w('前倒し', '予定より早くする', '前倒しする'), w('潮目', '流れの変わる境', '＿＿が変わる'), w('兆し', 'しるし', '')] });
  const out = await coachText({ ex: 'explain', title: 'じゃんけん', first: 'a', second: GOOD.explain, call });
  assert.deepEqual(out.words, [{ word: '前倒し', yomi: '', mean: '予定より早くする', scene: '' }, { word: '潮目', yomi: '', mean: '流れの変わる境', scene: '＿＿が変わる' }]);
  assert.equal(out.good, 'よく なった');
  assert.equal(out.next.length, 100);
});

test('AI が失敗したら例外になる (呼び出し側が自分で点検する流れに切り替える)', async () => {
  await assert.rejects(readText({ ex: 'summary', source: T.PASSAGES[0], text: GOOD.summary, call: async () => { throw new Error('x'); } }));
});
