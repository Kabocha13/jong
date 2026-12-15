// assets/js/mypage.js

const AUTH_FORM = document.getElementById('auth-form');
const MYPAGE_CONTENT = document.getElementById('mypage-content');
const AUTH_MESSAGE = document.getElementById('auth-message');
const WAGER_FORM = document.getElementById('wager-form');
const TARGET_BET_SELECT = document.getElementById('target-bet');
const WAGER_PLAYER_INPUT = document.getElementById('wager-player');
const AUTHENTICATED_USER_NAME = document.getElementById('authenticated-user-name');
const CURRENT_SCORE_ELEMENT = document.getElementById('current-score');
const FIXED_PLAYER_NAME = document.getElementById('fixed-player-name');
const WAGER_HISTORY_LIST = document.getElementById('wager-history-list');

// ★ 新規追加要素
const WAGER_INPUTS_CONTAINER = document.getElementById('wager-inputs-container');
const ADD_WAGER_ROW_BUTTON = document.getElementById('add-wager-row-button');

// ★ ログアウトボタン
const LOGOUT_BUTTON = document.getElementById('logout-button');

const TRANSFER_FORM_MYPAGE = document.getElementById('transfer-form-mypage');
const RECEIVER_PLAYER_SELECT_MYPAGE = document.getElementById('receiver-player-mypage');
const AUTHENTICATED_USER_TRANSFER = document.getElementById('authenticated-user-transfer');

const TARGET_CONTINUE_TOOL = document.getElementById('target-continue-tool');
const MANABA_SYNC_BUTTON = document.getElementById('manaba-sync-button');
const MANABA_ASSIGNMENT_LIST = document.getElementById('manaba-assignment-list');
const MANABA_IMPORT_MESSAGE = document.getElementById('manaba-import-message');
const MANABA_SYNC_INTERVAL_MS = 60 * 60 * 1000;

document.querySelectorAll('.mypage-quick-nav a[href^="#"]').forEach(link => {
    link.addEventListener('click', () => {
        const target = document.querySelector(link.getAttribute('href'));
        if (target && target.tagName === 'DETAILS') {
            target.open = true;
        }
    });
});

// -----------------------------------------------------------------
// アコーディオン開閉状態の記憶 (次回アクセス時に同じ状態で開く)
// -----------------------------------------------------------------

const ACCORDION_STATE_KEY = 'mypageAccordionState';

function readAccordionState() {
    try {
        return JSON.parse(localStorage.getItem(ACCORDION_STATE_KEY)) || {};
    } catch (e) {
        return {};
    }
}

(function restoreAccordionState() {
    const saved = readAccordionState();
    document.querySelectorAll('details.mypage-accordion[id]').forEach(details => {
        if (typeof saved[details.id] === 'boolean') {
            details.open = saved[details.id];
        }
        details.addEventListener('toggle', () => {
            const state = readAccordionState();
            state[details.id] = details.open;
            localStorage.setItem(ACCORDION_STATE_KEY, JSON.stringify(state));
        });
    });
}());


// 認証されたユーザー情報 ({name: '...', score: ..., status: ...})
let authenticatedUser = null; 
let latestAllData = null;

function finishAuthPending() {
    document.documentElement.classList.remove('auth-pending');
}

window.updateMyPageAuthenticatedUser = (user) => {
    if (!user) return;
    authenticatedUser = { ...authenticatedUser, ...user };
    if (CURRENT_SCORE_ELEMENT && Number.isFinite(Number(authenticatedUser.score))) {
        CURRENT_SCORE_ELEMENT.textContent = formatRate(authenticatedUser.score);
    }
};

// -----------------------------------------------------------------
// ★★★ 認証とログイン状態の管理 ★★★
// -----------------------------------------------------------------

/**
 * ログイン処理本体
 */
