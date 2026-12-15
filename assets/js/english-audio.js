// 英語タブ (64.0〜) の録音と計測 (設計書 6.1 の段階1〜4・6.3)。
//   録音: MediaRecorder (保存して節目の聞き比べに使う)
//   休止と発声時間: 録音の音量から取る (文字起こしには頼らない)。10ms ごとの音量 (dB) で音声区間を判定する
//   音節: 文字起こしがあれば文字から数える (サーバー)。無いときの予備として音量の山 (音節核) を数える (de Jong & Wempe 2009 の考え方)
//   文字起こし: ブラウザの音声認識 (Web Speech API)。使えない端末では空になり、サーバーは音節核と音量だけで測る

const FRAME_MS = 10;
export const PAUSE_MIN_MS = 250;

export function speechRecognitionSupported() {
    return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

export function recordingSupported() {
    return Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
}

function pickMime() {
    const list = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/aac'];
    return list.find(m => window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || '';
}

/**
 * 録音を1本始める。返り値の stop() で { blob, mime, frames, transcript, asr, elapsedSec } が返る。
 * onLevel(db) は画面の音量計用、onTranscript(text) は途中経過の文字起こし用
 */
export async function startRecording({ onLevel, onTranscript, useAsr = true } = {}) {
    const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, sampleRate: 16000, echoCancellation: true, noiseSuppression: false, autoGainControl: false }
    });
    const mime = pickMime();
    const recorder = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 32000 } : undefined);
    const chunks = [];
    recorder.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };

    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC();
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    const frames = [];
    const startedAt = performance.now();
    let lastFrame = startedAt;
    let running = true;
    // requestAnimationFrame は画面が隠れると止まるので setInterval で 10ms ごとに取る
    const timer = setInterval(() => {
        if (!running) return;
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < buf.length; i += 1) sum += buf[i] * buf[i];
        const db = 10 * Math.log10(sum / buf.length + 1e-12);
        const now = performance.now();
        // タイマーが遅れた分は同じ値で埋めて時間軸を保つ
        const steps = Math.max(1, Math.round((now - lastFrame) / FRAME_MS));
        for (let i = 0; i < steps; i += 1) frames.push(db);
        lastFrame = now;
        if (onLevel) onLevel(db);
    }, FRAME_MS);

    // 文字起こし
    let finalText = '';
    let interim = '';
    let asrWorked = false;
    let recognition = null;
    const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (useAsr && Rec) {
        recognition = new Rec();
        recognition.lang = 'en-US';
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.maxAlternatives = 1;
        recognition.onresult = e => {
            interim = '';
            for (let i = e.resultIndex; i < e.results.length; i += 1) {
                const r = e.results[i];
                if (r.isFinal) { finalText += `${r[0].transcript.trim()} `; asrWorked = true; }
                else interim += r[0].transcript;
            }
            if (onTranscript) onTranscript(`${finalText}${interim}`.trim());
        };
        recognition.onerror = () => {};
        // 無音が続くと勝手に止まるので、録音中は張り直す
        recognition.onend = () => { if (running) { try { recognition.start(); } catch (e) { /* 二重起動 */ } } };
        try { recognition.start(); } catch (e) { recognition = null; }
    }

    recorder.start(1000);

    return {
        stream,
        async stop() {
            running = false;
            clearInterval(timer);
            const elapsedSec = (performance.now() - startedAt) / 1000;
            if (recognition) { try { recognition.stop(); } catch (e) { /* 止まっている */ } }
            const blob = await new Promise(resolve => {
                recorder.onstop = () => resolve(new Blob(chunks, { type: mime || 'audio/webm' }));
                try { recorder.stop(); } catch (e) { resolve(new Blob(chunks, { type: mime || 'audio/webm' })); }
            });
            stream.getTracks().forEach(t => t.stop());
            try { await ctx.close(); } catch (e) { /* 閉じている */ }
            // 最後の確定を少し待つ
            await new Promise(r => setTimeout(r, 400));
            const transcript = `${finalText}${interim}`.trim();
            return { blob, mime: mime || 'audio/webm', frames, transcript, asr: asrWorked || Boolean(interim), elapsedSec };
        },
        cancel() {
            running = false;
            clearInterval(timer);
            if (recognition) { try { recognition.abort(); } catch (e) { /* */ } }
            try { recorder.stop(); } catch (e) { /* */ }
            stream.getTracks().forEach(t => t.stop());
            ctx.close().catch(() => {});
        }
    };
}

function percentile(sorted, f) {
    if (!sorted.length) return -100;
    return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(f * sorted.length)))];
}

/**
 * 音量の列から 発声時間・休止・音節核・SN比 を出す。
 *   雑音の床 = 10パーセンタイル、声の大きさ = 95パーセンタイル。閾値はその間の35%の位置 (最低でも床 +9dB)
 *   休止 = 最初と最後の発声の間にある 250ms 以上の無音。250ms 未満の無音は発声時間に含める (設計書 6.2)
 */
