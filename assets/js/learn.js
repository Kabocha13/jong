// 学習タブの入口 (65.0〜)。2つの練習への入口と、それぞれの今の様子 (今週の回数・今日の練習・復習の数)

import { $, callStudy, fill, fmt, h, studyUser } from './study-ui.js?v=65.0';
import { meter, sea } from './verbal-parts.js?v=65.0';

const week = d => ['今週 ', h('b', {}, `${d.week.sessions} / ${d.goal}回`)];

/** 練習ごとの今の様子。無い項目は出さない */
const TAGS = {
    english: d => [week(d), d.plan.measure ? `今日は${d.plan.measure.label}` : d.plan.session ? `今日「${d.plan.session.task.title}」` : null, d.quiz.due ? `句の復習 ${d.quiz.due}問` : null],
    verbal: d => [week(d), d.current ? '途中の練習あり' : `今日「${d.exercises.find(e => e.key === d.plan.ex).label}」`, d.quiz.due ? `言葉の復習 ${d.quiz.due}語` : null]
};

async function showStatus(kind) {
    const tags = $(`ln-${kind}`);
    try {
        const d = await callStudy(kind, 'status');
        fill(tags, TAGS[kind](d).filter(Boolean).map(t => h('li', {}, t)));
        return d.rate;
    } catch (error) {
        // 入口としては使えるので、読めなかったことだけを小さく出す
        fill(tags, h('li', {}, '今の様子を読めませんでした'));
        return null;
    }
}

async function init() {
    $('ln-sea').append(sea());
    const foot = $('ln-foot');
    if (!await studyUser()) {
        fill(foot, 'ログインすると、練習の記録が残り、レートももらえます。 ', h('a', { href: 'mypage.html' }, 'マイページでログイン'));
        return;
    }
    Object.keys(TAGS).forEach(kind => fill($(`ln-${kind}`), h('li', {}, '読み込み中…')));
    const rate = (await Promise.all(Object.keys(TAGS).map(showStatus))).find(Boolean);
    if (rate) fill(foot, '今日の練習でもらったレート (2つの合計) ', meter(rate.paid / rate.cap, `${fmt(rate.paid)} / ${fmt(rate.cap)}`));
}

init();