async function attemptLogin(username, password, isAuto = false) {
    if (!isAuto) {
        showMessage(AUTH_MESSAGE, '認証中...', 'info');
    }
    
    try {
        await qjongSignIn(username, password);
    } catch (error) {
        showMessage(AUTH_MESSAGE, `❌ Firebase認証エラー: ${error.message}`, 'error');
        finishAuthPending();
        return false;
    }

    const allData = await fetchAllData();
    latestAllData = allData;
    const scores = allData.scores;
    const user = scores.find(p => p.name === username);

    if (user) {
        authenticatedUser = user; 
        
        if (!authenticatedUser.status) {
            authenticatedUser.status = 'none';
        }
        
        // 1. 認証情報をlocalStorageに保存 (自動ログイン用)
        localStorage.setItem('authUsername', username);
        localStorage.setItem('authPassword', password);
        if (window.refreshMasterNavLinks) window.refreshMasterNavLinks();

        // 2. UIの切り替え
        document.getElementById('auth-section').classList.add('hidden');
        MYPAGE_CONTENT.classList.remove('hidden');
        finishAuthPending();
        
        if (!isAuto) {
             showMessage(AUTH_MESSAGE, `✅ ログイン成功! ようこそ、${username}様。`, 'success');
        } else {
             AUTH_MESSAGE.classList.add('hidden');
        }
        
        // 3. マイページコンテンツの初期化
        initializeMyPageContent(); 
        return true;
    } else {
        if (isAuto) {
            localStorage.removeItem('authUsername');
            localStorage.removeItem('authPassword');
        } else {
            showMessage(AUTH_MESSAGE, '❌ ユーザーデータが見つかりません。', 'error');
        }
        finishAuthPending();
        return false;
    }
}


/**
 * ページロード時の自動ログイン処理
 */
async function autoLogin() {
    const username = localStorage.getItem('authUsername');
    const password = localStorage.getItem('authPassword');

    if (username && password) {
        const success = await attemptLogin(username, password, true);
        if (!success) finishAuthPending();
    } else {
        finishAuthPending();
    }
}

/**
 * ログアウト処理
 */
function handleLogout() {
    if (!window.confirm('ログアウトしますか？次回アクセス時に再度ログインが必要です。')) {
        return;
    }
    
    localStorage.removeItem('authUsername');
    localStorage.removeItem('authPassword');
    if (window.refreshMasterNavLinks) window.refreshMasterNavLinks();
    qjongSignOut();

    authenticatedUser = null;
    finishAuthPending();
    document.getElementById('auth-section').classList.remove('hidden');
    MYPAGE_CONTENT.classList.add('hidden');
    
    AUTH_FORM.reset();
    
    showMessage(AUTH_MESSAGE, '👋 ログアウトしました。', 'info');
}

// --- イベントリスナー ---

AUTH_FORM.addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = document.getElementById('username').value.trim();
    const password = document.getElementById('password').value.trim();
    const submitButton = document.getElementById('auth-submit-button');
    const originalLabel = submitButton ? submitButton.textContent : '';

    if (submitButton) {
        submitButton.disabled = true;
        submitButton.setAttribute('aria-busy', 'true');
        submitButton.textContent = '認証中…';
    }
    try {
        await attemptLogin(username, password, false);
    } finally {
        if (submitButton) {
            submitButton.disabled = false;
            submitButton.removeAttribute('aria-busy');
            submitButton.textContent = originalLabel;
        }
    }
});

LOGOUT_BUTTON.addEventListener('click', handleLogout);

// -----------------------------------------------------------------
// ★★★ 初期化と送金処理 ★★★
// -----------------------------------------------------------------


async function initializeMyPageContent() {
    if (!authenticatedUser) return;

    AUTHENTICATED_USER_NAME.textContent = authenticatedUser.name;
    CURRENT_SCORE_ELEMENT.textContent = formatRate(authenticatedUser.score);
    FIXED_PLAYER_NAME.textContent = authenticatedUser.name;
    WAGER_PLAYER_INPUT.value = authenticatedUser.name; 
    AUTHENTICATED_USER_TRANSFER.textContent = authenticatedUser.name; 
    
    await loadBettingDataAndHistory();
    
    initializeWagerInputs();

    loadTransferReceiverList(); 

    updateCurrentDebtBadge(buildDebtMap(latestAllData?.loans).get(authenticatedUser.name) || 0);

    await initManabaAssignments();

    controlTargetContinueFormDisplay();

}


// -----------------------------------------------------------------
// ★★★ 借金の札 ★★★
//   借りる・返すはホームの「🏦 レートの貸し出し」(assets/js/home-tools.js) に移した。
//   マイページでは見出しの「現在のレート」の横に、読み込んだ一覧 (loans) の借金を出すだけ
// -----------------------------------------------------------------

