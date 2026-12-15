// 英会話のレッスン動画の再生 (63.0〜)
//   台本 (english-lessons.js) から段取り (タイトル → 場面 → せりふ → まとめ → 自分で言う → 終わり) を作り、
//   canvas の舞台 (english-scenes.js) と字幕を動かしながら、端末の読み上げ (speechSynthesis) でせりふを話させる。
//   1つの段取りは「読み上げが終わる」と「見込みの長さの 85% が過ぎる」の両方がそろうまで進まない
//   (読み上げが無い端末でも、速すぎる端末でも、動画の長さがほぼ同じになる)。
import { ENGLISH_LESSON_TIMING, englishSpeechMs, englishSpeechRate } from './english-lessons.js?v=63.1';
import { C, SCENE_LABELS, drawAvatar, drawFloor, drawSet, glow, label, stageMap } from './english-scenes.js?v=63.1';
import { sfx } from './english-fx.js?v=63.1';

const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const SPEEDS = [1, 1.25, 0.8];

// ------------------------------------------------------------------
// 読み上げ
// ------------------------------------------------------------------
const speech = {
    supported: 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window,
    voices: { f: null, m: null, same: false }
};

const FEMALE = /female|samantha|victoria|karen|moira|tessa|zira|aria|jenny|ava|allison|susan|serena|fiona|joanna|salli|kendra|kimberly|emma|libby|sonia|natasha|google us english/i;
const MALE = /\bmale|daniel|alex\b|fred|david|guy|mark|tom\b|aaron|arthur|rishi|matthew|justin|joey|brian|ryan|eric|christopher|google uk english male/i;

export function loadVoices() {
    if (!speech.supported) return;
    const all = window.speechSynthesis.getVoices().filter(voice => /^en[-_]/i.test(voice.lang));
    if (!all.length) return;
    const us = all.filter(voice => /en[-_]US/i.test(voice.lang));
    const pool = us.length ? [...us, ...all.filter(voice => !us.includes(voice))] : all;
    const local = list => list.filter(voice => voice.localService).concat(list.filter(voice => !voice.localService));
    const female = local(pool.filter(voice => FEMALE.test(voice.name) && !/\bmale/i.test(voice.name)));
    const male = local(pool.filter(voice => MALE.test(voice.name) && !FEMALE.test(voice.name)));
    speech.voices.f = female[0] || pool[0];
    speech.voices.m = male[0] || pool.find(voice => voice !== speech.voices.f) || pool[0];
    speech.voices.same = speech.voices.f === speech.voices.m;
}

if (speech.supported) {
    loadVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
}

/**
 * 1文を読み上げる。onWord(charIndex) は単語の区切りごと、終わったら resolve。
 * 端末によって onend が来ないことがあるので、見込みの 1.8 倍 + 2秒で打ち切る
 */
export function speak(text, { voice = 'f', rate = 1, onWord = null, onStart = null } = {}) {
    if (!speech.supported) return { done: Promise.resolve(false), cancel() {} };
    const synth = window.speechSynthesis;
    let cancelled = false;
    let timer = null;
    const done = new Promise(resolve => {
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = 'en-US';
        const chosen = speech.voices[voice];
        if (chosen) {
            utterance.voice = chosen;
            utterance.lang = chosen.lang;
        }
        utterance.rate = rate;
        utterance.pitch = speech.voices.same ? (voice === 'f' ? 1.2 : 0.82) : 1;
        utterance.volume = 1;
        const finish = ok => {
            clearTimeout(timer);
            resolve(ok && !cancelled);
        };
        utterance.onstart = () => onStart && onStart();
        utterance.onboundary = event => {
            if (onWord && (event.name === 'word' || event.name === undefined)) onWord(event.charIndex);
        };
        utterance.onend = () => finish(true);
        utterance.onerror = () => finish(false);
        timer = setTimeout(() => finish(true), englishSpeechMs(text, rate) * 1.8 + 2000);
        synth.cancel();
        // Safari は cancel の直後に speak すると黙ることがあるので、少しだけ間を空ける
        setTimeout(() => {
            if (!cancelled) synth.speak(utterance);
        }, 40);
    });
    return {
        done,
        cancel() {
            cancelled = true;
            clearTimeout(timer);
            synth.cancel();
        }
    };
}

