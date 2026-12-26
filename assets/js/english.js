// 英語タブ (64.0〜) の画面。ルールと計算は functions/english.js、設計書は docs/english-design.md。
//   1セッション (15〜20分): [冒頭の短い復習 1分] → 準備1分 → 同じ話を3回 (時間を短くしながら) → 事後フィードバック → ロールプレイ4分 → 結果
//   測定 (転移テスト・保持テスト・基準録音) は準備1分 (保持テストは無し) → 2分
//   ユーザーが入れた文字や文字起こしは textContent でだけ画面に出す (innerHTML は使わない)

import { analyzeFrames, primeSpeech, recordingSupported, speak, speechRecognitionSupported, startRecording } from './english-audio.js?v=65.0';

const $ = id => document.getElementById(id);

function h(tag, attrs = {}, ...children) {
    const el = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => {
        if (v == null || v === false) return;
        if (k === 'class') el.className = v;
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else if (k === 'dataset') Object.assign(el.dataset, v);
        else el.setAttribute(k, v === true ? '' : v);
    });
    children.flat(Infinity).forEach(c => {
        if (c == null || c === false) return;
        el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    });
    return el;
}

function clear(el, ...children) {
    el.replaceChildren(...children.flat(Infinity).filter(c => c != null && c !== false).map(c => (c instanceof Node ? c : document.createTextNode(String(c)))));
}

const fmt = n => (n == null ? '—' : Math.round(n).toLocaleString('ja-JP'));
const signed = n => (n > 0 ? `+${n}` : `${n}`);
const sec = s => (s >= 60 ? `${Math.floor(s / 60)}分${s % 60 ? `${s % 60}秒` : ''}` : `${s}秒`);
const stars = n => '★'.repeat(n) + '☆'.repeat(Math.max(0, 5 - n));
const sleep = ms => new Promise(r => setTimeout(r, ms));

const INVALID = {
    short: '規定時間の80%未満だったので、測定としては無効です。',
    noise: '雑音が大きく、測定としては無効です (静かな場所でもう一度)。',
    silent: '声がほとんど拾えませんでした。マイクを確認してください。'
};

let data = null;

// ---------------------------------------------------------------
// API
// ---------------------------------------------------------------
async function api(action, body = {}) {
    const token = await getFirebaseIdToken();
    if (!token) throw Object.assign(new Error('ログインが必要です。'), { status: 401 });
    const res = await fetch(`${getFunctionsBaseUrl()}/english`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action, ...body })
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.status !== 'success') throw Object.assign(new Error(json.message || `通信に失敗しました (${res.status})`), { status: res.status });
    if (json.ratings) data = { ...(data || {}), ...json };
    return json;
}

function toast(message, type = 'info') {
    if (typeof showToast === 'function') showToast(message, type);
    else console.warn(message);
}

// ---------------------------------------------------------------
// ホーム
// ---------------------------------------------------------------
function show(view) {
    $('en-loading').hidden = true;
    $('en-guest').hidden = view !== 'guest';
    $('en-home').hidden = view !== 'home';
    $('en-run').hidden = view !== 'run';
    if (view === 'run') window.scrollTo({ top: 0 });
}

function renderHome() {
    renderPlan();
    renderRate();
    renderLevel();
    renderAdapt();
    renderPhrases();
    renderTasks();
    renderRecords();
    renderSettings();
    show('home');
}

function taskLine(task) {
    if (!task) return null;
    return h('span', { class: 'en-task-line' }, h('b', {}, task.title), ' ', h('small', {}, `${task.sceneLabel}・${task.tierLabel}`));
}

function renderPlan() {
    const p = data.plan;
    const box = $('en-plan');
    const items = [];
    if (data.current) {
        items.push(h('p', { class: 'en-warn' }, '途中のセッションがあります。続きからは再開できないので、やめて始め直してください。'),
            h('button', { type: 'button', class: 'action-button secondary-button w-auto', onclick: async () => { await api('abandon', {}); renderHome(); } }, '途中のセッションをやめる'));
    }
    p.notes.forEach(n => items.push(h('p', { class: 'en-note' }, n)));
    const steps = h('ol', { class: 'en-plan-steps' });
    if (p.measure) steps.append(h('li', {}, h('b', {}, p.measure.label), ' ', p.measure.tasks.map(t => t.title).join(' ／ '), h('small', {}, p.measure.kind === 'retention' ? ' 準備なし・2分' : p.measure.tasks.length > 1 ? ' 各 準備1分・2分' : ' 準備1分・2分')));
    if (p.session) {
        if (p.session.warmup) steps.append(h('li', {}, h('b', {}, '短い復習'), ' 前に練習した話題を準備なしで1分'));
        steps.append(h('li', {}, h('b', {}, p.session.review ? '反復セット (復習)' : '反復セット (新しい話題)'), ' ', taskLine(p.session.task),
            h('small', {}, ` 準備1分 → ${p.durations.map(sec).join(' / ')} → フィードバック → ロールプレイ4分`)));
    }
    if (data.drill) steps.prepend(h('li', {}, h('b', {}, '発音の1分練習'), ` ${data.drill.word}`));
    items.push(steps);
    const go = h('button', { type: 'button', class: 'action-button en-go', disabled: !(p.measure || p.session) || !recordingSupported(), onclick: () => { primeSpeech(); runToday(); } },
        p.measure ? '測定から始める' : '練習を始める');
    items.push(go);
    if (data.aiEnabled && data.chat) items.push(h('div', { class: 'en-short' },
        h('button', { type: 'button', class: 'action-button secondary-button w-auto', onclick: () => { primeSpeech(); runChat(); } }, '3分の会話 (AI)'),
        h('small', {}, ` 短い雑談。誤りは AI が言い直して返し、クイズにも入ります${data.chat.xpLeft ? `・XP が付くのは今日あと${data.chat.xpLeft}回` : ''}`)));
    if (!recordingSupported()) items.push(h('p', { class: 'en-warn' }, 'この端末・ブラウザでは録音ができません。Safari か Chrome の最新版で開いてください (アプリの場合は最新版に更新してください)。'));
    const goal = data.goal;
    items.push(h('p', { class: 'en-week' }, `今週 ${data.week.sessions} / ${goal} 回`, data.week.bonus ? ' (達成 +50 XP)' : '', data.week.transferDone ? '・転移テスト済み' : ''));
    clear(box, items);
}

function renderRate() {
    const box = $('en-rate');
    const last = data.history.length >= 2 ? data.history[data.history.length - 1].total - data.history[data.history.length - 2].total : null;
    const subs = Object.keys(data.labels.subs).map(k => {
        const v = data.ratings[k];
        return h('div', { class: 'en-sub' },
            h('span', { class: 'en-sub-label' }, data.labels.subs[k], h('small', {}, ` ×${data.weights[k]}`)),
            h('span', { class: 'en-bar' }, h('i', { style: `width:${v == null ? 0 : Math.min(100, v / 30)}%` })),
            h('span', { class: 'en-sub-value' }, v == null ? (data.aiEnabled || k !== 'accuracy' ? '未測定' : 'AI未設定') : fmt(v)));
    });
    clear(box,
        h('p', { class: 'en-total' }, h('strong', {}, data.total == null ? '未測定' : fmt(data.total)), last != null && data.total != null ? h('span', { class: last >= 0 ? 'en-up' : 'en-down' }, ` (${signed(last)})`) : null,
            h('small', {}, ' / 3000')),
        h('div', { class: 'en-subs' }, subs));
    renderChart();
}

