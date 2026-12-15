// assets/js/main.js

const SCORES_CONTAINER = document.getElementById('scores-container');
// 削除: const TITLES_CONTAINER = document.getElementById('titles-container');
const LAST_UPDATE_ELEMENT = document.getElementById('last-update');
const SPORTS_BETS_CONTAINER = document.getElementById('sports-bets-container');
const HOME_MANABA_ASSIGNMENT_LIST = document.getElementById('home-manaba-assignment-list');
const HOME_MANABA_MESSAGE = document.getElementById('home-manaba-message');
const REFRESH_BUTTON = document.getElementById('refresh-button');

const EXCLUDED_PLAYERS = [MAHJONG_CPU_NAME];  // CPU席はランキングに出さない (common.js で定義)
const HOME_RULES_CONTAINER = document.getElementById('home-rules');
let homeLatestScores = [];
const LS_DATA_KEY = 'cachedHomeData';
const HOME_MANABA_SYNC_INTERVAL_MS = 60 * 60 * 1000;
/**
 * データを受け取って全セクションを描画する
 */
function renderWithData(allData, isStale = false) {
    if (!SCORES_CONTAINER || !SPORTS_BETS_CONTAINER || !LAST_UPDATE_ELEMENT) return;

    const rawScores = allData.scores || [];
    homeLatestScores = rawScores;
    const sportsBets = allData.sports_bets || [];

    if (rawScores.length === 0) {
        SCORES_CONTAINER.innerHTML = '<p class="error">データが見つかりませんでした。</p>';
        return;
    }

    const displayScores = rawScores.filter(p => !EXCLUDED_PLAYERS.includes(p.name));
    // 借りたレートも通常のレートなので、順位はレートそのままで付ける。借金は額を添えて見せる
    const sortedScores = [...displayScores].sort((a, b) => b.score - a.score);
    const debts = buildDebtMap(allData.loans);

    let html = '<ul class="ranking-list">';
    sortedScores.forEach((player, index) => {
        const rank = index + 1;
        const rankClass = rank === 1 ? 'rank-1' : rank === 2 ? 'rank-2' : rank === 3 ? 'rank-3' : '';
        let memberMark = '', nameClass = 'player-name';
        if (player.status === 'luxury') {
            memberMark = '<span class="luxury-mark" title="ラグジュアリー会員">💎</span>';
            nameClass += ' luxury-name';
        } else if (player.status === 'pro') {
            memberMark = '<span class="pro-mark" title="プロ会員">⭐</span>';
        }
        const debt = debts.get(player.name) || 0;
        const debtHtml = debt > 0
            ? `<span class="player-debt" title="借りているレート (利息込み)。返すまで毎日 0:05 に利息が付きます">${escapeText(formatDebtLabel(debt))}</span>`
            : '';
        // トークン (58.3〜。HL で手に入れる) はレートの左に出す
        const tokens = Math.max(0, Math.floor(Number(player.tokens) || 0));
        // 持っている数だけトークンの絵を並べる (59.4〜。58.3〜59.3 は1つの絵と「×N」)。少し重ねて、横に長くなりすぎないようにする
        const tokenImage = `<img src="assets/img/hl/token.webp" onerror="this.onerror=null;this.src='assets/img/token.svg'" alt="">`;
        const tokenHtml = tokens > 0
            ? `<span class="player-tokens" title="トークン ${tokens}つ" aria-label="トークン ${tokens}つ">${tokenImage.repeat(tokens)}</span>`
            : '';
        html += `
            <li class="ranking-item ${rankClass}${debt > 0 ? ' in-debt' : ''}">
                <span class="rank-num">#${rank}</span>
                <span class="${nameClass}">${escapeText(player.name)} ${memberMark}</span>
                <span class="player-score-wrap">
                    <span class="player-score-row">${tokenHtml}<span class="player-score">${formatRate(player.score)}</span></span>
                    ${debtHtml}
                </span>
            </li>`;
    });
    html += '</ul>';
    SCORES_CONTAINER.innerHTML = html;

    renderSportsBets(sportsBets, displayScores);
    renderHomeRules(allData);
    // 見出しの船長のひとこと (home-captain.js)
    window.qjongCaptain?.update({ scores: rawScores, loans: allData.loans, sportsBets });
    const timeStr = new Date().toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    LAST_UPDATE_ELEMENT.textContent = isStale ? `キャッシュ表示 (更新中...)` : `最終更新: ${timeStr}`;
}

