// 学習タブ (65.0〜) の画面で共通に使う小さな部品 (learn.js・verbal*.js)。
//   ユーザーが入れた文字や AI の返事は、文字のまま画面に出す (innerHTML は使わない)

const SVG_NS = 'http://www.w3.org/2000/svg';

function build(el, attrs, children) {
    Object.entries(attrs || {}).forEach(([k, v]) => {
        if (v == null || v === false) return;
        if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else if (k === 'dataset') Object.assign(el.dataset, v);
        else el.setAttribute(k, v === true ? '' : v);
    });
    el.append(...nodesOf(children));
    return el;
}

const nodesOf = children => children.flat(Infinity).filter(c => c != null && c !== false).map(c => (c instanceof Node ? c : document.createTextNode(String(c))));

/** HTML の要素を作る。attrs の onclick などは関数で渡す */
export const h = (tag, attrs, ...children) => build(document.createElement(tag), attrs, children);

/** SVG の要素を作る */
export const svg = (tag, attrs, ...children) => build(document.createElementNS(SVG_NS, tag), attrs, children);

/** 中身を入れ替える */
export function fill(el, ...children) {
    el.replaceChildren(...nodesOf(children));
    return el;
}

export const $ = id => document.getElementById(id);
export const fmt = n => (n == null ? '—' : Math.round(n).toLocaleString('ja-JP'));
export const percent = v => `${Math.round(v * 100)}%`;
export const dateText = iso => new Date(iso).toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' });

/** 画面の下に短い知らせを出す */
export function toast(message, type = 'success') {
    if (typeof showToast === 'function') showToast(message, type);
}

/**
 * 練習のサーバー (Cloud Functions の english / verbal) を呼ぶ。
 * 失敗したら例外。status があればサーバーが断った理由、無ければ通信の失敗
 * @param {'english'|'verbal'} kind
 */
export async function callStudy(kind, action, body = {}) {
    const token = await getFirebaseIdToken();
    if (!token) throw Object.assign(new Error('ログインが必要です。'), { status: 401 });
    let res;
    try {
        res = await fetch(`${getFunctionsBaseUrl()}/${kind}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ action, ...body })
        });
    } catch (error) {
        throw new Error('通信できませんでした。電波を確かめて、もう一度試してください。');
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.status !== 'success') throw Object.assign(new Error(json.message || `通信に失敗しました (${res.status})`), { status: res.status });
    return json;
}

/** ログインしている人。いなければ null */
export async function studyUser() {
    return typeof waitForFirebaseUser === 'function' ? waitForFirebaseUser(6000) : null;
}