/** 「~」を読ませない (まとめの言い回し) */
function speakable(text) {
    return String(text).replace(/\s*~\s*/g, ' ... ').replace(/\s+/g, ' ').trim();
}

// ------------------------------------------------------------------
// 段取り
// ------------------------------------------------------------------
function buildTimeline(lesson, speed) {
    const T = ENGLISH_LESSON_TIMING;
    const rate = englishSpeechRate(lesson.band) * speed;
    const segs = [{ kind: 'intro', est: T.introMs }, { kind: 'setup', est: T.setupMs }];
    lesson.lines.forEach((line, i) => {
        segs.push({
            kind: 'line', i, side: line.s, text: line.en, ja: line.ja, key: Boolean(line.key), fx: line.fx || null,
            voice: lesson.cast[line.s]?.voice || (line.s ? 'm' : 'f'),
            speech: englishSpeechMs(line.en, rate),
            est: englishSpeechMs(line.en, rate) + T.lineGapMs + (line.key ? T.keyHoldMs : 0)
        });
    });
    segs.push({ kind: 'recapTitle', est: T.recapIntroMs });
    lesson.phrases.forEach((phrase, i) => {
        segs.push({ kind: 'phrase', i, text: speakable(phrase.en), voice: 'f', speech: englishSpeechMs(phrase.en, rate), est: englishSpeechMs(phrase.en, rate) + T.phraseHoldMs });
    });
    segs.push({ kind: 'think', est: T.thinkMs });
    const you = lesson.cast[1]?.voice || 'm';
    segs.push({ kind: 'model', text: lesson.yourTurn.en, voice: you, speech: englishSpeechMs(lesson.yourTurn.en, rate), est: englishSpeechMs(lesson.yourTurn.en, rate) + T.yourTurnHoldMs });
    segs.push({ kind: 'outro', est: T.outroMs });
    let at = 0;
    segs.forEach(seg => {
        seg.at = at;
        at += seg.est;
    });
    return { segs, total: at, rate };
}