/** 12週間の移動平均の折れ線 (主役) と、1回ごとの点 (薄く) */
function renderChart() {
    const box = $('en-chart');
    const pts = data.history.filter(x => x.total != null).map(x => ({ t: Date.parse(x.at), v: x.total }));
    if (pts.length < 3) { clear(box, h('p', { class: 'en-muted' }, '測定が3回たまると、12週間の移動平均の推移が出ます。1回の上下ではなく傾きを見てください。')); return; }
    const W = 640; const H = 220; const P = 30;
    const t0 = pts[0].t; const t1 = Math.max(pts[pts.length - 1].t, t0 + 7 * 86400000);
    const vs = pts.map(p => p.v);
    const lo = Math.max(0, Math.floor((Math.min(...vs) - 100) / 100) * 100);
    const hi = Math.min(3000, Math.ceil((Math.max(...vs) + 100) / 100) * 100);
    const x = t => P + ((t - t0) / (t1 - t0)) * (W - P * 2);
    const y = v => H - P - ((v - lo) / Math.max(1, hi - lo)) * (H - P * 2);
    const avg = pts.map(p => {
        const win = pts.filter(q => q.t <= p.t && q.t > p.t - 84 * 86400000);
        return { t: p.t, v: win.reduce((a, b) => a + b.v, 0) / win.length };
    });
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('role', 'img');
    const add = (tag, attrs) => { const el = document.createElementNS(ns, tag); Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v)); svg.append(el); return el; };
    [lo, Math.round((lo + hi) / 2), hi].forEach(v => {
        add('line', { x1: P, x2: W - P, y1: y(v), y2: y(v), class: 'en-grid' });
        add('text', { x: 2, y: y(v) + 4, class: 'en-axis' }).textContent = v;
    });
    pts.forEach(p => add('circle', { cx: x(p.t), cy: y(p.v), r: 3, class: 'en-dot' }));
    add('polyline', { points: avg.map(p => `${x(p.t)},${y(p.v)}`).join(' '), class: 'en-line' });
    const lastAvg = avg[avg.length - 1];
    add('text', { x: Math.min(W - 60, x(lastAvg.t) + 6), y: y(lastAvg.v) - 6, class: 'en-axis en-axis-strong' }).textContent = Math.round(lastAvg.v);
    clear(box, svg, h('p', { class: 'en-muted' }, '線 = 12週間の移動平均、点 = 1回ごとの測定'));
}

function renderLevel() {
    const lv = data.level;
    const scenes = Object.entries(data.scenes).map(([k, v]) => h('li', {}, h('b', {}, data.labels.scenes[k]), ` レベル${v.level}`, h('small', {}, ` 星 ${v.stars}・話題 ${v.tasks}`)));
    const log = data.xpLog.slice(0, 6).map(x => h('li', {}, `${data.labels.xp[x.key] || x.key} +${x.amount}`));
    const goals = (data.weeks || []).slice(-8).map(w => h('span', { class: `en-wk ${w.sessions >= w.goal ? 'ok' : ''}`, title: `${w.key}の週 ${w.sessions}/${w.goal}` }, w.sessions));
    clear($('en-level'),
        h('p', { class: 'en-total' }, h('strong', {}, `Lv ${lv.level}`), h('small', {}, ` 次まで ${lv.need - lv.into} XP`)),
        data.rate ? h('p', { class: 'en-rate-today' }, `練習でもらえるレート: 今日 ${fmt(data.rate.paid)} / ${fmt(data.rate.cap)} (言語化と合わせて)`, h('small', {}, ` XP 1 = レート ${data.rate.perXp}。英会話でもらった合計 ${fmt(data.rate.total)}`)) : null,
        h('span', { class: 'en-bar en-bar-xp' }, h('i', { style: `width:${(100 * lv.into) / lv.need}%` })),
        h('p', { class: 'en-muted' }, 'レベルは下がりません。テストは結果ではなく受けたことに XP が付くので、英語力が下がる回でもレベルは進みます。日単位の連続記録は使わず、週の目標で数えます。2週間空いても罰はありません。'),
        h('ul', { class: 'en-scenes' }, scenes),
        goals.length ? h('p', { class: 'en-weeks' }, '最近の週: ', goals) : null,
        log.length ? h('details', { class: 'en-details' }, h('summary', {}, '最近の XP'), h('ul', {}, log)) : null);
}

function renderAdapt() {
    const items = [];
    Object.entries(data.adapt?.reasons || {}).forEach(([k, v]) => items.push(h('li', {}, v)));
    if (data.focus) items.push(h('li', {}, `重点項目: ${data.errorTypes?.[data.focus.type] || data.focus.type} (あと${data.focus.left}セッション)。同じ種類の誤りが3セッション続いたので、フィードバックでこれを優先して見ます。`));
    if (data.drill) items.push(h('li', {}, `発音: 「${data.drill.word}」が3回以上聞き取られませんでした。次回の冒頭で1分練習します。`));
    $('en-adapt-box').hidden = !items.length;
    clear($('en-adapt'), h('ul', {}, items));
}

function renderPhrases() {
    $('en-phrase-count').textContent = `${data.phrases.length} 句`;
    const q = data.quiz || {};
    clear($('en-quiz'), (q.pool ?? data.phrases.length) >= (q.min || 3)
        ? h('div', { class: 'en-quiz-start' },
            h('button', { type: 'button', class: 'action-button w-auto', onclick: () => { primeSpeech(); runQuiz(); } }, '定型句クイズ (5問・2〜3分)'),
            h('small', {}, ` 復習の時期: ${q.due || 0} 問 (定型句 ${data.phrases.length}・直す表現 ${q.fixes || 0})${q.xpLeft ? `・XP が付くのは今日あと${q.xpLeft}回` : '・今日の XP は付きません (練習にはなります)'}`))
        : h('p', { class: 'en-muted' }, `定型句か直す表現 (練習で指摘された誤り) が${q.min || 3}つ以上たまると、クイズができます。`));
    clear($('en-phrases'), data.phrases.slice(0, 80).map(p => h('li', {},
        h('button', { type: 'button', class: 'en-say', 'aria-label': '読み上げる', onclick: () => { primeSpeech(); speak(p.text); } }, '▶'),
        h('span', { class: 'en-phrase-text' }, p.text),
        h('small', {}, p.uses ? ` 別の話題で${p.uses}回使用` : ' 未使用'),
        h('button', { type: 'button', class: 'en-x', 'aria-label': '削除', onclick: async () => { await api('phraseDelete', { text: p.text }); renderPhrases(); } }, '×'))));
}

