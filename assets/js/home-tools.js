// assets/js/home-tools.js
// ホームの下の「🏦 レートの貸し出し」と「🔔 通知」(マイページから移した)。
//   ログインはマイページで済ませ、ホームでは保存したログインで同じアカウントにサインインする
//   (main.js の ensureHomeFirebaseLogin。manaba 未提出課題と同じ)。ログインしていなければ、パネルの中に
//   「マイページでログイン」の案内だけ出す。
//   main.js のあとに読む (ensureHomeFirebaseLogin・renderScores を使う)。

(function () {
    const LOAN_SECTION = document.getElementById('loan-section');
    // 通知は授業期間だけ使う (common.js の CLASS_FEATURES_ENABLED)。使わない間は欄が隠れているので触らない
    const NOTIFICATION_SECTION = CLASS_FEATURES_ENABLED ? document.getElementById('notification-section') : null;
    const PANELS = [LOAN_SECTION, NOTIFICATION_SECTION].filter(Boolean);
    if (!PANELS.length) return;

    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, char => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#039;'
        }[char]));
    }

    // -----------------------------------------------------------------
    // 開閉状態の記憶 (次に開いたときも同じ状態) と、#loan-section・#notification-section で来たときに開く
    // -----------------------------------------------------------------

    const ACCORDION_STATE_KEY = 'homeAccordionState';

    function readAccordionState() {
        try {
            return JSON.parse(localStorage.getItem(ACCORDION_STATE_KEY)) || {};
        } catch (e) {
            return {};
        }
    }

    const savedState = readAccordionState();
    PANELS.forEach(details => {
        if (typeof savedState[details.id] === 'boolean') {
            details.open = savedState[details.id];
        }
        details.addEventListener('toggle', () => {
            const state = readAccordionState();
            state[details.id] = details.open;
            try {
                localStorage.setItem(ACCORDION_STATE_KEY, JSON.stringify(state));
            } catch (e) {
                // 保存できなくても開閉はできる
            }
        });
    });

    function openPanelFromHash(scroll) {
        const target = PANELS.find(panel => `#${panel.id}` === location.hash);
        if (!target) return;
        target.open = true;
        if (scroll) target.scrollIntoView({ block: 'start' });
    }

    // 上のランキング・レート推移・食堂メニューが読み込まれると位置がずれるので、読み込み終わりと
    // 貸し出しの状態を出したあとにも合わせ直す。自分でスクロールし始めたら、それ以上は動かさない
    let followHash = PANELS.some(panel => `#${panel.id}` === location.hash);
    ['wheel', 'touchstart', 'keydown', 'mousedown'].forEach(type => {
        window.addEventListener(type, () => { followHash = false; }, { once: true, passive: true });
    });

    function settleHashScroll() {
        if (followHash) openPanelFromHash(true);
    }

    openPanelFromHash(false);
    window.addEventListener('hashchange', () => openPanelFromHash(true));
    window.addEventListener('load', settleHashScroll, { once: true });

    // -----------------------------------------------------------------
    // ログイン状態
    // -----------------------------------------------------------------

    let loggedIn = false;

    function hasSavedLogin() {
        try {
            return Boolean(localStorage.getItem('authUsername') && localStorage.getItem('authPassword'));
        } catch (e) {
            return false;
        }
    }

    /** ログインしていれば中身を、していなければ「マイページでログイン」の案内を出す */
    function showLoginState(isLoggedIn) {
        PANELS.forEach(panel => {
            panel.querySelectorAll('[data-home-login-hint]').forEach(el => el.classList.toggle('hidden', isLoggedIn));
            panel.querySelectorAll('[data-home-login-body]').forEach(el => el.classList.toggle('hidden', !isLoggedIn));
        });
    }

    // サインインの結果を待つあいだは、保存したログインがあるかどうかで出し分けておく
    showLoginState(hasSavedLogin());

    async function initHomeTools() {
        if (!hasSavedLogin()) {
            loggedIn = false;
            showLoginState(false);
            return;
        }
        loggedIn = typeof ensureHomeFirebaseLogin === 'function' ? await ensureHomeFirebaseLogin() : false;
        showLoginState(loggedIn);
        if (!loggedIn) return;

        // ログインが済んでから通知を登録し直す (待たずに続ける)
        refreshPushRegistration();
        await initializeLoanFeature();
        settleHashScroll();
    }

    // -----------------------------------------------------------------
    // ★★★ レートの貸し出し (借金) ★★★
    //   借りる・返す・信用枠の計算はすべて Cloud Function (loan) が行う (functions/loan.js)。
    //   ここでは返ってきた状態を表示し、額の入力を送るだけ。
    // -----------------------------------------------------------------

    const LOAN_DEBT = document.getElementById('loan-debt');
    const LOAN_DEBT_NOTE = document.getElementById('loan-debt-note');
    const LOAN_LIMIT = document.getElementById('loan-limit');
    const LOAN_AVAILABLE_NOTE = document.getElementById('loan-available-note');
    const LOAN_BREAKDOWN_TABLE = document.getElementById('loan-breakdown-table');
    const LOAN_INTEREST_RATE_TEXT = document.getElementById('loan-interest-rate-text');
    const LOAN_INTEREST_MULTIPLIER_TEXT = document.getElementById('loan-interest-multiplier-text');
    const LOAN_BORROW_FORM = document.getElementById('loan-borrow-form');
    const LOAN_BORROW_AMOUNT = document.getElementById('loan-borrow-amount');
    const LOAN_BORROW_PREVIEW = document.getElementById('loan-borrow-preview');
    const LOAN_BORROW_BUTTON = document.getElementById('loan-borrow-button');
    const LOAN_REPAY_FORM = document.getElementById('loan-repay-form');
    const LOAN_REPAY_AMOUNT = document.getElementById('loan-repay-amount');
    const LOAN_REPAY_BUTTON = document.getElementById('loan-repay-button');
    const LOAN_REPAY_ALL_BUTTON = document.getElementById('loan-repay-all-button');
    const LOAN_RECENT_LIST = document.getElementById('loan-recent-list');
    const LOAN_MESSAGE = document.getElementById('loan-message');

    let loanState = null;       // サーバーから最後に受け取った状態
    let loanHomeData = null;    // ホームで読み込んだ一覧 (利率の既定に使う)
    let loanFormsBound = false;

    /** いまの利率などの設定。サーバーの返事が無ければ読み込み済みの一覧の設定、それも無ければ既定値 */
    function currentLoanSettings() {
        return loanState?.settings || loanHomeData?.loan_settings || normalizeLoanSettings({});
    }

    async function initializeLoanFeature() {
        if (!loggedIn || !LOAN_BORROW_FORM) return;
        bindLoanFormsOnce();
        renderLoanSettingsText(currentLoanSettings());
        // ランキングと同じ一覧 (main.js と同時に読むので1回にまとまる) から利率だけ先に出し、詳しい状態はサーバーから取る
        fetchHomeData().then(data => {
            loanHomeData = data;
            if (!loanState) renderLoanSettingsText(currentLoanSettings());
        }).catch(() => {});
        await loadLoanStatus();
    }

    function bindLoanFormsOnce() {
        if (loanFormsBound) return;
        loanFormsBound = true;

        LOAN_BORROW_AMOUNT?.addEventListener('input', updateLoanBorrowPreview);
        LOAN_BORROW_FORM.querySelectorAll('[data-loan-amount]').forEach(button => {
            button.addEventListener('click', () => {
                if (!LOAN_BORROW_AMOUNT) return;
                const available = loanState ? loanState.available : 0;
                const raw = button.dataset.loanAmount;
                const amount = raw === 'max' ? available : Math.min(Number(raw), available);
                LOAN_BORROW_AMOUNT.value = amount > 0 ? String(amount) : '';
                updateLoanBorrowPreview();
                LOAN_BORROW_AMOUNT.focus();
            });
        });
        LOAN_BORROW_FORM.addEventListener('submit', handleLoanBorrow);

        LOAN_REPAY_ALL_BUTTON?.addEventListener('click', () => {
            if (!LOAN_REPAY_AMOUNT || !loanState) return;
            LOAN_REPAY_AMOUNT.value = String(maxLoanRepayable());
            LOAN_REPAY_AMOUNT.focus();
        });
        LOAN_REPAY_FORM?.addEventListener('submit', handleLoanRepay);
    }

    /** いま返せる額 = 借金と手持ちのレートの小さい方 (レートがマイナスなら 0) */
    function maxLoanRepayable() {
        if (!loanState) return 0;
        return Math.max(0, Math.min(loanState.loan.debt, normalizeRate(loanState.score)));
    }

    /** 説明文の利率 (「5割」「×1.5」) を設定に合わせる */
    function renderLoanSettingsText(settings) {
        if (LOAN_INTEREST_RATE_TEXT) LOAN_INTEREST_RATE_TEXT.textContent = formatLoanInterestRate(settings.interestRate);
        if (LOAN_INTEREST_MULTIPLIER_TEXT) {
            LOAN_INTEREST_MULTIPLIER_TEXT.textContent = String(Math.round((1 + settings.interestRate) * 100) / 100);
        }
    }

    /** 借りたあと、明日 0:05 の利息が付いた時点の借金の見込み */
    function updateLoanBorrowPreview() {
        if (!LOAN_BORROW_PREVIEW) return;
        const amount = Math.round(parseFloat(LOAN_BORROW_AMOUNT?.value));
        if (!Number.isFinite(amount) || amount < 1) {
            LOAN_BORROW_PREVIEW.textContent = '—';
            return;
        }
        const currentDebt = loanState ? normalizeRate(loanState.loan.debt) : 0;
        LOAN_BORROW_PREVIEW.textContent = formatRate(loanDebtAfterDays(currentDebt + amount, currentLoanSettings().interestRate, 1));
    }

    /** 「9/30 00:05」。利息が付くのは日本時間の 0:05 なので、端末のタイムゾーンによらず JST で出す */
    function formatLoanDateTime(iso) {
        const date = new Date(iso);
        if (Number.isNaN(date.getTime())) return '';
        return date.toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    }

    /** 「あと 8時間12分」。過ぎていれば空文字 */
    function formatRemaining(iso) {
        const remainingMs = Date.parse(iso) - Date.now();
        if (!Number.isFinite(remainingMs) || remainingMs <= 0) return '';
        const totalMinutes = Math.ceil(remainingMs / 60000);
        const hours = Math.floor(totalMinutes / 60);
        const minutes = totalMinutes % 60;
        return hours > 0 ? `あと ${hours}時間${minutes}分` : `あと ${minutes}分`;
    }

    async function loadLoanStatus() {
        if (!loggedIn) return;
        try {
            const data = await callLoanFunction('status');
            renderLoanStatus(data);
        } catch (error) {
            console.error('貸し出し状態の取得に失敗:', error);
            if (LOAN_RECENT_LIST) LOAN_RECENT_LIST.innerHTML = '<li>貸し出しの状態を読み込めませんでした。</li>';
            if (LOAN_BREAKDOWN_TABLE) LOAN_BREAKDOWN_TABLE.innerHTML = '<tbody><tr><td>読み込めませんでした。</td></tr></tbody>';
            showMessage(LOAN_MESSAGE, `❌ 貸し出しの状態を読み込めませんでした: ${error.message}`, 'error');
        }
    }

    function renderLoanStatus(data) {
        loanState = data;
        const loan = data.loan || { debt: 0, principal: 0, recent: [] };
        const settings = currentLoanSettings();
        const debt = normalizeRate(loan.debt);
        const available = Math.max(0, normalizeRate(data.available));

        renderLoanSettingsText(settings);

        if (LOAN_DEBT) {
            LOAN_DEBT.textContent = debt > 0 ? formatRate(debt) : 'なし';
            LOAN_DEBT.classList.toggle('is-debt', debt > 0);
        }
        if (LOAN_DEBT_NOTE) {
            if (debt > 0) {
                const interest = Math.max(0, debt - normalizeRate(loan.principal));
                const remaining = formatRemaining(data.nextInterestAt);
                LOAN_DEBT_NOTE.textContent = `元本 ${formatRate(loan.principal)} + 利息 ${formatRate(interest)}`
                    + ` / ${formatLoanDateTime(data.nextInterestAt)}${remaining ? ` (${remaining})` : ''} に ${formatRate(loanDebtAfterDays(debt, settings.interestRate, 1))} へ`;
            } else {
                LOAN_DEBT_NOTE.textContent = '';
            }
        }
        if (LOAN_LIMIT) LOAN_LIMIT.textContent = data.trustMax ? `${formatRate(data.limit)} (信用 MAX)` : formatRate(data.limit);
        if (LOAN_AVAILABLE_NOTE) {
            LOAN_AVAILABLE_NOTE.textContent = available > 0
                ? `いま借りられる額: ${formatRate(available)}`
                : (debt > 0 ? '枠を使い切っています (返済すると空きます)' : '枠がありません');
        }

        renderLoanBreakdown(data.breakdown || {}, Boolean(data.trustMax));
        renderLoanRecent(loan.recent || []);

        // 借りるフォーム
        if (LOAN_BORROW_AMOUNT) {
            LOAN_BORROW_AMOUNT.max = String(Math.max(1, available));
            LOAN_BORROW_AMOUNT.disabled = available < 1;
            if (Number(LOAN_BORROW_AMOUNT.value) > available) LOAN_BORROW_AMOUNT.value = available > 0 ? String(available) : '';
        }
        if (LOAN_BORROW_BUTTON) LOAN_BORROW_BUTTON.disabled = available < 1;
        LOAN_BORROW_FORM.querySelectorAll('[data-loan-amount]').forEach(button => {
            const raw = button.dataset.loanAmount;
            button.disabled = available < 1 || (raw !== 'max' && Number(raw) > available);
        });
        updateLoanBorrowPreview();

        // 返すフォーム (借金があるときだけ出す)
        const repayable = maxLoanRepayable();
        if (LOAN_REPAY_FORM) LOAN_REPAY_FORM.classList.toggle('hidden', debt <= 0);
        if (LOAN_REPAY_AMOUNT) {
            LOAN_REPAY_AMOUNT.max = String(Math.max(1, repayable));
            LOAN_REPAY_AMOUNT.disabled = repayable < 1;
            if (!LOAN_REPAY_AMOUNT.value || Number(LOAN_REPAY_AMOUNT.value) > repayable) {
                LOAN_REPAY_AMOUNT.value = repayable > 0 ? String(repayable) : '';
            }
        }
        if (LOAN_REPAY_BUTTON) LOAN_REPAY_BUTTON.disabled = repayable < 1;
        if (LOAN_REPAY_ALL_BUTTON) LOAN_REPAY_ALL_BUTTON.disabled = repayable < 1;
    }

    function renderLoanBreakdown(breakdown, trustMax = false) {
        if (!LOAN_BREAKDOWN_TABLE) return;
        const trust = normalizeRate(breakdown.trust);
        const interestWeight = toFiniteNumber(breakdown.interestWeight, 0.5);
        const trustDivisor = toFiniteNumber(breakdown.trustDivisor, 2);
        const stabilityPercent = Math.round(toFiniteNumber(breakdown.stability, 1) * 100);
        const stabilityMinPercent = Math.round(toFiniteNumber(breakdown.stabilityMin, 0.25) * 100);
        const debt = loanState ? normalizeRate(loanState.loan?.debt) : 0;
        const rows = [
            ['基本枠', formatRate(breakdown.base), '実績が無くても借りられる額'],
            ['返した元本', `+${formatRate(breakdown.repaidCarriedPrincipal)}`, '日付をまたいでから返した元本 (利息は含まない)。当日中に借りて返した分は数えない'],
            ['付いた利息', `−${formatRate(normalizeRate(toFiniteNumber(breakdown.interestTotal, 0) * interestWeight))}`, `これまでに付いた利息 ${formatRate(breakdown.interestTotal)} × ${interestWeight}。返すのが遅いほど枠が減る`],
            ['実績枠', formatRate(breakdown.historyLimit), `基本枠 ${trust >= 0 ? '+' : '−'} ${formatRate(Math.abs(trust))} ÷ ${trustDivisor}`],
            ['変動の大きさ', formatRate(breakdown.volatility), `直近${breakdown.volatilityDays || 14}日の1日の増減の標準偏差 (日次補正・参加ボーナス・借金の出入りは除く)`],
            ['安定度', `× ${stabilityPercent}%`, `変動が大きいほど下がる (${formatRate(breakdown.volatilityScale || 500)} で 2/3、その2倍で半分、下限 ${stabilityMinPercent}%)`],
            trustMax
                ? ['信用枠', `${formatRate(loanState ? loanState.limit : 0)} (信用 MAX)`, 'トークンを2つ以上持っているので、実績や変動によらず上限まで借りられる']
                : ['信用枠', formatRate(loanState ? loanState.limit : 0), `実績枠 × 安定度 (${formatRate(breakdown.min)}〜${formatRate(breakdown.max)})`],
            ['借入可能', formatRate(loanState ? loanState.available : 0), `信用枠 − いまの借金 ${formatRate(debt)}`]
        ];
        LOAN_BREAKDOWN_TABLE.innerHTML = `<tbody>${rows.map(([label, value, note]) => `
            <tr>
                <th scope="row">${escapeHtml(label)}</th>
                <td class="loan-breakdown-value">${escapeHtml(value)}</td>
                <td class="loan-breakdown-note">${escapeHtml(note)}</td>
            </tr>`).join('')}</tbody>`;
    }

    function describeLoanRecent(entry) {
        const amount = formatRate(entry.amount);
        const debtAfter = normalizeRate(entry.debtAfter);
        if (entry.type === 'borrow') return `借入 ${amount} (借金 ${formatRate(debtAfter)})`;
        if (entry.type === 'repay') return `返済 ${amount}${debtAfter > 0 ? ` (残り ${formatRate(debtAfter)})` : ' (完済)'}`;
        if (entry.type === 'interest') return `利息 +${amount} (借金 ${formatRate(debtAfter)})`;
        return amount;
    }

    function renderLoanRecent(recent) {
        if (!LOAN_RECENT_LIST) return;
        if (!recent.length) {
            LOAN_RECENT_LIST.innerHTML = '<li>まだ借りたことはありません。</li>';
            return;
        }
        LOAN_RECENT_LIST.innerHTML = recent.map(entry => `
            <li class="loan-recent-${escapeHtml(entry.type || '')}">
                <span class="loan-recent-time">${escapeHtml(formatLoanDateTime(entry.at))}</span>
                <span>${escapeHtml(describeLoanRecent(entry))}</span>
            </li>`).join('');
    }

    /** 借りた・返したあと。レートと借金が動いたので、上のランキング (main.js) も読み直す */
    async function afterLoanChange(data) {
        invalidateFetchCache();
        renderLoanStatus(data);
        if (typeof renderScores !== 'function') return;
        try {
            await renderScores();
        } catch (error) {
            console.warn('ランキングの再取得に失敗しました:', error);
        }
    }

    async function handleLoanBorrow(e) {
        e.preventDefault();
        if (!loggedIn) {
            showMessage(LOAN_MESSAGE, '❌ 認証エラーが発生しました。', 'error');
            return;
        }
        const amount = Math.round(parseFloat(LOAN_BORROW_AMOUNT.value));
        if (!Number.isFinite(amount) || amount < 1) {
            showMessage(LOAN_MESSAGE, '❌ 借りる額は1以上の整数で入力してください。', 'error');
            return;
        }
        const settings = currentLoanSettings();
        const currentDebt = loanState ? normalizeRate(loanState.loan.debt) : 0;
        const tomorrow = loanDebtAfterDays(currentDebt + amount, settings.interestRate, 1);
        if (!window.confirm(`レート ${formatRate(amount)} を借ります。借金は ${formatRate(currentDebt + amount)} になり、今日中に返さなければ明日 0:05 に ${formatRate(tomorrow)} (×${Math.round((1 + settings.interestRate) * 100) / 100}) へ増えます。よろしいですか？`)) {
            return;
        }

        LOAN_BORROW_BUTTON.disabled = true;
        LOAN_BORROW_BUTTON.setAttribute('aria-busy', 'true');
        showMessage(LOAN_MESSAGE, '借入を処理中...', 'info');
        try {
            const data = await callLoanFunction('borrow', { amount });
            LOAN_BORROW_AMOUNT.value = '';
            await afterLoanChange(data);
            showMessage(LOAN_MESSAGE, `✅ レート ${formatRate(data.amount)} を借りました。借金は ${formatRate(data.loan?.debt)} です。${formatLoanDateTime(data.nextInterestAt)} までに返さなければ利息が付きます。`, 'success');
        } catch (error) {
            console.error('借入中にエラー:', error);
            showMessage(LOAN_MESSAGE, `❌ ${error.message}`, 'error');
            await loadLoanStatus();
        } finally {
            LOAN_BORROW_BUTTON.removeAttribute('aria-busy');
            if (loanState) LOAN_BORROW_BUTTON.disabled = normalizeRate(loanState.available) < 1;
        }
    }

    async function handleLoanRepay(e) {
        e.preventDefault();
        if (!loggedIn) {
            showMessage(LOAN_MESSAGE, '❌ 認証エラーが発生しました。', 'error');
            return;
        }
        const amount = Math.round(parseFloat(LOAN_REPAY_AMOUNT.value));
        if (!Number.isFinite(amount) || amount < 1) {
            showMessage(LOAN_MESSAGE, '❌ 返す額は1以上の整数で入力してください。', 'error');
            return;
        }

        LOAN_REPAY_BUTTON.disabled = true;
        LOAN_REPAY_BUTTON.setAttribute('aria-busy', 'true');
        showMessage(LOAN_MESSAGE, '返済を処理中...', 'info');
        try {
            const data = await callLoanFunction('repay', { amount });
            await afterLoanChange(data);
            const remaining = normalizeRate(data.loan?.debt);
            showMessage(LOAN_MESSAGE, remaining > 0
                ? `✅ レート ${formatRate(data.amount)} を返しました。残りの借金は ${formatRate(remaining)} です。`
                : `✅ レート ${formatRate(data.amount)} を返して完済しました。`, 'success');
        } catch (error) {
            console.error('返済中にエラー:', error);
            showMessage(LOAN_MESSAGE, `❌ ${error.message}`, 'error');
            await loadLoanStatus();
        } finally {
            LOAN_REPAY_BUTTON.removeAttribute('aria-busy');
            if (loanState) LOAN_REPAY_BUTTON.disabled = maxLoanRepayable() < 1;
        }
    }

    // -----------------------------------------------------------------
    // ★★★ プッシュ通知 (出席の時間・manabaの締切2日前) ★★★
    // ブラウザ・ホーム画面の PWA は Web プッシュ (firebase-messaging-sw.js)、
    // iOS アプリ (app/) はネイティブの通知 (FirebaseMessaging プラグイン)。どちらも FCM のトークンを push_tokens に置く
    // -----------------------------------------------------------------

    const ENABLE_NOTIFICATIONS_BUTTON = document.getElementById('enable-notifications-button');
    const NOTIFICATION_MESSAGE = document.getElementById('notification-message');
    const NOTIFICATION_ENABLED_LABEL = '通知設定済み (タップで再設定)';
    const NOTIFICATION_DEFAULT_LABEL = 'この端末で通知を受け取る';

    function isPushNotificationSupported() {
        if (isNativeApp()) return Boolean(nativePlugin('FirebaseMessaging'));
        return Boolean(
            'Notification' in window &&
            'serviceWorker' in navigator &&
            window.firebase &&
            firebase.messaging &&
            firebase.messaging.isSupported()
        );
    }

    function getMessagingVapidKey() {
        const key = String((window.QJONG_FIREBASE_CONFIG || {}).messagingVapidKey || '');
        return key && !key.includes('YOUR_') ? key : '';
    }

    /** platform は 'web' (ブラウザ・PWA) か 'ios-app' (iOS アプリ) */
    async function savePushTokenToFirebase(token, platform) {
        const db = getFirestoreDb();
        const uid = await requireFirebaseUid();
        if (!db) throw new Error('Firebaseが設定されていません。');

        const docRef = db.collection('push_tokens').doc(uid);
        const existing = await docRef.get();
        const entries = existing.exists && Array.isArray(existing.data().tokens) ? existing.data().tokens : [];
        const nextEntries = entries.filter(entry => entry && entry.token && entry.token !== token
            // アプリで登録したら、この人の iPhone の Web プッシュ (ホーム画面の PWA) は外す。同じ通知が2回届かないように
            && !(platform === 'ios-app' && entry.platform !== 'ios-app' && /iPhone/.test(String(entry.userAgent || ''))));
        nextEntries.push({
            token,
            platform,
            userAgent: String(navigator.userAgent || '').slice(0, 160),
            updatedAt: new Date().toISOString()
        });

        await docRef.set({
            owner: localStorage.getItem('authUsername') || '',
            ownerUid: uid,
            tokens: nextEntries.slice(-5),
            updatedAt: new Date().toISOString()
        }, { merge: true });
    }

    async function registerPushToken() {
        if (isNativeApp()) {
            const { token } = await nativePlugin('FirebaseMessaging').getToken();
            if (!token) throw new Error('通知トークンを取得できませんでした。');
            await savePushTokenToFirebase(token, 'ios-app');
            return token;
        }

        const vapidKey = getMessagingVapidKey();
        if (!vapidKey) {
            throw new Error('通知用キー(VAPID)が未設定です。firebase-config.js の messagingVapidKey を設定してください。');
        }

        getFirebaseApp();
        const registration = await navigator.serviceWorker.register('firebase-messaging-sw.js');
        const token = await firebase.messaging().getToken({
            vapidKey,
            serviceWorkerRegistration: registration
        });
        if (!token) throw new Error('通知トークンを取得できませんでした。');

        await savePushTokenToFirebase(token, 'web');
        return token;
    }

    /** 通知の許可の状態 ('granted' / 'denied' / 'prompt') */
    async function getPushPermission() {
        if (isNativeApp()) {
            const { receive } = await nativePlugin('FirebaseMessaging').checkPermissions();
            return receive === 'granted' || receive === 'denied' ? receive : 'prompt';
        }
        return Notification.permission === 'default' ? 'prompt' : Notification.permission;
    }

    /** 通知の許可を求める。結果は getPushPermission と同じ形 */
    async function requestPushPermission() {
        if (isNativeApp()) {
            const { receive } = await nativePlugin('FirebaseMessaging').requestPermissions();
            return receive === 'granted' || receive === 'denied' ? receive : 'prompt';
        }
        const permission = await Notification.requestPermission();
        return permission === 'default' ? 'prompt' : permission;
    }

    async function enableDeadlineNotifications() {
        const originalLabel = ENABLE_NOTIFICATIONS_BUTTON.textContent;
        ENABLE_NOTIFICATIONS_BUTTON.disabled = true;
        ENABLE_NOTIFICATIONS_BUTTON.setAttribute('aria-busy', 'true');
        ENABLE_NOTIFICATIONS_BUTTON.textContent = '設定中…';

        try {
            if (!loggedIn) {
                throw new Error('マイページでログインしてから設定してください。');
            }
            if (!isPushNotificationSupported()) {
                throw new Error(isNativeApp()
                    ? 'アプリの通知の機能を読み込めませんでした。アプリを最新にしてください。'
                    : 'この環境はプッシュ通知に未対応です。iPhoneの場合は「ホーム画面に追加」したQ-Jongから開いてください。');
            }
            const permission = await requestPushPermission();
            if (permission !== 'granted') {
                throw new Error(isNativeApp()
                    ? '通知が許可されませんでした。iPhone の 設定 → 通知 → Q-Jong で通知を許可してください。'
                    : '通知が許可されませんでした。端末・ブラウザの通知設定を確認してください。');
            }
            await registerPushToken();
            showMessage(NOTIFICATION_MESSAGE, '✅ この端末で通知を受け取ります。', 'success');
            ENABLE_NOTIFICATIONS_BUTTON.textContent = NOTIFICATION_ENABLED_LABEL;
        } catch (error) {
            showNotificationStatus(`通知設定エラー: ${error.message}`, 'error');
            ENABLE_NOTIFICATIONS_BUTTON.textContent = originalLabel;
        } finally {
            ENABLE_NOTIFICATIONS_BUTTON.disabled = false;
            ENABLE_NOTIFICATIONS_BUTTON.removeAttribute('aria-busy');
        }
    }

    /** 通知の状態の文。登録に失敗したときに読めるよう、showMessage と違って自動では消さない */
    function showNotificationStatus(text, type) {
        if (!NOTIFICATION_MESSAGE) return;
        NOTIFICATION_MESSAGE.textContent = text;
        NOTIFICATION_MESSAGE.className = `message ${type}`;
    }

    /**
     * ログインしたあとに、この端末の通知を登録し直して、本当の状態をボタンと文に出す。
     * (以前は端末に残した印だけで「設定済み」と出し、ページを開いた直後 (ログイン前) に黙って登録していたため、
     *  登録できていなくても気づけなかった)
     * ページを開いている間に届いた通知も firebase-messaging-sw.js が端末の通知として出す
     */
    async function refreshPushRegistration() {
        if (!CLASS_FEATURES_ENABLED || !ENABLE_NOTIFICATIONS_BUTTON) return;
        if (!isPushNotificationSupported()) {
            ENABLE_NOTIFICATIONS_BUTTON.textContent = NOTIFICATION_DEFAULT_LABEL;
            return;
        }
        try {
            const permission = await getPushPermission();
            if (permission === 'denied') {
                ENABLE_NOTIFICATIONS_BUTTON.textContent = NOTIFICATION_DEFAULT_LABEL;
                showNotificationStatus('この端末では通知がブロックされています。端末の設定で Q-Jong の通知を許可してください。', 'error');
                return;
            }
            if (permission !== 'granted') {
                ENABLE_NOTIFICATIONS_BUTTON.textContent = NOTIFICATION_DEFAULT_LABEL;
                return;
            }
            await registerPushToken();
            ENABLE_NOTIFICATIONS_BUTTON.textContent = NOTIFICATION_ENABLED_LABEL;
        } catch (error) {
            ENABLE_NOTIFICATIONS_BUTTON.textContent = NOTIFICATION_DEFAULT_LABEL;
            showNotificationStatus(`この端末は通知の登録ができていません: ${error.message}`, 'error');
        }
    }

    ENABLE_NOTIFICATIONS_BUTTON?.addEventListener('click', enableDeadlineNotifications);

    // -----------------------------------------------------------------
    // 起動 (main.js の window.onload のあと) と「更新」ボタン
    // -----------------------------------------------------------------

    document.getElementById('refresh-button')?.addEventListener('click', () => {
        if (loggedIn) {
            loadLoanStatus();
        } else {
            initHomeTools();
        }
    });

    if (document.readyState === 'complete') {
        initHomeTools();
    } else {
        window.addEventListener('load', initHomeTools, { once: true });
    }
}());
