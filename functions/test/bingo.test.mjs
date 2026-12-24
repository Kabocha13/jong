// ビンゴのマスターの抽選 (functions/bingo.js)。実行: node --test functions/test/bingo.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { BINGO_DEADLINE, BINGO_MAX, BINGO_TARGET, BingoError, advanceBingo, bingoNextDrawMs, emptyBingoState, masterDrawBingo, publicBingo } from '../bingo.js';

const AFTER = BINGO_DEADLINE + 30 * 60 * 1000;

function finishedState() {
  const state = emptyBingoState(BINGO_DEADLINE - 5 * 24 * 3600 * 1000);
  advanceBingo(state, AFTER, randomInt);
  return state;
}

test('自動の抽選は 150球で止まる', () => {
  const state = finishedState();
  assert.equal(state.draws.length, BINGO_TARGET);
  assert.equal(advanceBingo(state, AFTER + 24 * 3600 * 1000, randomInt), 0);
  assert.equal(bingoNextDrawMs(state), null);
});

test('150球のあとも、マスターは1球ずつ引ける (前の球はそのまま)', () => {
  const state = finishedState();
  const before = structuredClone(state.draws);
  const n = masterDrawBingo(state, AFTER, randomInt);
  assert.equal(state.draws.length, BINGO_TARGET + 1);
  assert.deepEqual(state.draws.slice(0, BINGO_TARGET), before);
  assert.deepEqual(state.draws.at(-1), { n, at: new Date(AFTER).toISOString(), by: 'master' });
  // 151球目のあとに自動の抽選が動き出さない
  assert.equal(advanceBingo(state, AFTER + 3600 * 1000, randomInt), 0);
  const view = publicBingo(state, AFTER);
  assert.equal(view.nextDrawAt, null);
  assert.equal(view.intervalMs, null);
});

test('被りなしで 300球まで引け、そのあとは断る', () => {
  const state = finishedState();
  while (state.draws.length < BINGO_MAX) masterDrawBingo(state, AFTER, randomInt);
  assert.equal(new Set(state.draws.map(draw => draw.n)).size, BINGO_MAX);
  assert.throws(() => masterDrawBingo(state, AFTER, randomInt), error => error instanceof BingoError && error.status === 409);
  assert.equal(state.draws.length, BINGO_MAX);
});