function renderTasks() {
    const groups = {};
    data.tasks.forEach(t => { (groups[t.scene] = groups[t.scene] || []).push(t); });
    const tier = data.plan.tier;
    clear($('en-tasks'), h('p', { class: 'en-muted' }, `開放中の型: ${Object.entries(data.labels.tiers).filter(([k]) => Number(k) <= tier).map(([, v]) => v).join('・')} (英語力で 描写 → 経験談 600 → 説明 1100 → 意見と理由 1500 → 交渉・説得 1900 の順に開放。最初の4週は経験談まで)`),
        Object.entries(groups).map(([scene, list]) => h('details', { class: 'en-details' },
            h('summary', {}, `${data.labels.scenes[scene]} (${data.scenes[scene]?.stars || 0} 星)`),
            h('ul', { class: 'en-task-list' }, list.map(t => h('li', { class: t.tier > tier ? 'locked' : '' },
                h('span', { class: 'en-stars' }, stars(t.stars)), ' ', t.title, h('small', {}, ` ${data.labels.tiers[t.tier]}`),
                t.nextDue ? h('small', {}, ` 次回 ${new Date(t.nextDue).toLocaleDateString('ja-JP')}`) : null,
                t.custom ? h('button', { type: 'button', class: 'en-x', 'aria-label': '削除', onclick: async () => { if (!confirm('この場面を消しますか?')) return; await api('taskDelete', { id: t.id }); renderTasks(); } }, '×') : null))))));
}

async function audioUrl(path) {
    const storage = typeof getFirebaseStorage === 'function' ? getFirebaseStorage() : null;
    if (!storage) return null;
    try { return await storage.ref(path).getDownloadURL(); } catch (e) { return null; }
}

function renderRecords() {
    const box = $('en-records');
    const log = data.log.slice(0, 12).map(l => h('li', {},
        `${new Date(l.at).toLocaleDateString('ja-JP')} `, h('b', {}, l.mode === 'normal' ? (l.review ? '復習' : '新しい話題') : data.labels.measures[l.mode] || l.mode),
        ` +${l.xp} XP`, l.speed1 && l.speed3 ? ` 速度 ${l.speed1.toFixed(1)} → ${l.speed3.toFixed(1)} 音節/秒` : '',
        l.measured && l.totalAfter != null ? ` 英語力 ${fmt(l.totalAfter)}${l.totalBefore != null ? ` (${signed(l.totalAfter - l.totalBefore)})` : ''}` : ''));
    // 節目 (レベル10ごと) と四半期: 基準録音の初回と最新を並べて聞く
    const base = data.recordings.filter(r => r.kind === 'baseline' || r.kind === 'baselineRepeat');
    const pairs = ['b1', 'b2', 'b3'].map(id => {
        const list = base.filter(r => r.taskId === id);
        return list.length >= 1 ? { id, first: list[0], last: list.length > 1 ? list[list.length - 1] : null } : null;
    }).filter(Boolean);
    const milestone = data.level.level >= 10;
    const compare = pairs.length ? h('details', { class: 'en-details', open: milestone && pairs.some(p => p.last) },
        h('summary', {}, '基準録音の聞き比べ (初回 ↔ 最新)'),
        h('p', { class: 'en-muted' }, 'レベル10ごとと四半期ごとに、同じ話題の初回と今の録音を並べて聞いてください。'),
        pairs.map(p => {
            const row = h('div', { class: 'en-compare' }, h('b', {}, { b1: '自己紹介', b2: '町の説明', b3: '意見' }[p.id]));
            const add = async (rec, label) => { const url = await audioUrl(rec.path); if (url) row.append(h('label', {}, `${label} ${new Date(rec.at).toLocaleDateString('ja-JP')}`, h('audio', { controls: true, preload: 'none', src: url }))); };
            add(p.first, '初回').then(() => p.last && add(p.last, '最新'));
            return row;
        })) : null;
    clear(box, log.length ? h('ul', { class: 'en-log' }, log) : h('p', { class: 'en-muted' }, 'まだ記録がありません。'), compare,
        h('p', { class: 'en-muted' }, '録音は本人だけが聞けます。基準録音以外は180日で消えます。'));
}

function renderSettings() {
    const form = $('en-settings');
    const s = data.settings;
    const inputs = Object.entries(data.labels.scenes).map(([k, label]) => h('label', {}, `${label} `, h('input', { type: 'number', name: k, min: 0, max: 100, step: 5, value: s.scenes[k] }), '%'));
    clear(form,
        h('p', { class: 'en-muted' }, '場面の配分 (新しい話題の出る割合)'), h('div', { class: 'en-scene-inputs' }, inputs),
        h('label', {}, '週の目標 ', h('input', { type: 'number', name: 'weeklyGoal', min: 2, max: 7, value: s.weeklyGoal }), ' 回 (最初の4週は3回まで)'),
        h('button', { type: 'submit', class: 'action-button w-auto' }, '保存'));
    form.onsubmit = async e => {
        e.preventDefault();
        const fd = new FormData(form);
        await api('settings', { scenes: Object.fromEntries(Object.keys(data.labels.scenes).map(k => [k, Number(fd.get(k))])), weeklyGoal: Number(fd.get('weeklyGoal')) });
        toast('保存しました。');
        renderHome();
    };
    $('en-env').textContent = [
        `文字起こし: ${speechRecognitionSupported() ? '使える' : '使えない (音量だけで速度と休止を測ります)'}`,
        `AI (誤りの判定・フィードバック・ロールプレイ): ${data.aiEnabled ? '使える' : '未設定 (本人のチェックと台本のロールプレイで進めます)'}`,
        `換算表 v${data.tableVersion}`
    ].join(' ／ ');
}

// ---------------------------------------------------------------
// 定型句クイズ (設計書 5.7): 日本語 (無ければ頭文字のヒント) を見て英語で言う
// ---------------------------------------------------------------
async function runQuiz() {
    let quiz;
    try { quiz = (await api('quizStart', {})).quiz; } catch (e) { toast(e.message, 'error'); return; }
    let right = 0;
    for (let i = 0; i < quiz.items.length; i += 1) {
        const it = quiz.items[i];
        const r = await quizItem(quiz, i, it);
        if (!r) { await reload(); return; }
        if (r.correct) right += 1;
    }
    await choose([h('p', { class: 'en-step' }, '定型句クイズの結果'),
        h('p', { class: 'en-total' }, h('strong', {}, `${right} / ${quiz.items.length}`), ' 問正解'),
        quiz.xp && right ? h('p', {}, `XP +${right * 2} (レートも付きます)`) : null,
        h('p', { class: 'en-muted' }, '正解した句は間隔を空けて (1・3・7・21日後) また出ます。間違えた句は次のクイズでまた出ます。')], [['ホームへ', 'home']]);
    await reload();
}

