// 言語化 (65.0〜) の1回の練習: 書く → 読み手の反応 (AI が無ければ自分で点検) → 書き直す → 見比べる → 結果。
//   どの段にいるかはサーバーが持つ (data.current.stage)。書きかけの文とメモだけを、この端末のタブの中に残す

import { fmt, h, percent, toast } from './study-ui.js?v=65.0';
import { editor, figureFrame, figureSvg, letter, meter, sea, sixGrid } from './verbal-parts.js?v=65.0';

const STEPS = ['書く', '反応を見て直す', '見比べる'];
const SLOW_MS = 12000;

// ---------------------------------------------------------------
// 1. 書きかけの文
// ---------------------------------------------------------------
const draftKey = id => `verbal-draft:${id}`;

function loadDraft(id) {
    try { return JSON.parse(sessionStorage.getItem(draftKey(id))) || {}; } catch (error) { return {}; }
}

function saveDraft(id, patch) {
    try { sessionStorage.setItem(draftKey(id), JSON.stringify({ ...loadDraft(id), ...patch })); } catch (error) { /* 保存できない端末では、書きかけが残らないだけ */ }
}

function dropDraft(id) {
    try { sessionStorage.removeItem(draftKey(id)); } catch (error) { /* 同上 */ }
}

// ---------------------------------------------------------------
// 2. 画面の部品
// ---------------------------------------------------------------
const exerciseOf = (app, key) => app.data.exercises.find(e => e.key === key);

const stepBar = now => h('ol', { class: 'vb-steps' }, STEPS.map((label, i) => h('li', { class: i < now ? 'is-done' : i === now ? 'is-now' : '', 'aria-current': i === now ? 'step' : null }, label)));

const headOf = (app, s, step) => [
    h('div', { class: 'vb-run-head' },
        h('div', { class: 'vb-run-title' }, h('h2', { tabindex: -1 }, exerciseOf(app, s.ex).label),
            h('span', { class: 'vb-tag' }, s.levelLabel),
            s.kind === 'new' ? null : h('span', { class: 'vb-tag is-brass' }, 'もう一度')),
        h('button', { type: 'button', class: 'vb-link vb-quit', onclick: () => quit(app) }, 'やめる')),
    stepBar(step)
];

async function quit(app) {
    const { first, id } = app.data.current;
    if ((first || loadDraft(id).text1) && !window.confirm('この練習をやめますか? 書いた文は消え、この回の XP は付きません。')) return;
    try {
        await app.api('abandon');
        dropDraft(id);
    } catch (error) { toast(error.message, 'error'); }
    app.home();
}

/** 押しているあいだは二度押しできないボタン */
function button(label, onclick, cls = '') {
    const b = h('button', {
        type: 'button', class: `action-button w-auto ${cls}`, onclick: async () => {
            b.disabled = true;
            try { await onclick(); } finally { b.disabled = false; }
        }
    }, label);
    return b;
}

/** お題。読み手に渡るのは文だけなので、何を伝えるのかをここではっきり見せる */
function promptOf(s) {
    const { prompt } = s;
    if (s.ex === 'figure') {
        return h('section', { class: 'vb-prompt' }, h('p', {}, '印のついた図形だけを、言葉で選んでもらいます。読み手は同じ6つを、ちがう並びで見ています。'),
            sixGrid({ items: prompt.items, cell: i => (i === prompt.target ? { cls: 'is-target', flag: 'これを伝える' } : {}) }));
    }
    if (s.ex === 'feeling') {
        return h('section', { class: 'vb-prompt' }, h('p', {}, '印のついた気持ちを、その言葉を使わずに伝えます。読み手は、6つのどれかを当てます。'),
            sixGrid({ words: prompt.words, cell: i => (i === prompt.target ? { cls: 'is-target', flag: 'これを伝える' } : {}) }),
            h('p', { class: 'vb-muted' }, '6つの言葉と、その言いかえは使えません。'));
    }
    if (s.ex === 'summary') {
        return h('section', { class: 'vb-prompt' }, h('p', {}, '読んでいない人に伝わるように、縮めてください。'),
            h('article', { class: 'vb-passage' }, h('h3', {}, prompt.title), h('p', {}, prompt.text)));
    }
    if (s.ex === 'explain') {
        return h('section', { class: 'vb-prompt' }, h('p', { class: 'vb-topic' }, prompt.title), h('p', {}, h('b', {}, '相手: '), prompt.to));
    }
    return h('section', { class: 'vb-prompt' }, h('p', { class: 'vb-topic' }, prompt.title),
        h('p', {}, prompt.side ? [h('b', {}, `「${prompt.side}」の立場`), 'で書いてください。本当の考えとちがっても、かまいません。'] : 'どちらの考えかを決めて、理由をつけて書いてください。'));
}

