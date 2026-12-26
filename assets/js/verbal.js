// 言語化 (65.0〜) の画面の入口とホーム。ルールと計算は functions/verbal.js、設計書は docs/verbal-design.md。
//   練習の流れは verbal-practice.js、読み手役と言葉クイズは verbal-play.js、図やグラフは verbal-parts.js

import { $, callStudy, dateText, fill, fmt, h, percent, studyUser, toast } from './study-ui.js?v=65.0';
import { bottleSvg, meter, powerChart } from './verbal-parts.js?v=65.0';
import { startReading, startQuiz } from './verbal-play.js?v=65.0';
import { renderPractice, startPractice } from './verbal-practice.js?v=65.0';

const POWER_MAX = 3000;
const SEALS = { figure: '図', feeling: '心', summary: '要', opinion: '論', explain: '説' };
const CHART_MIN = 3;

const app = {
    data: null,
    /** サーバーを呼び、返ってきた画面全体の状態で data を置き換える */
    async api(action, body) {
        const json = await callStudy('verbal', action, body);
        // posts (自分が出した文) は要るときだけ返るので、前のものを残す
        app.data = { ...json, posts: json.posts || (app.data && app.data.posts) || [] };
        return json;
    },
    reload: () => app.api('status'),
    /** 練習中の画面を出す。見出しへ移して、読み上げと画面の位置をそろえる */
    run(...nodes) {
        show('run');
        fill($('vb-run'), nodes);
        window.scrollTo({ top: 0 });
        const head = $('vb-run').querySelector('h2');
        if (head) head.focus({ preventScroll: true });
    },
    home() {
        renderHome();
        show('home');
        window.scrollTo({ top: 0 });
    }
};

function show(view) {
    $('vb-loading').hidden = true;
    ['guest', 'home', 'run'].forEach(v => { $(`vb-${v}`).hidden = v !== view; });
}

/** ホームの中の操作。失敗したら知らせるだけ */
async function act(action, body, done = '') {
    try {
        await app.api(action, body);
        if (done) toast(done);
        renderHome();
        return true;
    } catch (error) {
        toast(error.message, 'error');
        return false;
    }
}

const labelOf = ex => (app.data.exercises.find(e => e.key === ex) || { label: ex }).label;
const seal = ex => h('span', { class: 'vb-seal', 'aria-hidden': 'true' }, SEALS[ex] || '');
const linkButton = (label, onclick) => h('button', { type: 'button', class: 'vb-link', onclick }, label);
const goButton = (label, onclick, cls = '') => h('button', { type: 'button', class: `action-button w-auto ${cls}`, onclick }, label);

// ---------------------------------------------------------------
// 今日の練習
// ---------------------------------------------------------------
function renderToday() {
    const { current, exercises, plan, xpLeft, sessionsTotal, rate } = app.data;
    if (current) {
        fill($('vb-today'), h('p', { class: 'vb-eyebrow' }, '途中の練習があります'), h('h2', {}, labelOf(current.ex)),
            h('div', { class: 'vb-actions' }, goButton('続きから', () => renderPractice(app), 'vb-go'), linkButton('やめて新しく始める', () => act('abandon')), seal(current.ex)));
        return;
    }
    const e = exercises.find(x => x.key === plan.ex);
    fill($('vb-today'), h('p', { class: 'vb-eyebrow' }, plan.why), h('h2', {}, e.label), h('p', { class: 'vb-aim' }, e.aim),
        h('p', { class: 'vb-muted' }, `${e.levelLabel}・約${e.minutes}分・`, xpLeft.session ? `書き直すと 40 XP (レート ${40 * rate.perXp})。今日あと${xpLeft.session}回` : '今日の XP は上限です (練習はできます)'),
        h('div', { class: 'vb-actions' }, goButton('始める', () => startPractice(app), 'vb-go'), seal(e.key)),
        sessionsTotal ? null : h('p', { class: 'vb-note' }, '書く → 読み手がどう受け取ったかを見る → 書き直す、の順に進みます。'),
        h('details', { class: 'vb-details' }, h('summary', {}, 'ほかの練習を選ぶ'), h('ul', { class: 'vb-menu' }, exercises.filter(x => x.key !== e.key).map(x => h('li', {},
            h('button', { type: 'button', onclick: () => startPractice(app, x.key) }, seal(x.key), h('b', {}, x.label), h('small', {}, `${x.levelLabel}・約${x.minutes}分`)))))));
}