function quizItem(quiz, i, it) {
    return new Promise(resolve => {
        const input = h('input', { type: 'text', class: 'en-quiz-input', placeholder: '英語で言う (または入力)', autocapitalize: 'off', spellcheck: 'false' });
        const mic = h('button', { type: 'button', class: 'action-button secondary-button w-auto' }, '🎤 言う');
        const send = h('button', { type: 'button', class: 'action-button w-auto' }, '答える');
        const dunno = h('button', { type: 'button', class: 'en-link' }, 'わからない');
        let rec = null;
        const submit = async (self = null) => {
            if (rec) { rec.cancel(); rec = null; }
            send.disabled = true;
            mic.disabled = true;
            let r;
            try { r = (await api('quizAnswer', { quizId: quiz.id, index: i, answer: input.value, self })).answer; } catch (e) { toast(e.message, 'error'); resolve(null); return; }
            speak(r.text);
            runView(h('p', { class: 'en-step' }, `定型句クイズ ${i + 1}/${quiz.items.length}`),
                h('p', { class: r.correct ? 'en-up' : 'en-down' }, r.correct ? '正解' : 'もう少し'),
                h('p', { class: 'en-quiz-answer' }, h('button', { type: 'button', class: 'en-say', 'aria-label': '読み上げる', onclick: () => { primeSpeech(); speak(r.text); } }, '▶'), ' ', r.text),
                r.answer ? h('p', { class: 'en-muted' }, `あなた: ${r.answer}`) : null,
                r.note ? h('p', { class: 'en-fix-note' }, r.note) : null,
                h('div', { class: 'en-choices' }, h('button', { type: 'button', class: 'action-button w-auto', onclick: () => resolve(r) }, i + 1 < quiz.items.length ? '次へ' : '結果へ')));
        };
        mic.onclick = async () => {
            primeSpeech();
            if (rec) {
                mic.disabled = true;
                const out = await rec.stop();
                rec = null;
                mic.textContent = '🎤 言う';
                mic.disabled = false;
                input.value = out.transcript || input.value;
                if (!out.transcript && !speechRecognitionSupported()) toast('この端末では文字起こしができません。入力するか、答えを見て自分で判定してください。');
                return;
            }
            try { rec = await startRecording({ onTranscript: t => { input.value = t; } }); mic.textContent = '■ 止める'; } catch (e) { toast('マイクを使えませんでした。入力で答えてください。', 'error'); }
        };
        send.onclick = () => { if (input.value.trim()) submit(); else toast('答えを言うか入力してください。'); };
        dunno.onclick = () => submit(false);
        runView(h('p', { class: 'en-step' }, `定型句クイズ ${i + 1}/${quiz.items.length}`),
            ...(it.kind === 'fix'
                ? [h('p', { class: 'en-muted' }, '前に言った文を、正しく言い直してください。'), h('p', { class: 'en-quiz-cue en-quiz-wrong' }, it.wrong),
                    h('details', { class: 'en-details' }, h('summary', {}, 'ヒント'), it.note ? h('p', {}, it.note) : null, h('p', {}, it.hint))]
                : [h('p', { class: 'en-quiz-cue' }, it.ja || it.hint),
                    it.ja ? h('details', { class: 'en-details' }, h('summary', {}, 'ヒント (頭文字)'), h('p', {}, it.hint)) : h('p', { class: 'en-muted' }, '頭文字のヒントを見て、英語の句を言ってください。')]),
            input, h('div', { class: 'en-choices' }, mic, send, dunno),
            h('button', { type: 'button', class: 'en-link en-quit', onclick: () => { if (rec) rec.cancel(); resolve(null); } }, 'やめる'));
    });
}

// ---------------------------------------------------------------
// 3分の会話 (設計書 5.9): AI が相手役の雑談。誤りは言い直しで返し、終わったら言い直しを一覧にする
// ---------------------------------------------------------------
async function runChat() {
    let res;
    try { res = await api('chatStart', {}); } catch (e) { toast(e.message, 'error'); return; }
    const chat = res.chat;
    const log = h('div', { class: 'en-chat' });
    const input = h('textarea', { rows: 2, placeholder: '声で答えるか、文字で入力', class: 'en-reply' });
    const mic = h('button', { type: 'button', class: 'action-button secondary-button w-auto' }, '🎤 話す');
    const send = h('button', { type: 'button', class: 'action-button w-auto' }, '送る');
    const end = h('button', { type: 'button', class: 'en-link' }, '会話を終える');
    const timer = h('p', { class: 'en-timer' });
    const add = (who, text, extra = null) => {
        log.append(h('p', { class: `en-bubble ${who}` }, text, extra));
        log.scrollTop = log.scrollHeight;
    };
    runView(h('p', { class: 'en-step' }, `3分の会話: ${chat.topic}`),
        h('p', { class: 'en-muted' }, '気軽に話してください。誤りがあると、AI が正しい形で言い直して返します (赤い印)。'),
        timer, log, input, h('div', { class: 'en-choices' }, mic, send), end);
    const last = chat.turns[chat.turns.length - 1];
    if (last) { add('ai', last.text); speak(last.text); }
    const done = new Promise(resolve => {
        end.onclick = () => resolve('end');
        countdown(data.chat?.sec || 180, timer).then(() => resolve('time'));
    });
    let recording = null;
    mic.onclick = async () => {
        primeSpeech();
        if (recording) {
            mic.disabled = true;
            const out = await recording.stop();
            recording = null;
            mic.textContent = '🎤 話す';
            mic.disabled = false;
            input.value = `${input.value} ${out.transcript}`.trim();
            if (input.value) { input.focus(); toast('聞き取りを確認し、違えば直してから送ってください。'); }
            return;
        }
        try {
            recording = await startRecording({ onTranscript: t => { input.value = t; } });
            mic.textContent = '■ 止める';
        } catch (e) { toast('マイクを使えませんでした。文字で答えてください。', 'error'); }
    };
    let busy = false;
    send.onclick = async () => {
        const text = input.value.trim();
        if (!text || busy) return;
        busy = true;
        send.disabled = true;
        input.value = '';
        add('me', text);
        try {
            const r = await api('chatTurn', { chatId: chat.id, text });
            const turns = r.chat.turns;
            const reply = turns[turns.length - 1].text;
            add('ai', reply, r.recast ? h('small', { class: 'en-recast' }, ` ✎ ${r.recast.wrong} → ${r.recast.right}`) : null);
            speak(reply);
        } catch (e) { toast(e.message, 'error'); }
        busy = false;
        send.disabled = false;
    };
    await done;
    if (recording) { recording.cancel(); recording = null; }
    if (run.cancel) run.cancel();
    let result;
    try { result = (await api('chatEnd', { chatId: chat.id })).chatResult; } catch (e) { toast(e.message, 'error'); await reload(); return; }
    await choose([h('p', { class: 'en-step' }, '3分の会話の結果'),
        h('p', {}, `話した回数 ${result.turns} 回`, result.xp ? `・XP +${result.xp} (レートも付きます)` : result.turns < 3 ? '・3回以上話すと XP が付きます' : ''),
        result.recasts.length ? [h('h3', {}, 'AI が言い直したところ'), h('ul', { class: 'en-fixes' }, result.recasts.map(c => h('li', {},
            h('span', { class: 'en-wrong' }, c.wrong), ' → ', h('b', { class: 'en-right' }, c.right), ' ',
            h('button', { type: 'button', class: 'en-say', onclick: () => speak(c.right) }, '▶'),
            c.note ? h('p', { class: 'en-fix-note' }, c.note) : null))),
            h('p', { class: 'en-muted' }, 'これらは定型句クイズに入ります。')] : h('p', { class: 'en-muted' }, '言い直されたところはありませんでした。')],
    [['ホームへ', 'home']]);
    await reload();
}