const KIND_NOTES = {
    redo: '前に伝わりにくかったお題です。前の文を思い出さずに、新しく書いてください。',
    again: '前にも出たお題です。言語化力の測定には使いません。'
};

/** 作戦カード。慣れるほど小さくする (初めの3回は例つき、次の3回は型だけ、そのあとは畳んでおく) */
function strategyCard(app, s) {
    const { strategy } = exerciseOf(app, s.ex);
    const steps = h('ol', { class: 'vb-strategy-steps' }, strategy.steps.map(t => h('li', {}, t)));
    const example = h('dl', { class: 'vb-example' },
        h('div', {}, h('dt', {}, '伝わりにくい'), h('dd', {}, strategy.bad)),
        h('div', { class: 'is-good' }, h('dt', {}, '伝わる'), h('dd', {}, strategy.good)),
        h('p', {}, strategy.why));
    if (s.strategy === 'folded') return h('details', { class: 'vb-strategy vb-details' }, h('summary', {}, '作戦を見る'), steps, example);
    return h('section', { class: 'vb-strategy' }, h('h3', {}, '作戦'), steps, s.strategy === 'full' ? example : h('details', { class: 'vb-details' }, h('summary', {}, '例を見る'), example));
}

function memoFields(app, s, draft) {
    const memo = { ...(draft.memo || {}) };
    return h('fieldset', { class: 'vb-memo' }, h('legend', {}, 'メモ (読み手には送りません)'),
        exerciseOf(app, s.ex).strategy.memo.map(m => {
            const input = h('input', { type: 'text', id: `vb-memo-${m.key}`, maxlength: 120, placeholder: m.placeholder, autocomplete: 'off', oninput: () => { memo[m.key] = input.value; saveDraft(s.id, { memo }); } });
            input.value = memo[m.key] || '';
            return h('div', {}, h('label', { for: `vb-memo-${m.key}` }, m.label), input);
        }));
}

// ---------------------------------------------------------------
// 3. 送る
// ---------------------------------------------------------------
/** AI の読み手が読むのは数秒〜十数秒。そのあいだは、瓶が流れる海を見せる */
function showWaiting(app, s, n) {
    const slow = h('p', { class: 'vb-muted', role: 'status' });
    app.run(h('div', { class: 'vb-wait' }, sea(), h('h2', { tabindex: -1 }, n === 1 ? '読み手が、あなたの文だけを読んでいます' : '書き直した文を読んでいます'), slow));
    const timer = setTimeout(() => { slow.textContent = 'もう少しかかっています。このまま待ってください。'; }, SLOW_MS);
    return () => clearTimeout(timer);
}

async function send(app, s, n, text, say = null) {
    const usesAi = n === 1 ? app.data.aiEnabled && app.data.aiLeft > 0 : s.first.read.by === 'ai';
    const stop = usesAi ? showWaiting(app, s, n) : () => {};
    try {
        const { aiFailed } = await app.api('submit', { sessionId: s.id, n, text, say });
        if (aiFailed) toast(n === 1 ? 'AI の読み手が読めませんでした。自分で点検して進めます。' : '2回目は AI の読み手が読めませんでした。見本と見比べてください。', 'error');
    } catch (error) {
        // 返事だけが届かなかったときは、サーバーでは先に進んでいることがある
        if (!error.status || error.status === 409) await app.reload().catch(() => null);
        const now = app.data.current;
        if (!now || now.id !== s.id || now.stage === s.stage) toast(error.message, 'error');
    }
    stop();
    renderPractice(app);
}