// ---------------------------------------------------------------
// 言語化力
// ---------------------------------------------------------------
function renderPower() {
    const { aiEnabled, power, exercises, calib } = app.data;
    const total = power.total != null ? h('p', { class: 'vb-total' }, h('strong', {}, fmt(power.total)), h('span', {}, ` / ${fmt(POWER_MAX)}`))
        : h('p', { class: 'vb-note' }, aiEnabled ? `あと${power.missing}種目を1回ずつやると、言語化力が出ます。` : 'AI の読み手がまだ使えないので、言語化力は測れません。自分で点検しながらの練習はできます。');
    const rows = h('ul', { class: 'vb-skills' }, exercises.map(e => h('li', {}, h('span', { class: 'vb-skill' }, h('b', {}, e.label), h('small', {}, `${e.levelLabel}・${e.n}回`)),
        meter((e.rating || 0) / POWER_MAX, e.rating == null ? '未測定' : fmt(e.rating)))));
    const said = calib.filter(c => c.n);
    fill($('vb-power'), total, rows,
        power.history.length >= CHART_MIN ? powerChart(power.history, labelOf) : null,
        said.length ? h('section', { class: 'vb-calib' }, h('h3', {}, '予想と、実際に伝わった回数'), h('ul', {}, said.map(c => h('li', {}, `「${c.label}」と思った ${c.n}回のうち `, h('b', {}, `${c.ok}回`)))),
            h('p', { class: 'vb-muted' }, '伝わり度75%以上を「伝わった」と数えます。')) : null);
}

// ---------------------------------------------------------------
// 読み手・言葉
// ---------------------------------------------------------------
function postItem(p) {
    const state = p.hidden ? '報告があったので、もう出していません' : p.reads ? `${p.reads}人が読み、${p.hits}人に伝わりました${p.undecided ? ` (決められなかった人 ${p.undecided}人)` : ''}` : 'まだだれも読んでいません';
    return h('li', {}, h('div', {}, h('p', {}, p.text), h('small', {}, `${labelOf(p.ex)}・${dateText(p.at)}・${state}`)),
        linkButton('取り下げる', () => { if (window.confirm('この文を取り下げますか?')) act('postDelete', { id: p.id }, '取り下げました。'); }));
}

function renderReader() {
    const { reading, xpLeft, posts } = app.data;
    fill($('vb-reader'), h('p', {}, '届いた文を3つ読んで、何のことかを当てます。読む側に回ると、何を書けば伝わるかが分かります。'),
        h('p', { class: 'vb-muted' }, `約2分・${xpLeft.read ? `10 XP。今日あと${xpLeft.read}回` : '今日の XP は上限です'}`),
        h('div', { class: 'vb-actions' }, goButton(reading.current && reading.current.results.length ? '続きを読む' : '読んでみる', () => startReading(app), 'secondary-button')),
        posts.length ? h('details', { class: 'vb-details' }, h('summary', {}, `読んでもらっている文 (${posts.length})`), h('ul', { class: 'vb-list' }, posts.map(postItem))) : null);
}

function renderWords() {
    const { quiz, xpLeft, words } = app.data;
    fill($('vb-quiz'), h('p', {}, '意味と場面を見て、ぴったりの言葉を思い出します (5問)。'),
        h('p', { class: 'vb-muted' }, `約2分・復習の時期 ${quiz.due}語・${xpLeft.quiz ? `1問 2 XP。今日あと${xpLeft.quiz}回` : '今日の XP は上限です'}`),
        h('div', { class: 'vb-actions' }, goButton(quiz.current && quiz.current.results.length ? '続きから' : 'クイズを始める', () => startQuiz(app), 'secondary-button')));
    $('vb-word-count').textContent = `言葉帳 (${words.length})`;
    fill($('vb-words'), words.length ? words.map(w => h('li', {}, h('div', {}, h('b', {}, w.word), w.yomi ? h('small', {}, ` ${w.yomi}`) : null, h('p', {}, w.mean)),
        linkButton('消す', () => { if (window.confirm(`「${w.word}」を言葉帳から消しますか?`)) act('wordDelete', { id: w.id }); }))) : h('li', { class: 'vb-muted' }, 'まだありません。練習のあとに出る言葉か、下の欄から入れられます。'));
}