function fmtTime(ms) {
    const s = Math.max(0, Math.round(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

// ------------------------------------------------------------------
// プレイヤー
// ------------------------------------------------------------------
export function createPlayer(dom, { onFinish, onFirstPlay, onNote }) {
    const ctx = dom.canvas.getContext('2d');
    const state = {
        lesson: null,
        timeline: null,
        idx: -1,
        segStart: 0,       // その段取りを始めた時刻 (performance.now)
        segPaused: 0,      // 止めていた分
        playing: false,
        started: false,
        finished: false,
        speechDone: true,
        utter: null,
        speed: 1,
        showJa: true,
        t0: performance.now(),
        talk: 0,
        wordAt: 0,
        boundarySeen: false,
        moods: [null, null],
        moodAt: [0, 0],
        camX: 0, camY: 0, zoom: 1, tilt: 0,
        targetCamX: 0, targetCamY: 0, targetZoom: 1, targetTilt: 0,
        sparks: [],
        sweep: 0,
        streak: 0,
        punch: 0,
        raf: 0,
        dpr: 1,
        W: 0, H: 0,
        thinkHold: false,
        pausedAt: 0
    };

    function resize() {
        const rect = dom.canvas.getBoundingClientRect();
        state.dpr = Math.min(window.devicePixelRatio || 1, 2);
        state.W = Math.max(10, rect.width);
        state.H = Math.max(10, rect.height);
        dom.canvas.width = Math.round(state.W * state.dpr);
        dom.canvas.height = Math.round(state.H * state.dpr);
    }
    const ro = 'ResizeObserver' in window ? new ResizeObserver(resize) : null;
    ro?.observe(dom.canvas);
    window.addEventListener('resize', resize);

    function now() {
        return performance.now();
    }

    function seg() {
        return state.timeline?.segs[state.idx] || null;
    }

    function segElapsed() {
        if (!state.playing) return state.pausedAt - state.segStart - state.segPaused;
        return now() - state.segStart - state.segPaused;
    }

    // ---------------- DOM の出し入れ
    function clearOverlays() {
        dom.title.innerHTML = '';
        dom.title.classList.remove('out');
        dom.recap.innerHTML = '';
        dom.yourturn.innerHTML = '';
        dom.sub.className = 'en-sub';
        dom.sub.querySelector('.en').textContent = '';
        dom.sub.querySelector('.ja').textContent = '';
    }

    function renderTitle() {
        const lesson = state.lesson;
        dom.title.innerHTML = '';
        const no = el('div', 'no', `LESSON ${String(lesson.band).padStart(2, '0')}-${lesson.id.split('-').slice(1).join(' ').toUpperCase().slice(0, 18)}`);
        const h = el('h2');
        [...lesson.title].forEach((ch, i) => {
            const span = el('span', 'ch', ch === ' ' ? ' ' : ch);
            span.style.setProperty('--i', i);
            h.appendChild(span);
        });
        dom.title.append(no, h, el('p', '', `${lesson.titleJa} ／ ${SCENE_LABELS[lesson.scene] || ''}`));
    }

    function renderSituation(on) {
        const lesson = state.lesson;
        if (on && !dom.situation.dataset.ready) {
            dom.situation.innerHTML = '';
            dom.situation.append(document.createTextNode(lesson.situation));
            const cast = el('span', 'cast');
            lesson.cast.forEach((member, i) => {
                const b = el('b', `c${i}`, `${member.name}`);
                cast.append(b, document.createTextNode(` (${member.role})${i === 0 ? '  ×  ' : ''}`));
            });
            dom.situation.append(cast);
            dom.situation.dataset.ready = '1';
        }
        dom.situation.classList.toggle('on', on);
    }

    function renderSubtitle(s) {
        const enEl = dom.sub.querySelector('.en');
        const jaEl = dom.sub.querySelector('.ja');
        enEl.innerHTML = '';
        const who = el('span', 'who', `${state.lesson.cast[s.side]?.name || ''}`);
        dom.sub.className = `en-sub s${s.side}${s.key ? ' key' : ''}${state.showJa ? '' : ' hide-ja'}`;
        void dom.sub.offsetWidth;
        dom.sub.classList.add('enter');
        dom.sub.prepend(who);
        dom.sub.querySelectorAll('.who').forEach((node, i) => { if (i > 0) node.remove(); });
        let pos = 0;
        s.text.split(/(\s+)/).forEach(part => {
            if (/^\s+$/.test(part) || !part) {
                enEl.append(document.createTextNode(part));
            } else {
                const span = el('span', 'w', part);
                span.dataset.start = String(pos);
                enEl.append(span);
            }
            pos += part.length;
        });
        jaEl.textContent = s.ja || '';
    }

    function highlightWord(charIndex) {
        const words = [...dom.sub.querySelectorAll('.en .w')];
        let current = -1;
        words.forEach((word, i) => {
            if (Number(word.dataset.start) <= charIndex) current = i;
        });
        words.forEach((word, i) => {
            word.classList.toggle('on', i <= current);
            word.classList.toggle('now', i === current);
        });
    }

    function renderRecap(upto) {
        const lesson = state.lesson;
        if (!dom.recap.childElementCount) {
            dom.recap.append(el('div', 'head', '◆ KEY PHRASES ◆'));
            lesson.phrases.forEach((phrase, i) => {
                const card = el('div', 'card');
                card.append(el('span', 'n', String(i + 1).padStart(2, '0')));
                const p = el('span', 'p', phrase.en);
                p.append(el('small', '', phrase.ja));
                card.append(p, el('span', 'note', phrase.note || ''));
                dom.recap.append(card);
            });
        }
        [...dom.recap.querySelectorAll('.card')].forEach((card, i) => {
            card.classList.toggle('in', i <= upto);
            card.classList.toggle('now', i === upto);
        });
    }

    function renderYourTurn(model) {
        const lesson = state.lesson;
        if (!dom.yourturn.childElementCount) {
            dom.yourturn.append(el('div', 'label', 'YOUR TURN'), el('div', 'q', lesson.yourTurn.ja));
            const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
            if (Recognition) {
                const mic = el('button', 'en-mic', '🎤 英語で言ってみる');
                mic.type = 'button';
                const heard = el('div', 'en-heard', '');
                mic.addEventListener('click', () => listen(mic, heard));
                dom.yourturn.append(mic, heard);
            } else {
                dom.yourturn.append(el('div', 'en-heard', '声に出して言ってみよう'));
            }
            dom.yourturn.append(el('div', 'model', ''));
        }
        const modelEl = dom.yourturn.querySelector('.model');
        if (model && !modelEl.textContent) {
            modelEl.textContent = `▶ ${lesson.yourTurn.en}`;
            modelEl.classList.add('in');
        }
    }

    /** マイクで聞き取り、言い方の例とどれだけ同じ単語が言えたかを出す。聞いているあいだは動画を止めておく */
    function listen(button, out) {
        const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!Recognition || button.classList.contains('rec')) return;
        const rec = new Recognition();
        rec.lang = 'en-US';
        rec.interimResults = false;
        rec.maxAlternatives = 1;
        state.thinkHold = true;
        button.classList.add('rec');
        button.textContent = '● 聞いています…';
        const words = text => String(text).toLowerCase().replace(/[^a-z' ]/g, ' ').split(/\s+/).filter(Boolean);
        rec.onresult = event => {
            const said = event.results[0][0].transcript;
            const model = words(state.lesson.yourTurn.en);
            const got = new Set(words(said));
            const hit = model.filter(word => got.has(word)).length;
            const score = Math.round((hit / Math.max(1, model.length)) * 100);
            out.innerHTML = '';
            out.append(document.createTextNode(`聞き取り: "${said}"  `), el('b', '', `一致 ${score}%`));
            if (score >= 60) sfx.correct(2); else sfx.tick();
        };
        rec.onerror = () => { out.textContent = '聞き取れませんでした (マイクの許可を確認してください)'; };
        rec.onend = () => {
            button.classList.remove('rec');
            button.textContent = '🎤 もう一度';
            state.thinkHold = false;
        };
        try {
            rec.start();
        } catch {
            state.thinkHold = false;
        }
    }

    // ---------------- 段取りの開始
    function enterSeg(index) {
        state.utter?.cancel();
        state.utter = null;
        state.idx = index;
        state.segStart = now();
        state.segPaused = 0;
        state.speechDone = true;
        state.boundarySeen = false;
        const s = seg();
        if (!s) return finish();
        const lesson = state.lesson;

        if (s.kind === 'intro') {
            clearOverlays();
            renderTitle();
            sfx.lessonStart();
            state.targetZoom = 1.35;
            state.targetCamX = 0;
            state.targetCamY = -6;
        }
        if (s.kind === 'setup') {
            dom.title.classList.add('out');
            renderSituation(true);
            sfx.whoosh();
            state.targetZoom = 1;
            state.targetCamY = 0;
        }
        if (s.kind === 'line') {
            if (s.i === 0) renderSituation(false);
            const previous = state.timeline.segs[index - 1];
            if (previous?.kind === 'line' && previous.side !== s.side) state.streak = 1;
            renderSubtitle(s);
            const speakerU = s.side === 0 ? -1 : 1;
            state.targetCamX = speakerU * 9;
            state.targetZoom = s.key ? 1.14 : 1.07;
            state.targetTilt = 0;
            if (s.key) {
                state.sweep = 1;
                sfx.keyPhrase();
                addSparks(s.side === 0 ? 38 : 122, 40, s.side === 0 ? C.orange : C.cyan, 26);
            }
            state.moods = [null, null];
            if (s.fx) {
                state.moods[s.side] = s.fx;
                state.moodAt[s.side] = now();
                if (s.fx === 'surprise') { state.punch = 1; state.targetTilt = s.side === 0 ? -0.03 : 0.03; sfx.surprise(); dom.stage.classList.remove('shake'); void dom.stage.offsetWidth; dom.stage.classList.add('shake'); }
                if (s.fx === 'ring') sfx.ring();
                if (s.fx === 'cheer' || s.fx === 'laugh') addSparks(80, 30, C.gold, 40);
            }
            startSpeech(s, true);
        }
        if (s.kind === 'recapTitle') {
            dom.sub.className = 'en-sub';
            dom.sub.querySelector('.en').textContent = '';
            dom.sub.querySelector('.ja').textContent = '';
            dom.sub.querySelector('.who')?.remove();
            renderRecap(-1);
            sfx.whoosh();
            state.targetZoom = 0.92;
            state.targetCamX = 0;
            state.targetCamY = -8;
        }
        if (s.kind === 'phrase') {
            renderRecap(s.i);
            sfx.keyPhrase();
            startSpeech(s, false);
        }
        if (s.kind === 'think') {
            dom.recap.innerHTML = '';
            renderYourTurn(false);
            sfx.slam();
            state.targetZoom = 1.05;
            state.targetCamX = 9;
            state.targetCamY = 0;
        }
        if (s.kind === 'model') {
            renderYourTurn(true);
            startSpeech(s, false);
            state.moods = [null, 'cheer'];
            state.moodAt[1] = now();
        }
        if (s.kind === 'outro') {
            dom.yourturn.innerHTML = '';
            state.targetZoom = 1.5;
            state.targetCamX = 0;
            state.targetCamY = -10;
            addSparks(80, 45, C.cyan, 80);
            addSparks(80, 45, C.gold, 40);
        }
        updateControls();
    }

    function startSpeech(s, subtitle) {
        if (!speech.supported) {
            state.speechDone = true;
            return;
        }
        state.speechDone = false;
        const handle = speak(s.text, {
            voice: s.voice,
            rate: state.timeline.rate,
            onWord: charIndex => {
                state.boundarySeen = true;
                state.wordAt = now();
                state.talk = 1;
                if (subtitle) highlightWord(charIndex);
            }
        });
        state.utter = handle;
        handle.done.then(() => {
            if (state.utter !== handle) return;
            state.speechDone = true;
            if (subtitle) highlightWord(1e9);
        });
    }

    function finish() {
        state.utter?.cancel();
        state.playing = false;
        state.finished = true;
        updateControls();
        onFinish?.();
    }

    // ---------------- 毎フレーム
    function addSparks(u, v, color, n) {
        if (REDUCED) return;
        for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2;
            const sp = 0.3 + Math.random() * 1.4;
            state.sparks.push({ u, v, vu: Math.cos(a) * sp, vv: Math.sin(a) * sp - 0.4, life: 1, color });
        }
    }

    function advance() {
        const s = seg();
        if (!s || !state.playing) return;
        const elapsed = segElapsed();
        // 字幕の単語を時間で光らせる (端末が単語の区切りを知らせないとき)
        if (s.kind === 'line' && !state.boundarySeen && s.speech) {
            const ratio = Math.min(1, elapsed / s.speech);
            const len = s.text.length;
            highlightWord(Math.floor(ratio * len));
        }
        if (s.kind === 'think' && state.thinkHold) {
            state.segPaused += 16;
        }
        const minimum = s.speech ? s.est * 0.85 : s.est;
        if (elapsed >= minimum && state.speechDone) enterSeg(state.idx + 1);
    }

    function draw() {
        const W = state.W;
        const H = state.H;
        const t = (now() - state.t0) / 1000;
        const s = seg();
        const lesson = state.lesson;
        ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, W, H);
        if (!lesson) return;
        const map = stageMap(W, H);

        // カメラ
        const ease = REDUCED ? 1 : 0.06;
        state.camX += (state.targetCamX - state.camX) * ease;
        state.camY += (state.targetCamY - state.camY) * ease;
        state.zoom += (state.targetZoom - state.zoom) * ease;
        state.tilt += (state.targetTilt - state.tilt) * ease;
        state.punch = Math.max(0, state.punch - 0.04);
        const zoom = state.zoom * (1 + state.punch * 0.08);
        const cx = W / 2;
        const cy = map.Y(52);
        ctx.translate(cx, cy);
        ctx.rotate(state.tilt);
        ctx.scale(zoom, zoom);
        ctx.translate(-cx - state.camX * map.s, -cy - state.camY * map.s);

        const kind = s?.kind || 'idle';
        const elapsed = s ? segElapsed() : 0;
        const progress = s ? Math.min(1, elapsed / s.est) : 0;
        const setupIndex = state.timeline.segs.findIndex(item => item.kind === 'setup');
        const reveal = state.idx < setupIndex ? (kind === 'intro' ? progress * 0.35 : 0) : state.idx === setupIndex ? 0.35 + progress * 0.65 : 1;
        const build = state.idx < setupIndex ? 0 : state.idx === setupIndex ? Math.min(1, progress * 1.4) : 1;
        const rush = s?.fx === 'rush' ? 3 : 1;

        drawFloor(ctx, map, t * rush, lesson.band >= 7 ? C.red : C.cyan, 1);
        drawSet(ctx, map, lesson.scene, t, reveal);

        // 話していないほうは少し暗く、まとめと自分の番では2人とも下がる
        const recapLike = ['recapTitle', 'phrase'].includes(kind);
        const speaking = kind === 'line' && !state.speechDone ? s.side : kind === 'model' && !state.speechDone ? 1 : -1;
        state.talk = Math.max(0, state.talk - 0.08);
        const talkAmp = speaking >= 0 ? (state.boundarySeen ? Math.max(state.talk, 0.25) : 0.4 + Math.abs(Math.sin(t * 17)) * 0.6) : 0;
        const portrait = map.portrait;
        const scale = portrait ? 1.25 : 1;
        [0, 1].forEach(side => {
            const mood = state.moods[side];
            drawAvatar(ctx, map, {
                side,
                u: side === 0 ? (portrait ? 30 : 36) : (portrait ? 130 : 124),
                name: lesson.cast[side]?.name || '',
                role: lesson.cast[side]?.role || '',
                t,
                talk: speaking === side ? talkAmp : 0,
                speaking: speaking === side,
                build,
                dim: recapLike || (kind === 'line' && s.side !== side) || (kind === 'think' && side === 0),
                mood,
                moodT: (now() - state.moodAt[side]) / 1000,
                facing: side === 0 ? 1 : -1,
                scale
            });
        });

        // タイトルの幾何学の輪
        if (kind === 'intro' || kind === 'outro') {
            const k = kind === 'intro' ? 1 - Math.max(0, progress - 0.7) / 0.3 : progress;
            for (let i = 0; i < 4; i++) {
                ctx.globalAlpha = 0.8 * k;
                glow(ctx, map, i % 2 ? C.red : C.cyan, 1, 1, p => p.hex(80, 42, 10 + i * 7 + Math.sin(t * 2 + i) * 1.5, t * (i % 2 ? -0.6 : 0.4) + i));
            }
            ctx.globalAlpha = 1;
        }
        // まとめのデータの核
        if (recapLike) {
            for (let i = 0; i < 3; i++) {
                ctx.globalAlpha = 0.35;
                glow(ctx, map, C.gold, 0.8, 1, p => p.hex(80, 44, 18 + i * 9, t * (0.3 + i * 0.2)));
            }
            ctx.globalAlpha = 1;
        }
        // 自分の番の秒読みの輪
        if (kind === 'think') {
            const left = 1 - progress;
            glow(ctx, map, C.orange, 1.6, 1, p => p.arc(80, 44, 22, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left));
            label(ctx, map, String(Math.ceil(left * (s.est / 1000))), 80, 44, { size: 9, color: C.orange, alpha: 0.35 });
        }
        // 覚えたい言い回しの光の掃き
        if (state.sweep > 0) {
            state.sweep = Math.max(0, state.sweep - 0.012);
            const x = (1 - state.sweep) * 200 - 20;
            glow(ctx, map, C.gold, 1.4, 1, p => { p.line(x - 30, 84, x, 84); });
        }
        // 火花
        state.sparks = state.sparks.filter(spark => spark.life > 0);
        state.sparks.forEach(spark => {
            spark.u += spark.vu;
            spark.v += spark.vv;
            spark.vv += 0.03;
            spark.life -= 0.02;
            ctx.globalAlpha = Math.max(0, spark.life);
            glow(ctx, map, spark.color, 0.8, 1, p => p.line(spark.u, spark.v, spark.u - spark.vu * 1.5, spark.v - spark.vv * 1.5));
        });
        ctx.globalAlpha = 1;
        // 速さの線
        if (s?.fx === 'rush' && !REDUCED) {
            for (let i = 0; i < 10; i++) {
                const v = (i * 9 + t * 60) % 90;
                ctx.globalAlpha = 0.3;
                glow(ctx, map, C.white, 0.5, 1, p => p.line(((t * 200 + i * 37) % 200) - 20, v, ((t * 200 + i * 37) % 200) - 4, v));
            }
            ctx.globalAlpha = 1;
        }

        // 周辺を暗く (ビネット)
        ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
        const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
        vg.addColorStop(0, 'rgba(0,0,0,0)');
        vg.addColorStop(1, 'rgba(0,0,0,0.7)');
        ctx.fillStyle = vg;
        ctx.fillRect(0, 0, W, H);
    }

    function updateControls() {
        dom.playBtn.textContent = state.playing ? '❚❚' : '▶';
        dom.bigplay.hidden = state.playing || state.finished;
        const tl = state.timeline;
        if (!tl) return;
        const s = seg();
        const pos = s ? s.at + Math.min(s.est, Math.max(0, segElapsed())) : state.finished ? tl.total : 0;
        dom.fill.style.width = `${(pos / tl.total) * 100}%`;
        dom.time.textContent = `${fmtTime(pos)} / ${fmtTime(tl.total)}`;
    }

    function loop() {
        advance();
        draw();
        updateControls();
        state.raf = requestAnimationFrame(loop);
    }

    // ---------------- 外から使う操作
    const api = {
        load(lesson) {
            api.stop();
            state.lesson = lesson;
            state.timeline = buildTimeline(lesson, state.speed);
            state.idx = -1;
            state.playing = false;
            state.started = false;
            state.finished = false;
            state.camX = state.targetCamX = 0;
            state.camY = state.targetCamY = -6;
            state.zoom = state.targetZoom = 1.35;
            state.tilt = state.targetTilt = 0;
            state.moods = [null, null];
            state.sparks = [];
            clearOverlays();
            dom.situation.classList.remove('on');
            delete dom.situation.dataset.ready;
            dom.complete.classList.remove('on');
            dom.complete.innerHTML = '';
            renderTitle();
            // 目盛り (せりふの区切り)
            dom.timeline.querySelectorAll('.mark').forEach(node => node.remove());
            state.timeline.segs.filter(item => item.kind === 'line' && item.key).forEach(item => {
                const mark = el('span', 'mark');
                mark.style.left = `${(item.at / state.timeline.total) * 100}%`;
                dom.timeline.append(mark);
            });
            resize();
            cancelAnimationFrame(state.raf);
            state.raf = requestAnimationFrame(loop);
            onNote?.(speech.supported ? '' : 'この端末では英語の読み上げが使えないため、字幕だけで進みます。');
            updateControls();
        },
        play() {
            if (!state.lesson) return;
            sfx.unlock();
            if (state.finished) api.restart();
            if (!state.started) {
                state.started = true;
                state.playing = true;
                onFirstPlay?.(state.lesson);
                enterSeg(0);
                return;
            }
            if (state.playing) return;
            state.playing = true;
            state.segPaused += now() - state.pausedAt;
            const s = seg();
            // 止めたせりふは頭から言い直す
            if (s?.text && !state.speechDone) {
                state.segStart = now();
                state.segPaused = 0;
                startSpeech(s, s.kind === 'line');
            }
            updateControls();
        },
        pause() {
            if (!state.playing) return;
            state.playing = false;
            state.pausedAt = now();
            if (state.utter) {
                state.utter.cancel();
                state.utter = null;
                state.speechDone = false;
            }
            updateControls();
        },
        toggle() {
            if (state.playing) api.pause(); else api.play();
        },
        restart() {
            state.started = false;
            state.finished = false;
            state.playing = false;
            dom.complete.classList.remove('on');
            api.load(state.lesson);
        },
        /** いまのせりふ (無ければ直前のせりふ) をもう一度 */
        replayLine() {
            if (!state.started || state.finished) return;
            let index = state.idx;
            while (index > 0 && state.timeline.segs[index].kind !== 'line') index -= 1;
            if (state.timeline.segs[index]?.kind !== 'line') return;
            state.playing = true;
            enterSeg(index);
        },
        setSpeed() {
            const next = SPEEDS[(SPEEDS.indexOf(state.speed) + 1) % SPEEDS.length];
            state.speed = next;
            if (state.timeline) {
                const old = state.timeline;
                state.timeline = buildTimeline(state.lesson, next);
                // 進み具合は同じ段取りから続ける
                if (state.idx >= 0) state.timeline.segs[state.idx] && (state.timeline.segs[state.idx].at = old.segs[state.idx].at * (state.timeline.total / old.total));
            }
            return next;
        },
        setJa(on) {
            state.showJa = on;
            dom.sub.classList.toggle('hide-ja', !on);
        },
        stop() {
            state.utter?.cancel();
            state.utter = null;
            if (speech.supported) window.speechSynthesis.cancel();
            state.playing = false;
            cancelAnimationFrame(state.raf);
        },
        get playing() { return state.playing; },
        get finished() { return state.finished; },
        get lesson() { return state.lesson; },
        get totalMs() { return state.timeline?.total || 0; }
    };
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) api.pause();
    });
    return api;
}