// ---------------------------------------------------------------
// 4. 書く
// ---------------------------------------------------------------
function writeStage(app, s) {
    const draft = loadDraft(s.id);
    const usesAi = app.data.aiEnabled && app.data.aiLeft > 0;
    let say = draft.say ?? null;
    const paper = editor({
        id: 'vb-text', label: 'あなたの文', value: draft.text1 || '', limits: s.limits[0], ban: s.prompt.ban, rows: s.limits[0].max > 120 ? 8 : 4,
        onInput: text1 => saveDraft(s.id, { text1 })
    });
    const guess = usesAi ? h('fieldset', { class: 'vb-say' }, h('legend', {}, '読み手に伝わると思いますか?'),
        [2, 1, 0].map(k => h('label', {}, h('input', { type: 'radio', name: 'vb-say', value: k, checked: say === k, onchange: () => { say = k; saveDraft(s.id, { say }); } }), h('span', {}, app.data.labels.says[k])))) : null;
    const submit = () => {
        if (guess && say == null) {
            toast('伝わるかどうか、先に予想を選んでください。', 'error');
            guess.querySelector('input').focus();
            return null;
        }
        return send(app, s, 1, paper.value(), say);
    };
    app.run(headOf(app, s, 0),
        KIND_NOTES[s.kind] ? h('p', { class: 'vb-note' }, KIND_NOTES[s.kind]) : null,
        s.strategy === 'folded' ? null : h('p', { class: 'vb-aim' }, `${exerciseOf(app, s.ex).aim}練習です。`),
        strategyCard(app, s), promptOf(s), memoFields(app, s, draft), paper.node,
        h('p', { class: 'vb-muted' }, 'キーボードのマイクを使えば、話して書けます。'),
        guess,
        h('div', { class: 'vb-actions' }, button(usesAi ? '読み手に送る' : '書けた', submit)));
}

// ---------------------------------------------------------------
// 5. 自分で点検する (AI の読み手が使えないとき)
// ---------------------------------------------------------------
function checkStage(app, s) {
    const boxes = s.checklist.map(() => false);
    app.run(headOf(app, s, 1),
        h('p', {}, 'お題を知らない人になったつもりで読み、当てはまるものだけに印をつけてください。'),
        letter('あなたの文', s.first.text),
        h('ul', { class: 'vb-checks' }, s.checklist.map((label, i) => h('li', {}, h('label', {}, h('input', { type: 'checkbox', onchange: e => { boxes[i] = e.target.checked; } }), h('span', {}, label))))),
        s.ex === 'summary' || s.ex === 'figure' ? h('details', { class: 'vb-details' }, h('summary', {}, 'お題を見る'), promptOf(s)) : null,
        h('div', { class: 'vb-actions' }, button('点検した', async () => {
            try { await app.api('selfcheck', { sessionId: s.id, checks: boxes }); } catch (error) { toast(error.message, 'error'); await app.reload().catch(() => null); }
            renderPractice(app);
        })));
}

// ---------------------------------------------------------------
// 6. 読み手の反応と書き直し
// ---------------------------------------------------------------
const CHOICE = { figure: '図形', feeling: '気持ち' };

/** 読み手がどう受け取ったか。6つから選ぶ練習は、どれに何%を置いたかを見せる */
function reactionOf(s, read, title) {
    if (!read) return h('section', { class: 'vb-react' }, h('h3', {}, title), h('p', {}, 'AI の読み手が読めませんでした。'));
    if (read.by === 'self') return h('section', { class: 'vb-react' }, h('h3', {}, '自分の点検'), h('p', { class: 'vb-score' }, h('strong', {}, `${read.ok} / ${read.of}`)));
    const score = h('p', { class: 'vb-score' }, h('strong', {}, percent(read.v)), h('span', {}, '伝わり度', read.p ? h('small', {}, '当てずっぽうなら0%') : null));
    if (!read.p) {
        const line = s.ex === 'opinion' ? `${read.of}つの点検のうち、${read.ok}つを満たしていました。` : `${read.of}つの問いのうち、${read.ok}つに、この文だけで答えられました。`;
        return h('section', { class: 'vb-react' }, h('h3', {}, title), score, h('p', {}, line));
    }
    const { target, items, words } = s.prompt;
    const top = read.p.indexOf(Math.max(...read.p));
    const line = !read.hit ? `読み手は、別の${CHOICE[s.ex]}だと受け取りました。` : read.v < 0.75 ? '読み手は正解を選びましたが、ほかと迷っています。' : '読み手は、迷わず正解を選びました。';
    return h('section', { class: 'vb-react' }, h('h3', {}, title), score, h('p', {}, line),
        sixGrid({ items, words, cell: i => ({ cls: `${i === target ? 'is-target' : ''} ${i === top ? 'is-top' : ''}`, flag: i === target ? '正解' : i === top ? '読み手の答え' : null, foot: meter(read.p[i]) }) }));
}