// ---------------------------------------------------------------
// 練習の画面
// ---------------------------------------------------------------
const run = { session: null, memo: '', cancel: null };

function runView(...children) {
    clear($('en-run'), children);
    show('run');
}

function stepHeader(label, task) {
    return [
        h('p', { class: 'en-step' }, label),
        task ? h('div', { class: 'en-taskcard' },
            h('h3', {}, task.title, h('small', {}, ` ${task.sceneLabel || ''}・${task.tierLabel || ''}`)),
            h('p', {}, h('b', {}, '状況: '), task.situation),
            h('p', {}, h('b', {}, '話すこと: '), task.instruction)) : null
    ];
}

function quitButton() {
    return h('button', { type: 'button', class: 'en-link en-quit', onclick: async () => {
        if (!confirm('このセッションをやめますか? 記録は残りません。')) return;
        if (run.cancel) run.cancel();
        await api('abandon', {}).catch(() => null);
        await reload();
    } }, 'やめる');
}

/** 秒数のカウントダウン。skip を押すか時間になると解決する */
function countdown(seconds, el, { skipLabel = null, onTick } = {}) {
    return new Promise(resolve => {
        let left = seconds;
        const tick = () => { el.textContent = sec(Math.max(0, left)); if (onTick) onTick(left); };
        tick();
        const id = setInterval(() => { left -= 1; tick(); if (left <= 0) { clearInterval(id); resolve('time'); } }, 1000);
        if (skipLabel) el.after(h('button', { type: 'button', class: 'action-button secondary-button w-auto en-skip', onclick: e => { clearInterval(id); e.target.remove(); resolve('skip'); } }, skipLabel));
        run.cancel = () => clearInterval(id);
    });
}

/** 準備 (設計書 3.4: メモはキーワード10語まで) */
async function prepStep(label, task, seconds) {
    const memo = h('textarea', { class: 'en-memo', rows: 2, placeholder: 'キーワードだけ (10語まで・文は書かない)', value: run.memo });
    const count = h('small', { class: 'en-muted' });
    memo.addEventListener('input', () => {
        const ws = memo.value.trim().split(/\s+/).filter(Boolean);
        if (ws.length > 10) memo.value = ws.slice(0, 10).join(' ');
        count.textContent = `${Math.min(10, ws.length)} / 10 語`;
    });
    const timer = h('p', { class: 'en-timer' });
    const phrases = (task.phrases || []).length ? h('details', { class: 'en-details' }, h('summary', {}, '使える定型句の例'), h('ul', {}, task.phrases.map(p => h('li', {}, p)))) : null;
    runView(...stepHeader(label, task), h('p', { class: 'en-muted' }, '準備: 何を話すかを考えます。メモはキーワードだけ。原稿は書きません。'), memo, count, phrases, timer, quitButton());
    await countdown(seconds, timer, { skipLabel: '準備を終えて話す' });
    run.memo = memo.value;
}

/**
 * 1回の発話を録る。終わると計測してサーバーに送り、無効ならやり直しを聞く。返り値はサーバーの utterance
 */
async function speakStep({ label, task, n, seconds, note }) {
    for (;;) {
        const timer = h('p', { class: 'en-timer en-timer-rec' });
        const meter = h('span', { class: 'en-meter' }, h('i'));
        const live = h('p', { class: 'en-live' });
        const stop = h('button', { type: 'button', class: 'action-button en-stop' }, '話し終えた');
        runView(...stepHeader(label, task), note ? h('p', { class: 'en-note' }, note) : null,
            run.memo ? h('p', { class: 'en-memo-view' }, `メモ: ${run.memo}`) : null,
            h('p', { class: 'en-muted' }, `${sec(seconds)} 話し続けてください。途中で止まっても、言い直しても大丈夫です。`),
            timer, meter, live, stop, quitButton());
        let rec;
        try {
            rec = await startRecording({
                onLevel: db => { meter.firstChild.style.width = `${Math.max(0, Math.min(100, (db + 70) * 1.6))}%`; },
                onTranscript: t => { live.textContent = t; }
            });
        } catch (e) {
            runView(h('p', { class: 'en-warn' }, `マイクを使えませんでした: ${e.message}`), h('p', {}, 'ブラウザ (アプリ) の設定でマイクを許可してから、もう一度開いてください。'),
                h('button', { type: 'button', class: 'action-button', onclick: () => reload() }, 'ホームへ'));
            throw e;
        }
        run.cancel = () => rec.cancel();
        const why = await Promise.race([countdown(seconds, timer), new Promise(r => { stop.onclick = () => r('stop'); })]);
        if (run.cancel) run.cancel = null;
        stop.disabled = true;
        stop.textContent = '計測中…';
        const out = await rec.stop();
        const a = analyzeFrames(out.frames);
        const raw = { elapsedSec: why === 'time' ? seconds : out.elapsedSec, phonationSec: a.phonationSec, pauseCount: a.pauseCount, pauseTotalSec: a.pauseTotalSec, nuclei: a.nuclei, snrDb: a.snrDb, asr: out.asr, transcript: out.transcript };
        const audioPath = await upload(out.blob, out.mime, n);
        const res = await api('utterance', { sessionId: run.session.id, n, raw, audioPath });
        const u = res.utterance;
        if (!u.m.invalid) return u;
        const again = await choose([h('p', { class: 'en-warn' }, INVALID[u.m.invalid] || '測定として無効です。')], [['やり直す', 'retry'], ['このまま進む', 'go']]);
        if (again === 'go') return u;
    }
}

async function upload(blob, mime, n) {
    try {
        const storage = typeof getFirebaseStorage === 'function' ? getFirebaseStorage() : null;
        const uid = typeof getCurrentFirebaseUidSync === 'function' ? getCurrentFirebaseUidSync() : null;
        if (!storage || !uid || !blob || !blob.size) return null;
        const ext = mime.includes('mp4') || mime.includes('aac') ? 'm4a' : 'webm';
        const path = `english/${uid}/${run.session.id}/${n}.${ext}`;
        await storage.ref(path).put(blob, { contentType: mime.split(';')[0] });
        return path;
    } catch (e) {
        console.warn('録音の保存に失敗しました', e);
        return null;
    }
}