/**
 * 「いまのルール」: 管理画面で変えられる数値のうち、誰でも知っておくべきもの。
 * 古いキャッシュには項目が無いことがあるので、無ければ既定値で出す
 */
function renderHomeRules(allData) {
    if (!HOME_RULES_CONTAINER) return;
    const baseline = normalizeRate(allData.rate_baseline ?? RATE_BASELINE_DEFAULT);
    const reversionPercent = (normalizeReversionRate(allData.rate_reversion_rate) * 100).toFixed(1).replace(/\.0$/, '');
    const flat = Math.max(0, Math.round(toFiniteNumber(allData.rate_reversion_flat, RATE_REVERSION_FLAT_DEFAULT)));
    const attendanceMinRate = normalizeAttendanceMinRate(allData.attendance_min_rate);
    const loanSettings = normalizeLoanSettings({ loan_interest_rate: allData.loan_settings?.interestRate });
    const loanMultiplier = Math.round((1 + loanSettings.interestRate) * 100) / 100;

    const rules = [
        {
            label: '毎日の徴収率',
            value: `${reversionPercent}%${flat > 0 ? ` + ${formatRate(flat)}` : ''}`,
            note: `毎日 0:05 に基準 ${formatRate(baseline)} との差 × ${reversionPercent}%${flat > 0 ? ` + ${formatRate(flat)}` : ''} だけ基準へ寄せる (高い人は下がり、低い人は上がる)`
        },
        {
            label: '出席の表示条件',
            value: `${formatRate(attendanceMinRate)} 以上`,
            note: 'レートがこれ未満だと出席登録ボタンと出席通知が出ない'
        },
        {
            label: '貸し出しの利率',
            value: `1日 ${formatLoanInterestRate(loanSettings.interestRate)}`,
            note: `借金が残ったまま日付をまたぐと、毎日 0:05 に ×${loanMultiplier} (複利)。当日中に返せば無利息`
        }
    ];
    HOME_RULES_CONTAINER.innerHTML = rules.map(rule => `
        <div class="home-rule">
            <span class="home-rule-label">${escapeText(rule.label)}</span>
            <strong class="home-rule-value">${escapeText(rule.value)}</strong>
            <span class="home-rule-note">${escapeText(rule.note)}</span>
        </div>`).join('');
}

/**
 * キャッシュから即時描画 → バックグラウンドで最新取得して更新
 */
async function renderScores() {
    if (!SCORES_CONTAINER || !SPORTS_BETS_CONTAINER || !LAST_UPDATE_ELEMENT) return;

    // 1. キャッシュがあれば即座に描画 (ローディング表示なし)
    const cached = localStorage.getItem(LS_DATA_KEY);
    if (cached) {
        try {
            renderWithData(JSON.parse(cached), true);
        } catch (e) {
            SCORES_CONTAINER.innerHTML = loadingSkeletonHtml(3, 'ランキングを読み込み中');
        }
    } else {
        SCORES_CONTAINER.innerHTML = loadingSkeletonHtml(3, 'ランキングを読み込み中');
        SPORTS_BETS_CONTAINER.innerHTML = loadingSkeletonHtml(1, 'くじデータを読み込み中');
    }

    // 2. 最新データを取得して更新
    const allData = await fetchHomeData();
    if (!allData.scores || allData.scores.length === 0) {
        if (!cached) SCORES_CONTAINER.innerHTML = '<p class="error">データ取得に失敗しました。</p>';
        return;
    }

    renderWithData(allData, false);
    localStorage.setItem(LS_DATA_KEY, JSON.stringify(allData));
}

function loadingSkeletonHtml(rows = 1, label = '読み込み中') {
    const rowsHtml = '<div class="skeleton skeleton-row"></div>'.repeat(rows);
    return `<div class="loading-placeholder" role="status" aria-label="${label}">${rowsHtml}</div>`;
}

function escapeText(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;'
    }[char]));
}

// manaba と下の「レートの貸し出し」「通知」(home-tools.js) が同時に呼ぶので、サインインは1回にまとめる
let homeSignInInFlight = null;

