// assets/js/mypage.js

const AUTH_FORM = document.getElementById('auth-form');
const MYPAGE_CONTENT = document.getElementById('mypage-content');
const AUTH_MESSAGE = document.getElementById('auth-message');
const AUTHENTICATED_USER_NAME = document.getElementById('authenticated-user-name');
const CURRENT_SCORE_ELEMENT = document.getElementById('current-score');
// スポーツくじ (くじの購入・投票履歴)・レート送金・就活ロードマップは 63.2 で廃止した

// ★ ログアウトボタン
const LOGOUT_BUTTON = document.getElementById('logout-button');

// manaba の課題はホームの欄 (main.js) が出す。マイページには置いていない

// 借入・通知のアコーディオンは 63.2 でホームへ移した (開閉の記憶は home-tools.js の homeAccordionState)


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
// ★★★ 初期化 ★★★
// -----------------------------------------------------------------


async function initializeMyPageContent() {
    if (!authenticatedUser) return;

    AUTHENTICATED_USER_NAME.textContent = authenticatedUser.name;
    CURRENT_SCORE_ELEMENT.textContent = formatRate(authenticatedUser.score);

    updateCurrentDebtBadge(buildDebtMap(latestAllData?.loans).get(authenticatedUser.name) || 0);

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

window.onload = autoLogin;