export function analyzeFrames(frames) {
    const sorted = [...frames].sort((a, b) => a - b);
    const floor = percentile(sorted, 0.10);
    const loud = percentile(sorted, 0.95);
    const thr = Math.max(floor + 9, floor + (loud - floor) * 0.35);
    const voiced = frames.map(db => db > thr);
    const first = voiced.indexOf(true);
    const last = voiced.lastIndexOf(true);
    const minRun = PAUSE_MIN_MS / FRAME_MS;
    let pauseCount = 0;
    let pauseFrames = 0;
    let phonFrames = 0;
    if (first >= 0) {
        let i = first;
        while (i <= last) {
            if (voiced[i]) { phonFrames += 1; i += 1; continue; }
            let j = i;
            while (j <= last && !voiced[j]) j += 1;
            const run = j - i;
            if (run >= minRun) { pauseCount += 1; pauseFrames += run; } else phonFrames += run;
            i = j;
        }
    }
    // 音節核: 5フレーム (50ms) の移動平均の山のうち、閾値より上で、前の山との間に 2dB 以上の谷があるもの
    const smooth = frames.map((_, i) => {
        let s = 0; let n = 0;
        for (let k = Math.max(0, i - 2); k <= Math.min(frames.length - 1, i + 2); k += 1) { s += frames[k]; n += 1; }
        return s / n;
    });
    let nuclei = 0;
    let lastPeakVal = null;
    let minSince = Infinity;
    let lastPeakAt = -100;
    for (let i = 1; i < smooth.length - 1; i += 1) {
        minSince = Math.min(minSince, smooth[i]);
        const peak = smooth[i] >= smooth[i - 1] && smooth[i] > smooth[i + 1] && smooth[i] > thr;
        if (!peak) continue;
        const dipOk = lastPeakVal == null || (Math.min(lastPeakVal, smooth[i]) - minSince >= 2);
        if (dipOk && i - lastPeakAt >= 8) {
            nuclei += 1;
            lastPeakAt = i;
            lastPeakVal = smooth[i];
            minSince = Infinity;
        } else if (lastPeakVal != null && smooth[i] > lastPeakVal) {
            lastPeakVal = smooth[i];
        }
    }
    return {
        phonationSec: (phonFrames * FRAME_MS) / 1000,
        pauseCount,
        pauseTotalSec: (pauseFrames * FRAME_MS) / 1000,
        nuclei,
        snrDb: Math.round((loud - floor) * 10) / 10,
        speechSpanSec: first >= 0 ? ((last - first + 1) * FRAME_MS) / 1000 : 0
    };
}

// ---- 読み上げ (ロールプレイの相手役・定型句の手本) ----
//   iPhone (WKWebView) は声の一覧が後から届き、voiceschanged も来ないことがある。声を決めずに読むと
//   端末の言語 (日本語) の声でカタカナ英語になるので、読むたびに一覧を取り直し、届くまで少し待つ。
const isEnglish = v => /^en([-_]|$)/i.test(v.lang || '');
function englishVoices() {
    if (!window.speechSynthesis) return [];
    return window.speechSynthesis.getVoices().filter(isEnglish);
}
function pickVoice(list) {
    const us = list.filter(v => /^en[-_]US/i.test(v.lang));
    const pool = us.length ? us : list;
    return pool.find(v => /Samantha|Google US|Jenny|Aria/i.test(v.name))
        || pool.find(v => v.localService && /enhanced|premium/i.test(v.name))
        || pool.find(v => v.localService)
        || pool[0] || null;
}
let voicesReady = null;
function waitVoices(ms = 1500) {
    if (englishVoices().length) return Promise.resolve();
    if (!voicesReady) {
        voicesReady = new Promise(resolve => {
            const t0 = Date.now();
            const tick = () => {
                if (englishVoices().length || Date.now() - t0 >= ms) { voicesReady = null; resolve(); return; }
                setTimeout(tick, 100);
            };
            tick();
        });
    }
    return voicesReady;
}
if (window.speechSynthesis) window.speechSynthesis.getVoices();

export function speak(text, { rate = 0.95 } = {}) {
    return new Promise(resolve => {
        if (!window.speechSynthesis || !text) { resolve(); return; }
        const say = () => {
            window.speechSynthesis.cancel();
            const u = new SpeechSynthesisUtterance(text);
            u.lang = 'en-US';
            u.rate = rate;
            const v = pickVoice(englishVoices());
            if (v) { u.voice = v; u.lang = v.lang; }
            u.onend = () => resolve();
            u.onerror = () => resolve();
            window.speechSynthesis.speak(u);
        };
        // 一覧が既にあればタップの中のまま読む (iPhone はタップの外だと鳴らないことがある)
        if (englishVoices().length) say(); else waitVoices().then(say);
    });
}

/** iOS は最初の読み上げをタップの中で始めないと鳴らないので、タップのたびに空の読み上げで解錠する */
export function primeSpeech() {
    if (!window.speechSynthesis) return;
    try {
        const u = new SpeechSynthesisUtterance(' ');
        u.lang = 'en-US';
        u.volume = 0;
        window.speechSynthesis.speak(u);
    } catch (e) { /* */ }
}