// ---------------------------------------------------------------
// 続けた記録・設定
// ---------------------------------------------------------------
function renderProgress() {
    const { week, weeks, goal, level, rate, xpLog, labels } = app.data;
    const past = weeks.slice(-7).map(w => h('li', { class: w.sessions >= w.goal ? 'is-ok' : '' }, h('span', { class: 'vb-coin' }, w.sessions), h('small', {}, dateText(w.key))));
    fill($('vb-progress'), h('ol', { class: 'vb-weeks', 'aria-label': '週ごとの練習の回数' }, past, h('li', { class: `is-now ${week.sessions >= goal ? 'is-ok' : ''}` }, h('span', { class: 'vb-coin' }, week.sessions), h('small', {}, '今週'))),
        h('p', {}, week.sessions >= goal ? `今週の目標 (${goal}回) に届きました。` : `今週はあと${goal - week.sessions}回で目標 (+50 XP)。`),
        h('p', { class: 'vb-level' }, h('b', {}, `Lv ${level.level}`), meter(level.into / level.need, `あと ${fmt(level.need - level.into)} XP`)),
        h('p', { class: 'vb-muted' }, `今日もらったレート ${fmt(rate.paid)} / ${fmt(rate.cap)} (英会話と合わせて)`),
        xpLog.length ? h('details', { class: 'vb-details' }, h('summary', {}, '最近の XP'), h('ul', { class: 'vb-plain' }, xpLog.slice(0, 8).map(x => h('li', {}, `${dateText(x.at)} ${labels.xp[x.key] || x.key} +${x.amount}`)))) : null);
}

function logItem(l) {
    const score = l.by === 'self' ? '自分で点検' : `伝わり度 ${percent(l.v1)}${l.v2 != null ? ` → ${percent(l.v2)}` : ''}`;
    const head = [h('b', {}, l.title), h('small', {}, `${dateText(l.at)}・${labelOf(l.ex)}・${score}${l.kind === 'new' ? '' : '・もう一度'}`)];
    return h('li', {}, l.text ? h('details', {}, h('summary', {}, head), h('p', {}, l.text)) : h('div', { class: 'vb-log-row' }, head));
}

function renderLog() {
    const { log } = app.data;
    fill($('vb-log'), log.length ? log.map(logItem) : h('li', { class: 'vb-muted' }, 'まだありません。'));
}

function renderSettings() {
    const { goal, aiEnabled, aiLeft } = app.data;
    $('vb-goal').value = goal;
    $('vb-ai').textContent = aiEnabled ? `AI の読み手: 使えます (今日あと${aiLeft}回)。` : 'AI の読み手: まだ使えません。自分で点検する形で進みます。';
}

function renderHome() {
    [renderToday, renderPower, renderReader, renderWords, renderProgress, renderLog, renderSettings].forEach(f => f());
}

// ---------------------------------------------------------------
// 起動
// ---------------------------------------------------------------
function bindForms() {
    const word = $('vb-word-form');
    word.addEventListener('submit', async e => {
        e.preventDefault();
        const entry = Object.fromEntries(new FormData(word).entries());
        if (await act('wordSave', { word: entry }, `「${entry.word.trim()}」を入れました。`)) word.reset();
    });
    $('vb-settings').addEventListener('submit', e => {
        e.preventDefault();
        act('settings', { weeklyGoal: Number($('vb-goal').value) }, '保存しました。');
    });
}

async function load() {
    const box = $('vb-loading');
    box.textContent = '読み込み中…';
    try {
        await studyUser();
        await app.reload();
        app.home();
    } catch (error) {
        if (error.status === 401) show('guest');
        else fill(box, h('span', {}, `読み込めませんでした。${error.message}`), goButton('もう一度読み込む', load));
    }
}

$('vb-float').append(bottleSvg());
bindForms();
load();