function hintNode(s, hint) {
    if (hint.t === 'figure') return [figureSvg(s.prompt.items[hint.i].prims, `図形${hint.i + 1}`, figureFrame(s.prompt.items)), h('div', {}, h('b', {}, `この図形とも読めます (${percent(hint.p)})`), h('p', {}, `ちがい: ${hint.diff.join('、')}`))];
    if (hint.t === 'word') return h('div', {}, h('b', {}, `「${hint.word}」とも読めます (${percent(hint.p)})`), h('p', {}, hint.mean));
    if (hint.t === 'ask') return h('div', {}, h('b', {}, hint.ask), h('p', {}, hint.took ? `「${hint.took}」と受け取られました。` : 'この文からは分かりませんでした。'));
    if (hint.t === 'counter') return h('div', {}, h('b', {}, '反対の意見に答えていません'), h('p', {}, `「${hint.text}」と言う人に、何と答えますか?`));
    if (hint.t === 'check') return h('div', {}, h('b', {}, `まだ: ${hint.label}`), h('p', {}, hint.ask));
    if (hint.t === 'question') return h('div', {}, h('b', {}, '読み手からの質問'), h('p', {}, hint.text));
    return h('div', {}, h('p', {}, hint.text));
}

const hintList = s => (s.hints.length ? h('ul', { class: 'vb-hints' }, s.hints.map(x => h('li', {}, hintNode(s, x)))) : null);

const goalLine = s => ({
    fix: s.hints.length ? '下の手がかりから1つか2つを選んで、直してください。' : 'もっと伝わるように、1か所だけ変えてみてください。',
    shorter: `ぜんぶ伝わりました。同じ内容のまま、${s.goal.max}字以内に縮めてください。`,
    free: 'よく伝わっています。もっとよくできるところがあれば、直してください。'
})[s.goal.kind];

function fixStage(app, s) {
    const draft = loadDraft(s.id);
    const paper = editor({
        id: 'vb-text', label: '書き直す', value: draft.text2 ?? s.first.text, limits: s.limits[1], ban: s.prompt.ban, rows: s.limits[1].max > 120 ? 8 : 4,
        onInput: text2 => saveDraft(s.id, { text2 })
    });
    const usesAi = s.first.read.by === 'ai';
    app.run(headOf(app, s, 1),
        reactionOf(s, s.first.read, '読み手の反応'),
        h('p', { class: 'vb-goal' }, goalLine(s)), hintList(s),
        s.ex === 'summary' || (s.ex === 'figure' && !usesAi) ? h('details', { class: 'vb-details' }, h('summary', {}, 'お題を見る'), promptOf(s)) : null,
        paper.node,
        h('div', { class: 'vb-actions' }, button(usesAi ? 'もう一度送る' : '書き直した', () => send(app, s, 2, paper.value())),
            h('button', {
                type: 'button', class: 'vb-link', onclick: async () => {
                    try { await app.api('skip', { sessionId: s.id }); } catch (error) { toast(error.message, 'error'); await app.reload().catch(() => null); }
                    renderPractice(app);
                }
            }, '書き直さずに見本を見る')));
}

// ---------------------------------------------------------------
// 7. 見比べる
// ---------------------------------------------------------------
const mark = ok => (ok == null ? h('span', { class: 'vb-muted' }, '—') : ok ? h('span', { class: 'vb-ok' }, '○') : h('span', { class: 'vb-no' }, '×'));

function rowsTable(s, rows) {
    const two = Boolean(s.second && s.second.read);
    return h('table', { class: 'vb-table vb-rows' },
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, s.ex === 'opinion' ? '点検' : '問いと答え'), h('th', { scope: 'col' }, '1回目'), two ? h('th', { scope: 'col' }, '2回目') : null)),
        h('tbody', {}, rows.map(r => h('tr', {}, h('th', { scope: 'row' }, r.label, r.right ? h('small', {}, r.right) : null), h('td', {}, mark(r.ok[0])), two ? h('td', {}, mark(r.ok[1])) : null))));
}

function wordCards(app, s) {
    const { words } = s.compare;
    if (!words.length) return null;
    return h('section', {}, h('h3', {}, '使えそうな言葉'), h('ul', { class: 'vb-words' }, words.map((w, i) => h('li', {},
        h('div', {}, h('b', {}, w.word), w.yomi ? h('small', {}, w.yomi) : null, h('p', {}, w.mean)),
        w.saved ? h('span', { class: 'vb-muted' }, '保存しました') : button('言葉帳へ', async () => {
            try { await app.api('wordSave', { sessionId: s.id, index: i }); renderPractice(app, { keep: true }); } catch (error) { toast(error.message, 'error'); }
        }, 'secondary-button')))));
}

const noteOf = read => (!read ? null : read.by === 'self' ? `点検 ${read.ok}/${read.of}` : `伝わり度 ${percent(read.v)}`);

