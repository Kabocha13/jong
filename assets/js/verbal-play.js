// 言語化 (65.0〜) の短い練習: 読み手になる (3つ読んで当てる)・言葉クイズ (5問)

import { h, toast } from './study-ui.js?v=65.0';
import { letter, sixGrid } from './verbal-parts.js?v=65.0';

const HINT_MS = 10000;
const GIVE_UP_MS = 20000;

const headOf = (title, now, of, onquit) => h('div', { class: 'vb-run-head' }, h('div', { class: 'vb-run-title' }, h('h2', { tabindex: -1 }, title), h('span', { class: 'vb-tag' }, `${now} / ${of}`)), h('button', { type: 'button', class: 'vb-link vb-quit', onclick: onquit }, 'やめる'));
const main = (label, onclick, cls = '') => h('button', { type: 'button', class: `action-button w-auto ${cls}`, onclick }, label);

/** 失敗を知らせてホームへ戻る (途中の回が消えていることがあるので、状態を取り直す) */
async function giveUp(app, error) {
    toast(error.message, 'error');
    await app.reload().catch(() => null);
    app.home();
}

// ---------------------------------------------------------------
// 1. 読み手になる
// ---------------------------------------------------------------
const UNDECIDED = 6;

export async function startReading(app) {
    try {
        if (!app.data.reading.current) await app.api('readStart');
        readItem(app, app.data.reading.current);
    } catch (error) { await giveUp(app, error); }
}

function readItem(app, r) {
    const i = r.results.length;
    const it = r.items[i];
    let pick = null;
    const decide = main('これに決める', async () => {
        decide.disabled = true;
        try {
            const { answer, ratePaid } = await app.api('readAnswer', { readingId: r.id, index: i, pick });
            readAnswer(app, r, i, it, answer, ratePaid);
        } catch (error) { await giveUp(app, error); }
    });
    decide.disabled = true;
    const onpick = n => { pick = n; decide.disabled = false; };
    app.run(headOf('読み手になる', i + 1, r.items.length, () => app.home()),
        h('p', {}, it.ex === 'figure' ? 'この文が伝えているのは、どの図形ですか?' : 'この文を書いた人は、どの気持ちですか?'),
        letter(it.src === 'post' ? 'ほかの人の文' : '届いた文', it.text),
        h('div', { role: 'radiogroup', 'aria-label': 'この文が指しているもの' }, sixGrid({ items: it.items, words: it.words, onpick }),
            h('label', { class: 'vb-cell vb-pick vb-undecided' }, h('input', { type: 'radio', name: 'vb-pick', value: UNDECIDED, onchange: () => onpick(UNDECIDED) }), h('span', {}, 'この文だけでは、1つに決められない'))),
        h('div', { class: 'vb-actions' }, decide));
}

/** 答え合わせの一言。作った文の半分は、わざと特徴を1つ抜いてある */
function verdictOf(it, a) {
    const undecided = a.pick === UNDECIDED;
    if (a.lack) return [a.ok ? 'そのとおり、決められません。' : '実は、この文だけでは決められません。', `「${a.lack}」が書かれていないので、${a.fits.length}つに当てはまります。`];
    if (a.ok) return ['当たりです。', it.src === 'post' ? 'この文は、あなたに伝わりました。' : '1つに決めるのに要ることが、ぜんぶ書いてありました。'];
    if (undecided) return [it.src === 'post' ? '書いた人が伝えたかったのは、印のついたものです。' : 'この文だけで決められました。', '決め手になる言葉があったか、もう一度読んでみてください。'];
    return ['ちがいました。', '何が書いてあれば正解を選べたか、考えてみてください。'];
}

function readAnswer(app, r, i, it, a, ratePaid) {
    const [head, body] = verdictOf(it, a);
    const fits = a.fits || [a.target];
    const score = a.done ? [...r.results, a].filter(x => x.ok).length : 0;
    app.run(headOf('読み手になる', i + 1, r.items.length, () => app.home()),
        h('p', { class: `vb-verdict ${a.ok ? 'is-ok' : ''}` }, h('strong', {}, head), ' ', body),
        letter(it.src === 'post' ? 'ほかの人の文' : '届いた文', it.text),
        sixGrid({ items: it.items, words: it.words, cell: k => ({ cls: `${fits.includes(k) ? 'is-target' : ''} ${k === a.pick ? 'is-top' : ''}`, flag: fits.includes(k) ? (a.lack ? '当てはまる' : '正解') : k === a.pick ? 'あなたの答え' : null }) }),
        a.done ? h('p', { class: 'vb-note' }, h('b', {}, `${r.items.length}つのうち${score}つ当たり${a.xp ? ` (+${a.xp} XP${ratePaid ? `・レート +${ratePaid}` : ''})` : ''}。`), 'いま迷った所は、自分の文でも抜けやすい所です。') : null,
        h('div', { class: 'vb-actions' }, a.done ? main('ホームへ', () => app.home()) : main('次の文へ', () => readItem(app, app.data.reading.current)),
            it.src === 'post' ? h('button', { type: 'button', class: 'vb-link', onclick: e => report(app, it.postId, e.target) }, 'この文を報告する') : null));
}

async function report(app, postId, link) {
    if (!window.confirm('読む人が困る内容として報告しますか? この文は、だれにも出なくなります。')) return;
    link.disabled = true;
    try { await app.api('readReport', { postId }); toast('報告しました。この文はもう出ません。'); } catch (error) { link.disabled = false; toast(error.message, 'error'); }
}