function choose(content, options) {
    return new Promise(resolve => {
        runView(...content, h('div', { class: 'en-choices' }, options.map(([label, value]) => h('button', { type: 'button', class: 'action-button w-auto', onclick: () => resolve(value) }, label))));
    });
}

function metricRows(m1, m3) {
    const rows = [
        ['速度 (音節/秒)', m => m.ind.arate, 1, true],
        ['節途中の休止 (回/100音節)', m => m.ind.midPause, 1, false],
        ['平均休止長 (秒)', m => m.ind.pauseLen, 2, false],
        ['言い直し (回/100音節)', m => m.ind.repair, 1, false],
        ['誤りのない節 (%)', m => m.ind.errorFree, 0, true],
        ['語彙の多様性 (MTLD)', m => m.ind.mtld, 0, true],
        ['定型句の使用率 (%)', m => m.ind.formulaic, 0, true]
    ];
    return h('table', { class: 'en-table' },
        h('thead', {}, h('tr', {}, h('th', {}, '指標'), h('th', {}, m3 ? '1回目' : '今回'), m3 ? h('th', {}, '3回目') : null)),
        h('tbody', {}, rows.map(([label, f, d, up]) => {
            const a = f(m1);
            const b = m3 ? f(m3) : null;
            const better = a != null && b != null ? (up ? b > a : b < a) : null;
            return h('tr', {}, h('td', {}, label), h('td', {}, a == null ? '—' : a.toFixed(d)), m3 ? h('td', { class: better ? 'en-up' : '' }, b == null ? '—' : b.toFixed(d)) : null);
        })));
}

async function reload() {
    if (run.cancel) { try { run.cancel(); } catch (e) { /* */ } run.cancel = null; }
    run.session = null;
    run.memo = '';
    await api('status');
    renderHome();
}

// ---------------------------------------------------------------
// 今日の練習の流れ
// ---------------------------------------------------------------
async function runToday() {
    try {
        if (data.current) await api('abandon', {});
        if (data.plan.measure) {
            await runMeasure();
            await api('status');
            if (!data.plan.session) { renderHome(); return; }
            const next = await choose([h('p', {}, '測定は終わりです。続けて通常の練習をしますか?')], [['続けて練習する', 'go'], ['今日はここまで', 'stop']]);
            if (next !== 'go') { renderHome(); return; }
        }
        await runNormal();
    } catch (e) {
        if (e && e.message) toast(e.message, 'error');
        console.error(e);
        await reload().catch(() => show('home'));
    }
}

async function runMeasure() {
    const r = await api('start', { kind: 'measure' });
    run.session = r.current;
    const s = run.session;
    const label = data.labels.measures[s.mode];
    for (let i = 0; i < s.tasks.length; i += 1) {
        const task = s.tasks[i];
        run.memo = '';
        const n = s.mode.startsWith('baseline') ? i + 1 : 1;
        const tag = s.tasks.length > 1 ? `${label} ${i + 1}/${s.tasks.length}` : label;
        if (s.prepSec) await prepStep(`${tag}: 準備`, task, s.prepSec);
        await speakStep({ label: `${tag}: 2分`, task, n, seconds: 120, note: s.mode === 'retention' ? '4週間以上前に練習した話題です。準備なしで話します。' : '練習していない話題で測ります。上手く話せなくても大丈夫です。' });
    }
    await achievementStep(s, { measure: true });
    const res = await api('finish', { sessionId: s.id });
    await resultStep({ ...res.result, ratePaid: res.ratePaid || 0, rateCapped: Boolean(res.rate && res.rate.paid >= res.rate.cap) });
}

/** 達成チェック: AI があれば自動、無ければ本人がチェック */
async function achievementStep(s, { measure }) {
    runView(h('p', { class: 'en-step' }, '判定中…'), h('p', { class: 'en-muted' }, data.aiEnabled ? 'AI が誤りと達成を判定しています (2回判定して一致したものだけ採ります)。' : ''));
    const fb = await api('feedback', { sessionId: s.id });
    if (fb.ai) return fb.feedback;
    const latest = data.current;
    const targets = (latest?.utterances || []).filter(u => (measure ? true : u.n === 1));
    if (!targets.length) return null;
    const checks = {};
    for (const u of targets) {
        const task = latest.tasks.find(t => t.id === u.taskId) || latest.tasks[0];
        const boxes = task.checks.map(c => h('label', { class: 'en-check' }, h('input', { type: 'checkbox' }), c));
        await choose([
            h('p', { class: 'en-step' }, '達成チェック (自己判定)'),
            h('p', {}, h('b', {}, task.title)),
            h('p', { class: 'en-muted' }, '文字起こしを見ながら、実際に言えたものだけにチェックしてください。'),
            h('blockquote', { class: 'en-transcript' }, u.transcript || '(文字起こしなし)'),
            boxes
        ], [['決定', 'ok']]);
        checks[u.n] = boxes.map(b => b.querySelector('input').checked);
    }
    await api('selfcheck', { sessionId: s.id, checks });
    return null;
}

async function runNormal() {
    const r = await api('start', { kind: 'normal' });
    run.session = r.current;
    const s = run.session;
    const task = s.tasks[0];
    run.memo = '';

    if (s.drill) await drillStep(s.drill);
    if (s.warmup) {
        const wt = data.tasks.find(t => t.id === s.warmup);
        const full = { title: wt ? wt.title : '前の話題', situation: '前に練習した話題です', instruction: '準備なしで1分、思い出しながら話す', sceneLabel: '短い復習', tierLabel: '' };
        await speakStep({ label: '短い復習 (1分)', task: full, n: 0, seconds: 60 });
    }
    await prepStep('準備 (1分)', task, s.prepSec);
    const d = s.durations;
    const u1 = await speakStep({ label: `1回目 (${sec(d[0])})`, task, n: 1, seconds: d[0] });
    await speakStep({ label: `2回目 (${sec(d[1])}) 同じ内容を短く`, task, n: 2, seconds: d[1], note: '同じ内容を、もっと短い時間で話します。' });
    const u3 = await speakStep({ label: `3回目 (${sec(d[2])})`, task, n: 3, seconds: d[2], note: d[2] === d[0] ? '3回目も同じ時間です。今回は正確さを意識してください。' : 'さらに短く。言い慣れた言い方で流れるように。' });
    const fb = await feedbackStep(s, task, u1, u3);
    const rp = await roleplayStep(s, task);
    const res = await api('finish', { sessionId: s.id, selfRoleplay: rp === true });
    await resultStep({ ...res.result, ratePaid: res.ratePaid || 0, rateCapped: Boolean(res.rate && res.rate.paid >= res.rate.cap) }, fb);
}