const CURRENT_DEBT_ELEMENT = document.getElementById('current-debt');

/** 見出しの「現在のレート」の横に借金を出す (0 なら消す) */
function updateCurrentDebtBadge(debt) {
    if (!CURRENT_DEBT_ELEMENT) return;
    const label = formatDebtLabel(debt);
    CURRENT_DEBT_ELEMENT.textContent = label;
    CURRENT_DEBT_ELEMENT.hidden = !label;
}

// --- 目標継続フォームの表示制御 ---
function controlTargetContinueFormDisplay() {
    if (!TARGET_CONTINUE_TOOL) return;

    const TARGET_DATE = new Date('2025-12-10T00:00:00+09:00'); 
    const now = new Date();

    if (now >= TARGET_DATE) {
        TARGET_CONTINUE_TOOL.classList.remove('hidden');
    } else {
        TARGET_CONTINUE_TOOL.classList.add('hidden');
    }
}


async function loadTransferReceiverList() {
    if (!RECEIVER_PLAYER_SELECT_MYPAGE) return;
    if (!authenticatedUser) return;
    
    RECEIVER_PLAYER_SELECT_MYPAGE.innerHTML = '<option value=\"\" disabled selected>ロード中...</option>';
    
    const allData = await fetchAllData(); 
    const scores = allData.scores;

    if (scores.length === 0) {
        RECEIVER_PLAYER_SELECT_MYPAGE.innerHTML = '<option value=\"\" disabled selected>リストの取得に失敗</option>';
        return;
    }

    let options = '<option value=\"\" disabled selected>送金先プレイヤーを選択</option>';
    const senderName = authenticatedUser.name;

    scores.forEach(player => {
        if (player.name !== senderName) {
            options += `<option value=\"${player.name}\">${player.name}</option>`;
        }
    });

    RECEIVER_PLAYER_SELECT_MYPAGE.innerHTML = options;
}

if (TRANSFER_FORM_MYPAGE) {
    TRANSFER_FORM_MYPAGE.addEventListener('submit', async (e) => {
        e.preventDefault();
        
        if (!authenticatedUser) {
            showMessage(document.getElementById('transfer-message-mypage'), '❌ 認証エラーが発生しました。', 'error');
            return;
        }

        const messageEl = document.getElementById('transfer-message-mypage');
        const sender = authenticatedUser.name; 
        const receiver = RECEIVER_PLAYER_SELECT_MYPAGE.value;
        const amount = Math.round(parseFloat(document.getElementById('transfer-amount-mypage').value));
        const submitButton = TRANSFER_FORM_MYPAGE.querySelector('button[type=\"submit\"]');
    
        if (!receiver || !Number.isFinite(amount) || amount < 1) {
            showMessage(messageEl, 'エラー: 送金先と有効なレート (1以上の整数) を入力してください。', 'error');
            return;
        }
    
        if (sender === receiver) {
            showMessage(messageEl, 'エラー: 送金元と送金先は異なるプレイヤーである必要があります。', 'error');
            return;
        }
    
        submitButton.disabled = true;
        showMessage(messageEl, 'レート送金を処理中...', 'info');
    
        try {
            const currentData = await fetchAllData();
            let currentScoresMap = new Map(currentData.scores.map(p => [p.name, p]));
            
            const senderPlayer = currentScoresMap.get(sender);
            const receiverPlayer = currentScoresMap.get(receiver);
            
            if (!senderPlayer) {
                showMessage(messageEl, `エラー: 送金元 ${sender} のデータが見つかりません。`, 'error');
                return;
            }
            if (!receiverPlayer) {
                 showMessage(messageEl, `エラー: 送金先 ${receiver} のデータが見つかりません。`, 'error');
                 return;
            }
    
            const senderScore = senderPlayer.score || 0;
            
            if (senderScore < amount) {
                showMessage(messageEl, `エラー: 残りレート (${formatRate(senderScore)}) が不足しています。`, 'error');
                return;
            }
    
            const newSenderScore = normalizeRate(senderScore - amount);
            currentScoresMap.set(sender, { 
                ...senderPlayer, 
                score: newSenderScore
            });
            
            const receiverScore = receiverPlayer.score || 0;
            const newReceiverScore = normalizeRate(receiverScore + amount);
            currentScoresMap.set(receiver, { 
                ...receiverPlayer, 
                score: newReceiverScore
            });
            
            const newScores = Array.from(currentScoresMap.values());
            
            const newData = {
                scores: newScores,
                sports_bets: currentData.sports_bets, 
                speedstorm_records: currentData.speedstorm_records || []
            };
    
            const response = await updateAllData(newData);
    
            if (response.status === 'success') {
                showMessage(messageEl, `✅ ${receiver} へ レート ${formatRate(amount)} の送金を完了しました。`, 'success');
                
                authenticatedUser.score = newSenderScore; 
                CURRENT_SCORE_ELEMENT.textContent = formatRate(newSenderScore); 
                
                TRANSFER_FORM_MYPAGE.reset();
                loadTransferReceiverList(); 
            } else {
                showMessage(messageEl, `❌ 送金エラー: ${response.message}`, 'error');
            }
    
        } catch (error) {
            console.error("送金処理中にエラー:", error);
            showMessage(messageEl, `❌ サーバーエラー: ${error.message}`, 'error');
        } finally {
            submitButton.disabled = false;
        }
    });
}