/** マイページで保存したログイン (localStorage) で Firebase にサインインする。ログインしていなければ false */
async function ensureHomeFirebaseLogin() {
    const username = localStorage.getItem('authUsername');
    const password = localStorage.getItem('authPassword');
    if (!username || !password) return false;
    if (getCurrentFirebaseUidSync()) return true;

    if (!homeSignInInFlight) {
        homeSignInInFlight = qjongSignIn(username, password)
            .then(() => true, error => {
                console.warn('ホームのログインに失敗:', error);
                return false;
            })
            .finally(() => { homeSignInInFlight = null; });
    }
    return homeSignInInFlight;
}

async function renderHomeManabaAssignments() {
    if (!HOME_MANABA_ASSIGNMENT_LIST) return;

    const isLoggedIn = await ensureHomeFirebaseLogin();
    // ログインできたタイミングで、レート推移グラフが空のままなら作り直させる
    if (isLoggedIn) window.qjongRateChart?.healIfEmpty();
    if (!isLoggedIn) {
        HOME_MANABA_ASSIGNMENT_LIST.innerHTML = '<p class="info-text">マイページでログインすると未提出課題を表示できます。</p>';
        return;
    }

    try {
        const record = await fetchManabaAssignmentsFromFirebase();
        renderHomeManabaAssignmentTable(record || { assignments: [] });
        await syncHomeManabaIfStale(record);
    } catch (error) {
        HOME_MANABA_ASSIGNMENT_LIST.innerHTML = '<p class="error">manaba課題の読み込みに失敗しました。</p>';
    }
}

async function syncHomeManabaIfStale(record) {
    const credentials = await fetchManabaCredentialsFromFirebase();
    if (!credentials || !credentials.loginId || !credentials.password) return;

    const lastSynced = Date.parse(record?.lastSyncedAt || '');
    if (Number.isFinite(lastSynced) && Date.now() - lastSynced < HOME_MANABA_SYNC_INTERVAL_MS) return;
    await syncHomeManabaFromServer(false);
}

async function syncHomeManabaFromServer(showProgress) {
    if (showProgress) showMessage(HOME_MANABA_MESSAGE, 'manabaから取得中...', 'info');

    try {
        const data = await syncManabaAssignmentsNow();
        showMessage(HOME_MANABA_MESSAGE, `${data.count}件の未提出課題を取得しました。`, 'success');
        const record = await fetchManabaAssignmentsFromFirebase();
        renderHomeManabaAssignmentTable(record || { assignments: [] });
    } catch (error) {
        showMessage(HOME_MANABA_MESSAGE, `取得エラー: ${error.message}`, 'error');
    }
}

function renderHomeManabaAssignmentTable(record) {
    if (!HOME_MANABA_ASSIGNMENT_LIST) return;
    const assignments = [...(record.assignments || [])].sort((a, b) => {
        return (a.deadline || '9999-12-31').localeCompare(b.deadline || '9999-12-31');
    });
    const syncedAt = record.lastSyncedAt
        ? new Date(record.lastSyncedAt).toLocaleString('ja-JP')
        : '未取得';
    window.qjongCaptain?.setManaba(assignments.length);

    if (!assignments.length) {
        HOME_MANABA_ASSIGNMENT_LIST.innerHTML = `<p class="text-small">最終取得: ${escapeText(syncedAt)}</p><p class="info-text">未提出課題はありません。</p>`;
        return;
    }

    HOME_MANABA_ASSIGNMENT_LIST.innerHTML = `
        <p class="text-small">最終取得: ${escapeText(syncedAt)}</p>
        <div class="career-table-wrap">
            <table class="career-table manaba-assignment-table">
                <thead>
                    <tr>
                        <th>課題</th>
                        <th>授業</th>
                        <th>締切</th>
                        <th>リンク</th>
                    </tr>
                </thead>
                <tbody>
                    ${assignments.map(item => {
                        const urgentClass = isManabaAssignmentUrgent(item) ? ' class="manaba-assignment-urgent"' : '';
                        return `
                        <tr${urgentClass}>
                            <td data-label="課題">${escapeText(item.title || '名称未取得')}</td>
                            <td data-label="授業">${escapeText(item.course || '—')}</td>
                            <td data-label="締切">${escapeText(item.deadlineText || item.deadline || '—')}</td>
                            <td data-label="リンク">${item.url ? `<a class="career-link" href="${escapeText(item.url)}" target="_blank" rel="noopener">開く</a>` : '—'}</td>
                        </tr>`;
                    }).join('')}
                </tbody>
            </table>
        </div>`;
}