async function drillStep(drill) {
    const words = drill.words && drill.words.length ? drill.words : [drill.word];
    const list = h('ul', { class: 'en-drill' }, words.map(w => h('li', {}, h('button', { type: 'button', class: 'en-say', onclick: () => speak(w, { rate: 0.8 }) }, '▶'), ' ', w)));
    const timer = h('p', { class: 'en-timer' });
    runView(h('p', { class: 'en-step' }, '発音の1分練習'), h('p', { class: 'en-muted' }, `「${drill.word}」が文字起こしで何度も聞き取られていません。手本を聞いて、同じ音を含む語をそれぞれ2回ずつ声に出してください。`), list, timer);
    await countdown(60, timer, { skipLabel: '終わった' });
}

async function feedbackStep(s, task, u1, u3) {
    const fb = await achievementStep(s, { measure: false });
    const content = [h('p', { class: 'en-step' }, '事後フィードバック'),
        h('p', { class: 'en-muted' }, '1回目と3回目の比較'), metricRows(u1.m, u3.m)];
    let retryTargets = [];
    const saveBtn = text => h('button', { type: 'button', class: 'action-button secondary-button w-auto', onclick: async e => {
        try { await api('phrase', { sessionId: s.id, text }); e.target.textContent = '保存済み'; e.target.disabled = true; } catch (err) { toast(err.message, 'error'); }
    } }, '定型句に保存');
    if (fb) {
        retryTargets = fb.corrections.map(c => c.right);
        content.push(h('h3', {}, '直すところ (2〜3点)'),
            fb.corrections.length ? h('ul', { class: 'en-fixes' }, fb.corrections.map(c => h('li', {},
                h('span', { class: 'en-wrong' }, c.wrong), ' → ', h('b', { class: 'en-right' }, c.right), ' ',
                h('button', { type: 'button', class: 'en-say', onclick: () => speak(c.right) }, '▶'),
                h('small', {}, ` ${data.errorTypes?.[c.type] || ''}`),
                c.note ? h('p', { class: 'en-fix-note' }, c.note) : null))) : h('p', {}, '目立つ誤りはありませんでした。'),
            fb.corrections.length ? h('p', { class: 'en-muted' }, '直すところは定型句クイズにも入ります。') : null);
        if (fb.stuck.length) content.push(h('h3', {}, '詰まったところの言い方'), h('ul', { class: 'en-stuck' }, fb.stuck.map(st => h('li', {}, h('p', {}, st.context),
            st.options.map(o => h('p', {}, h('button', { type: 'button', class: 'en-say', onclick: () => speak(o) }, '▶'), ' ', o, ' ', saveBtn(o)))))),
        h('p', { class: 'en-muted' }, '2通りのうち、自分が使いたい方を1つ保存してください。'));
        if (fb.phraseCandidates.length) content.push(h('h3', {}, '定型句の候補'), h('ul', {}, fb.phraseCandidates.map(p => h('li', {}, p, ' ', saveBtn(p)))));
    } else {
        content.push(h('h3', {}, '自分の録音を見直す'),
            h('p', { class: 'en-muted' }, 'AI が未設定なので、3回目の文字起こしを見て、言い直したい所 (誤り・詰まった所) を2〜3か所選んでください。'),
            h('blockquote', { class: 'en-transcript' }, u3.transcript || '(文字起こしなし)'),
            h('p', {}, '使えそうな言い方は定型句に保存できます (1セッション3個まで XP)。'));
        const input = h('input', { type: 'text', placeholder: '英語の句 (2語以上)', maxlength: 120 });
        content.push(h('div', { class: 'en-inline-form' }, input, h('button', { type: 'button', class: 'action-button w-auto', onclick: async () => {
            try { await api('phrase', { sessionId: s.id, text: input.value }); toast('保存しました。'); input.value = ''; } catch (err) { toast(err.message, 'error'); }
        } }, '保存')));
    }
    const go = await choose(content, [['指摘を言い直す', 'retry'], ['ロールプレイへ', 'next']]);
    if (go === 'retry') await retryStep(s, retryTargets);
    return fb;
}

/** 指摘ごとに正しい形で言い直す (設計書 5.5)。言い直しは録音して文字起こしで確かめる */
async function retryStep(s, targets) {
    const live = h('p', { class: 'en-live' });
    const stop = h('button', { type: 'button', class: 'action-button' }, '言い終えた');
    runView(h('p', { class: 'en-step' }, '言い直し'),
        targets.length ? h('ol', {}, targets.map(t => h('li', {}, t))) : h('p', {}, '選んだ所を、正しい形で1つずつ声に出してください。'),
        h('p', { class: 'en-muted' }, '上から順に、正しい形を文の中で言ってください。'), live, stop);
    let rec = null;
    try { rec = await startRecording({ onTranscript: t => { live.textContent = t; } }); } catch (e) { toast('マイクを使えませんでした。', 'error'); return; }
    await new Promise(r => { stop.onclick = r; setTimeout(r, 60000); });
    const out = await rec.stop();
    const res = await api('retry', { sessionId: s.id, transcript: out.transcript });
    toast(res.ok ? '言い直しを確認しました (+15 XP)' : '正しい形が聞き取れませんでした。もう一度ゆっくり言ってみてください。', res.ok ? 'success' : 'info');
}

/** ロールプレイ (設計書 5.6)。相手役は読み上げ、返事は声 (文字起こし) か文字で */
async function roleplayStep(s, task) {
    const log = h('div', { class: 'en-chat' });
    const input = h('textarea', { rows: 2, placeholder: '声で答えるか、文字で入力', class: 'en-reply' });
    const mic = h('button', { type: 'button', class: 'action-button secondary-button w-auto' }, '🎤 話す');
    const send = h('button', { type: 'button', class: 'action-button w-auto' }, '送る');
    const end = h('button', { type: 'button', class: 'en-link' }, 'ロールプレイを終える');
    const timer = h('p', { class: 'en-timer' });
    const checks = h('ul', { class: 'en-rp-checks' }, task.checks.map(c => h('li', {}, c)));
    const add = (who, text) => {
        log.append(h('p', { class: `en-bubble ${who}` }, text));
        log.scrollTop = log.scrollHeight;
    };
    runView(h('p', { class: 'en-step' }, 'ロールプレイ (4分)'),
        h('p', { class: 'en-muted' }, `場面: ${task.situation}。AI が相手役です。用件を最後まで伝えてください。保存した定型句を使う場面があります。${data.aiEnabled ? '' : ' (AI 未設定のため台本の相手役です)'}`),
        h('details', { class: 'en-details' }, h('summary', {}, '達成チェック'), checks),
        timer, log, input, h('div', { class: 'en-choices' }, mic, send), end);
    let finished = false;
    const done = new Promise(resolve => {
        end.onclick = () => resolve('end');
        countdown(240, timer).then(() => resolve('time'));
    });
    const first = await api('roleplay', { sessionId: s.id });
    add('ai', first.reply);
    speak(first.reply);
    let recording = null;
    mic.onclick = async () => {
        primeSpeech();
        if (recording) {
            mic.disabled = true;
            const out = await recording.stop();
            recording = null;
            mic.textContent = '🎤 話す';
            mic.disabled = false;
            input.value = `${input.value} ${out.transcript}`.trim();
            // 日本語の固有名詞は英語の音声認識で崩れやすいので、すぐには送らず直せるようにする
            if (input.value) { input.focus(); toast('聞き取りを確認し、固有名詞などが違えば直してから送ってください。'); }
            return;
        }
        try {
            recording = await startRecording({ onTranscript: t => { input.value = t; } });
            mic.textContent = '■ 止める';
        } catch (e) { toast('マイクを使えませんでした。文字で答えてください。', 'error'); }
    };
    send.onclick = async () => {
        const text = input.value.trim();
        if (!text || finished) return;
        input.value = '';
        add('me', text);
        send.disabled = true;
        try {
            const r = await api('roleplay', { sessionId: s.id, text });
            add('ai', r.reply);
            speak(r.reply);
            if (r.roleplay.checks) [...checks.children].forEach((li, i) => li.classList.toggle('ok', Boolean(r.roleplay.checks[i])));
            if (r.roleplay.done) { finished = true; end.textContent = '結果へ'; add('sys', r.roleplay.achieved ? '用件を達成しました。' : '時間です。'); }
        } catch (e) { toast(e.message, 'error'); }
        send.disabled = false;
    };
    await done;
    finished = true;
    if (recording) { recording.cancel(); recording = null; }
    if (run.cancel) run.cancel();
    if (data.aiEnabled) return null;
    const ok = await choose([h('p', { class: 'en-step' }, 'ロールプレイの自己判定'), h('p', {}, '用件 (達成チェック) を最後まで伝えられましたか?')], [['達成できた', 'yes'], ['できなかった', 'no']]);
    return ok === 'yes';
}