function initializeWagerInputs() {
    if (!WAGER_INPUTS_CONTAINER) return;

    WAGER_INPUTS_CONTAINER.innerHTML = '';
    addWagerRow(); 
}

function addWagerRow(item = '', amount = '') {
    if (!WAGER_INPUTS_CONTAINER) return;

    const rowCount = WAGER_INPUTS_CONTAINER.querySelectorAll('.wager-row').length + 1;
    const row = document.createElement('div');
    row.className = 'form-group wager-row';
    row.innerHTML = `
        <div style=\"display: flex; gap: 10px; align-items: flex-end; margin-bottom: 10px;\">
            <div style=\"flex-grow: 1;\">
                <label for=\"wager-item-${rowCount}\">内容 (かけるもの):</label>
                <input type=\"text\" class=\"wager-item-input\" id=\"wager-item-${rowCount}\" value=\"${item}\" placeholder=\"例: A選手優勝 or 満貫和了\" required>
            </div>
            <div style=\"width: 120px;\">
                <label for=\"wager-amount-${rowCount}\">賭けるレート:</label>
                <input type=\"number\" class=\"wager-amount-input\" id=\"wager-amount-${rowCount}\" value=\"${amount}\" step=\"1\" min=\"1\" placeholder=\"例: 10\" required>
            </div>
            <button type=\"button\" class=\"remove-wager-row-button remove-button\" style=\"width: auto; margin-bottom: 0;\">×</button>
        </div>
    `;
    
    row.querySelector('.remove-wager-row-button').addEventListener('click', (e) => {
        if (WAGER_INPUTS_CONTAINER.querySelectorAll('.wager-row').length > 1) {
            e.target.closest('.wager-row').remove();
        } else {
             showMessage(document.getElementById('wager-message'), '⚠️ 少なくとも1つの賭け行が必要です。', 'info');
        }
    });

    WAGER_INPUTS_CONTAINER.appendChild(row);
}

if (ADD_WAGER_ROW_BUTTON) {
    ADD_WAGER_ROW_BUTTON.addEventListener('click', () => addWagerRow());
}


async function loadBettingDataAndHistory() {
    const allData = await fetchAllData();
    const allBets = allData.sports_bets || []; 
    
    updateWagerForm(allBets);
    renderWagerHistory(allBets);
}


function updateWagerForm(allBets) {
    if (!TARGET_BET_SELECT) return;

    TARGET_BET_SELECT.innerHTML = '<option value=\"\" disabled selected>開催中のくじを選択</option>';
    
    const openBets = allBets.filter(bet => bet.status === 'OPEN' && new Date(bet.deadline) > new Date());
    
    if (openBets.length === 0) {
        TARGET_BET_SELECT.innerHTML = '<option value=\"\" disabled selected>現在、開催中のくじはありません</option>';
        return;
    }

    let options = '<option value=\"\" disabled selected>開催中のくじを選択</option>';
    openBets.forEach(bet => {
        const deadline = new Date(bet.deadline);
        const formattedDeadline = deadline.toLocaleDateString('ja-JP', { month: '2-digit', day: '2-digit' }) + ' ' + 
                                  deadline.toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' });
                                  
        options += `<option value=\"${bet.betId}\">${bet.matchName} (#${bet.betId}) - 締切: ${formattedDeadline}</option>`;
    });

    TARGET_BET_SELECT.innerHTML = options;
}