/**
 * スポーツくじのタイルを描画する関数
 * @param {Array<Object>} sportsBets - sports_betsデータ
 * @param {Array<Object>} displayScores - ランキングに表示されているプレイヤーのスコア
 */
function renderSportsBets(sportsBets, displayScores) {
    if (!SPORTS_BETS_CONTAINER) return; // ★ 修正: nullチェックを追加

    // OPENとCLOSEDのくじを表示
    const activeBets = sportsBets.filter(bet => bet.status === 'OPEN' || bet.status === 'CLOSED');
    
    if (activeBets.length === 0) {
        SPORTS_BETS_CONTAINER.innerHTML = '<p class="info-text">現在、開催中または結果待ちのくじはありません。</p>';
        return;
    }

    // プレイヤー名の配列を取得
    const playerNames = displayScores.map(p => p.name);

    let html = '<div class="bet-grid">';
    
    activeBets.forEach(bet => {
        let myWagerInfo = '';
        let totalWagers = 0;
        
        const playerWagers = bet.wagers.filter(w => playerNames.includes(w.player));
        
        // プレイヤーごとの合計掛け金を計算
        const playerTotalWagers = playerWagers.reduce((sum, w) => sum + w.amount, 0);

        if (playerTotalWagers > 0) {
            totalWagers = playerTotalWagers;
            myWagerInfo = `<p class="my-wager-text">✅ 合計賭けレート: ${formatRate(totalWagers)}</p>`;
            myWagerInfo += '<ul class="my-wagers-list">';
            
            // プレイヤーごとの個別の賭けを表示
            playerWagers.forEach(wager => {
                const itemDisplay = wager.item.length > 30 ? wager.item.substring(0, 30) + '...' : wager.item;
                // 投票履歴はマイページで確認する形にするため、ここでは簡易表示に
                myWagerInfo += `<li>${itemDisplay} に ${formatRate(wager.amount)}</li>`;
            });

            myWagerInfo += '</ul>';
        } else {
            myWagerInfo = `<p class="my-wager-text">まだ投票されていません。</p>`;
        }
        
        const statusClass = bet.status === 'OPEN' ? 'status-open' : 'status-closed';
        const statusText = bet.status === 'OPEN' ? '【開催中】' : '【締切済み】';

        // 締切日時の表示 (deadlineが有効な場合)
        let deadlineHtml = '';
        if (bet.deadline) {
            const deadline = new Date(bet.deadline);
            const formattedDeadline = deadline.toLocaleDateString('ja-JP', { month: '2-digit', day: '2-digit' }) + ' ' + 
                                      deadline.toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });
            deadlineHtml = `<p class="bet-deadline">締切: ${formattedDeadline}</p>`;
        }

        html += `
            <div class="bet-tile ${statusClass}">
                <h4>${statusText} ${bet.matchName} (#${bet.betId})</h4>
                <div class="odds-info-display">
                    ${deadlineHtml}
                    <!-- 削除: 開設者名の表示 -->
                    <!-- <p class="bet-creator">開設者: <strong>${bet.creator || 'N/A'}</strong></p> -->
                </div>
                ${myWagerInfo}
                <p class="total-wager-text">総賭けレート: ${formatRate(bet.wagers.reduce((sum, w) => sum + w.amount, 0))}</p>
            </div>
        `;
    });
    
    html += '</div>';
    SPORTS_BETS_CONTAINER.innerHTML = html;
}


async function renderHomePage() {
    await Promise.all([
        renderScores(),
        renderHomeManabaAssignments()
    ]);
}

// 初期ロードとボタンイベント
window.onload = renderHomePage;

REFRESH_BUTTON?.addEventListener('click', async () => {
    const originalLabel = REFRESH_BUTTON.textContent;
    REFRESH_BUTTON.disabled = true;
    REFRESH_BUTTON.setAttribute('aria-busy', 'true');
    REFRESH_BUTTON.textContent = '更新中…';
    try {
        loadCafeteriaMenu();
        await renderScores();
        await window.qjongRateChart?.load();
        const isLoggedIn = await ensureHomeFirebaseLogin();
        if (isLoggedIn) {
            await syncHomeManabaFromServer(true);
        } else if (HOME_MANABA_ASSIGNMENT_LIST) {
            HOME_MANABA_ASSIGNMENT_LIST.innerHTML = '<p class="info-text">マイページでログインすると未提出課題を表示できます。</p>';
        }
    } finally {
        REFRESH_BUTTON.disabled = false;
        REFRESH_BUTTON.removeAttribute('aria-busy');
        REFRESH_BUTTON.textContent = originalLabel;
    }
});