// ---------------------------------------------------------------
// 2. 言葉クイズ
//   思い出せないまま長く粘ると、次も思い出しにくくなる。10秒で手がかりを出し、20秒で答えを見るようにすすめる
// ---------------------------------------------------------------
export async function startQuiz(app) {
    try {
        if (!app.data.quiz.current) await app.api('quizStart');
        quizItem(app, app.data.quiz.current);
    } catch (error) { await giveUp(app, error); }
}

/** ＿＿ の所を空欄として見せる */
const sceneNodes = scene => scene.split('＿＿').flatMap((part, i) => (i ? [h('span', { class: 'vb-blank', role: 'img', 'aria-label': '空欄' }), part] : [part]));

function quizItem(app, q) {
    const i = q.results.length;
    const it = q.items[i];
    const hint = h('p', { class: 'vb-quiz-hint', role: 'status' });
    const input = h('input', { type: 'text', id: 'vb-quiz-input', maxlength: 40, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
    const reveal = h('button', { type: 'button', class: 'action-button w-auto secondary-button', onclick: () => answer('') }, '出てこない');
    const send = h('button', { type: 'submit', class: 'action-button w-auto' }, '答える');
    const timers = [
        setTimeout(() => { hint.textContent = `手がかり: 「${it.head}」で始まる${it.length}文字`; }, HINT_MS),
        setTimeout(() => { hint.textContent = `手がかり: 「${it.head}」で始まる${it.length}文字。粘るより、答えを見るほうが次に思い出せます。`; reveal.classList.remove('secondary-button'); }, GIVE_UP_MS)
    ];
    const stop = () => timers.forEach(clearTimeout);
    async function answer(text) {
        stop();
        [send, reveal, input].forEach(el => { el.disabled = true; });
        try {
            const { answer: a, ratePaid } = await app.api('quizAnswer', { quizId: q.id, index: i, answer: text });
            quizAnswer(app, q, i, it, a, ratePaid);
        } catch (error) { await giveUp(app, error); }
    }
    app.run(headOf('言葉クイズ', i + 1, q.items.length, () => { stop(); app.home(); }),
        h('p', { class: 'vb-quiz-mean' }, it.mean),
        it.scene ? h('p', { class: 'vb-quiz-scene' }, sceneNodes(it.scene)) : null,
        h('form', { class: 'vb-quiz-form', onsubmit: e => { e.preventDefault(); if (input.value.trim()) answer(input.value); } },
            h('label', { for: 'vb-quiz-input' }, 'この意味の言葉 (読みだけでもかまいません)'), input, hint, h('div', { class: 'vb-actions' }, send, reveal)));
    input.focus({ preventScroll: true });
}

function quizAnswer(app, q, i, it, a, ratePaid) {
    const last = i + 1 >= q.items.length;
    const head = { ok: '正解です。', other: '別の言葉として数えました。次の日以降に、もう一度出します。', miss: a.answer ? 'ちがう言葉でした。' : '答えを声に出して読んでください。' }[a.ok];
    const next = last ? () => quizResult(app, q, [...q.results, a]) : () => quizItem(app, app.data.quiz.current);
    app.run(headOf('言葉クイズ', i + 1, q.items.length, () => app.home()),
        h('p', { class: `vb-verdict ${a.ok === 'ok' ? 'is-ok' : ''}` }, h('strong', {}, head), a.xp ? ` +${a.xp} XP${ratePaid ? `・レート +${ratePaid}` : ''}` : ''),
        h('p', { class: 'vb-quiz-word' }, h('b', {}, a.word), a.yomi && a.yomi !== a.word ? h('small', {}, a.yomi) : null),
        h('p', {}, it.mean),
        it.scene ? h('p', { class: 'vb-quiz-scene' }, it.scene.split('＿＿').flatMap((part, k) => (k ? [h('b', {}, a.word), part] : [part]))) : null,
        a.ok === 'miss' && a.answer ? h('p', { class: 'vb-muted' }, `あなたの答え: ${a.answer} `, h('button', {
            type: 'button', class: 'vb-link', onclick: async e => {
                e.target.disabled = true;
                try { quizAnswer(app, q, i, it, (await app.api('quizOther', { quizId: q.id, index: i })).answer, 0); } catch (error) { toast(error.message, 'error'); }
            }
        }, '同じ意味の、別の言葉だった')) : null,
        h('div', { class: 'vb-actions' }, main(last ? '結果へ' : '次へ', next)));
}

function quizResult(app, q, results) {
    const ok = results.filter(r => r.ok === 'ok').length;
    app.run(h('div', { class: 'vb-result' }, h('h2', { tabindex: -1 }, `${results.length}問中 ${ok}問 思い出せました`),
        h('ul', { class: 'vb-gains' }, results.map(r => h('li', {}, r.word, h('b', {}, { ok: '○', other: '別の言葉', miss: '次もう一度' }[r.ok])))),
        h('p', { class: 'vb-muted' }, '思い出せた言葉は、1日・3日・7日・21日と間を空けて、また出ます。'),
        h('div', { class: 'vb-actions' }, main('ホームへ', () => app.home()), main('もう5問', () => startQuiz(app), 'secondary-button'))));
}