function renderWagerHistory(allBets) {
    if (!WAGER_HISTORY_LIST) return;
    if (!authenticatedUser) return;

    const player = authenticatedUser.name;
    
    const allPlayerWagers = allBets.flatMap(bet => 
        bet.wagers
           .filter(w => w.player === player)
           .map(w => ({
                ...w, 
                betId: bet.betId, 
                matchName: bet.matchName,
                betStatus: bet.status 
            }))
    );
    
    if (allPlayerWagers.length === 0) {
        WAGER_HISTORY_LIST.innerHTML = '<li>まだ投票履歴はありません。</li>';
        return;
    }

    allPlayerWagers.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    const latestWagers = allPlayerWagers.slice(0, 5);

    let html = '';
    latestWagers.forEach(w => {
        const timestamp = new Date(w.timestamp).toLocaleDateString('ja-JP', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
        
        let resultText = '';
        let resultClass = 'status-closed'; 
        
        if (w.betStatus === 'SETTLED') {
             if (w.isWin === true) {
                resultText = `✅ 当選 (x${w.appliedOdds.toFixed(1)}) / 獲得: ${formatRate(w.amount * w.appliedOdds)}`;
                resultClass = 'status-open'; 
            } else if (w.isWin === false) {
                resultText = '❌ 外れ (投票時に減算済み)';
                resultClass = 'status-settled'; 
            } else {
                 resultText = '結果未確定（くじ完了済みだが投票結果が不明）';
            }
        } else if (w.betStatus === 'CLOSED' || w.betStatus === 'OPEN') {
             resultText = '結果待ち...';
             resultClass = 'status-closed';
        }

        html += `
            <li style=\"border-bottom: 1px dotted #ccc; padding: 5px 0;\">
                <p style=\"margin: 0; font-size: 0.9em; color: #6c757d;\">${timestamp} - くじ #${w.betId}: ${w.matchName}</p>
                <p style=\"margin: 2px 0 0 0;\">
                    レート ${formatRate(w.amount)} を <strong>「${w.item}」</strong> に投票
                </p>
                <p style=\"margin: 2px 0 0 10px; font-weight: bold;\" class=\"${resultClass}\">${resultText}</p>
            </li>
        `;
    });

    WAGER_HISTORY_LIST.innerHTML = html;
}


if (WAGER_FORM) {
    WAGER_FORM.addEventListener('submit', async (e) => {
        e.preventDefault();
        
        if (!authenticatedUser) {
            showMessage(document.getElementById('wager-message'), '❌ 認証エラーが発生しました。', 'error');
            return;
        }

        const messageEl = document.getElementById('wager-message');
        const betId = parseInt(TARGET_BET_SELECT.value);
        const player = authenticatedUser.name; 
        
        const wagersToSubmit = [];
        let totalWagerAmount = 0;
        let allValid = true;
        let hasAtLeastOneValid = false;
        
        if (WAGER_INPUTS_CONTAINER) {
            WAGER_INPUTS_CONTAINER.querySelectorAll('.wager-row').forEach(row => {
                const itemInput = row.querySelector('.wager-item-input').value.trim();
                const amountInput = Math.round(parseFloat(row.querySelector('.wager-amount-input').value));
                
                if (itemInput && Number.isFinite(amountInput) && amountInput >= 1) {
                    wagersToSubmit.push({
                        item: itemInput,
                        amount: amountInput,
                        player: player,
                        timestamp: new Date().toISOString(),
                        isWin: null, 
                        appliedOdds: null 
                    });
                    totalWagerAmount += amountInput;
                    hasAtLeastOneValid = true;
                } else if (itemInput || Number.isFinite(amountInput)) {
                    allValid = false;
                }
            });
        }

        if (!betId || !allValid || !hasAtLeastOneValid) {
            showMessage(messageEl, '❌ 対象くじを選択し、少なくとも一つの有効な「かけるもの」と「賭けるレート (1以上)」を入力してください。', 'error');
            return;
        }

        const submitButton = WAGER_FORM.querySelector('button[type=\"submit\"]');
        submitButton.disabled = true;
        showMessage(messageEl, `投票 (レート ${formatRate(totalWagerAmount)}) を処理中...`, 'info');
        
        try {
            const currentData = await fetchAllData();
            const allBets = currentData.sports_bets || [];
            const betIndex = allBets.findIndex(b => b.betId === betId);
            
            let currentScoresMap = new Map(currentData.scores.map(p => [p.name, p]));
            let targetPlayer = currentScoresMap.get(player);
            
            if (!targetPlayer || typeof targetPlayer.status === 'undefined') {
                 showMessage(messageEl, '❌ 認証ユーザーの会員ステータス情報が不足しています。', 'error');
                 return;
            }

            if (targetPlayer.score < totalWagerAmount) {
                showMessage(messageEl, `❌ 残りレート (${formatRate(targetPlayer.score)}) が不足しているため、合計 ${formatRate(totalWagerAmount)} の投票はできません。`, 'error');
                return;
            }

            const currentBet = allBets[betIndex];

            if (betIndex === -1 || currentBet.status !== 'OPEN' || new Date(currentBet.deadline) <= new Date()) {
                showMessage(messageEl, '❌ 開催中のくじではありません（締切済みの可能性があります）。', 'error');
                return;
            }

            const newScore = normalizeRate(targetPlayer.score - totalWagerAmount);

            currentScoresMap.set(player, { 
                ...targetPlayer, 
                score: newScore
            });

            currentBet.wagers.push(...wagersToSubmit);
            
            currentData.sports_bets = allBets;
            currentData.scores = Array.from(currentScoresMap.values()); 

            const newData = {
                scores: currentData.scores,
                sports_bets: currentData.sports_bets,
                speedstorm_records: currentData.speedstorm_records || []
            };

            const response = await updateAllData(newData);
            if (response.status === 'success') {
                showMessage(messageEl, `✅ ${player}様の レート ${formatRate(totalWagerAmount)} の投票 (${wagersToSubmit.length}件) を登録し、レートを減算しました。`, 'success');
                WAGER_FORM.reset();
                
                authenticatedUser.score = newScore; 
                CURRENT_SCORE_ELEMENT.textContent = formatRate(authenticatedUser.score); 
                
                loadBettingDataAndHistory(); 
                initializeWagerInputs(); 
                
            } else {
                showMessage(messageEl, `❌ 投票エラー: ${response.message}`, 'error');
            }

        } catch (error) {
            console.error("投票処理中にエラー:", error);
            showMessage(messageEl, `❌ サーバーエラー: ${error.message}`, 'error');
        } finally {
            submitButton.disabled = false;
        }
    });
}


window.onload = autoLogin;

// ============================================================
// manaba 未提出課題
// ============================================================

async function initManabaAssignments() {
    if (!authenticatedUser || !MANABA_ASSIGNMENT_LIST) return;

    bindManabaFormsOnce();
    await loadManabaAssignments();
    await syncManabaOnLoginIfStale();
}

let manabaFormsBound = false;

function bindManabaFormsOnce() {
    if (manabaFormsBound) return;
    manabaFormsBound = true;

    MANABA_SYNC_BUTTON?.addEventListener('click', async () => {
        await syncManabaFromServer(true);
    });

}

async function syncManabaOnLoginIfStale() {
    try {
        const credentials = await fetchManabaCredentialsFromFirebase();
        if (!credentials || !credentials.baseUrl || !credentials.loginId || !credentials.password) return;
        const record = await fetchManabaAssignmentsFromFirebase();
        const lastSynced = Date.parse(record?.lastSyncedAt || '');
        if (Number.isFinite(lastSynced) && Date.now() - lastSynced < MANABA_SYNC_INTERVAL_MS) return;
        await syncManabaFromServer(false);
    } catch (err) {
        renderManabaSyncNote(`自動取得に失敗しました: ${err.message}`, 'error');
    }
}

async function syncManabaFromServer(showProgress) {
    if (!MANABA_SYNC_BUTTON) return;
    MANABA_SYNC_BUTTON.disabled = true;
    if (showProgress) renderManabaSyncNote('manabaから取得中...', 'info');

    try {
        const data = await syncManabaAssignmentsNow();
        renderManabaSyncNote(`${data.count}件の未提出課題を取得しました。`, 'success');
        await loadManabaAssignments();
    } catch (err) {
        renderManabaSyncNote(`取得エラー: ${err.message}`, 'error');
    } finally {
        MANABA_SYNC_BUTTON.disabled = false;
    }
}

function renderManabaSyncNote(message, type) {
    showMessage(MANABA_IMPORT_MESSAGE, message, type);
}

async function loadManabaAssignments() {
    if (!MANABA_ASSIGNMENT_LIST) return;
    try {
        const record = await fetchManabaAssignmentsFromFirebase();
        renderManabaAssignments(record || { assignments: [] });
    } catch (err) {
        MANABA_ASSIGNMENT_LIST.innerHTML = '<p>manaba課題の読み込みに失敗しました。</p>';
    }
}

function renderManabaAssignments(record) {
    const assignments = [...(record.assignments || [])].sort((a, b) => {
        return (a.deadline || '9999-12-31').localeCompare(b.deadline || '9999-12-31');
    });
    const syncedAt = record.lastSyncedAt
        ? new Date(record.lastSyncedAt).toLocaleString('ja-JP')
        : '未取得';
    const statusText = record.lastSyncStatus === 'error'
        ? ` / 前回エラー: ${manabaEscapeHtml(record.lastSyncError || '')}`
        : '';
    const previewText = record.lastSyncPreview
        ? `<p class="text-small">取得ページ: ${manabaEscapeHtml(record.lastSyncTitle || 'タイトルなし')} / ${manabaEscapeHtml(record.lastSyncPreview)}</p>`
        : '';
    const checkedUrlsText = Array.isArray(record.lastCheckedUrls) && record.lastCheckedUrls.length
        ? `<p class="text-small">確認URL: ${record.lastCheckedUrls.map(url => manabaEscapeHtml(url)).join(' / ')}</p>`
        : '';

    if (!assignments.length) {
        MANABA_ASSIGNMENT_LIST.innerHTML = `<p class="text-small">最終取得: ${manabaEscapeHtml(syncedAt)}${statusText}</p>${previewText}${checkedUrlsText}<p>未提出課題はありません。</p>`;
        return;
    }

    MANABA_ASSIGNMENT_LIST.innerHTML = `
        <p class="text-small">最終取得: ${manabaEscapeHtml(syncedAt)}${statusText}</p>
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
                            <td>${manabaEscapeHtml(item.title || '名称未取得')}</td>
                            <td>${manabaEscapeHtml(item.course || '—')}</td>
                            <td>${manabaEscapeHtml(item.deadlineText || item.deadline || '—')}</td>
                            <td>${item.url ? `<a class="career-link" href="${manabaEscapeHtml(item.url)}" target="_blank" rel="noopener">開く</a>` : '—'}</td>
                        </tr>`;
                    }).join('')}
                </tbody>
            </table>
        </div>`;
}

function manabaEscapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}


// -----------------------------------------------------------------
// ★★★ 就活ロードマップ: 今月の項目をハイライト ★★★
// (元は job-quiz.js にあった処理。就活問題集を削除した際に一緒に消えていた)
// -----------------------------------------------------------------

function scrollRoadmapItemIntoView(item) {
    const list = item.closest('.roadmap-list');
    if (!list) return;

    const targetLeft = item.offsetLeft - (list.clientWidth - item.offsetWidth) / 2;
    list.scrollTo({
        left: Math.max(0, targetLeft),
        behavior: 'auto'
    });
}

function highlightCurrentRoadmapMonth() {
    const roadmapItems = document.querySelectorAll('[data-roadmap-month]');
    if (!roadmapItems.length) return;

    const now = new Date();
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    let currentItem = null;
    roadmapItems.forEach(item => {
        const isCurrent = item.dataset.roadmapMonth === currentMonth;
        item.classList.toggle('is-current', isCurrent);
        if (isCurrent) currentItem = item;
    });
    if (currentItem) {
        requestAnimationFrame(() => scrollRoadmapItemIntoView(currentItem));
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', highlightCurrentRoadmapMonth, { once: true });
} else {
    highlightCurrentRoadmapMonth();
}