async function resultStep(result, fb) {
    const xp = result.xp.map(x => h('li', {}, `${data.labels.xp[x.key] || x.key} +${x.amount}`));
    const starNames = { s1: '★1 反復セット', s2: '★2 別の日に復習', s3: '★3 ロールプレイ達成', s4: '★4 2週間後の再挑戦', s5: '★5 保持テスト' };
    const delta = result.totalAfter != null && result.totalBefore != null ? result.totalAfter - result.totalBefore : null;
    const content = [h('p', { class: 'en-step' }, '結果'),
        result.compare ? metricRows(result.compare.first, result.compare.third) : null,
        result.retake ? h('p', { class: 'en-warn' }, '測定がすべて無効だったので、記録していません。次に開いたときにもう一度測ります。') : null,
        result.retake ? null : result.measured.length ? h('p', { class: 'en-total' }, '英語力 ', h('strong', {}, fmt(result.totalAfter)), delta != null ? h('span', { class: delta >= 0 ? 'en-up' : 'en-down' }, ` (${signed(delta)})`) : h('small', {}, ' (初回の測定)')) : h('p', { class: 'en-muted' }, '今回は測定回ではないので、英語力は動きません (練習した話の上達と本当の上達を分けるため)。'),
        result.invalid.length && !result.retake ? h('p', { class: 'en-warn' }, [...new Set(result.invalid.map(i => INVALID[i.reason]))].join(' ')) : null,
        result.xpGained ? [h('h3', {}, `XP +${result.xpGained}`), h('ul', {}, xp)] : null,
        result.ratePaid ? h('p', { class: 'en-rate-got' }, 'レート ', h('strong', {}, `+${fmt(result.ratePaid)}`), h('small', {}, ' (練習の XP から。1日の上限まで)')) : result.rateCapped ? h('p', { class: 'en-muted' }, '今日もらえるレートは上限に達しています。XP とレベルはそのまま進みます。') : null,
        h('p', {}, `Lv ${result.level.level} (次まで ${result.level.need - result.level.into} XP)`),
        result.stars.length ? h('p', { class: 'en-stars-got' }, '星: ', result.stars.map(s => starNames[s]).join('・')) : null,
        result.phraseReuse.length ? h('p', {}, '別の話題で使えた定型句: ', result.phraseReuse.join(' ／ ')) : null,
        h('p', { class: 'en-week' }, `今週 ${result.week.sessions} / ${result.goal} 回`)];
    await choose(content, [['ホームへ', 'home']]);
    await reload();
}


// ---------------------------------------------------------------
// ホームのフォーム
// ---------------------------------------------------------------
function bindForms() {
    document.querySelectorAll('[data-toggle]').forEach(b => b.addEventListener('click', () => { const el = $(b.dataset.toggle); el.hidden = !el.hidden; }));
    $('en-phrase-form').addEventListener('submit', async e => {
        e.preventDefault();
        try { await api('phrase', { text: $('en-phrase-input').value }); $('en-phrase-input').value = ''; renderPhrases(); } catch (err) { toast(err.message, 'error'); }
    });
    const form = $('en-task-form');
    form.addEventListener('submit', async e => {
        e.preventDefault();
        const fd = new FormData(form);
        const task = Object.fromEntries(fd.entries());
        try { await api('taskAdd', { task }); form.reset(); toast('追加しました。新しい話題として出ます。'); renderTasks(); } catch (err) { toast(err.message, 'error'); }
    });
    $('en-draft-button').addEventListener('click', async () => {
        const btn = $('en-draft-button');
        btn.disabled = true; btn.textContent = '作成中…';
        try {
            const r = await api('taskDraft', { description: $('en-draft-input').value, scene: form.scene.value });
            const d = r.draft;
            ['title', 'situation', 'instruction', 'opener', 'twist'].forEach(k => { form[k].value = d[k] || ''; });
            form.tier.value = String(Math.min(5, Math.max(1, d.tier || 3)));
            form.checks.value = (d.checks || []).join('\n');
            form.phrases.value = (d.phrases || []).join('\n');
            toast('下書きを入れました。確認してから「追加」を押してください。');
        } catch (err) { toast(err.message, 'error'); }
        btn.disabled = false; btn.textContent = 'AIで下書き';
    });
    $('en-mic-test').addEventListener('click', async () => {
        const out = $('en-mic-result');
        out.textContent = '5秒間、ふだんの声で英語を話してください…';
        try {
            const rec = await startRecording({});
            await sleep(5000);
            const r = await rec.stop();
            const a = analyzeFrames(r.frames);
            out.textContent = a.snrDb < 15 ? `雑音が大きいか声が小さいです (SN比 ${a.snrDb}dB)。静かな場所か、マイクを口に近づけてください。` : `問題ありません (SN比 ${a.snrDb}dB${r.transcript ? `・聞き取り: ${r.transcript}` : ''})。`;
        } catch (e) { out.textContent = `マイクを使えませんでした: ${e.message}`; }
    });
}

async function init() {
    bindForms();
    try {
        await waitForFirebaseUser(6000);
        await api('status');
        renderHome();
    } catch (e) {
        if (e.status === 401 || /ログイン/.test(e.message)) show('guest');
        else { $('en-loading').textContent = `読み込めませんでした: ${e.message}`; }
    }
}

init();