function compareStage(app, s) {
    const c = s.compare;
    const share = s.shareable ? h('input', { type: 'checkbox', id: 'vb-share' }) : null;
    app.run(headOf(app, s, 2),
        s.second && s.second.read && !s.second.read.p && s.second.read.by === 'ai' ? h('p', { class: 'vb-change' }, '伝わり度 ', h('b', {}, percent(s.first.read.v)), ' → ', h('strong', {}, percent(s.second.read.v))) : null,
        s.second && s.second.read && s.second.read.p ? reactionOf(s, s.second.read, '2回目の読み手の反応') : null,
        h('div', { class: 'vb-letters' }, letter('1回目', s.first.text, noteOf(s.first.read)), s.second ? letter('2回目', s.second.text, noteOf(s.second.read)) : null, h('div', { class: 'is-model' }, letter('見本', c.model))),
        h('p', {}, '見本は一例です。自分の文に無かった工夫を1つ見つけてください。'),
        c.needs ? h('p', { class: 'vb-note' }, h('b', {}, '1つに決めるのに要ること: '), c.needs.join('、')) : null,
        c.near ? h('p', { class: 'vb-note' }, h('b', {}, `紛れやすい「${c.near.word}」`), `は、${c.near.mean}。`) : null,
        c.rows ? rowsTable(s, c.rows) : null,
        c.coach ? h('section', { class: 'vb-coach' }, h('p', {}, h('b', {}, 'よくなった所'), c.coach.good), h('p', {}, h('b', {}, '次に試すこと'), c.coach.next)) : null,
        wordCards(app, s),
        share ? h('div', { class: 'vb-share' }, share, h('label', { for: 'vb-share' }, 'この文を、ほかの人にも読んでもらう', h('small', {}, '名前は出しません。どれのことか当ててもらい、何人に伝わったかが分かります。'))) : null,
        h('div', { class: 'vb-actions' }, button('練習を終える', async () => {
            try {
                const { result, ratePaid } = await app.api('finish', { sessionId: s.id, share: Boolean(share && share.checked) });
                dropDraft(s.id);
                resultView(app, result, ratePaid);
            } catch (error) { toast(error.message, 'error'); await app.reload().catch(() => null); renderPractice(app); }
        })));
}

// ---------------------------------------------------------------
// 8. 結果
// ---------------------------------------------------------------
function resultView(app, r, ratePaid) {
    const { data } = app;
    const next = data.exercises.find(e => e.key === data.plan.ex);
    const now = r.v2 ?? r.v1;
    const xp = r.xp.reduce((a, x) => a + x.amount, 0);
    app.run(h('div', { class: 'vb-result' },
        h('h2', { tabindex: -1 }, '練習を終えました'),
        r.before != null && r.by === 'ai' ? h('p', { class: 'vb-change' }, '前にやったとき ', h('b', {}, percent(r.before)), ' → 今回の1回目 ', h('strong', {}, percent(r.v1))) : r.by === 'ai' ? h('p', { class: 'vb-change' }, '伝わり度 ', h('strong', {}, percent(now))) : null,
        r.moved ? h('p', { class: 'vb-note' }, r.moved > 0 ? `よく伝わる回が続いたので、次から「${levelName(data, r.ex)}」になります。` : `次から「${levelName(data, r.ex)}」に下げて、型を固めます。`) : null,
        h('ul', { class: 'vb-gains' },
            xp ? r.xp.map(x => h('li', {}, data.labels.xp[x.key], h('b', {}, `+${x.amount} XP`))) : h('li', {}, '今日の練習の XP は、もう上限です'),
            ratePaid ? h('li', {}, 'レート', h('b', {}, `+${fmt(ratePaid)}`)) : null,
            h('li', {}, '今週', h('b', {}, `${data.week.sessions} / ${data.goal}回`))),
        h('div', { class: 'vb-actions' }, button('ホームへ', async () => app.home()), button(`続けて「${next.label}」`, () => startPractice(app), 'secondary-button'))));
}

const levelName = (data, ex) => data.exercises.find(e => e.key === ex).levelLabel;

// ---------------------------------------------------------------
// 9. 入口
// ---------------------------------------------------------------
const STAGES = { write: writeStage, check: checkStage, fix: fixStage, compare: compareStage };

/** いまの段を描く。keep なら画面の位置をそのままにする */
export function renderPractice(app, { keep = false } = {}) {
    const s = app.data.current;
    if (!s) { app.home(); return; }
    const y = window.scrollY;
    STAGES[s.stage](app, s);
    if (keep) window.scrollTo({ top: y });
}

export async function startPractice(app, ex = '') {
    try { await app.api('start', { ex }); } catch (error) { toast(error.message, 'error'); await app.reload().catch(() => null); }
    renderPractice(app);
}