// 食堂メニュー (毎回 PDF を取得しなおす)
//   iframe で PDF を出すと iPhone (Safari・アプリ) では1ページ目の一部しか描かれず、動かせもしないので、
//   PDF.js (cdnjs) で絵にして横幅いっぱいにページ全体を出す。大学のサイトは CORS を返さないので、
//   PDF は Cloud Function (cafeteriaMenu) を通して読む。「拡大する」で2倍にし、枠の中で動かして読む
const CAFETERIA_MENU_PDF_URL = 'https://www.cit-s.com/wp/wp-content/themes/cit/syokudo/t.pdf';
const PDFJS_BASE = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
const CAFETERIA_ZOOMS = [1, 2];
const cafeteria = { page: null, zoom: 1, rendering: null, width: 0, resizeTimer: null };

function loadPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = `${PDFJS_BASE}pdf.min.js`;
        script.onload = () => {
            window.pdfjsLib.GlobalWorkerOptions.workerSrc = `${PDFJS_BASE}pdf.worker.min.js`;
            resolve(window.pdfjsLib);
        };
        script.onerror = () => reject(new Error('PDF.js を読み込めませんでした'));
        document.head.appendChild(script);
    });
}

/** いまの枠の幅 × 拡大率で描く (画面の細かさに合わせて、くっきり描く) */
async function renderCafeteriaMenu() {
    const viewer = document.getElementById('tsudanuma-menu-viewer');
    const canvas = document.getElementById('tsudanuma-menu');
    if (!cafeteria.page || !viewer || !canvas) return;
    const width = viewer.clientWidth;
    if (!width) return;
    cafeteria.width = width;
    const base = cafeteria.page.getViewport({ scale: 1 });
    const cssWidth = width * cafeteria.zoom;
    const ratio = Math.min(window.devicePixelRatio || 1, 3);
    const viewport = cafeteria.page.getViewport({ scale: (cssWidth * ratio) / base.width });
    // 描いている途中で幅や拡大率が変わったら、前のは止めて描き直す
    if (cafeteria.rendering) cafeteria.rendering.cancel();
    const next = document.createElement('canvas');
    next.width = Math.floor(viewport.width);
    next.height = Math.floor(viewport.height);
    const task = cafeteria.page.render({ canvasContext: next.getContext('2d'), viewport });
    cafeteria.rendering = task;
    try {
        await task.promise;
    } catch (error) {
        if (error && error.name === 'RenderingCancelledException') return;
        throw error;
    } finally {
        if (cafeteria.rendering === task) cafeteria.rendering = null;
    }
    canvas.width = next.width;
    canvas.height = next.height;
    canvas.getContext('2d').drawImage(next, 0, 0);
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${(cssWidth * base.height) / base.width}px`;
    viewer.dataset.zoom = String(cafeteria.zoom);
}

async function loadCafeteriaMenu() {
    const canvas = document.getElementById('tsudanuma-menu');
    const status = document.getElementById('tsudanuma-menu-status');
    const zoom = document.getElementById('tsudanuma-menu-zoom');
    const link = document.getElementById('tsudanuma-menu-link');
    if (!canvas) return;
    // 「PDFを開く」はキャッシュを避けて常に最新を開く
    if (link) link.href = `${CAFETERIA_MENU_PDF_URL}?t=${Date.now()}`;
    try {
        const pdfjs = await loadPdfJs();
        // 10分ごとに URL を変えて取り直す (Cloud Function の返事は10分使い回してよい)
        const pdf = await pdfjs.getDocument({ url: `${getFunctionsBaseUrl()}/cafeteriaMenu?t=${Math.floor(Date.now() / 600000)}` }).promise;
        cafeteria.page = await pdf.getPage(1);
        await renderCafeteriaMenu();
        status.classList.add('hidden');
        canvas.classList.remove('hidden');
        if (zoom) zoom.disabled = false;
    } catch (error) {
        console.error('食堂メニューの表示に失敗しました:', error);
        status.textContent = 'メニューを表示できませんでした。「PDFを開く」から見てください。';
        status.classList.remove('hidden');
    }
}

document.getElementById('tsudanuma-menu-zoom')?.addEventListener('click', event => {
    const index = CAFETERIA_ZOOMS.indexOf(cafeteria.zoom);
    cafeteria.zoom = CAFETERIA_ZOOMS[(index + 1) % CAFETERIA_ZOOMS.length];
    event.currentTarget.textContent = cafeteria.zoom > 1 ? '元の大きさに戻す' : '拡大する';
    renderCafeteriaMenu().catch(error => console.error('食堂メニューの描き直しに失敗しました:', error));
});

// 幅が変わったら (画面を回したときなど) 描き直す
window.addEventListener('resize', () => {
    window.clearTimeout(cafeteria.resizeTimer);
    cafeteria.resizeTimer = window.setTimeout(() => {
        const viewer = document.getElementById('tsudanuma-menu-viewer');
        if (viewer && Math.abs(viewer.clientWidth - cafeteria.width) > 8) renderCafeteriaMenu().catch(() => {});
    }, 200);
});

loadCafeteriaMenu();

// ヒーロー画像のダブルタップで音を鳴らす (隠し要素)
// 音源は assets/audio/ に置く。ファイルが無い場合は何も起きない。
(function () {
    const HERO_AUDIO_SRC = 'assets/audio/home-hero-doubletap.mp3';
    const DOUBLE_TAP_MS = 400;       // 2回目までの猶予
    const DOUBLE_TAP_SLOP_PX = 40;   // 指のぶれをどこまで同じ位置とみなすか

    const hero = document.querySelector('header.hero');
    if (!hero) return;

    let audio = null;
    let lastTapAt = 0;
    let lastTapX = 0;
    let lastTapY = 0;

    function toggleHeroSound() {
        // 最初にダブルタップされるまで mp3 は取りに行かない
        if (!audio) {
            audio = new Audio(HERO_AUDIO_SRC);
            audio.preload = 'none';
        }

        // 鳴っている最中のダブルタップは停止にする
        if (!audio.paused) {
            audio.pause();
            audio.currentTime = 0;
            return;
        }

        audio.currentTime = 0;
        audio.play().catch(error => {
            console.warn(`${HERO_AUDIO_SRC} を再生できませんでした:`, error);
        });
    }

    hero.addEventListener('click', event => {
        const now = Date.now();
        const isQuick = now - lastTapAt < DOUBLE_TAP_MS;
        const isSamePlace =
            Math.abs(event.clientX - lastTapX) < DOUBLE_TAP_SLOP_PX &&
            Math.abs(event.clientY - lastTapY) < DOUBLE_TAP_SLOP_PX;

        if (isQuick && isSamePlace) {
            // 3回目が次のダブルタップの1回目に化けないよう、ここで区切る
            lastTapAt = 0;
            toggleHeroSound();
            return;
        }

        lastTapAt = now;
        lastTapX = event.clientX;
        lastTapY = event.clientY;
    });
}());

// 出席登録ボタン
(function () {
    // 曜日(1=月〜4=木) → 授業スケジュール
    // 同じ授業が連続する時限は1コマに結合して記載（例: 6〜9限 = 14:00〜18:00）
    // 津田沼キャンパス: 1限 09:00 / 2限 10:00 / 3限 11:00 / 4限 12:00 / 5限 13:00
    //                   6限 14:00 / 7限 15:00 / 8限 16:00 / 9限 17:00 / 10限 18:00
    const ATTENDANCE_SCHEDULE = {
        1: [ // 月曜
            { name: 'ネットワーク・データ工学実験', start: '14:00', end: '18:00', room: 642 },
        ],
        2: [ // 火曜
            { name: '物理の世界と先端技術', start: '15:00', end: '17:00', room: 622 },
        ],
        3: [ // 水曜
            { name: '技術者倫理', start: '09:00', end: '11:00', room: 647 },
            { name: 'データベース工学', start: '12:00', end: '14:00', room: 647 },
            { name: 'デザインプロジェクト設計', start: '14:00', end: '16:00', room: 647 },
        ],
        4: [ // 木曜
            { name: 'データマイニング', start: '09:00', end: '11:00', room: 611 },
            { name: '国際社会論', start: '11:00', end: '13:00', room: 435 },
        ],
    };

    // 授業開始時刻の前後この分数だけリンクを表示する
    // （連続コマは1コマとみなすので、表示されるのは最初の時限の開始前後だけ）
    const ATTENDANCE_WINDOW_MINUTES = 30;

    // ユーザー別の例外: この時間帯だけ別の教室のリンクを出す (他の時間は全員共通)
    // キーはログイン名。大文字小文字の違いで設定が外れないよう、
    // キーは小文字で書き、参照時にも小文字化して照合する
    const ATTENDANCE_USER_OVERRIDES = {
        kosuke: [
            { day: 2, from: '14:30', to: '15:30', room: 646 },
        ],
        mahhii: [
            { day: 2, from: '14:30', to: '15:30', room: 646 },
        ],
    };

    // ユーザー別の追加授業: 共通の時間割に無い、その人だけが取っている授業。
    // 開始時刻の前後 ATTENDANCE_WINDOW_MINUTES だけリンクを出す (共通の授業と同じ扱い)
    const ATTENDANCE_USER_CLASSES = {
        kosuke: [
            { day: 1, name: '月曜1・2限', start: '09:00', end: '11:00', room: 642 },
        ],
        mahhii: [
            { day: 1, name: '月曜1・2限', start: '09:00', end: '11:00', room: 642 },
        ],
    };

    function toMinutes(hhmm) {
        const [h, m] = hhmm.split(':').map(Number);
        return h * 60 + m;
    }

    // 表示するユーザーとレートの下限 (管理画面の「出席登録の表示設定」。出席通知も同じ条件)
    let attendanceSettings = null;

    async function loadAttendanceSettings() {
        if (attendanceSettings) return attendanceSettings;
        try {
            const allData = await fetchHomeData();
            attendanceSettings = {
                allowedUsers: Array.isArray(allData.attendance_allowed_users) ? allData.attendance_allowed_users : [],
                minRate: normalizeAttendanceMinRate(allData.attendance_min_rate)
            };
        } catch (error) {
            console.error('出席表示設定の取得に失敗:', error);
            attendanceSettings = { allowedUsers: [], minRate: ATTENDANCE_MIN_RATE_DEFAULT };
        }
        return attendanceSettings;
    }

    /**
     * 自分のレートを引く。ランキング描画で取得済みのスコアを使い回し、
     * まだ無いときだけ取りに行く (この関数は1分おきに呼ばれるため)。
     * 取れなかった場合は null を返し、呼び出し側では出席を止めない。
     */
    async function getLoginPlayerRate(loginName) {
        let player = homeLatestScores.find(p => p.name === loginName);
        if (!player) {
            try {
                const allData = await fetchHomeData();
                player = (allData.scores || []).find(p => p.name === loginName);
            } catch (error) {
                console.error('レートの取得に失敗:', error);
                return null;
            }
        }
        return player ? normalizeRate(player.score) : null;
    }

    async function renderAttendanceButton() {
        const bar = document.getElementById('attendance-bar');
        if (!bar) return;
        const loginName = localStorage.getItem('authUsername') || '';
        const { allowedUsers, minRate } = await loadAttendanceSettings();
        if (!loginName || !allowedUsers.includes(loginName)) {
            bar.innerHTML = '';
            return;
        }

        const now = new Date();
        const dow = now.getDay(); // 0=日, 1=月...6=土
        const current = now.getHours() * 60 + now.getMinutes();
        const override = (ATTENDANCE_USER_OVERRIDES[String(loginName || '').toLowerCase()] || [])
            .find(o => o.day === dow && current >= toMinutes(o.from) && current <= toMinutes(o.to));
        const userClasses = (ATTENDANCE_USER_CLASSES[String(loginName || '').toLowerCase()] || [])
            .filter(c => c.day === dow);
        const slots = [...(ATTENDANCE_SCHEDULE[dow] || []), ...userClasses];
        const slot = slots.find(s => Math.abs(current - toMinutes(s.start)) <= ATTENDANCE_WINDOW_MINUTES);
        const room = override ? override.room : (slot ? slot.room : null);
        if (!room) {
            bar.innerHTML = '';
            return;
        }

        // レート不足のときは授業時間外と同じく何も出さない
        const rate = await getLoginPlayerRate(loginName);
        if (rate !== null && rate < minRate) {
            bar.innerHTML = '';
            return;
        }

        bar.innerHTML = `<a href="https://attendance.is.chibatech.ac.jp/attendance/class_room/${room}" target="_blank" class="attendance-button">📋 出席登録</a>`;
    }

    renderAttendanceButton();
    setInterval(renderAttendanceButton, 60000);
}());
