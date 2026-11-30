// ════════════════════════════════════════════════════════
// Convspace Dashboard - frontend JS
// ════════════════════════════════════════════════════════

// Безопасное экранирование HTML - защита от XSS
function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
// Переносы строк → <br> с защитой от XSS
function safeHtml(text) {
  return escapeHtml(text).replace(/\n/g, '<br>');
}

const API = ''; // пустой = тот же домен
let authToken = localStorage.getItem('_aiw_jwt') || '';
let tenant = null;
let companies = [];
let activeCompany = null;
let activeCompanyId = localStorage.getItem('_aiw_company_id') || null;
let currentTriggers = { stop_words: [], message_count: [] };
let currentQuickReplies = [];
let currentSocials = [];
let selectedWidgetIcon = 'chat-bubble';
let adminSecret = sessionStorage.getItem('_cvt_admin') || '';
let selectedPlan = 'standard_1';
let currentBonusBalance = 0;

const PLAN_LABELS = {
  standard_1: 'Стандарт - 1 месяц',
  standard_2: 'Стандарт - 2 месяца (−10%)',
  standard_3: 'Стандарт - 3 месяца (−15%)',
  standard_6: 'Стандарт - 6 месяцев (−30%)',
};
const PLAN_PRICES = {
  standard_1: 3500, standard_2: 6300,
  standard_3: 8925, standard_6: 14700,
};
const PLAN_PERIOD_LABELS = {
  standard_1: 'в месяц',
  standard_2: '2 месяца (скидка 10%)',
  standard_3: '3 месяца (скидка 15%)',
  standard_6: '6 месяцев (скидка 30%)',
};

// Обёртка над fetch - автоматически добавляет авторизацию и X-Company-Id
async function apiFetch(path, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${authToken}`,
    ...(activeCompanyId ? { 'X-Company-Id': activeCompanyId } : {}),
    ...(options.headers || {})
  };
  return fetch(`${API}${path}`, { ...options, headers });
}

// SVG иконки для кнопки виджета
const WIDGET_ICONS = [
  { id: 'chat-bubble', label: 'Чат', svg: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>' },
  { id: 'chat-dots', label: 'Чат с точками', svg: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><circle cx="9" cy="10" r="1.2" fill="currentColor"/><circle cx="12" cy="10" r="1.2" fill="currentColor"/><circle cx="15" cy="10" r="1.2" fill="currentColor"/>' },
  { id: 'message-circle', label: 'Сообщение', svg: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>' },
  { id: 'headset', label: 'Поддержка', svg: '<path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/>' },
  { id: 'sparkles', label: 'Искры', svg: '<path d="M12 3l1.5 4.5L18 9l-4.5 1.5L12 15l-1.5-4.5L6 9l4.5-1.5L12 3z"/><path d="M5 17l.75 2.25L8 20l-2.25.75L5 23l-.75-2.25L2 20l2.25-.75L5 17z"/><path d="M19 1l.5 1.5L21 3l-1.5.5L19 5l-.5-1.5L17 3l1.5-.5L19 1z"/>' },
  { id: 'robot', label: 'Робот', svg: '<rect x="3" y="11" width="18" height="10" rx="2"/><rect x="9" y="7" width="6" height="4" rx="1"/><line x1="12" y1="7" x2="12" y2="4"/><circle cx="12" cy="3" r="1"/><circle cx="8" cy="16" r="1.5" fill="currentColor"/><circle cx="16" cy="16" r="1.5" fill="currentColor"/><line x1="9.5" y1="19" x2="14.5" y2="19"/>' },
  { id: 'lightning', label: 'Молния', svg: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>' },
  { id: 'heart', label: 'Сердце', svg: '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>' },
  { id: 'question', label: 'Вопрос', svg: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17" stroke-width="3"/>' },
  { id: 'smile', label: 'Улыбка', svg: '<circle cx="12" cy="12" r="10"/><path d="M8 13s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9" stroke-width="3"/><line x1="15" y1="9" x2="15.01" y2="9" stroke-width="3"/>' },
  { id: 'star', label: 'Звезда', svg: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>' },
  { id: 'phone', label: 'Звонок', svg: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.72 12a19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 3.66 1h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 8.69a16 16 0 0 0 6.29 6.29l1.06-1.06a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/>' },
  { id: 'send', label: 'Отправить', svg: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>' },
  { id: 'ai-chip', label: 'AI Чип', svg: '<rect x="9" y="9" width="6" height="6"/><path d="M9 1v2M15 1v2M9 21v2M15 21v2M1 9h2M1 15h2M21 9h2M21 15h2"/><rect x="2" y="2" width="20" height="20" rx="3"/>' },
  { id: 'zap-chat', label: 'Быстрый чат', svg: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><polyline points="9 10 12 7 15 10"/><line x1="12" y1="7" x2="12" y2="13"/>' },
  { id: 'hands', label: 'Помощь', svg: '<path d="M18 11.5V9a2 2 0 0 0-2-2v0a2 2 0 0 0-2 2v1.4"/><path d="M14 10V8a2 2 0 0 0-2-2v0a2 2 0 0 0-2 2v2"/><path d="M10 9.9V9a2 2 0 0 0-2-2v0a2 2 0 0 0-2 2v5"/><path d="M6 14v0a4 4 0 0 0 4 4h4a4 4 0 0 0 4-4v-2.5"/><path d="M18 11.5a2 2 0 0 1 2 2V14"/>' },
];

function renderWidgetIconGrid() {
  const grid = document.getElementById('widget-icon-grid');
  if (!grid) return;
  grid.innerHTML = WIDGET_ICONS.map(icon => `
    <div class="icon-option ${selectedWidgetIcon === icon.id ? 'selected' : ''}"
         onclick="selectWidgetIcon('${icon.id}')" title="${icon.label}">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${icon.svg}</svg>
      <span class="icon-option-label">${icon.label}</span>
    </div>`).join('');
  updateWidgetBtnPreview();
}

function selectWidgetIcon(id) {
  selectedWidgetIcon = id;
  renderWidgetIconGrid();
  updateWidgetPreview();
}

function updateWidgetBtnPreview() {
  const preview = document.getElementById('widget-btn-preview');
  if (!preview) return;
  const icon = WIDGET_ICONS.find(i => i.id === selectedWidgetIcon) || WIDGET_ICONS[0];
  const color = document.getElementById('cfg-color')?.value || '#2563eb';
  preview.style.background = color;
  preview.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:26px;height:26px">${icon.svg}</svg>`;
}

// ──────────────────────────────────────────────
// AUTH
// ──────────────────────────────────────────────
function switchAuthTab(tab) {
  document.querySelectorAll('.auth-tab').forEach((el, i) => {
    el.classList.toggle('active', (i === 0 && tab === 'login') || (i === 1 && tab === 'register'));
  });
  document.getElementById('tab-login').classList.toggle('hidden', tab !== 'login');
  document.getElementById('tab-register').classList.toggle('hidden', tab !== 'register');
  document.getElementById('auth-msg').classList.add('hidden');
}

function showAuthMsg(text, success) {
  const el = document.getElementById('auth-msg');
  if (!el) return;
  el.textContent = text;
  el.className = `alert ${success ? 'alert-success' : 'alert-error'}`;
}

// Обмен Telegram-токена на JWT
async function doTelegramLogin(loginToken) {
  try {
    const res = await fetch(`${API}/api/auth/telegram-token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: loginToken })
    });
    const data = await res.json();
    if (!res.ok) return showAuthMsg(data.error || 'Ссылка недействительна', false);

    authToken = data.token;
    localStorage.setItem('_aiw_jwt', authToken);
    localStorage.setItem('_aiw_role', data.role || 'owner');
    tenant = data.tenant;

    // Очистить параметр из URL
    const url = new URL(location.href);
    url.searchParams.delete('login_token');
    history.replaceState({}, '', url.toString());

    enterApp();
  } catch {
    showAuthMsg('Ошибка соединения с сервером', false);
  }
}

// Загрузить имя бота и обновить ссылку на бота в auth-screen
async function loadBotInfo() {
  try {
    const res = await fetch(`${API}/api/auth/bot-info`);
    const data = await res.json();
    const username = data.bot_username;
    if (username) {
      const link = document.getElementById('tg-bot-link');
      if (link) {
        link.href = `https://t.me/${username}`;
        link.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" style="flex-shrink:0"><path d="M22 2L11 13"/><path d="M22 2L15 22 11 13 2 9l20-7z"/></svg> Открыть @${username}`;
      }
    }
  } catch {}
}

function doLogout() {
  localStorage.removeItem('_aiw_jwt');
  authToken = '';
  tenant = null;
  document.getElementById('auth-screen').style.display = 'flex';
  document.getElementById('app-screen').style.display = 'none';
}

// ──────────────────────────────────────────────
// APP INIT
// ──────────────────────────────────────────────
async function loadCompanies() {
  try {
    const res = await apiFetch('/api/companies');
    if (!res.ok) return;
    const data = await res.json();
    companies = data.companies || [];

    if (!activeCompanyId || !companies.find(c => c.id === activeCompanyId)) {
      activeCompanyId = companies[0]?.id || null;
      if (activeCompanyId) localStorage.setItem('_aiw_company_id', activeCompanyId);
    }
    activeCompany = companies.find(c => c.id === activeCompanyId) || companies[0] || null;

    renderCompanySwitcher();
  } catch {}
}

function renderCompanySwitcher() {
  const dropdown = document.getElementById('topbar-company-dropdown');
  if (!dropdown) return;
  dropdown.innerHTML = companies.map(c => `
    <div class="company-item ${c.id === activeCompanyId ? 'active' : ''}" onclick="switchCompany('${c.id}')">
      <span class="company-dot" style="background:${c.widget_config?.primaryColor || '#2563eb'}"></span>
      <span class="company-name">${c.name}</span>
      ${c.role === 'owner' ? '' : '<span class="company-role-badge">Гость</span>'}
    </div>
  `).join('') + `
    <div style="height:1px;background:var(--gray-100);margin:4px 0"></div>
    <div class="company-item company-add" onclick="createCompany()">
      <span class="company-dot" style="background:#e2e8f0;color:#64748b">+</span>
      <span class="company-name" style="color:#64748b">Добавить компанию</span>
    </div>`;

  // Обновить кнопку в хедере
  const nameEl = document.getElementById('topbar-company-name');
  const dotEl = document.getElementById('topbar-company-dot');
  if (nameEl) nameEl.textContent = activeCompany?.name || 'Компания';
  if (dotEl) dotEl.style.background = activeCompany?.widget_config?.primaryColor || '#2563eb';
}

function toggleCompanyDropdown(e) {
  if (e) e.stopPropagation();
  document.getElementById('topbar-company-dropdown')?.classList.toggle('open');
}

// Закрывать дропдаун при клике вне
document.addEventListener('click', function(e) {
  const wrap = document.getElementById('topbar-company-wrap');
  if (wrap && !wrap.contains(e.target)) {
    document.getElementById('topbar-company-dropdown')?.classList.remove('open');
  }
});

function switchCompany(id) {
  document.getElementById('topbar-company-dropdown')?.classList.remove('open');
  activeCompanyId = id;
  localStorage.setItem('_aiw_company_id', activeCompanyId);
  location.reload();
}

async function createCompany() {
  const name = prompt('Название новой компании:');
  if (!name?.trim()) return;
  try {
    const res = await apiFetch('/api/companies', {
      method: 'POST',
      body: JSON.stringify({ name: name.trim() })
    });
    if (!res.ok) { alert('Ошибка создания компании'); return; }
    const data = await res.json();
    companies.push(data.company);
    await switchCompany(data.company.id);
  } catch { alert('Ошибка соединения'); }
}

function updateSnippet() {
  const token = activeCompany?.widget_token || tenant?.widget_token || '';
  const el = document.getElementById('snippet-box');
  if (el) el.innerHTML = `&lt;script src="${location.origin}/widget.js" data-token="${token}" defer&gt;&lt;/script&gt;<button class="copy-btn" onclick="copySnippet()">Скопировать</button>`;
}

function updateUsageBar() {
  const c = activeCompany;
  if (!c) return;
  const used = c.messages_used || 0;
  const limit = c.messages_limit || 2000;
  document.getElementById('topbar-usage').textContent = `${used.toLocaleString()} / ${limit.toLocaleString()} сообщений`;
}

function updateBillingPage() {
  const company = activeCompany || tenant;
  const used = company.messages_used || 0;
  const limit = company.messages_limit || 2000;
  const billingUsed = document.getElementById('billing-used');
  const billingLimit = document.getElementById('billing-limit');
  const billingProgress = document.getElementById('billing-progress');
  const billingPlanName = document.getElementById('billing-plan-name');
  if (billingUsed) billingUsed.textContent = used.toLocaleString();
  if (billingLimit) billingLimit.textContent = limit.toLocaleString();
  if (billingProgress) {
    const pct = Math.min((used / limit) * 100, 100);
    billingProgress.style.width = pct + '%';
    billingProgress.style.background = pct > 80 ? '#ef4444' : '';
  }
  // Подписка - account-wide, берём из tenant.widget_config
  const sub = (tenant?.widget_config || {})._subscription || {};
  let isStandard = false;
  let planName = 'Пробный период';
  if (sub.plan && sub.plan.startsWith('standard')) {
    isStandard = true;
    planName = PLAN_LABELS[sub.plan] || 'Стандарт';
  } else if (sub.plan === 'individual') {
    planName = 'Индивидуальный';
  }
  if (billingPlanName) billingPlanName.textContent = planName;

  const expiryDate = sub.expires_at || tenant?.trial_ends_at;
  if (expiryDate) {
    const expEl = document.getElementById('billing-expiry');
    if (expEl) {
      const d = new Date(expiryDate);
      const diffDays = Math.ceil((d - Date.now()) / 86400000);
      expEl.textContent = diffDays > 0
        ? `Активна до ${d.toLocaleDateString('ru-RU')} (${diffDays} дн.)`
        : `Истекла ${d.toLocaleDateString('ru-RU')}`;
      expEl.style.color = diffDays <= 3 ? '#ef4444' : 'var(--gray-600)';
    }
  }

  // Подсветить активный план
  const standardCard = document.getElementById('billing-card-standard_1');
  const payBtn = document.getElementById('billing-btn-pay');
  if (standardCard) {
    if (isStandard) {
      standardCard.style.borderColor = 'var(--blue)';
      standardCard.style.boxShadow = '0 4px 20px rgba(37,99,235,0.12)';
      if (payBtn) { payBtn.textContent = 'Продлить'; }
    } else {
      if (payBtn) { payBtn.textContent = 'Оплатить картой'; }
    }
  }

  // Показать/обновить бонусный баланс на странице оплаты
  currentBonusBalance = tenant?.widget_config?.bonus_balance || 0;
  const bonusRow = document.getElementById('billing-bonus-row');
  const bonusAvail = document.getElementById('billing-bonus-available');
  if (bonusRow && currentBonusBalance > 0) {
    bonusRow.style.display = 'flex';
    if (bonusAvail) bonusAvail.textContent = `${currentBonusBalance.toLocaleString('ru')} ₽`;
  } else if (bonusRow) {
    bonusRow.style.display = 'none';
  }

  // Обновить значок в навбаре рефералов
  const badge = document.getElementById('referral-bonus-badge');
  if (badge && currentBonusBalance > 0) {
    badge.style.display = 'inline';
    badge.textContent = `${currentBonusBalance.toLocaleString('ru')} ₽`;
  } else if (badge) {
    badge.style.display = 'none';
  }
}

// ──────────────────────────────────────────────
// оплата (ЮKassa)
// ──────────────────────────────────────────────

function selectPeriod(plan, btn) {
  selectedPlan = plan;
  document.querySelectorAll('.period-btn').forEach(b => b.classList.remove('active'));
  if (btn) btn.classList.add('active');

  const prices = { standard_1: '3 500 ₽', standard_2: '6 300 ₽', standard_3: '8 925 ₽', standard_6: '14 700 ₽' };
  const periods = PLAN_PERIOD_LABELS;
  const priceEl = document.getElementById('billing-selected-price');
  const periodEl = document.getElementById('billing-selected-period');
  if (priceEl) priceEl.textContent = prices[plan] || '3 500 ₽';
  if (periodEl) periodEl.textContent = periods[plan] || 'в месяц';

  updateBillingTotal();
}

function updateBillingTotal() {
  const price = PLAN_PRICES[selectedPlan] || 3500;
  const useBonus = document.getElementById('use-bonus-checkbox')?.checked;
  const discount = useBonus ? Math.min(currentBonusBalance, price - 1) : 0;
  const total = price - discount;

  const totalRow = document.getElementById('billing-total-row');
  const totalAmt = document.getElementById('billing-total-amount');
  if (totalRow) totalRow.style.display = (discount > 0) ? 'block' : 'none';
  if (totalAmt) {
    totalAmt.textContent = discount > 0
      ? `${total.toLocaleString('ru')} ₽ (бонус −${discount.toLocaleString('ru')} ₽)`
      : `${total.toLocaleString('ru')} ₽`;
  }
}

function startPaymentSelected() {
  const useBonus = document.getElementById('use-bonus-checkbox')?.checked || false;
  startPayment(selectedPlan, useBonus);
}

async function startPayment(plan, useBonus = false) {
  const btn = document.getElementById('billing-btn-pay');
  const origText = btn?.textContent || 'Оплатить картой';
  if (btn) { btn.disabled = true; btn.textContent = 'Создаём платёж...'; }

  try {
    const res = await apiFetch('/api/payments/create', {
      method: 'POST',
      body: JSON.stringify({ plan, use_bonus: useBonus }),
    });
    const data = await res.json();

    if (!res.ok) {
      alert(data.error || 'Ошибка создания платежа');
      if (btn) { btn.disabled = false; btn.textContent = origText; }
      return;
    }

    sessionStorage.setItem('_yk_payment_id', data.payment_id);
    window.location.href = data.confirmation_url;
  } catch {
    alert('Ошибка сети, попробуйте ещё раз');
    if (btn) { btn.disabled = false; btn.textContent = origText; }
  }
}

// Проверяем статус после возврата с ЮKassa (?payment=success)
async function checkPaymentReturn() {
  const params = new URLSearchParams(location.search);
  if (params.get('payment') !== 'success') return;

  const returnedPlan = params.get('plan') || 'standard_1';
  const url = new URL(location.href);
  url.searchParams.delete('payment');
  url.searchParams.delete('plan');
  history.replaceState({}, '', url.toString());

  await new Promise(r => setTimeout(r, 2000));

  try {
    const res = await apiFetch('/api/tenants/me');
    if (res.ok) {
      const data = await res.json();
      if (data.tenant) {
        Object.assign(tenant, data.tenant);
        currentBonusBalance = tenant.widget_config?.bonus_balance || 0;
        updateBillingPage();
      }
    }
  } catch {}

  const planLabel = PLAN_LABELS[returnedPlan] || 'Стандарт';
  showPage('billing');
  showMsg('billing-payment-msg', `✅ Оплата прошла! ${planLabel} активирован.`, true);
}

function loadSettingsIntoForm(cfg, aiPrompt) {
  // Основное
  document.getElementById('cfg-greeting').value = cfg.greeting || '';
  document.getElementById('cfg-placeholder').value = cfg.placeholder || '';
  const delay = cfg.response_delay || 0;
  document.getElementById('cfg-delay').value = delay;
  document.getElementById('cfg-delay-val').textContent = delay;

  // Автозахват контактов и задержка уведомления оператора
  document.getElementById('cfg-auto-capture-phone').checked = cfg.auto_capture_phone || false;
  document.getElementById('cfg-auto-capture-email').checked = cfg.auto_capture_email || false;
  const opDelayEnabled = cfg.operator_notify_delay > 0;
  document.getElementById('cfg-operator-delay-enabled').checked = opDelayEnabled;
  const opDelay = typeof cfg.operator_notify_delay === 'number' && cfg.operator_notify_delay > 0 ? cfg.operator_notify_delay : 10;
  document.getElementById('cfg-operator-delay').value = opDelay;
  document.getElementById('cfg-operator-delay-val').textContent = opDelay;
  document.getElementById('cfg-operator-delay-wrap').style.display = opDelayEnabled ? 'flex' : 'none';

  // Рабочие часы
  document.getElementById('cfg-hours-enabled').checked = cfg.working_hours_enabled || false;
  toggleWorkingHours(cfg.working_hours_enabled || false);
  if (cfg.working_hours) {
    document.getElementById('cfg-hours-from').value = cfg.working_hours.from || '09:00';
    document.getElementById('cfg-hours-to').value = cfg.working_hours.to || '18:00';
    document.getElementById('cfg-hours-msg').value = cfg.working_hours.offline_message || '';
    const days = cfg.working_hours.days || ['mon','tue','wed','thu','fri'];
    ['mon','tue','wed','thu','fri','sat','sun'].forEach(d => {
      const el = document.getElementById(`cfg-day-${d}`);
      if (el) el.checked = days.includes(d);
    });
  }

  // Уведомления
  document.getElementById('cfg-notif-email').value = cfg.notification_email || '';
  document.getElementById('cfg-telegram').value = tenant?.telegram_chat_id || '';

  // ИИ
  document.getElementById('cfg-role').value = cfg.ai_role || '';
  document.getElementById('cfg-task').value = cfg.ai_task || '';
  document.getElementById('cfg-prompt').value = aiPrompt || '';
  const tempVal = cfg.temperature !== undefined ? Math.round(cfg.temperature * 10) : 7;
  document.getElementById('cfg-temperature').value = tempVal;
  document.getElementById('cfg-temp-val').textContent = (tempVal / 10).toFixed(1);
  const langEl = document.getElementById('cfg-response-language');
  if (langEl) langEl.value = cfg.response_language || 'auto';
  const maxTkEl = document.getElementById('cfg-max-tokens');
  if (maxTkEl) maxTkEl.value = cfg.max_response_tokens || '500';

  // Виджет - внешний вид
  document.getElementById('cfg-color').value = cfg.primaryColor || '#2563eb';
  updateColorPreview(cfg.primaryColor || '#2563eb');
  const tc = cfg.textColor || 'white';
  const tcEl = document.getElementById(tc === 'black' ? 'cfg-text-black' : 'cfg-text-white');
  if (tcEl) tcEl.checked = true;
  document.getElementById('cfg-position').value = cfg.position || 'right';
  if (document.getElementById('cfg-window-shape')) document.getElementById('cfg-window-shape').value = cfg.window_shape || 'classic';
  if (document.getElementById('cfg-size')) document.getElementById('cfg-size').value = cfg.size || 'medium';
  document.getElementById('cfg-font-size').value = cfg.fontSize || 'medium';
  if (document.getElementById('cfg-msg-align')) document.getElementById('cfg-msg-align').value = cfg.msg_align || 'top';
  const cw = cfg.custom_width || 360;
  const ch = cfg.custom_height || 520;
  if (document.getElementById('cfg-custom-width')) { document.getElementById('cfg-custom-width').value = cw; document.getElementById('cfg-width-val').textContent = cw; }
  if (document.getElementById('cfg-custom-height')) { document.getElementById('cfg-custom-height').value = ch; document.getElementById('cfg-height-val').textContent = ch; }

  // Мобильные настройки
  const mw = cfg.mob_width || 220;
  const mh = cfg.mob_height || 290;
  const mp = cfg.mob_position || 'right';
  const ma = cfg.mob_msg_align || 'top';
  if (document.getElementById('cfg-mob-position')) document.getElementById('cfg-mob-position').value = mp;
  if (document.getElementById('cfg-mob-width')) document.getElementById('cfg-mob-width').value = mw;
  if (document.getElementById('cfg-mob-height')) document.getElementById('cfg-mob-height').value = mh;
  if (document.getElementById('cfg-mob-msg-align')) document.getElementById('cfg-mob-msg-align').value = ma;
  updateMobSummary();
  setTimeout(updateWidgetPreview, 50);

  // Автооткрытие
  document.getElementById('cfg-auto-open').checked = cfg.auto_open || false;
  toggleAutoOpen(cfg.auto_open || false);
  const aoDelay = cfg.auto_open_delay || 5;
  document.getElementById('cfg-auto-open-delay').value = aoDelay;
  document.getElementById('cfg-auto-open-val').textContent = aoDelay;
  const aoReopen = cfg.auto_open_reopen || false;
  document.getElementById('cfg-auto-reopen').checked = aoReopen;
  document.getElementById('auto-reopen-settings').classList.toggle('hidden', !aoReopen);
  const aoReopenDelay = cfg.auto_open_reopen_delay || 30;
  document.getElementById('cfg-reopen-delay').value = aoReopenDelay;
  document.getElementById('cfg-reopen-delay-val').textContent = aoReopenDelay;
  document.getElementById('cfg-reopen-max').value = String(cfg.auto_open_reopen_max ?? 1);
  const aoMinTime = cfg.auto_open_min_time || 0;
  document.getElementById('cfg-reopen-min-time').value = aoMinTime;
  document.getElementById('cfg-reopen-min-time-val').textContent = aoMinTime === 0 ? 'Не важно' : aoMinTime;

  // Запрос контактов
  document.getElementById('cfg-contacts-enabled').checked = cfg.contacts_enabled || false;
  if (cfg.contacts_fields) {
    document.getElementById('cfg-contact-name').checked = cfg.contacts_fields.name || false;
    document.getElementById('cfg-contact-email').checked = cfg.contacts_fields.email || false;
    document.getElementById('cfg-contact-phone').checked = cfg.contacts_fields.phone || false;
  }
  document.getElementById('cfg-contacts-required').checked = cfg.contacts_required || false;
  document.getElementById('cfg-contacts-title').value = cfg.contacts_title || '';
  document.getElementById('cfg-gdpr-enabled').checked = cfg.gdpr_enabled || false;
  document.getElementById('cfg-gdpr-url').value = cfg.gdpr_url || '';

  // Триггеры
  currentTriggers = cfg.triggers || { stop_words: [], message_count: [] };
  renderTriggers();

  // Действие при выполнении задачи
  document.getElementById('cfg-task-done-email').value = cfg.task_done_email || '';
  document.getElementById('cfg-task-done-summary').value = cfg.task_done_summary || '';

  // Быстрые ответы
  currentQuickReplies = cfg.quick_replies || [];
  renderQuickReplies();

  // Соцсети
  currentSocials = cfg.social_links || [];
  renderSocials();

  // Иконки виджета
  selectedWidgetIcon = cfg.widget_icon || 'chat-bubble';
  renderWidgetIconGrid();

  // Оформление бота
  const botNameEl = document.getElementById('cfg-bot-name');
  if (botNameEl) botNameEl.value = cfg.bot_name || '';
  const botSubEl = document.getElementById('cfg-bot-subtitle');
  if (botSubEl) botSubEl.value = cfg.bot_subtitle || '';
  const showDotEl = document.getElementById('cfg-show-dot');
  if (showDotEl) showDotEl.checked = cfg.show_online_dot !== false;
  const botAvatarEmoji = document.getElementById('cfg-bot-avatar-emoji');
  if (botAvatarEmoji) {
    botAvatarEmoji.value = cfg.bot_avatar_emoji || '💬';
    selectBotAvatar(cfg.bot_avatar_emoji || '💬', true);
  }
  const botAvatarUrl = document.getElementById('cfg-bot-avatar-url');
  if (botAvatarUrl) botAvatarUrl.value = cfg.bot_avatar_url || '';

  // Проактивное сообщение
  const proactiveEnabled = document.getElementById('cfg-proactive-enabled');
  if (proactiveEnabled) proactiveEnabled.checked = cfg.proactive_enabled || false;
  const proactiveText = document.getElementById('cfg-proactive-text');
  if (proactiveText) proactiveText.value = cfg.proactive_text || '';
  const proactiveDelay = document.getElementById('cfg-proactive-delay');
  if (proactiveDelay) {
    const pdVal = cfg.proactive_delay || 5;
    proactiveDelay.value = pdVal;
    const pdDisplay = document.getElementById('cfg-proactive-delay-val');
    if (pdDisplay) pdDisplay.textContent = pdVal;
  }

  // Follow-up
  const fu = cfg.follow_up || {};
  const fuEnabled = document.getElementById('cfg-followup-enabled');
  if (fuEnabled) {
    fuEnabled.checked = !!fu.enabled;
    document.getElementById('followup-settings').style.display = fu.enabled ? 'block' : 'none';
  }
  const fuDelay = document.getElementById('cfg-followup-delay');
  if (fuDelay) {
    fuDelay.value = fu.delay_minutes || 5;
    const fuDelayVal = document.getElementById('cfg-followup-delay-val');
    if (fuDelayVal) fuDelayVal.textContent = fuDelay.value;
  }
  const fuMax = document.getElementById('cfg-followup-max');
  if (fuMax) fuMax.value = fu.max_count || 1;
  const fuMode = fu.mode || 'fixed';
  const fuModeFixed = document.getElementById('cfg-followup-mode-fixed');
  const fuModeAi = document.getElementById('cfg-followup-mode-ai');
  if (fuModeFixed) fuModeFixed.checked = fuMode === 'fixed';
  if (fuModeAi) fuModeAi.checked = fuMode === 'ai';
  const fuFixedBlock = document.getElementById('followup-fixed-block');
  const fuAiBlock = document.getElementById('followup-ai-block');
  if (fuFixedBlock) fuFixedBlock.style.display = fuMode === 'fixed' ? 'block' : 'none';
  if (fuAiBlock) fuAiBlock.style.display = fuMode === 'ai' ? 'block' : 'none';
  const fuText = document.getElementById('cfg-followup-text');
  if (fuText) fuText.value = fu.text || '';
  const fuInstruction = document.getElementById('cfg-followup-instruction');
  if (fuInstruction) fuInstruction.value = fu.instruction || '';

  renderOnboarding();
}

async function enterApp() {
  document.getElementById('auth-screen').style.display = 'none';
  document.getElementById('app-screen').style.display = 'flex';

  // Загрузить компании
  await loadCompanies();
  updateSnippet();
  updateUsageBar();

  // Установить текущие даты в фильтры аналитики
  const today = new Date();
  const month = new Date(today); month.setDate(today.getDate() - 30);
  document.getElementById('date-to').value = today.toISOString().slice(0, 10);
  document.getElementById('date-from').value = month.toISOString().slice(0, 10);

  // Загрузить настройки в форму из активной компании
  const cfg = activeCompany?.widget_config || tenant.widget_config || {};
  const used = (activeCompany || tenant).messages_used || 0;
  const limit = (activeCompany || tenant).messages_limit || 2000;
  loadSettingsIntoForm(cfg, activeCompany?.ai_system_prompt || tenant.ai_system_prompt || '');

  updateBillingPage();

  // Применить реф-код если пришли по реферальной ссылке
  const savedRef = localStorage.getItem('_aiw_ref');
  if (savedRef && savedRef !== (tenant?.widget_config?.referral_code || '')) {
    apiFetch('/api/referral/apply', {
      method: 'POST',
      body: JSON.stringify({ ref_code: savedRef }),
    }).then(() => localStorage.removeItem('_aiw_ref')).catch(() => {});
  }

  // Интеграции
  const integrations = cfg.integrations || {};
  const leadsChIdEl = document.getElementById('tg-leads-chat-id');
  if (leadsChIdEl) leadsChIdEl.value = integrations.telegram_leads_chat_id || '';
  const tgTemplateEl = document.getElementById('tg-lead-template');
  if (tgTemplateEl) tgTemplateEl.value = integrations.tg_lead_template || '';
  const tgEvtLead = document.getElementById('tg-evt-lead');
  if (tgEvtLead) tgEvtLead.checked = (integrations.tg_events?.lead !== false);
  const tgEvtConv = document.getElementById('tg-evt-conv');
  if (tgEvtConv) tgEvtConv.checked = (integrations.tg_events?.conv || false);
  const webhookEl = document.getElementById('sheets-webhook-url');
  if (webhookEl) webhookEl.value = integrations.webhook_url || '';
  const wEvtLead = document.getElementById('webhook-evt-lead');
  if (wEvtLead) wEvtLead.checked = (integrations.webhook_events?.new_lead !== false);
  const wEvtConv = document.getElementById('webhook-evt-conv');
  if (wEvtConv) wEvtConv.checked = (integrations.webhook_events?.new_conversation || false);
  // AmoCRM прямая
  const amocrmSubEl = document.getElementById('amocrm-subdomain');
  if (amocrmSubEl) amocrmSubEl.value = integrations.amocrm_subdomain || '';
  const amocrmTokenEl = document.getElementById('amocrm-token');
  if (amocrmTokenEl) amocrmTokenEl.value = integrations.amocrm_token || '';
  if (integrations.amocrm_subdomain) {
    const s = document.getElementById('amocrm-verify-status');
    if (s) s.innerHTML = '<span class="status-badge status-green">Подключено</span>';
  }
  // Bitrix24 OAuth - загружаем статус
  loadB24Status();

  // Аватар + имя аккаунта в топбаре
  const avatarEl = document.getElementById('topbar-avatar');
  const accountInfoEl = document.getElementById('topbar-account-info');
  const tgNameEl = document.getElementById('topbar-tg-name');
  if (avatarEl) {
    const photoUrl = tenant.widget_config?.tg_photo_url;
    if (photoUrl) {
      avatarEl.innerHTML = `<img src="${photoUrl}" style="width:100%;height:100%;object-fit:cover;border-radius:50%" onerror="this.parentNode.textContent='${(tenant.name||'АИ').slice(0,2).toUpperCase()}'" />`;
    } else {
      avatarEl.textContent = (tenant.name || 'АИ').slice(0, 2).toUpperCase();
    }
  }
  if (accountInfoEl) accountInfoEl.style.display = 'flex';
  if (tgNameEl) tgNameEl.textContent = tenant.name || 'Аккаунт';

  await loadDashboard();

  // Заполнить страницу "Мой аккаунт"
  const accName = document.getElementById('acc-name');
  if (accName) accName.value = tenant.name || '';
  const accTelegram = document.getElementById('acc-telegram');
  if (accTelegram) accTelegram.value = tenant.telegram_chat_id || '';
  // Реферальная программа
  const refCode = tenant.widget_config?.referral_code || '';
  const refCodeEl = document.getElementById('ref-code');
  if (refCodeEl) refCodeEl.textContent = refCode;
  const refLinkEl = document.getElementById('ref-link');
  if (refLinkEl) refLinkEl.value = `${location.origin}/?ref=${refCode}`;
  // Суперадмин - показать пункт меню только если есть сохранённый ключ
  if (adminSecret) {
    const adminNav = document.getElementById('admin-nav');
    if (adminNav) adminNav.style.display = 'flex';
  }

  // Онбординг для новых пользователей
  const onbKey = `_aiw_onboarded_${tenant.id}`;
  if (!localStorage.getItem(onbKey)) {
    setTimeout(() => showOnboarding(), 600);
  }

  // Operator WebSocket для real-time уведомлений
  initOperatorWs();

  // Восстановить счётчик непрочитанных из localStorage
  const unreadKey = `_unread_${tenant?.id}`;
  const storedUnread = JSON.parse(localStorage.getItem(unreadKey) || '[]');
  unreadCount = storedUnread.length;
  updateUnreadBadge();

  // Запрос разрешения на browser notifications
  if ('Notification' in window && Notification.permission === 'default') {
    setTimeout(() => Notification.requestPermission(), 3000);
  }

  // TG-верификация: показать баннер если не верифицирован
  initTgVerifyBanner();

  // Принять приглашение если есть ?invite= в URL
  await acceptInviteFromUrl();
  await checkPaymentReturn();
}

// ──────────────────────────────────────────────
// ONBOARDING
// ──────────────────────────────────────────────
function showOnboarding() {
  const modal = document.getElementById('onboarding-modal');
  if (modal) { modal.style.display = 'flex'; showOnbStep(1); }
}
function hideOnboarding() {
  const modal = document.getElementById('onboarding-modal');
  if (modal) modal.style.display = 'none';
  localStorage.setItem(`_aiw_onboarded_${tenant?.id}`, '1');
}
function showOnbStep(n) {
  [1,2,3].forEach(i => {
    const el = document.getElementById(`onb-step-${i}`);
    if (el) el.style.display = i === n ? 'block' : 'none';
  });
  document.getElementById('onb-progress').textContent = `${n} из 3`;
  // Заполнить сниппет в онбординге
  if (n === 2) {
    const snip = document.getElementById('onb-snippet');
    if (snip) snip.textContent = `<script src="${location.origin}/widget.js" data-token="${tenant?.widget_token}" defer><\/script>`;
  }
}
function copyOnbSnippet() {
  const t = document.getElementById('onb-snippet')?.textContent;
  if (t) navigator.clipboard.writeText(t).then(() => {
    const btn = document.getElementById('onb-copy-btn');
    if (btn) { btn.textContent = '✓ Скопировано'; setTimeout(() => btn.textContent = 'Скопировать', 2000); }
  });
}

// ──────────────────────────────────────────────
// NAVIGATION
// ──────────────────────────────────────────────
function showPage(name) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  document.getElementById(`page-${name}`)?.classList.add('active');
  document.querySelector(`.nav-item[data-page="${name}"]`)?.classList.add('active');

  // Превью виджета - только на вкладке Виджет (внутри Настроек)
  if (name !== 'settings') {
    const previewWrap = document.getElementById('wp-widget-wrap');
    if (previewWrap) {
      previewWrap.style.display = 'none';
      const contentArea = document.querySelector('.content');
      if (contentArea) contentArea.style.paddingRight = '';
    }
  }

  if (name === 'conversations') loadConversations();
  if (name === 'analytics') { loadAnalytics(); loadFunnel(); }
  if (name === 'documents') loadDocuments();
  if (name === 'test') initTestWidget();
  if (name === 'billing') { updateBillingPage(); updateBillingTotal(); }
  if (name === 'referral') loadReferralPage();
  if (name === 'staff') renderStaff();
  if (name === 'company') loadCompanyPage();
  if (name === 'admin' && adminSecret) loadAdminStats();
}

// ──────────────────────────────────────────────
// DASHBOARD
// ──────────────────────────────────────────────
async function loadDashboard() {
  try {
    const [res, funnelRes] = await Promise.all([
      apiFetch('/api/analytics/stats'),
      apiFetch('/api/analytics/funnel')
    ]);
    const data = await res.json();
    const funnelData = await funnelRes.json();

    document.getElementById('stat-conv').textContent = (data.conversations?.total_conversations || 0).toLocaleString();
    const contactsStep = (funnelData.funnel || []).find(s => s.label === 'Оставили контакт');
    document.getElementById('stat-contacts').textContent = (contactsStep?.value || 0).toLocaleString();
    document.getElementById('stat-total-msgs').textContent = (data.messages_used || 0).toLocaleString();

    // UTM
    if (data.utm_sources?.length) {
      document.getElementById('utm-table-wrap').innerHTML = `
        <table>
          <thead><tr><th>Источник</th><th>Канал</th><th>Кампания</th><th>Диалогов</th></tr></thead>
          <tbody>${data.utm_sources.map(u => `
            <tr>
              <td><span class="utm-pill">${u.source}</span></td>
              <td>${u.medium}</td><td>${u.campaign}</td>
              <td><strong>${u.conversations}</strong></td>
            </tr>`).join('')}</tbody>
        </table>`;
    } else {
      document.getElementById('utm-table-wrap').innerHTML = `<div style="color:var(--gray-400);font-size:14px">UTM-данных пока нет</div>`;
    }

    // Последние диалоги
    const convRes = await apiFetch('/api/analytics/conversations?limit=5');
    const convs = await convRes.json();
    document.getElementById('recent-convs').innerHTML = convs.length
      ? convs.map(c => renderConvItem(c)).join('')
      : '<div style="color:var(--gray-400);font-size:14px;padding:20px 0">Диалогов пока нет</div>';

  } catch (e) {
    console.error(e);
  }
}

// ──────────────────────────────────────────────
// CONVERSATIONS
// ──────────────────────────────────────────────
let activeConvId = null;
let convOffset = 0;
let convAllLoaded = false;
let allConvs = [];
const CONV_PAGE = 30;

async function loadConversations(reset = true) {
  if (reset) { convOffset = 0; convAllLoaded = false; allConvs = []; }
  try {
    const from = document.getElementById('conv-filter-from')?.value || '';
    const to = document.getElementById('conv-filter-to')?.value || '';
    const minMsgs = document.getElementById('conv-filter-msgs')?.value || '1';

    const params = new URLSearchParams({ limit: CONV_PAGE + 1, offset: convOffset });
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    if (minMsgs) params.set('min_msgs', minMsgs);

    const res = await apiFetch(`/api/analytics/conversations?${params}`);
    const batch = await res.json();

    convAllLoaded = batch.length <= CONV_PAGE;
    const page = batch.slice(0, CONV_PAGE);
    allConvs = reset ? page : [...allConvs, ...page];
    convOffset += page.length;

    renderConvList();
    updateConvFilterBadge(from, to, minMsgs);
  } catch {
    document.getElementById('conv-list').innerHTML = '<div style="color:var(--red);font-size:14px;padding:20px 12px">Ошибка загрузки</div>';
  }
}

function updateConvFilterBadge(from, to, minMsgs) {
  const badge = document.getElementById('conv-filter-badge');
  if (!badge) return;
  const parts = [];
  if (from && to) parts.push(`${from} - ${to}`);
  else if (from) parts.push(`с ${from}`);
  else if (to) parts.push(`до ${to}`);
  if (minMsgs && minMsgs !== '1') parts.push(`≥ ${minMsgs} сообщ.`);
  if (parts.length) {
    badge.textContent = 'Фильтр: ' + parts.join(', ');
    badge.style.display = 'block';
  } else {
    badge.style.display = 'none';
  }
}

function applyConvFilters() {
  loadConversations(true);
}

function resetConvFilters() {
  const f = document.getElementById('conv-filter-from');
  const t = document.getElementById('conv-filter-to');
  const m = document.getElementById('conv-filter-msgs');
  if (f) f.value = '';
  if (t) t.value = '';
  if (m) m.value = '';
  loadConversations(true);
}

function renderConvList() {
  const q = (document.getElementById('conv-search')?.value || '').toLowerCase().trim();
  const filtered = q
    ? allConvs.filter(c =>
        (c.contact_name || '').toLowerCase().includes(q) ||
        (c.contact_email || '').toLowerCase().includes(q) ||
        (c.contact_phone || '').includes(q) ||
        (c.last_message || '').toLowerCase().includes(q)
      )
    : allConvs;

  const list = document.getElementById('conv-list');
  if (!filtered.length) {
    list.innerHTML = `<div style="color:var(--gray-400);font-size:14px;padding:20px 12px">${q ? 'Ничего не найдено' : 'Диалогов пока нет'}</div>`;
  } else {
    list.innerHTML = filtered.map(c => renderConvItem(c)).join('');
  }

  const moreBtn = document.getElementById('conv-load-more');
  if (moreBtn) moreBtn.style.display = (!q && !convAllLoaded) ? 'block' : 'none';
}

async function loadMoreConversations() {
  await loadConversations(false);
}

function filterConvList() {
  renderConvList();
}

function renderConvItem(c) {
  const unreadKey = `_unread_${tenant?.id}`;
  const unreadIds = new Set(JSON.parse(localStorage.getItem(unreadKey) || '[]'));
  const isUnread = unreadIds.has(c.id) && activeConvId !== c.id;

  const time = new Date(c.updated_at || c.created_at).toLocaleString('ru', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' });
  const name = c.contact_name || 'Посетитель #' + (c.visitor_id || '').slice(-4);
  const initial = name[0]?.toUpperCase() || '?';
  const opBadge = c.operator_mode ? `<span class="badge badge-blue" style="font-size:10px">Оператор</span>` : '';
  const ratingIcon = c.rating === 1 ? '👍' : c.rating === -1 ? '👎' : '';
  let pathLabel = '';
  try { if (c.page_url) pathLabel = new URL(c.page_url).pathname.slice(0, 25); } catch {}

  return `
    <div class="conv-item ${activeConvId === c.id ? 'active' : ''} ${isUnread ? 'unread' : ''}" onclick="openConversation('${c.id}', this)" data-conv-id="${c.id}">
      <div class="conv-avatar">${initial}</div>
      <div class="conv-info">
        <div class="conv-top">
          <div class="conv-name">${name} ${ratingIcon}</div>
          <div class="conv-time">${time}</div>
        </div>
        <div class="conv-last">${c.last_message || 'Нет сообщений'}</div>
        <div class="conv-meta" style="margin-top:3px">
          ${opBadge}
          ${c.message_count ? `<span class="badge badge-gray" style="font-size:10px">${c.message_count} сообщ.</span>` : ''}
          ${c.utm_source ? `<span class="utm-pill" style="font-size:10px">${c.utm_source}</span>` : ''}
          ${pathLabel ? `<span class="badge badge-gray" style="font-size:10px">${pathLabel}</span>` : ''}
        </div>
      </div>
      ${isUnread ? `<div class="conv-unread-dot"></div>` : ''}
    </div>`;
}

function closeMobileConvDetail() {
  document.getElementById('conv-detail-panel')?.classList.remove('mobile-show');
}

async function openConversation(convId, el) {
  activeConvId = convId;
  window.activeConvId = convId;
  markConvRead(convId);
  // Подсветить активный
  document.querySelectorAll('.conv-item').forEach(i => i.classList.remove('active'));
  el?.classList.add('active');
  // На мобиле показываем панель поверх
  if (window.innerWidth <= 768) {
    document.getElementById('conv-detail-panel')?.classList.add('mobile-show');
  }

  // Скрыть заглушку
  document.getElementById('conv-detail-empty').style.display = 'none';
  document.getElementById('conv-detail-header').style.display = '';
  document.getElementById('conv-detail-reply').style.display = '';

  const messagesEl = document.getElementById('conv-detail-messages');
  messagesEl.innerHTML = '<div style="color:var(--gray-400);padding:16px;font-size:13px">Загрузка...</div>';

  try {
    // Загрузить сообщения
    const res = await fetch(`${API}/api/chat/conversations/${convId}/messages`, {
      headers: { Authorization: `Bearer ${authToken}` }
    });
    const msgs = await res.json();

    // Загрузить мета-инфо диалога
    const convRes = await apiFetch(`/api/analytics/conversations/${convId}`);
    const conv = convRes.ok ? await convRes.json() : {};

    const name = conv.contact_name || 'Посетитель #' + (conv.visitor_id || '').slice(-4);
    const email = conv.contact_email ? ` · ${conv.contact_email}` : '';
    const phone = conv.contact_phone ? ` · ${conv.contact_phone}` : '';
    const utm = conv.utm_source ? ` · ${conv.utm_source}` : '';
    document.getElementById('conv-detail-name').textContent = name;
    document.getElementById('conv-detail-meta').textContent =
      [email ? conv.contact_email : '', phone ? conv.contact_phone : '', utm ? conv.utm_source : '', conv.page_url].filter(Boolean).join(' · ');
    const statusEl = document.getElementById('conv-detail-status');
    if (conv.operator_mode) {
      statusEl.textContent = 'оператор'; statusEl.className = 'badge badge-blue';
    } else {
      statusEl.textContent = 'AI'; statusEl.className = 'badge badge-green';
    }

    // Рендерить сообщения
    if (!msgs.length) {
      messagesEl.innerHTML = '<div style="color:var(--gray-400);padding:16px;font-size:13px;text-align:center">Сообщений нет</div>';
    } else {
      messagesEl.innerHTML = msgs.map(m => {
        const role = m.role === 'user' ? 'user' : m.role === 'operator' ? 'operator' : 'assistant';
        const t = new Date(m.created_at).toLocaleTimeString('ru', { hour:'2-digit', minute:'2-digit' });
        const label = role === 'user' ? '' : role === 'operator' ? '<div style="font-size:10px;color:var(--green);font-weight:600;margin-bottom:2px">ОПЕРАТОР</div>' : '<div style="font-size:10px;color:var(--gray-400);font-weight:600;margin-bottom:2px">AI</div>';
        return `<div class="msg-row msg-row-${role}">
          ${label}
          <div class="msg-bubble msg-bubble-${role}">${safeHtml(m.content)}</div>
          <div class="msg-time">${t}</div>
        </div>`;
      }).join('');
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }
  } catch (e) {
    messagesEl.innerHTML = '<div style="color:var(--red);padding:16px;font-size:13px">Ошибка загрузки</div>';
  }
}

async function sendOperatorReply() {
  if (!activeConvId) return;
  const input = document.getElementById('conv-reply-input');
  const content = input?.value?.trim();
  if (!content) return;

  try {
    const res = await fetch(`${API}/api/chat/conversations/${activeConvId}/reply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ content })
    });
    if (res.ok) {
      input.value = '';
      // Добавить сообщение в чат без перезагрузки
      const messagesEl = document.getElementById('conv-detail-messages');
      const t = new Date().toLocaleTimeString('ru', { hour:'2-digit', minute:'2-digit' });
      const div = document.createElement('div');
      div.className = 'msg-row msg-row-operator';
      div.innerHTML = `<div style="font-size:10px;color:var(--green);font-weight:600;margin-bottom:2px">ОПЕРАТОР</div><div class="msg-bubble msg-bubble-operator">${safeHtml(content)}</div><div class="msg-time">${t}</div>`;
      messagesEl.appendChild(div);
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }
  } catch (e) {
    console.error('Ошибка отправки:', e);
  }
}

// Экспорт диалогов в CSV
function exportConversationsCSV() {
  const from = document.getElementById('conv-filter-from')?.value || '';
  const to = document.getElementById('conv-filter-to')?.value || '';
  const params = new URLSearchParams();
  if (from) params.set('from', from);
  if (to) params.set('to', to + 'T23:59:59');
  const url = `${API}/api/analytics/conversations/export?${params}&_token=${encodeURIComponent(authToken)}`;
  // Открываем через скрытую форму - чтобы передать Authorization header
  apiFetch(`/api/analytics/conversations/export?${params}`).then(r => r.blob()).then(blob => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `dialogi_${new Date().toISOString().slice(0,10)}.csv`;
    a.click();
  }).catch(() => alert('Ошибка экспорта'));
}

// ──────────────────────────────────────────────
// ANALYTICS
// ──────────────────────────────────────────────
let _analyticsChart = null;
let _analyticsDaily = [];
let _activeMetrics = { conv: true, lead: true, oper: true };

function setAnalyticsPeriod(days) {
  const to = new Date();
  const from = new Date();
  if (days === 0) {
    from.setHours(0, 0, 0, 0);
  } else {
    from.setDate(to.getDate() - days);
  }
  document.getElementById('date-to').value = to.toISOString().slice(0, 10);
  document.getElementById('date-from').value = from.toISOString().slice(0, 10);
  loadAnalytics();
  loadFunnel();
}

async function loadAnalytics() {
  const from = document.getElementById('date-from').value;
  const to = document.getElementById('date-to').value;

  try {
    const res = await apiFetch(`/api/analytics/stats?from=${from}&to=${to}T23:59:59`);
    const data = await res.json();

    const funnelRes = await apiFetch(`/api/analytics/funnel?from=${from}&to=${to}T23:59:59`);
    const funnelData = await funnelRes.json();
    const contactsStep = (funnelData.funnel || []).find(s => s.label === 'Оставили контакт');

    document.getElementById('analytics-stats').innerHTML = `
      <div class="stat-card stat-card-blue"><div class="stat-label">Всего диалогов</div><div class="stat-value">${(data.conversations?.total_conversations || 0).toLocaleString()}</div></div>
      <div class="stat-card stat-card-green"><div class="stat-label">Оставили контакт</div><div class="stat-value">${(contactsStep?.value || 0).toLocaleString()}</div></div>
      <div class="stat-card stat-card-purple"><div class="stat-label">Кол-во сообщений</div><div class="stat-value">${(data.messages_used || 0).toLocaleString()}</div></div>
    `;

    document.getElementById('utm-tbody').innerHTML = data.utm_sources?.map(u => `
      <tr>
        <td><span class="utm-pill">${u.source}</span></td>
        <td>${u.medium}</td><td>${u.campaign}</td><td><strong>${u.conversations}</strong></td>
      </tr>`).join('') || '<tr><td colspan="4" style="color:var(--gray-400)">Нет данных</td></tr>';

    _analyticsDaily = data.daily || [];
    renderAnalyticsChart();
    renderDailyTable();

  } catch (e) {
    console.error(e);
  }
}

function renderDailyTable() {
  const tbody = document.getElementById('daily-tbody');
  if (!tbody) return;
  if (!_analyticsDaily.length) {
    tbody.innerHTML = '<tr><td colspan="5" style="color:var(--gray-400)">Нет данных за период</td></tr>';
    return;
  }
  tbody.innerHTML = _analyticsDaily.map(d => {
    const pct = d.conversations ? Math.round((d.with_contact || 0) / d.conversations * 100) : 0;
    return `<tr>
      <td>${new Date(d.date).toLocaleDateString('ru', {day:'numeric',month:'short'})}</td>
      <td><strong>${d.conversations}</strong></td>
      <td>${d.with_contact || 0}</td>
      <td>${d.with_operator || 0}</td>
      <td><span style="color:${pct>=50?'var(--green)':pct>=20?'var(--blue)':'var(--gray-400)'};font-weight:600">${pct}%</span></td>
    </tr>`;
  }).join('');
}

function renderAnalyticsChart() {
  const canvas = document.getElementById('analytics-chart');
  if (!canvas) return;

  const usePct = document.getElementById('chart-pct')?.checked;
  const chartType = document.getElementById('chart-type')?.value || 'line';

  const labels = _analyticsDaily.map(d =>
    new Date(d.date).toLocaleDateString('ru', { day: 'numeric', month: 'short' })
  );

  const toVal = (arr, key) => arr.map(d => {
    const v = d[key] || 0;
    if (!usePct || key === 'conversations') return v;
    return d.conversations ? Math.round(v / d.conversations * 100) : 0;
  });

  const datasets = [];
  const tension = chartType === 'line' ? 0.35 : 0;
  const fill = chartType === 'line';

  if (_activeMetrics.conv) {
    datasets.push({
      label: usePct ? 'Диалоги' : 'Диалоги',
      data: toVal(_analyticsDaily, 'conversations'),
      borderColor: '#2563eb', backgroundColor: fill ? 'rgba(37,99,235,0.08)' : '#2563eb',
      borderWidth: 2, pointRadius: _analyticsDaily.length <= 14 ? 4 : 2,
      tension, fill, order: 3
    });
  }
  if (_activeMetrics.lead) {
    datasets.push({
      label: usePct ? 'Лиды, %' : 'Лиды',
      data: toVal(_analyticsDaily, 'with_contact'),
      borderColor: '#059669', backgroundColor: fill ? 'rgba(5,150,105,0.07)' : '#059669',
      borderWidth: 2, pointRadius: _analyticsDaily.length <= 14 ? 4 : 2,
      tension, fill, order: 2
    });
  }
  if (_activeMetrics.oper) {
    datasets.push({
      label: usePct ? 'Оператор, %' : 'Оператор',
      data: toVal(_analyticsDaily, 'with_operator'),
      borderColor: '#7c3aed', backgroundColor: fill ? 'rgba(124,58,237,0.07)' : '#7c3aed',
      borderWidth: 2, pointRadius: _analyticsDaily.length <= 14 ? 4 : 2,
      tension, fill, order: 1
    });
  }

  if (_analyticsChart) {
    _analyticsChart.destroy();
    _analyticsChart = null;
  }

  const chartWrap = document.getElementById('chart-view');
  const existingMsg = chartWrap?.querySelector('.chart-no-data');

  if (!labels.length) {
    canvas.style.display = 'none';
    if (!existingMsg) {
      const msg = document.createElement('div');
      msg.className = 'chart-no-data';
      msg.style.cssText = 'display:flex;align-items:center;justify-content:center;height:100%;color:var(--gray-400);font-size:14px';
      msg.textContent = 'Нет данных за выбранный период';
      chartWrap?.appendChild(msg);
    }
    return;
  }

  if (existingMsg) existingMsg.remove();
  canvas.style.display = '';

  _analyticsChart = new Chart(canvas, {
    type: chartType,
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { position: 'top', labels: { font: { family: 'Inter', size: 12 }, usePointStyle: true, boxWidth: 8, padding: 16 } },
        tooltip: {
          backgroundColor: '#1e293b',
          titleFont: { family: 'Inter', size: 12 },
          bodyFont: { family: 'Inter', size: 12 },
          padding: 10,
          callbacks: {
            label: ctx => ` ${ctx.dataset.label}: ${ctx.parsed.y}${usePct && ctx.dataset.label.includes('%') ? '%' : ''}`
          }
        }
      },
      scales: {
        x: { grid: { display: false }, ticks: { font: { family: 'Inter', size: 11 }, color: '#94a3b8', maxTicksLimit: 12 } },
        y: {
          beginAtZero: true,
          grid: { color: 'rgba(0,0,0,0.05)' },
          ticks: { font: { family: 'Inter', size: 11 }, color: '#94a3b8', precision: 0,
            callback: v => usePct ? v + '%' : v }
        }
      }
    }
  });
}

function redrawAnalyticsChart() {
  renderAnalyticsChart();
}

function toggleMetric(key, btn) {
  _activeMetrics[key] = !_activeMetrics[key];
  btn.classList.toggle('active', _activeMetrics[key]);
  renderAnalyticsChart();
}

function switchChartView(view, btn) {
  document.querySelectorAll('.chart-view-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  const chartDiv = document.getElementById('chart-view');
  const tableDiv = document.getElementById('table-view');
  if (view === 'chart') {
    chartDiv.style.display = '';
    tableDiv.style.display = 'none';
    renderAnalyticsChart();
  } else {
    chartDiv.style.display = 'none';
    tableDiv.style.display = '';
    renderDailyTable();
  }
}

// ──────────────────────────────────────────────
// DOCUMENTS
// ──────────────────────────────────────────────
async function loadDocuments() {
  try {
    const res = await fetch(`${API}/api/documents`, {
      headers: { Authorization: `Bearer ${authToken}` }
    });
    const docs = await res.json();
    if (!docs.length) {
      document.getElementById('doc-list').innerHTML = '<div style="color:var(--gray-400);font-size:14px">Документов пока нет</div>';
      return;
    }
    document.getElementById('doc-list').innerHTML = docs.map(d => `
      <div class="doc-item">
        <div class="doc-icon">${d.original_name.endsWith('.pdf') ? '📕' : d.original_name.endsWith('.docx') ? '📘' : '📄'}</div>
        <div>
          <div class="doc-name">${d.original_name}</div>
          <div class="doc-meta">${d.chunk_count > 0 ? `✅ Загружено, ${d.chunk_count} блоков текста` : '⏳ Обработка...'} • ${new Date(d.created_at).toLocaleDateString('ru')}</div>
        </div>
        <button class="btn btn-danger btn-sm doc-delete" onclick="deleteDocument('${d.id}', this)">Удалить</button>
      </div>`).join('');
  } catch {
    document.getElementById('doc-list').innerHTML = '<div style="color:var(--red);font-size:14px">Ошибка загрузки</div>';
  }
}

async function uploadFile(input) {
  const file = input.files[0];
  if (!file) return;

  const msgEl = document.getElementById('upload-msg');
  msgEl.textContent = `⏳ Загружаем "${file.name}"...`;
  msgEl.className = 'alert alert-success';

  const formData = new FormData();
  formData.append('file', file);

  try {
    const res = await fetch(`${API}/api/documents/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
      body: formData
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);

    msgEl.textContent = `✅ "${file.name}" загружен. Идёт векторизация (~1 мин)...`;
    input.value = '';
    setTimeout(loadDocuments, 3000);
  } catch (e) {
    msgEl.textContent = `❌ Ошибка: ${e.message}`;
    msgEl.className = 'alert alert-error';
  }
}

async function deleteDocument(id, btn) {
  if (!confirm('Удалить документ из базы знаний?')) return;
  btn.disabled = true;
  try {
    await fetch(`${API}/api/documents/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authToken}` }
    });
    loadDocuments();
  } catch {
    btn.disabled = false;
  }
}

// Drag & Drop
const dropZone = document.getElementById('drop-zone');
if (dropZone) {
  dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('drag'); });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag'));
  dropZone.addEventListener('drop', e => {
    e.preventDefault();
    dropZone.classList.remove('drag');
    const file = e.dataTransfer.files[0];
    if (file) {
      const dt = new DataTransfer();
      dt.items.add(file);
      const input = document.getElementById('file-input');
      input.files = dt.files;
      uploadFile(input);
    }
  });
}

// ──────────────────────────────────────────────
// SETTINGS
// ──────────────────────────────────────────────
function switchSettingsTab(tab) {
  document.querySelectorAll('.settings-tab').forEach(el => el.classList.remove('active'));
  document.querySelectorAll('.settings-panel').forEach(el => el.classList.remove('active'));
  const tabs = ['basic','ai','widget','triggers'];
  const idx = tabs.indexOf(tab);
  document.querySelectorAll('.settings-tab')[idx]?.classList.add('active');
  document.getElementById(`sp-${tab}`)?.classList.add('active');

  // Показываем floating preview только на вкладке Виджет
  const previewWrap = document.getElementById('wp-widget-wrap');
  const contentArea = document.querySelector('.content');
  if (previewWrap) {
    previewWrap.style.display = tab === 'widget' ? 'flex' : 'none';
    if (tab === 'widget') {
      updateWidgetPreview();
    } else {
      if (contentArea) contentArea.style.paddingRight = '';
    }
  }
}

function toggleWorkingHours(enabled) {
  document.getElementById('working-hours-settings')?.classList.toggle('hidden', !enabled);
}

function toggleAutoOpen(enabled) {
  document.getElementById('auto-open-settings')?.classList.toggle('hidden', !enabled);
}

function updateColorPreview(color) {
  const el = document.getElementById('color-preview');
  if (el) el.style.background = color;
  updateWidgetBtnPreview();
}

function updateWidgetPreview() {
  const color = document.getElementById('cfg-color')?.value || '#2563eb';
  const title = document.getElementById('cfg-bot-name')?.value || 'Онлайн-консультант';
  const subtitle = document.getElementById('cfg-bot-subtitle')?.value || 'Онлайн';
  const greeting = document.getElementById('cfg-greeting')?.value || 'Привет! Чем могу помочь?';
  const avatar = document.getElementById('cfg-bot-avatar-emoji')?.value || '💬';
  const avatarUrl = document.getElementById('cfg-bot-avatar-url')?.value || '';
  const shape = document.getElementById('cfg-window-shape')?.value || 'classic';
  const size = document.getElementById('cfg-size')?.value || 'medium';
  const position = document.getElementById('cfg-position')?.value || 'right';
  const fontSizeMap = { small: '11px', medium: '13px', large: '15px' };
  const fontSize = fontSizeMap[document.getElementById('cfg-font-size')?.value || 'medium'];

  const customWidth = parseInt(document.getElementById('cfg-custom-width')?.value) || 360;
  const customHeight = parseInt(document.getElementById('cfg-custom-height')?.value) || 520;
  const msgAlign = document.getElementById('cfg-msg-align')?.value || 'top';

  const wrap = document.getElementById('wp-widget-wrap');
  const win = document.getElementById('wp-window');
  const header = document.getElementById('wp-header');
  const avatarEl = document.getElementById('wp-avatar');
  const titleEl = document.getElementById('wp-title');
  const subtitleEl = document.getElementById('wp-subtitle');
  const greetingEl = document.getElementById('wp-greeting');
  const userMsgEl = document.getElementById('wp-msg-user');
  const btn = document.getElementById('wp-btn');
  const sendBtn = document.getElementById('wp-send');
  const inputEl = document.getElementById('wp-input');
  if (!win || !wrap) return;

  const textColor = document.querySelector('input[name="cfg-text-color"]:checked')?.value || 'white';
  const tcVal = textColor === 'black' ? '#111' : '#fff';
  const showDot = document.getElementById('cfg-show-dot')?.checked !== false;
  // Цвет - textColor применяется ко всему: заголовок, кнопка, сообщения клиента
  if (header) { header.style.background = color; header.style.color = tcVal; }
  if (btn) { btn.style.background = color; btn.style.color = tcVal; btn.style.boxShadow = `0 4px 18px ${color}55`; }
  if (sendBtn) { sendBtn.style.background = color; sendBtn.style.color = tcVal; }
  if (userMsgEl) { userMsgEl.style.background = color; userMsgEl.style.color = tcVal; }
  // Точка в превью
  const dotEl = document.getElementById('wp-dot');
  if (dotEl) dotEl.style.display = showDot ? '' : 'none';
  // Текст
  if (titleEl) titleEl.textContent = title;
  if (subtitleEl) subtitleEl.textContent = subtitle;
  if (greetingEl) greetingEl.textContent = greeting;

  // Аватар
  if (avatarEl) {
    if (avatarUrl) avatarEl.innerHTML = `<img src="${avatarUrl}" style="width:100%;height:100%;object-fit:cover;border-radius:50%">`;
    else avatarEl.textContent = avatar;
  }

  // Размер шрифта
  if (greetingEl) greetingEl.style.fontSize = fontSize;
  if (userMsgEl) userMsgEl.style.fontSize = fontSize;
  if (inputEl) inputEl.style.fontSize = fontSize;

  // Позиция (слева / справа) - сдвигаем сам floating preview
  wrap.style.right = position === 'left' ? 'auto' : '24px';
  wrap.style.left = position === 'left' ? '24px' : 'auto';
  wrap.style.alignItems = position === 'left' ? 'flex-start' : 'flex-end';
  if (btn) btn.style.alignSelf = position === 'left' ? 'flex-start' : 'flex-end';

  // Отодвигаем контент справа чтобы превью не наезжало, слева не трогаем
  const contentArea = document.querySelector('.content');
  if (contentArea) {
    contentArea.style.paddingRight = position === 'left' ? '' : (customWidth + 40) + 'px';
    contentArea.style.paddingLeft = '';
  }

  // Размер: custom ползунки
  let finalHeight = customHeight;
  if (shape === 'wide') finalHeight = Math.min(customHeight, 320);
  win.style.width = customWidth + 'px';
  win.style.height = finalHeight + 'px';
  win.style.maxHeight = '';
  win.style.borderRadius = '16px';
  if (shape === 'panel') {
    win.style.borderRadius = position === 'left' ? '0 16px 16px 0' : '16px 0 0 16px';
  }

  // Направление сообщений
  const msgsEl = document.getElementById('wp-messages');
  if (msgsEl) msgsEl.style.justifyContent = msgAlign === 'bottom' ? 'flex-end' : 'flex-start';

  // Иконка кнопки
  const icon = WIDGET_ICONS.find(i => i.id === selectedWidgetIcon) || WIDGET_ICONS[0];
  const btnIconEl = document.getElementById('wp-btn-icon');
  if (btnIconEl && icon) btnIconEl.innerHTML = icon.svg;

  // Быстрые ответы в превью
  const qrEl = document.getElementById('wp-quick-replies');
  if (qrEl) {
    const replies = (currentQuickReplies || []).filter(Boolean).length
      ? (currentQuickReplies || []).filter(Boolean)
      : ['Здравствуйте', 'У меня вопрос', 'Как с вами связаться?'];
    qrEl.innerHTML = replies.map(r =>
      `<span style="padding:4px 10px;border:1.5px solid ${color};border-radius:14px;font-size:11px;color:${color};cursor:default;white-space:nowrap;font-weight:500">${escapeHtml(String(r))}</span>`
    ).join('');
    qrEl.style.display = 'flex';
  }

  // Синхронизируем мобильный превью если открыт
  const mobModal = document.getElementById('mobile-preview-modal');
  if (mobModal && mobModal.style.display !== 'none') updateMobPreview();
}

// ── Мобильный превью ──
function updateMobSummary() {
  const h = document.getElementById('cfg-mob-height')?.value || 290;
  const p = document.getElementById('cfg-mob-position')?.value || 'right';
  const el = document.getElementById('mob-settings-summary');
  if (el) el.textContent = `${h} px · ${p === 'left' ? 'Слева' : 'Справа'}`;
}

function openMobilePreview() {
  const modal = document.getElementById('mobile-preview-modal');
  if (!modal) return;
  // Читаем сохранённые мобильные настройки
  const pos = document.getElementById('cfg-mob-position')?.value || 'right';
  const mh = parseInt(document.getElementById('cfg-mob-height')?.value) || 290;
  if (document.getElementById('mob-position')) document.getElementById('mob-position').value = pos;
  if (document.getElementById('mob-height-slider')) { document.getElementById('mob-height-slider').value = mh; document.getElementById('mob-h-val').textContent = mh; }
  modal.style.display = 'flex';
  updateMobPreview();
}

function closeMobilePreview() {
  const modal = document.getElementById('mobile-preview-modal');
  if (modal) modal.style.display = 'none';
}

function updateMobPreview() {
  const color = document.getElementById('cfg-color')?.value || '#2563eb';
  const title = document.getElementById('cfg-bot-name')?.value || 'Онлайн-консультант';
  const subtitle = document.getElementById('cfg-bot-subtitle')?.value || 'Онлайн';
  const greeting = document.getElementById('cfg-greeting')?.value || 'Привет! Чем могу помочь?';
  const avatar = document.getElementById('cfg-bot-avatar-emoji')?.value || '💬';
  const avatarUrl = document.getElementById('cfg-bot-avatar-url')?.value || '';
  const pos = document.getElementById('mob-position')?.value || 'right';
  const h = parseInt(document.getElementById('mob-height-slider')?.value) || 290;

  const wrap = document.getElementById('mob-wrap');
  const win = document.getElementById('mob-window');
  const hdr = document.getElementById('mob-header');
  const avatarEl = document.getElementById('mob-avatar');
  const titleEl = document.getElementById('mob-title');
  const subtitleEl = document.getElementById('mob-subtitle');
  const greetingEl = document.getElementById('mob-greeting');
  const msgUser = document.getElementById('mob-msg-user');
  const send = document.getElementById('mob-send');
  const btn = document.getElementById('mob-btn');
  const icon = document.getElementById('mob-btn-icon');

  const mobTcVal = (document.querySelector('input[name="cfg-text-color"]:checked')?.value || 'white') === 'black' ? '#111' : '#fff';
  const mobShowDot = document.getElementById('cfg-show-dot')?.checked !== false;
  if (hdr) { hdr.style.background = color; hdr.style.color = mobTcVal; }
  if (send) { send.style.background = color; send.style.color = mobTcVal; }
  if (btn) { btn.style.background = color; btn.style.color = mobTcVal; btn.style.boxShadow = `0 4px 14px ${color}55`; }
  if (msgUser) { msgUser.style.background = color; msgUser.style.color = mobTcVal; }
  if (titleEl) titleEl.textContent = title;
  if (subtitleEl) subtitleEl.textContent = subtitle;
  const mobDot = document.getElementById('mob-dot');
  if (mobDot) mobDot.style.display = mobShowDot ? '' : 'none';
  if (greetingEl) greetingEl.textContent = greeting;
  if (avatarEl) { if (avatarUrl) avatarEl.innerHTML = `<img src="${avatarUrl}" style="width:100%;height:100%;object-fit:cover;border-radius:50%">`; else avatarEl.textContent = avatar; }
  if (win) { win.style.height = h + 'px'; }

  // Кнопка: плавает над шторкой
  if (btn) {
    btn.style.bottom = (h + 8) + 'px';
    btn.style.right = pos === 'left' ? 'auto' : '8px';
    btn.style.left = pos === 'left' ? '8px' : 'auto';
  }

  // Иконка кнопки
  const widgetIcon = WIDGET_ICONS.find(i => i.id === selectedWidgetIcon) || WIDGET_ICONS[0];
  if (icon && widgetIcon) icon.innerHTML = widgetIcon.svg;
}

function applyMobSettings() {
  const pos = document.getElementById('mob-position')?.value || 'right';
  const h = document.getElementById('mob-height-slider')?.value || '290';
  if (document.getElementById('cfg-mob-position')) document.getElementById('cfg-mob-position').value = pos;
  if (document.getElementById('cfg-mob-height')) document.getElementById('cfg-mob-height').value = h;
  updateMobSummary();
  closeMobilePreview();
  saveSettings(null);
}

// ── Follow-up ──
function updateFollowupMode() {
  const mode = document.querySelector('input[name="followup-mode"]:checked')?.value || 'fixed';
  const fixedBlock = document.getElementById('followup-fixed-block');
  const aiBlock = document.getElementById('followup-ai-block');
  if (fixedBlock) fixedBlock.style.display = mode === 'fixed' ? 'block' : 'none';
  if (aiBlock) aiBlock.style.display = mode === 'ai' ? 'block' : 'none';
}

// ── Triggers ──
function updateTriggerForm(type) {
  const action = document.getElementById(`new-${type === 'stop' ? 'stop' : 'msg'}-action`)?.value;
  const prefix = type === 'stop' ? 'stop' : 'msg';
  const notifyEl = document.getElementById(`new-${prefix}-notify`);
  const groupEl = document.getElementById(`new-${prefix}-group-id`);
  const textEl = document.getElementById(`new-${prefix}-text`);
  if (!notifyEl) return;
  if (action === 'handoff') {
    notifyEl.style.display = '';
    textEl.style.display = 'none';
    groupEl.style.display = notifyEl.value === 'group' ? '' : 'none';
  } else {
    notifyEl.style.display = 'none';
    groupEl.style.display = 'none';
    textEl.style.display = '';
  }
}

function renderTriggers() {
  const swList = document.getElementById('stop-words-list');
  const mcList = document.getElementById('msg-count-list');
  if (!swList || !mcList) return;

  const notifyLabel = t => {
    if (t.action !== 'handoff') return t.text ? `→ "${t.text}"` : '→ Показать сообщение';
    if (t.notify_target === 'group') return `→ Группа ${t.notify_chat_id || ''}`;
    if (t.notify_target === 'integrations') return '→ Telegram из интеграций';
    return '→ Личка оператора';
  };

  swList.innerHTML = (currentTriggers.stop_words || []).map((t, i) => `
    <div class="trigger-item">
      <span class="trigger-words">🔤 <strong>${t.words.join(', ')}</strong></span>
      <span class="trigger-action">${t.action === 'handoff' ? 'Оператор' : 'Сообщение'} ${notifyLabel(t)}</span>
      <button class="btn btn-danger btn-sm" onclick="removeStopWord(${i})">✕</button>
    </div>`).join('') || '<div style="color:var(--gray-400);font-size:13px;margin-bottom:8px">Триггеров пока нет</div>';

  mcList.innerHTML = (currentTriggers.message_count || []).map((t, i) => `
    <div class="trigger-item">
      <span class="trigger-words">💬 После <strong>${t.count}</strong> сообщений</span>
      <span class="trigger-action">${t.action === 'handoff' ? 'Оператор' : 'Сообщение'} ${notifyLabel(t)}</span>
      <button class="btn btn-danger btn-sm" onclick="removeMsgCountTrigger(${i})">✕</button>
    </div>`).join('') || '<div style="color:var(--gray-400);font-size:13px;margin-bottom:8px">Триггеров пока нет</div>';
}

function addStopWord() {
  const word = document.getElementById('new-stop-word').value.trim();
  const action = document.getElementById('new-stop-action').value;
  const notify_target = document.getElementById('new-stop-notify').value || 'personal';
  const notify_chat_id = document.getElementById('new-stop-group-id').value.trim() || '';
  const text = document.getElementById('new-stop-text').value.trim();
  if (!word) return;
  if (!currentTriggers.stop_words) currentTriggers.stop_words = [];
  currentTriggers.stop_words.push({ words: word.split(',').map(w => w.trim()).filter(Boolean), action, text, notify_target, notify_chat_id });
  document.getElementById('new-stop-word').value = '';
  document.getElementById('new-stop-text').value = '';
  renderTriggers();
}

function removeStopWord(i) {
  currentTriggers.stop_words.splice(i, 1);
  renderTriggers();
}

function addMsgCountTrigger() {
  const count = parseInt(document.getElementById('new-msg-count').value);
  const action = document.getElementById('new-msg-action').value;
  const notify_target = document.getElementById('new-msg-notify').value || 'personal';
  const notify_chat_id = document.getElementById('new-msg-group-id').value.trim() || '';
  const text = document.getElementById('new-msg-text').value.trim();
  if (!count || count < 1) return;
  if (!currentTriggers.message_count) currentTriggers.message_count = [];
  currentTriggers.message_count.push({ count, action, text, notify_target, notify_chat_id });
  document.getElementById('new-msg-count').value = '';
  document.getElementById('new-msg-text').value = '';
  renderTriggers();
}

function removeMsgCountTrigger(i) {
  currentTriggers.message_count.splice(i, 1);
  renderTriggers();
}

// ── Quick Replies ──
function renderQuickReplies() {
  const list = document.getElementById('quick-replies-list');
  const preview = document.getElementById('quick-replies-preview');
  const addBtn = document.getElementById('add-quick-reply-btn');
  if (!list) return;
  list.innerHTML = currentQuickReplies.map((r, i) => `
    <div class="quick-reply-item">
      <input type="text" value="${r}" oninput="currentQuickReplies[${i}]=this.value;renderQRPreview()"
        placeholder="Текст быстрого ответа" />
      <button class="btn btn-danger btn-sm" onclick="removeQuickReply(${i})">✕</button>
    </div>`).join('');
  if (preview) preview.innerHTML = currentQuickReplies.filter(Boolean).map(r =>
    `<span class="quick-reply-btn">${r}</span>`).join('');
  if (addBtn) addBtn.style.display = currentQuickReplies.length >= 5 ? 'none' : '';
}

function renderQRPreview() {
  const preview = document.getElementById('quick-replies-preview');
  if (preview) preview.innerHTML = currentQuickReplies.filter(Boolean).map(r =>
    `<span class="quick-reply-btn">${r}</span>`).join('');
  updateWidgetPreview();
}

function addQuickReply() {
  if (currentQuickReplies.length >= 5) return;
  currentQuickReplies.push('');
  renderQuickReplies();
  const inputs = document.querySelectorAll('#quick-replies-list input');
  if (inputs.length) inputs[inputs.length - 1].focus();
}

function removeQuickReply(i) {
  currentQuickReplies.splice(i, 1);
  renderQuickReplies();
}

// ── Social Links ──
const SOCIAL_LABELS = { vk:'ВКонтакте', telegram:'Telegram', whatsapp:'WhatsApp', instagram:'Instagram', youtube:'YouTube' };
function renderSocials() {
  const list = document.getElementById('social-list');
  if (!list) return;
  list.innerHTML = currentSocials.map((s, i) => `
    <div class="social-item">
      <span style="font-size:13px;font-weight:500;color:var(--gray-600);flex:0 0 120px">${SOCIAL_LABELS[s.network] || s.network}</span>
      <input type="text" value="${s.account}" oninput="currentSocials[${i}].account=this.value" placeholder="аккаунт" style="flex:1" />
      <button class="btn btn-danger btn-sm" onclick="removeSocial(${i})">✕</button>
    </div>`).join('') || '<div style="color:var(--gray-400);font-size:13px;margin-bottom:8px">Нет добавленных сетей</div>';
}

function addSocialLink() {
  const network = document.getElementById('new-social-network').value;
  const account = document.getElementById('new-social-account').value.trim();
  if (!account) return;
  currentSocials.push({ network, account });
  document.getElementById('new-social-account').value = '';
  renderSocials();
}

function removeSocial(i) {
  currentSocials.splice(i, 1);
  renderSocials();
}

async function saveSettings(btnEl) {
  const origText = btnEl?.textContent;
  if (btnEl) { btnEl.disabled = true; btnEl.textContent = '⏳ Сохранение...'; }
  const body = {
    widget_config: {
      ...tenant.widget_config,
      // Основное
      greeting: document.getElementById('cfg-greeting').value,
      placeholder: document.getElementById('cfg-placeholder').value,
      response_delay: parseInt(document.getElementById('cfg-delay').value) || 0,
      notification_email: document.getElementById('cfg-notif-email').value || '',
      // Рабочие часы
      working_hours_enabled: document.getElementById('cfg-hours-enabled').checked,
      working_hours: {
        from: document.getElementById('cfg-hours-from').value,
        to: document.getElementById('cfg-hours-to').value,
        offline_message: document.getElementById('cfg-hours-msg').value,
        days: ['mon','tue','wed','thu','fri','sat','sun'].filter((_,i) =>
          document.getElementById(['cfg-day-mon','cfg-day-tue','cfg-day-wed','cfg-day-thu','cfg-day-fri','cfg-day-sat','cfg-day-sun'][i])?.checked
        )
      },
      // ИИ
      ai_role: document.getElementById('cfg-role').value,
      ai_task: document.getElementById('cfg-task').value,
      temperature: parseFloat((document.getElementById('cfg-temperature').value / 10).toFixed(1)),
      // Виджет
      primaryColor: document.getElementById('cfg-color').value,
      textColor: document.querySelector('input[name="cfg-text-color"]:checked')?.value || 'white',
      position: document.getElementById('cfg-position').value,
      window_shape: document.getElementById('cfg-window-shape')?.value || 'classic',
      size: document.getElementById('cfg-size')?.value || 'medium',
      fontSize: document.getElementById('cfg-font-size').value,
      msg_align: document.getElementById('cfg-msg-align')?.value || 'top',
      custom_width: parseInt(document.getElementById('cfg-custom-width')?.value) || 360,
      custom_height: parseInt(document.getElementById('cfg-custom-height')?.value) || 520,
      mob_position: document.getElementById('cfg-mob-position')?.value || 'right',
      mob_width: parseInt(document.getElementById('cfg-mob-width')?.value) || 220,
      mob_height: parseInt(document.getElementById('cfg-mob-height')?.value) || 290,
      mob_msg_align: document.getElementById('cfg-mob-msg-align')?.value || 'top',
      auto_open: document.getElementById('cfg-auto-open').checked,
      auto_open_delay: parseInt(document.getElementById('cfg-auto-open-delay').value) || 5,
      auto_open_reopen: document.getElementById('cfg-auto-reopen').checked,
      auto_open_reopen_delay: parseInt(document.getElementById('cfg-reopen-delay').value) || 30,
      auto_open_reopen_max: parseInt(document.getElementById('cfg-reopen-max').value),
      auto_open_min_time: parseInt(document.getElementById('cfg-reopen-min-time').value) || 0,
      // Запрос контактов
      contacts_enabled: document.getElementById('cfg-contacts-enabled').checked,
      contacts_fields: {
        name: document.getElementById('cfg-contact-name').checked,
        email: document.getElementById('cfg-contact-email').checked,
        phone: document.getElementById('cfg-contact-phone').checked
      },
      contacts_required: document.getElementById('cfg-contacts-required').checked,
      contacts_title: document.getElementById('cfg-contacts-title').value,
      gdpr_enabled: document.getElementById('cfg-gdpr-enabled').checked,
      gdpr_url: document.getElementById('cfg-gdpr-url').value,
      // Действие при выполнении задачи
      task_done_email: document.getElementById('cfg-task-done-email').value,
      task_done_summary: document.getElementById('cfg-task-done-summary').value,
      // Быстрые ответы
      quick_replies: currentQuickReplies.filter(Boolean),
      // Соцсети
      social_links: currentSocials,
      // Иконка виджета
      widget_icon: selectedWidgetIcon,
      // Бот
      bot_name: document.getElementById('cfg-bot-name')?.value || '',
      title: document.getElementById('cfg-bot-name')?.value || '',
      bot_subtitle: document.getElementById('cfg-bot-subtitle')?.value || '',
      show_online_dot: document.getElementById('cfg-show-dot')?.checked !== false,
      bot_avatar_emoji: document.getElementById('cfg-bot-avatar-emoji')?.value || '💬',
      bot_avatar_url: document.getElementById('cfg-bot-avatar-url')?.value || '',
      // Проактивное сообщение
      proactive_enabled: document.getElementById('cfg-proactive-enabled')?.checked || false,
      proactive_text: document.getElementById('cfg-proactive-text')?.value || '',
      proactive_delay: parseInt(document.getElementById('cfg-proactive-delay')?.value) || 5,
      // Триггеры
      triggers: currentTriggers,
      // Автозахват контактов и задержка TG-уведомления оператора
      auto_capture_phone: document.getElementById('cfg-auto-capture-phone')?.checked || false,
      auto_capture_email: document.getElementById('cfg-auto-capture-email')?.checked || false,
      operator_notify_delay: document.getElementById('cfg-operator-delay-enabled')?.checked
        ? (parseInt(document.getElementById('cfg-operator-delay')?.value) || 10) : 0,
      // Язык ответов и макс. длина
      response_language: document.getElementById('cfg-response-language')?.value || 'auto',
      max_response_tokens: parseInt(document.getElementById('cfg-max-tokens')?.value) || 500,
      // Follow-up
      follow_up: {
        enabled: document.getElementById('cfg-followup-enabled')?.checked || false,
        delay_minutes: parseInt(document.getElementById('cfg-followup-delay')?.value) || 5,
        max_count: parseInt(document.getElementById('cfg-followup-max')?.value) || 1,
        mode: document.querySelector('input[name="followup-mode"]:checked')?.value || 'fixed',
        text: document.getElementById('cfg-followup-text')?.value || '',
        instruction: document.getElementById('cfg-followup-instruction')?.value || ''
      }
    },
    ai_system_prompt: document.getElementById('cfg-prompt').value,
    telegram_chat_id: document.getElementById('cfg-telegram').value || null
  };

  try {
    const companyId = activeCompanyId;
    const res = companyId
      ? await apiFetch(`/api/companies/${companyId}`, { method: 'PUT', body: JSON.stringify({ widget_config: body.widget_config, ai_system_prompt: body.ai_system_prompt }) })
      : await fetch(`${API}/api/tenants/settings`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` }, body: JSON.stringify(body) });

    const msgEl = document.getElementById('settings-msg');
    if (res.ok) {
      if (activeCompany) {
        activeCompany.widget_config = body.widget_config;
        activeCompany.ai_system_prompt = body.ai_system_prompt;
      }
      tenant.widget_config = body.widget_config;
      if (body.ai_system_prompt !== undefined) tenant.ai_system_prompt = body.ai_system_prompt;
      msgEl.textContent = '✅ Настройки сохранены';
      msgEl.className = 'alert alert-success';
    } else {
      msgEl.textContent = '❌ Ошибка сохранения - попробуйте ещё раз';
      msgEl.className = 'alert alert-error';
    }
    msgEl.classList.remove('hidden');
    setTimeout(() => msgEl.classList.add('hidden'), 4000);
  } catch {
    const msgEl = document.getElementById('settings-msg');
    if (msgEl) { msgEl.textContent = '❌ Нет соединения с сервером'; msgEl.className = 'alert alert-error'; msgEl.classList.remove('hidden'); setTimeout(() => msgEl.classList.add('hidden'), 4000); }
  } finally {
    if (btnEl) { btnEl.disabled = false; btnEl.textContent = origText; }
  }
}

// ──────────────────────────────────────────────
// UTILS
// ──────────────────────────────────────────────
function copyToClipboard(text) {
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(text);
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.cssText = 'position:fixed;opacity:0';
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  document.body.removeChild(ta);
  return Promise.resolve();
}

function copySnippet() {
  const token = activeCompany?.widget_token || tenant?.widget_token;
  const text = `<script src="${location.origin}/widget.js" data-token="${token}" defer><\/script>`;
  copyToClipboard(text).then(() => {
    const btn = document.querySelector('.copy-btn');
    if (btn) { btn.textContent = '✓ Скопировано'; setTimeout(() => btn.textContent = 'Скопировать', 2000); }
  });
}

// ──────────────────────────────────────────────
// ONBOARDING CHECKLIST
// ──────────────────────────────────────────────

function renderOnboarding() {
  const card = document.getElementById('onboarding-card');
  const stepsEl = document.getElementById('onboarding-steps');
  if (!card || !stepsEl || !tenant) return;
  if (localStorage.getItem('_aiw_onboarding_dismissed')) { card.style.display = 'none'; return; }

  const cfg = tenant.widget_config || {};
  const steps = [
    { done: !!(cfg.greeting),         label: 'Настройте приветственное сообщение', link: 'settings', tab: 'basic' },
    { done: !!(cfg.ai_role || cfg.ai_task || tenant.ai_system_prompt), label: 'Настройте поведение ИИ', link: 'settings', tab: 'ai' },
    { done: false,                     label: 'Добавьте базу знаний', link: 'documents', tab: null, id: 'ob-docs' },
    { done: !!(tenant.telegram_chat_id), label: 'Подключите Telegram уведомления', link: 'integrations', tab: null },
    { done: false,                     label: 'Установите виджет на сайт', link: 'install', tab: null, id: 'ob-install' }
  ];

  const allDone = steps.every(s => s.done);
  if (allDone) { card.style.display = 'none'; return; }
  card.style.display = 'block';

  stepsEl.innerHTML = steps.map(s => `
    <div class="onboarding-step${s.done ? ' done' : ''}">
      <div class="step-check">${s.done ? '✓' : ''}</div>
      <span>${s.label}${!s.done ? `<a href="#" onclick="event.preventDefault();showPage('${s.link}')${s.tab ? `;switchSettingsTab('${s.tab}')` : ''}">Перейти →</a>` : ''}</span>
    </div>
  `).join('');
}

function dismissOnboarding() {
  localStorage.setItem('_aiw_onboarding_dismissed', '1');
  document.getElementById('onboarding-card').style.display = 'none';
}

// ──────────────────────────────────────────────
// BOT AVATAR
// ──────────────────────────────────────────────

function selectBotAvatar(emoji, silent = false) {
  const input = document.getElementById('cfg-bot-avatar-emoji');
  if (input) input.value = emoji;
  document.querySelectorAll('.avatar-emoji-btn').forEach(btn => {
    btn.classList.toggle('selected', btn.textContent.trim() === emoji);
  });
  if (!silent) updateWidgetPreview();
}

// ──────────────────────────────────────────────
// INTEGRATIONS
// ──────────────────────────────────────────────

async function downloadLogs() {
  const statusEl = document.getElementById('logs-status');
  if (statusEl) statusEl.textContent = 'Подготовка...';
  try {
    const res = await fetch(`${API}/api/chat/conversations/export.csv`, {
      headers: { Authorization: `Bearer ${authToken}` }
    });
    if (!res.ok) throw new Error();
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `convspace-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    if (statusEl) statusEl.textContent = 'Файл скачан';
    setTimeout(() => { if (statusEl) statusEl.textContent = ''; }, 3000);
  } catch {
    if (statusEl) statusEl.textContent = 'Ошибка скачивания';
  }
}

async function testWebhook() {
  const url = document.getElementById('sheets-webhook-url').value.trim();
  if (!url) return;
  const statusEl = document.getElementById('webhook-test-status');
  statusEl.innerHTML = 'Отправляю...';
  try {
    const res = await fetch('/api/integrations/webhook/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ url })
    });
    const data = await res.json();
    if (data.ok) {
      statusEl.innerHTML = `<span class="status-badge status-green">Тест отправлен (статус ${data.status})</span>`;
    } else {
      statusEl.innerHTML = `<span class="status-badge status-red">Ошибка: ${data.error}</span>`;
    }
  } catch {
    statusEl.innerHTML = `<span class="status-badge status-red">Ошибка отправки</span>`;
  }
}

async function testCustomWebhook(inputId) {
  const url = document.getElementById(inputId)?.value?.trim();
  if (!url) return;
  const statusId = inputId.replace('-url', '-test-status').replace('webhook', 'test');
  // find the status element near this input
  const statusEl = document.getElementById(inputId.replace('-webhook-url', '-test-status').replace('-url', '-test-status'));
  if (statusEl) statusEl.innerHTML = 'Отправляю...';
  try {
    const res = await fetch('/api/integrations/webhook/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ url })
    });
    const data = await res.json();
    if (statusEl) statusEl.innerHTML = data.ok
      ? `<span class="status-badge status-green">Отправлено (${data.status})</span>`
      : `<span class="status-badge status-red">${data.error || 'Ошибка'}</span>`;
  } catch {
    if (statusEl) statusEl.innerHTML = `<span class="status-badge status-red">Ошибка соединения</span>`;
  }
}

async function verifyAmoCRM() {
  const subdomain = document.getElementById('amocrm-subdomain')?.value?.trim();
  const token = document.getElementById('amocrm-token')?.value?.trim();
  const statusEl = document.getElementById('amocrm-verify-status');
  if (!subdomain || !token) { statusEl.textContent = 'Введите поддомен и токен'; return; }
  statusEl.textContent = 'Проверяем...';
  try {
    const res = await fetch(`${API}/api/integrations/amocrm/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ subdomain, access_token: token })
    });
    const data = await res.json();
    if (data.ok) {
      statusEl.innerHTML = `<span class="status-badge status-green">✓ Подключено: ${data.name || subdomain}</span>`;
    } else {
      statusEl.innerHTML = `<span class="status-badge status-red">✗ ${data.error}</span>`;
    }
  } catch { statusEl.textContent = 'Ошибка соединения'; }
}

// ── Bitrix24 OAuth ──────────────────────────────────────

async function loadB24Status() {
  try {
    const res = await fetch(`${API}/api/integrations/bitrix24/status`, {
      headers: { Authorization: `Bearer ${authToken}` }
    });
    const data = await res.json();
    const badge = document.getElementById('b24-badge');
    const connectPanel = document.getElementById('b24-connect-panel');
    const configPanel = document.getElementById('b24-config-panel');

    if (data.connected) {
      if (badge) { badge.textContent = 'Подключено'; badge.style.color = 'var(--green)'; badge.style.background = 'var(--green-light)'; }
      const portalEl = document.getElementById('b24-portal-name');
      if (portalEl) portalEl.textContent = data.portal;
      if (connectPanel) connectPanel.style.display = 'none';
      if (configPanel) configPanel.style.display = '';

      // Заполнить маппинг
      const fm = data.field_map || {};
      ['name','email','phone','page_url','utm_source','utm_medium','utm_campaign','chat'].forEach(f => {
        const el = document.getElementById(`b24-f-${f}`);
        if (el) el.value = fm[f] || '';
      });

      // Entity type
      const etEl = document.getElementById('b24-entity-type');
      if (etEl) { etEl.value = data.entity_type || 'lead'; onB24EntityChange(false); }

      // Funnel + stages
      if (data.entity_type === 'deal') await loadB24Funnels(data.funnel_id);
      await loadB24Stages(data.status_id);
    } else {
      if (badge) { badge.textContent = 'Не подключено'; badge.style.color = 'var(--gray-500)'; badge.style.background = 'var(--gray-100)'; }
      if (connectPanel) connectPanel.style.display = '';
      if (configPanel) configPanel.style.display = 'none';
    }

    // Если пришли с ?b24=connected - показать уведомление
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('b24') === 'connected') {
      showAlert('success', '✅ Bitrix24 успешно подключён!', 'integrations-msg');
      window.history.replaceState({}, '', window.location.pathname);
    } else if (urlParams.get('b24') === 'error') {
      const msg = urlParams.get('msg') || 'Неизвестная ошибка';
      showAlert('error', `❌ Ошибка подключения Bitrix24: ${msg}`, 'integrations-msg');
      window.history.replaceState({}, '', window.location.pathname);
    }
  } catch (e) { console.error('B24 status:', e); }
}

async function connectBitrix24() {
  const portal = document.getElementById('b24-portal-input')?.value?.trim();
  const errEl = document.getElementById('b24-connect-error');
  if (!portal) { if (errEl) { errEl.textContent = 'Введите адрес портала'; errEl.style.display = ''; } return; }
  if (errEl) errEl.style.display = 'none';
  try {
    const res = await fetch(`${API}/api/integrations/bitrix24/auth-url?portal=${encodeURIComponent(portal)}`, {
      headers: { Authorization: `Bearer ${authToken}` }
    });
    const data = await res.json();
    if (data.url) {
      window.location.href = data.url;
    } else {
      if (errEl) { errEl.textContent = data.error || 'Ошибка получения URL'; errEl.style.display = ''; }
    }
  } catch (e) {
    if (errEl) { errEl.textContent = 'Ошибка соединения'; errEl.style.display = ''; }
  }
}

async function disconnectBitrix24() {
  if (!confirm('Отключить Bitrix24? Новые лиды перестанут передаваться.')) return;
  try {
    await fetch(`${API}/api/integrations/bitrix24/disconnect`, {
      method: 'DELETE', headers: { Authorization: `Bearer ${authToken}` }
    });
    await loadB24Status();
  } catch (e) { alert('Ошибка отключения: ' + e.message); }
}

function onB24EntityChange(loadStages = true) {
  const et = document.getElementById('b24-entity-type')?.value;
  const funnelGroup = document.getElementById('b24-funnel-group');
  if (funnelGroup) funnelGroup.style.display = et === 'deal' ? '' : 'none';
  if (loadStages) {
    if (et === 'deal') loadB24Funnels();
    else loadB24Stages();
  }
}

async function loadB24Funnels(selectedId) {
  try {
    const res = await fetch(`${API}/api/integrations/bitrix24/funnels`, {
      headers: { Authorization: `Bearer ${authToken}` }
    });
    const data = await res.json();
    const sel = document.getElementById('b24-funnel-id');
    if (!sel) return;
    sel.innerHTML = (data.funnels || []).map(f =>
      `<option value="${f.ID}" ${String(f.ID) === String(selectedId) ? 'selected' : ''}>${f.NAME}</option>`
    ).join('');
    await loadB24Stages();
  } catch (e) { console.error('B24 funnels:', e); }
}

async function loadB24Stages(selectedId) {
  const et = document.getElementById('b24-entity-type')?.value || 'lead';
  const funnelId = document.getElementById('b24-funnel-id')?.value || '';
  try {
    const url = `${API}/api/integrations/bitrix24/stages?entity_type=${et}&funnel_id=${funnelId}`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${authToken}` } });
    const data = await res.json();
    const sel = document.getElementById('b24-status-id');
    if (!sel) return;
    sel.innerHTML = (data.stages || []).map(s =>
      `<option value="${s.id}" ${s.id === selectedId ? 'selected' : ''}>${s.name}</option>`
    ).join('');
  } catch (e) { console.error('B24 stages:', e); }
}

async function saveB24Settings() {
  const statusEl = document.getElementById('b24-save-status');
  if (statusEl) statusEl.textContent = 'Сохранение...';
  const fieldMap = {};
  ['name','email','phone','page_url','utm_source','utm_medium','utm_campaign','chat'].forEach(f => {
    fieldMap[f] = document.getElementById(`b24-f-${f}`)?.value?.trim() || '';
  });
  try {
    const res = await fetch(`${API}/api/integrations/bitrix24/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({
        entity_type: document.getElementById('b24-entity-type')?.value || 'lead',
        funnel_id: document.getElementById('b24-funnel-id')?.value || null,
        status_id: document.getElementById('b24-status-id')?.value || 'NEW',
        field_map: fieldMap
      })
    });
    const data = await res.json();
    if (statusEl) statusEl.innerHTML = data.ok ? '<span class="status-badge status-green">Сохранено</span>' : `<span class="status-badge status-red">${data.error}</span>`;
  } catch (e) {
    if (statusEl) statusEl.innerHTML = '<span class="status-badge status-red">Ошибка</span>';
  }
}

async function testB24() {
  const statusEl = document.getElementById('b24-save-status');
  if (statusEl) statusEl.textContent = 'Отправляю тестовый лид...';
  try {
    const res = await fetch(`${API}/api/integrations/bitrix24/test`, {
      method: 'POST', headers: { Authorization: `Bearer ${authToken}` }
    });
    const data = await res.json();
    if (statusEl) statusEl.innerHTML = data.ok ? `<span class="status-badge status-green">✓ Лид создан (ID: ${data.id})</span>` : `<span class="status-badge status-red">✗ ${data.error}</span>`;
  } catch (e) {
    if (statusEl) statusEl.innerHTML = '<span class="status-badge status-red">Ошибка соединения</span>';
  }
}

async function saveIntegrations(btnEl) {
  const origText = btnEl?.textContent;
  if (btnEl) { btnEl.disabled = true; btnEl.textContent = 'Сохранение...'; }
  const leadsChatId = document.getElementById('tg-leads-chat-id')?.value?.trim() || '';
  const leadTemplate = document.getElementById('tg-lead-template')?.value?.trim() || '';
  const webhookUrl = document.getElementById('sheets-webhook-url').value.trim();

  const body = {
    widget_config: {
      ...tenant.widget_config,
      integrations: {
        telegram_leads_chat_id: leadsChatId || '',
        tg_lead_template: leadTemplate || '',
        tg_events: {
          lead: document.getElementById('tg-evt-lead').checked,
          conv: document.getElementById('tg-evt-conv').checked
        },
        webhook_url: webhookUrl,
        webhook_events: {
          new_lead: document.getElementById('webhook-evt-lead').checked,
          new_conversation: document.getElementById('webhook-evt-conv').checked
        },
        amocrm_subdomain: document.getElementById('amocrm-subdomain')?.value?.trim() || '',
        amocrm_token: document.getElementById('amocrm-token')?.value?.trim() || ''
      }
    }
  };

  try {
    const res = await fetch(`${API}/api/tenants/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify(body)
    });
    const msgEl = document.getElementById('integrations-msg');
    if (res.ok) {
      tenant.telegram_chat_id = tenant.telegram_chat_id || null;
      tenant.widget_config = body.widget_config;
      msgEl.textContent = '✅ Интеграции сохранены';
      msgEl.className = 'alert alert-success';
    } else {
      msgEl.textContent = '❌ Ошибка сохранения';
      msgEl.className = 'alert alert-error';
    }
    msgEl.classList.remove('hidden');
    setTimeout(() => msgEl.classList.add('hidden'), 4000);
  } catch {
    const msgEl = document.getElementById('integrations-msg');
    if (msgEl) { msgEl.textContent = '❌ Нет соединения с сервером'; msgEl.className = 'alert alert-error'; msgEl.classList.remove('hidden'); setTimeout(() => msgEl.classList.add('hidden'), 4000); }
  } finally {
    if (btnEl) { btnEl.disabled = false; btnEl.textContent = origText; }
  }
}

// ──────────────────────────────────────────────
// команда / STAFF
// ──────────────────────────────────────────────
function showPage_staff_init() {
  loadStaffPage();
}

async function loadStaffPage() {
  // Перезагрузить tenant для актуального состава команды
  try {
    const res = await fetch(`${API}/api/tenants/me`, { headers: { Authorization: `Bearer ${authToken}` } });
    if (res.ok) tenant = await res.json();
  } catch {}
  renderStaff();
}

function renderStaff() {
  const staff = (tenant.widget_config?.staff_members) || [];
  const el = document.getElementById('staff-list');
  if (!el) return;
  if (!staff.length) {
    el.innerHTML = '<div style="color:var(--gray-400);font-size:14px;padding:20px 16px">Команды пока нет. Создайте ссылку-приглашение выше.</div>';
    return;
  }
  el.innerHTML = staff.map((s, i) => {
    const avatar = s.tg_photo_url
      ? `<img src="${s.tg_photo_url}" style="width:40px;height:40px;border-radius:50%;object-fit:cover" onerror="this.style.display='none'" />`
      : `<div style="width:40px;height:40px;border-radius:50%;background:var(--blue-50);color:var(--blue);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:16px">${(s.name||'?')[0].toUpperCase()}</div>`;
    return `
    <div style="display:flex;align-items:center;justify-content:space-between;padding:14px 0;border-bottom:1px solid var(--gray-100)">
      <div style="display:flex;align-items:center;gap:12px">
        ${avatar}
        <div>
          <div style="font-weight:600;font-size:14px;color:var(--gray-900)">${escapeHtml(s.name || 'Сотрудник')}</div>
          <div style="font-size:12px;color:var(--gray-400)">${s.tg_username ? '@' + s.tg_username + ' · ' : ''}менеджер · присоединился ${s.joined_at ? new Date(s.joined_at).toLocaleDateString('ru') : '-'}</div>
        </div>
      </div>
      <div style="display:flex;align-items:center;gap:8px">
        <span class="badge badge-green">Активен</span>
        <button class="btn btn-danger btn-sm" onclick="removeStaff(${i})">Удалить</button>
      </div>
    </div>`;
  }).join('');
}

async function generateInviteLink(btn) {
  const orig = btn.textContent; btn.textContent = 'Создаём...'; btn.disabled = true;
  try {
    const res = await fetch(`${API}/api/auth/invite-link`, {
      headers: { Authorization: `Bearer ${authToken}` }
    });
    const data = await res.json();
    const input = document.getElementById('invite-link-input');
    if (data.link && input) {
      input.value = data.link;
      showMsg('invite-msg', `Ссылка готова! Действует 24 часа.`, true);
    }
  } catch { showMsg('invite-msg', 'Ошибка генерации ссылки', false); }
  finally { btn.textContent = orig; btn.disabled = false; }
}

function copyInviteLink() {
  const val = document.getElementById('invite-link-input')?.value;
  if (!val || val === '') return showMsg('invite-msg', 'Сначала создайте ссылку', false);
  copyToClipboard(val).then(() => showMsg('invite-msg', '✓ Скопировано!', true));
}

async function removeStaff(index) {
  if (!confirm('Удалить участника команды?')) return;
  const staff = [...((tenant.widget_config?.staff_members) || [])];
  staff.splice(index, 1);
  const body = { widget_config: { ...tenant.widget_config, staff_members: staff } };
  const res = await fetch(`${API}/api/tenants/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
    body: JSON.stringify(body)
  });
  if (res.ok) { tenant.widget_config = body.widget_config; renderStaff(); }
}

// Заглушки для обратной совместимости
function showAddStaffModal() {}

// ──────────────────────────────────────────────
// компании - страница управления
// ──────────────────────────────────────────────
async function loadCompanyPage() {
  if (!activeCompany) return;

  // Заголовок и имя
  const titleEl = document.getElementById('company-page-title');
  const nameEl = document.getElementById('company-page-name');
  const nameInput = document.getElementById('company-name-input');
  const roleLabel = document.getElementById('company-role-label');
  if (titleEl) titleEl.textContent = activeCompany.name;
  if (nameEl) nameEl.textContent = activeCompany.name;
  if (nameInput) nameInput.value = activeCompany.name;
  if (roleLabel) roleLabel.textContent = activeCompany.role === 'owner' ? 'Владелец' : 'Администратор';

  // Показать кнопку инвайта только владельцу
  const inviteCard = document.getElementById('company-invite-card');
  if (inviteCard) inviteCard.style.display = activeCompany.role === 'owner' ? '' : 'none';

  // Загрузить членов
  await loadCompanyMembers();
}

async function loadCompanyMembers() {
  const listEl = document.getElementById('company-members-list');
  if (!listEl || !activeCompany) return;
  listEl.innerHTML = '<div style="color:var(--gray-400);font-size:14px;padding:20px 0">Загрузка...</div>';

  try {
    const res = await apiFetch(`/api/companies/${activeCompany.id}/members`);
    if (!res.ok) { listEl.innerHTML = '<div style="color:#ef4444;padding:20px 0">Ошибка загрузки</div>'; return; }
    const { members } = await res.json();

    if (!members?.length) {
      listEl.innerHTML = '<div style="color:var(--gray-400);font-size:14px;padding:20px 0">Нет членов компании</div>';
      return;
    }

    listEl.innerHTML = members.map(m => {
      const name = escapeHtml(m.tenants?.name || 'Пользователь');
      const email = escapeHtml(m.tenants?.email || '');
      const roleLabel = m.role === 'owner' ? 'Владелец' : 'Администратор';
      const roleColor = m.role === 'owner' ? 'var(--blue)' : 'var(--gray-500)';
      const canRemove = activeCompany.role === 'owner' && m.role !== 'owner';
      return `
      <div style="display:flex;align-items:center;justify-content:space-between;padding:14px 0;border-bottom:1px solid var(--gray-100)">
        <div style="display:flex;align-items:center;gap:12px">
          <div style="width:40px;height:40px;border-radius:50%;background:var(--blue-50);color:var(--blue);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:16px">${name[0].toUpperCase()}</div>
          <div>
            <div style="font-weight:600;font-size:14px;color:var(--gray-900)">${name}</div>
            <div style="font-size:12px;color:var(--gray-400)">${email}</div>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:8px">
          <span style="font-size:12px;font-weight:600;color:${roleColor}">${roleLabel}</span>
          ${canRemove ? `<button class="btn btn-danger btn-sm" onclick="removeCompanyMember('${m.tenant_id}')">Удалить</button>` : ''}
        </div>
      </div>`;
    }).join('');
  } catch {
    listEl.innerHTML = '<div style="color:#ef4444;padding:20px 0">Ошибка загрузки</div>';
  }
}

async function saveCompanyName(btn) {
  const name = document.getElementById('company-name-input')?.value?.trim();
  if (!name || !activeCompany) return;
  const orig = btn.textContent; btn.disabled = true; btn.textContent = 'Сохранение...';
  try {
    const res = await apiFetch(`/api/companies/${activeCompany.id}`, {
      method: 'PUT',
      body: JSON.stringify({ name })
    });
    if (res.ok) {
      activeCompany.name = name;
      const c = companies.find(x => x.id === activeCompany.id);
      if (c) c.name = name;
      document.getElementById('company-page-name').textContent = name;
      document.getElementById('company-page-title').textContent = name;
      renderCompanySwitcher();
    }
  } catch {}
  btn.disabled = false; btn.textContent = orig;
}

async function createCompanyInvite(btn) {
  if (!activeCompany) return;
  const orig = btn.textContent; btn.disabled = true; btn.textContent = 'Создаём...';
  try {
    const res = await apiFetch(`/api/companies/${activeCompany.id}/invite`, { method: 'POST' });
    const data = await res.json();
    if (res.ok && data.url) {
      const input = document.getElementById('company-invite-input');
      if (input) input.value = data.url;
      showMsg('company-invite-msg', 'Ссылка готова! Действует 7 дней, одноразовая.', true);
    } else {
      showMsg('company-invite-msg', data.error || 'Ошибка создания ссылки', false);
    }
  } catch { showMsg('company-invite-msg', 'Ошибка соединения', false); }
  btn.disabled = false; btn.textContent = orig;
}

function copyCompanyInvite() {
  const val = document.getElementById('company-invite-input')?.value;
  if (!val) return showMsg('company-invite-msg', 'Сначала создайте ссылку', false);
  copyToClipboard(val).then(() => showMsg('company-invite-msg', '✓ Скопировано!', true));
}

async function removeCompanyMember(tenantId) {
  if (!confirm('Удалить администратора из компании?')) return;
  try {
    const res = await apiFetch(`/api/companies/${activeCompany.id}/members/${tenantId}`, { method: 'DELETE' });
    if (res.ok) await loadCompanyMembers();
    else showMsg('company-invite-msg', 'Ошибка удаления', false);
  } catch { showMsg('company-invite-msg', 'Ошибка соединения', false); }
}

// Принять приглашение по токену из URL
async function acceptInviteFromUrl() {
  // Если в URL есть ?invite= - переходим на страницу компании, чтобы пользователь вставил ссылку
  const params = new URLSearchParams(location.search);
  const inviteToken = params.get('invite');
  if (!inviteToken) return;
  // Предзаполняем поле и переключаемся на страницу компании
  showPage('company');
  const input = document.getElementById('join-invite-input');
  if (input) input.value = location.href;
  // Убираем параметр из URL
  const url = new URL(location.href);
  url.searchParams.delete('invite');
  history.replaceState({}, '', url.toString());
}

async function joinByInviteLink(btn) {
  const input = document.getElementById('join-invite-input');
  const msg = document.getElementById('join-invite-msg');
  const raw = (input?.value || '').trim();
  if (!raw) return;

  // Извлекаем токен из полной ссылки или берём как есть
  let token = raw;
  try {
    const u = new URL(raw);
    token = u.searchParams.get('invite') || raw;
  } catch {}

  if (!token) { showMsg(msg, 'Неверная ссылка', 'error'); return; }

  btn.disabled = true;
  const orig = btn.textContent;
  btn.textContent = '...';

  try {
    const res = await apiFetch('/api/companies/invite/accept', {
      method: 'POST',
      body: JSON.stringify({ token })
    });
    const data = await res.json();
    if (res.ok) {
      companies.push(data.company);
      input.value = '';
      showMsg(msg, `Вы добавлены в компанию «${escapeHtml(data.company.name)}»!`, 'success');
      await switchCompany(data.company.id);
    } else {
      showMsg(msg, data.error || 'Ошибка', 'error');
    }
  } catch {
    showMsg(msg, 'Ошибка сети', 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = orig;
  }
}
function hideAddStaffModal() {}
async function addStaffMember() {}

// ──────────────────────────────────────────────
// AVATAR FILE UPLOAD
// ──────────────────────────────────────────────
async function uploadAvatarFile(input) {
  const file = input.files[0];
  if (!file) return;
  const statusEl = document.getElementById('avatar-upload-status');
  if (statusEl) statusEl.textContent = 'Загружаем...';

  const formData = new FormData();
  formData.append('file', file);

  try {
    const res = await fetch(`${API}/api/upload/avatar`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
      body: formData
    });
    const data = await res.json();
    if (data.ok) {
      document.getElementById('cfg-bot-avatar-url').value = data.url;
      if (statusEl) { statusEl.textContent = '✓ Загружено'; statusEl.style.color = 'var(--green)'; }
    } else {
      if (statusEl) { statusEl.textContent = '✗ Ошибка: ' + (data.error || 'неизвестная'); statusEl.style.color = 'var(--red)'; }
    }
  } catch (e) {
    if (statusEl) { statusEl.textContent = '✗ Ошибка соединения'; statusEl.style.color = 'var(--red)'; }
  }
}

// ──────────────────────────────────────────────
// TEST WIDGET
// ──────────────────────────────────────────────
let testWs = null;
let testMessages = [];

function initTestWidget() {
  const widgetToken = activeCompany?.widget_token || tenant?.widget_token;
  if (!widgetToken) return;
  resetTestChat();

  const cfg = activeCompany?.widget_config || tenant?.widget_config || {};
  const color = cfg.primaryColor || cfg.color || '#2563eb';
  const textColor = cfg.textColor === 'black' ? '#111' : '#fff';

  const header = document.getElementById('test-widget-header');
  if (header) { header.style.background = color; header.style.color = textColor; }

  const avatar = document.getElementById('test-bot-avatar');
  if (avatar) {
    if (cfg.bot_avatar_url) {
      avatar.innerHTML = `<img src="${cfg.bot_avatar_url}" style="width:100%;height:100%;object-fit:cover;border-radius:50%">`;
    } else {
      avatar.innerHTML = '';
      avatar.textContent = cfg.bot_avatar_emoji || '💬';
    }
  }

  const nameEl = document.getElementById('test-bot-name');
  if (nameEl) nameEl.textContent = cfg.bot_name || 'AI-консультант';

  // Кнопка отправки
  const sendBtn = document.querySelector('#page-test button[onclick="sendTestMessage()"]');
  if (sendBtn) { sendBtn.style.background = color; sendBtn.style.color = textColor; }
}

function resetTestChat() {
  if (testWs) { testWs.onclose = null; testWs.close(); testWs = null; }
  testMessages = [];
  const container = document.getElementById('test-messages');
  if (container) container.innerHTML = '';

  const activeToken = activeCompany?.widget_token || tenant?.widget_token;
  const wsUrl = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?token=${activeToken}&visitor=test_${Date.now()}`;
  testWs = new WebSocket(wsUrl);

  testWs.onopen = () => {
    const statusEl = document.getElementById('test-status');
    if (statusEl) statusEl.textContent = '● Онлайн';
  };

  testWs.onclose = () => {
    const statusEl = document.getElementById('test-status');
    if (statusEl) statusEl.textContent = '○ Переподключение...';
    // Auto-reconnect after 2s if still on test page
    setTimeout(() => {
      if (document.getElementById('page-test')?.classList.contains('active') && (activeCompany?.widget_token || tenant?.widget_token)) {
        resetTestChat();
      }
    }, 2000);
  };

  testWs.onerror = () => {};

  testWs.onmessage = (ev) => {
    const data = JSON.parse(ev.data);
    if (data.type === 'history') {
      (data.messages || []).forEach(m => appendTestMsg(m.role, m.content));
    } else if (data.type === 'message') {
      appendTestMsg(data.role, data.content);
    } else if (data.type === 'typing' && data.value) {
      appendTestMsg('typing', '...');
    } else if (data.type === 'typing' && !data.value) {
      const typingEl = document.getElementById('test-typing');
      if (typingEl) typingEl.remove();
    }
  };
}

function appendTestMsg(role, content) {
  const container = document.getElementById('test-messages');
  if (!container) return;
  const isUser = role === 'user';
  const isTyping = role === 'typing';
  const el = document.createElement('div');
  el.id = isTyping ? 'test-typing' : '';
  el.style.cssText = `display:flex;justify-content:${isUser ? 'flex-end' : 'flex-start'};`;
  el.innerHTML = `<div style="max-width:80%;padding:8px 12px;border-radius:${isUser ? '16px 16px 4px 16px' : '16px 16px 16px 4px'};background:${isUser ? 'var(--blue)' : '#fff'};color:${isUser ? '#fff' : 'var(--gray-800)'};font-size:13px;box-shadow:0 1px 4px rgba(0,0,0,0.08)">${content}</div>`;
  container.appendChild(el);
  container.scrollTop = container.scrollHeight;
}

function sendTestMessage() {
  const input = document.getElementById('test-input');
  const msg = input?.value?.trim();
  if (!msg || !testWs || testWs.readyState !== WebSocket.OPEN) return;
  testWs.send(JSON.stringify({ type: 'message', content: msg }));
  appendTestMsg('user', msg);
  input.value = '';
}

// ──────────────────────────────────────────────
// ACCOUNT PAGE
// ──────────────────────────────────────────────
async function saveAccountProfile(btn) {
  const name = document.getElementById('acc-name')?.value?.trim();
  const telegramId = document.getElementById('acc-telegram')?.value?.trim() || null;
  if (!name) return;
  const orig = btn.textContent; btn.textContent = 'Сохраняем...'; btn.disabled = true;
  try {
    const res = await fetch(`${API}/api/tenants/settings`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ name, telegram_chat_id: telegramId })
    });
    const data = await res.json();
    if (!res.ok) return showMsg('acc-name-msg', data.error || 'Ошибка', false);
    tenant.name = name;
    tenant.telegram_chat_id = telegramId;
    const tgNameEl = document.getElementById('topbar-tg-name');
    if (tgNameEl) tgNameEl.textContent = name;
    const initials = name.slice(0, 2).toUpperCase();
    const avatarEl = document.getElementById('topbar-avatar');
    if (avatarEl) avatarEl.textContent = initials;
    // Синхронизируем поле в настройках
    const cfgTg = document.getElementById('cfg-telegram');
    if (cfgTg) cfgTg.value = telegramId || '';
    showMsg('acc-name-msg', 'Сохранено', true);
  } catch { showMsg('acc-name-msg', 'Ошибка соединения', false); }
  finally { btn.textContent = orig; btn.disabled = false; }
}

async function changePassword(btn) {
  const cur = document.getElementById('acc-cur-pw')?.value;
  const newPw = document.getElementById('acc-new-pw')?.value;
  const newPw2 = document.getElementById('acc-new-pw2')?.value;
  if (!cur || !newPw || !newPw2) return showMsg('acc-pw-msg', 'Заполните все поля', false);
  if (newPw !== newPw2) return showMsg('acc-pw-msg', 'Пароли не совпадают', false);
  if (newPw.length < 6) return showMsg('acc-pw-msg', 'Минимум 6 символов', false);
  const orig = btn.textContent; btn.textContent = 'Сохраняем...'; btn.disabled = true;
  try {
    const res = await fetch(`${API}/api/tenants/change-password`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ current_password: cur, new_password: newPw })
    });
    const data = await res.json();
    if (!res.ok) return showMsg('acc-pw-msg', data.error || 'Ошибка', false);
    showMsg('acc-pw-msg', 'Пароль изменён!', true);
    document.getElementById('acc-cur-pw').value = '';
    document.getElementById('acc-new-pw').value = '';
    document.getElementById('acc-new-pw2').value = '';
  } catch { showMsg('acc-pw-msg', 'Ошибка соединения', false); }
  finally { btn.textContent = orig; btn.disabled = false; }
}

function showMsg(elemId, text, success) {
  const el = document.getElementById(elemId);
  if (!el) return;
  el.textContent = text;
  el.className = `alert ${success ? 'alert-success' : 'alert-error'}`;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 4000);
}

async function deleteAccount() {
  const confirmed = window.confirm(
    'Вы уверены? Это действие необратимо.\n\nБудут удалены ВСЕ ваши данные:\n- диалоги и сообщения\n- документы базы знаний\n- настройки виджета\n\nВведите "УДАЛИТЬ" в следующем диалоге для подтверждения.'
  );
  if (!confirmed) return;
  const typed = window.prompt('Введите слово УДАЛИТЬ для подтверждения:');
  if (typed !== 'УДАЛИТЬ') return alert('Удаление отменено');

  try {
    const res = await fetch(`${API}/api/tenants/account`, {
      method: 'DELETE', headers: { Authorization: `Bearer ${authToken}` }
    });
    if (res.ok) {
      alert('Аккаунт удалён. До свидания!');
      localStorage.removeItem('_aiw_jwt');
      location.reload();
    } else {
      const data = await res.json();
      alert(data.error || 'Ошибка при удалении');
    }
  } catch { alert('Ошибка соединения'); }
}

function copyRefLink() {
  const link = document.getElementById('ref-link')?.value;
  if (!link) return;
  navigator.clipboard.writeText(link).then(() => {
    const btn = event.target;
    const orig = btn.textContent;
    btn.textContent = '✓ Скопировано';
    setTimeout(() => btn.textContent = orig, 2000);
  });
}

// ──────────────────────────────────────────────
// FUNNEL (аналитика → воронка)
// ──────────────────────────────────────────────
async function loadFunnel() {
  const from = document.getElementById('date-from')?.value;
  const to = document.getElementById('date-to')?.value;
  const wrap = document.getElementById('funnel-wrap');
  if (!wrap) return;
  try {
    const res = await apiFetch(`/api/analytics/funnel?from=${from}&to=${to ? to + 'T23:59:59' : ''}`);
    const data = await res.json();
    const steps = data.funnel || [];
    wrap.innerHTML = `
      <div style="display:grid;grid-template-columns:repeat(${steps.length},1fr);gap:16px">
        ${steps.map((s, i) => `
          <div style="text-align:center;padding:20px;background:${i === 0 ? 'var(--blue-50)' : '#f8fafc'};border-radius:12px;position:relative">
            <div style="font-size:26px;font-weight:800;color:var(--gray-900)">${s.value.toLocaleString()}</div>
            <div style="font-size:13px;color:var(--gray-500);margin-top:4px">${s.label}</div>
            ${s.pct !== undefined ? `<div style="margin-top:8px;background:var(--blue);color:#fff;border-radius:20px;display:inline-block;padding:2px 10px;font-size:12px;font-weight:600">${s.pct}%</div>` : ''}
            ${i < steps.length - 1 ? '<div style="position:absolute;right:-20px;top:50%;transform:translateY(-50%);font-size:20px;color:var(--gray-300)">→</div>' : ''}
          </div>`).join('')}
      </div>`;
  } catch {
    wrap.innerHTML = '<div style="color:var(--gray-400);font-size:14px">Не удалось загрузить воронку</div>';
  }
}

// ──────────────────────────────────────────────
// ADMIN PANEL (суперадмин)
// ──────────────────────────────────────────────
function adminLogin() {
  const secret = document.getElementById('admin-secret-input')?.value?.trim();
  if (!secret) return;
  adminSecret = secret;
  sessionStorage.setItem('_cvt_admin', secret);
  const adminNav = document.getElementById('admin-nav');
  if (adminNav) adminNav.style.display = 'flex';
  loadAdminStats();
}

async function loadAdminStats() {
  try {
    const res = await fetch(`${API}/api/admin/stats`, {
      headers: { 'X-Admin-Secret': adminSecret }
    });
    if (!res.ok) {
      document.getElementById('admin-auth-msg').textContent = 'Неверный ключ';
      return;
    }
    const data = await res.json();
    document.getElementById('admin-auth-card').style.display = 'none';
    document.getElementById('admin-stats-card').style.display = 'block';
    const grid = document.getElementById('admin-stats-grid');
    if (grid) {
      grid.innerHTML = `
        <div class="stat-card"><div class="stat-value">${data.total_tenants}</div><div class="stat-label">Всего аккаунтов</div></div>
        <div class="stat-card"><div class="stat-value">${data.active_7d}</div><div class="stat-label">Активных (7 дней)</div></div>
        <div class="stat-card"><div class="stat-value">${data.total_conversations?.toLocaleString()}</div><div class="stat-label">Всего диалогов</div></div>
        <div class="stat-card"><div class="stat-value">${(data.total_messages || 0).toLocaleString()}</div><div class="stat-label">Всего сообщений</div></div>
      `;
    }
    await loadAdminTenants();
    await loadAdminCompanies();
  } catch { document.getElementById('admin-auth-msg').textContent = 'Ошибка соединения'; }
}

async function loadAdminTenants() {
  try {
    const res = await fetch(`${API}/api/admin/tenants`, {
      headers: { 'X-Admin-Secret': adminSecret }
    });
    const list = await res.json();
    const tbody = document.getElementById('admin-tenants-tbody');
    if (!tbody) return;
    tbody.innerHTML = (list || []).map(t => {
      const sub = t.widget_config?._subscription;
      let subLabel = '<span style="color:var(--gray-400);font-size:12px">Пробный</span>';
      if (sub?.plan === 'standard' && sub.expires_at) {
        const exp = new Date(sub.expires_at);
        const days = Math.ceil((exp - Date.now()) / 86400000);
        const color = days < 0 ? '#ef4444' : days <= 5 ? '#f59e0b' : '#16a34a';
        subLabel = `<span style="color:${color};font-size:12px;font-weight:600">${days < 0 ? 'Истёк' : 'Стандарт'} ${exp.toLocaleDateString('ru')}</span>`;
      }
      return `<tr>
        <td>${escapeHtml(t.name)}</td>
        <td>${escapeHtml(t.email)}</td>
        <td>${subLabel}</td>
        <td>${(t.messages_used || 0).toLocaleString()}</td>
        <td>
          <div style="display:flex;gap:6px;align-items:center">
            <span>${(t.messages_limit || 0).toLocaleString()}</span>
            <button class="btn btn-secondary btn-sm" onclick="adminChangeLimit('${t.id}',${t.messages_limit})">Изменить</button>
          </div>
        </td>
        <td>${new Date(t.created_at).toLocaleDateString('ru')}</td>
        <td>
          <button class="btn btn-danger btn-sm" onclick="adminDeleteTenant('${t.id}','${escapeHtml(t.email)}')">Удалить</button>
        </td>
      </tr>`;
    }).join('');
  } catch {}
}

async function adminChangeLimit(id, current) {
  const val = window.prompt(`Новый лимит сообщений (сейчас: ${current}):`, current);
  if (!val || isNaN(parseInt(val))) return;
  await fetch(`${API}/api/admin/tenants/${id}/limit`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Admin-Secret': adminSecret },
    body: JSON.stringify({ messages_limit: parseInt(val) })
  });
  await loadAdminTenants();
}

async function adminDeleteTenant(id, email) {
  if (!window.confirm(`Удалить аккаунт ${email}? Все данные будут уничтожены!`)) return;
  await fetch(`${API}/api/admin/tenants/${id}`, {
    method: 'DELETE', headers: { 'X-Admin-Secret': adminSecret }
  });
  await loadAdminTenants();
}

async function loadAdminCompanies() {
  try {
    const res = await fetch(`${API}/api/admin/companies`, {
      headers: { 'X-Admin-Secret': adminSecret }
    });
    const list = await res.json();
    const tbody = document.getElementById('admin-companies-tbody');
    if (!tbody) return;
    tbody.innerHTML = (list || []).map(c => {
      const ownerName = c.tenants?.name || '-';
      const ownerEmail = c.tenants?.email || '';
      return `<tr>
        <td><b>${escapeHtml(c.name)}</b></td>
        <td style="font-size:12px">${escapeHtml(ownerName)}<br><span style="color:#6b7280">${escapeHtml(ownerEmail)}</span></td>
        <td>${(c.messages_used || 0).toLocaleString()}</td>
        <td>
          <div style="display:flex;gap:6px;align-items:center">
            <span>${(c.messages_limit || 0).toLocaleString()}</span>
            <button class="btn btn-secondary btn-sm" onclick="adminChangeCompanyLimit('${c.id}',${c.messages_limit})">Изменить</button>
          </div>
        </td>
        <td>${new Date(c.created_at).toLocaleDateString('ru')}</td>
        <td>
          <button class="btn btn-danger btn-sm" onclick="adminDeleteCompany('${c.id}','${escapeHtml(c.name)}')">Удалить</button>
        </td>
      </tr>`;
    }).join('');
  } catch {}
}

async function adminChangeCompanyLimit(id, current) {
  const val = window.prompt(`Новый лимит сообщений (сейчас: ${current}):`, current);
  if (!val || isNaN(parseInt(val))) return;
  await fetch(`${API}/api/admin/companies/${id}/limit`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Admin-Secret': adminSecret },
    body: JSON.stringify({ messages_limit: parseInt(val) })
  });
  await loadAdminCompanies();
}

async function adminDeleteCompany(id, name) {
  if (!window.confirm(`Удалить компанию "${name}"? Все диалоги этой компании будут уничтожены!`)) return;
  await fetch(`${API}/api/admin/companies/${id}`, {
    method: 'DELETE', headers: { 'X-Admin-Secret': adminSecret }
  });
  await loadAdminCompanies();
}

async function adminResetAll() {
  if (!window.confirm('ВНИМАНИЕ! Это удалит ВСЕ диалоги и сообщения на платформе и обнулит счётчики у всех аккаунтов и компаний. Продолжить?')) return;
  if (!window.confirm('Вы уверены? Это действие необратимо!')) return;
  try {
    const res = await fetch(`${API}/api/admin/reset-all`, {
      method: 'POST', headers: { 'X-Admin-Secret': adminSecret }
    });
    if (res.ok) {
      alert('Статистика сброшена. Все диалоги удалены, счётчики обнулены.');
      await loadAdminStats();
    } else {
      alert('Ошибка при сбросе');
    }
  } catch { alert('Ошибка соединения'); }
}

// ──────────────────────────────────────────────
// TG верификационный баннер
// ──────────────────────────────────────────────
async function initTgVerifyBanner() {
  if (tenant?.widget_config?.tg_verified) return;
  const banner = document.getElementById('tg-verify-banner');
  if (!banner) return;

  try {
    const res = await fetch(`${API}/api/auth/verify-link`, {
      headers: { Authorization: `Bearer ${authToken}` }
    });
    const data = await res.json();
    if (data.link) {
      const linkEl = document.getElementById('tg-verify-link');
      if (linkEl) linkEl.href = data.link;
      banner.style.display = 'flex';
    }
  } catch {}
}

// ──────────────────────────────────────────────
// OPERATOR WEBSOCKET (real-time сообщения и уведомления)
// ──────────────────────────────────────────────
let operatorWs = null;
let operatorWsReconnectTimer = null;
let unreadCount = 0;

function initOperatorWs() {
  if (operatorWs && operatorWs.readyState < 2) operatorWs.close();
  if (!authToken) return;

  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const url = `${proto}//${location.host}/ws-operator?token=${authToken}`;
  operatorWs = new WebSocket(url);

  operatorWs.onmessage = (event) => {
    let data;
    try { data = JSON.parse(event.data); } catch { return; }

    if (data.type === 'visitor_message') {
      // Обновить тред если открыт
      if (window.activeConvId === data.conversationId) {
        appendConvMessage({ role: 'user', content: data.content, created_at: data.timestamp });
      } else {
        // Обновить счётчик непрочитанных
        incrementUnread(data.conversationId);
        // Browser notification
        if ('Notification' in window && Notification.permission === 'granted') {
          const n = new Notification('Новое сообщение - Convspace', {
            body: `${data.contactName || 'Посетитель'}: ${data.content.slice(0, 80)}`,
            icon: '/favicon.ico',
            tag: `conv-${data.conversationId}`
          });
          n.onclick = () => { window.focus(); showPage('conversations'); n.close(); };
        }
      }
    }

    if (data.type === 'tg_verified') {
      document.getElementById('tg-verify-banner')?.style?.setProperty('display', 'none');
      if (tenant?.widget_config) tenant.widget_config.tg_verified = true;
    }
  };

  operatorWs.onclose = () => {
    clearTimeout(operatorWsReconnectTimer);
    operatorWsReconnectTimer = setTimeout(() => initOperatorWs(), 5000);
  };
}

function incrementUnread(convId) {
  const key = `_unread_${tenant?.id}`;
  const stored = JSON.parse(localStorage.getItem(key) || '[]');
  if (!stored.includes(convId)) stored.push(convId);
  localStorage.setItem(key, JSON.stringify(stored));
  unreadCount = stored.length;
  updateUnreadBadge();
  // Подсветить элемент в списке если он уже отображён
  const el = document.querySelector(`.conv-item[data-conv-id="${convId}"]`);
  if (el && !el.classList.contains('unread')) {
    el.classList.add('unread');
    if (!el.querySelector('.conv-unread-dot')) {
      const dot = document.createElement('div');
      dot.className = 'conv-unread-dot';
      el.appendChild(dot);
    }
  }

  // Мигание заголовка вкладки
  const origTitle = 'Convspace Dashboard';
  if (!document._titleFlashing) {
    document._titleFlashing = true;
    let on = true;
    const iv = setInterval(() => {
      document.title = on ? `(${unreadCount}) Новое сообщение!` : origTitle;
      on = !on;
    }, 1200);
    document._titleFlashInterval = iv;
  }
}

function markConvRead(convId) {
  const key = `_unread_${tenant?.id}`;
  const stored = JSON.parse(localStorage.getItem(key) || '[]');
  const updated = stored.filter(id => id !== convId);
  localStorage.setItem(key, JSON.stringify(updated));
  unreadCount = updated.length;
  updateUnreadBadge();
  // Убрать визуальный индикатор с элемента списка
  const el = document.querySelector(`.conv-item[data-conv-id="${convId}"]`);
  if (el) {
    el.classList.remove('unread');
    el.querySelector('.conv-unread-dot')?.remove();
  }
  if (unreadCount === 0 && document._titleFlashing) {
    clearInterval(document._titleFlashInterval);
    document._titleFlashing = false;
    document.title = 'Convspace Dashboard';
  }
}

function updateUnreadBadge() {
  const badge = document.getElementById('unread-badge');
  if (!badge) return;
  if (unreadCount > 0) {
    badge.textContent = unreadCount > 99 ? '99+' : unreadCount;
    badge.style.display = 'inline-block';
  } else {
    badge.style.display = 'none';
  }
}

function appendConvMessage(msg) {
  const container = document.getElementById('conv-detail-messages');
  if (!container) return;
  const bubble = document.createElement('div');
  bubble.style.cssText = `display:flex;justify-content:${msg.role === 'user' ? 'flex-start' : 'flex-end'}`;
  const roleLabels = { user: 'Посетитель', assistant: 'Бот', operator: 'Оператор' };
  const colors = { user: '#f3f4f6', assistant: '#dbeafe', operator: '#dcfce7' };
  bubble.innerHTML = `<div style="max-width:75%;background:${colors[msg.role] || '#f3f4f6'};border-radius:12px;padding:8px 12px;font-size:13px">
    <div style="font-size:10px;color:#9ca3af;margin-bottom:2px">${roleLabels[msg.role] || msg.role} · ${new Date(msg.created_at).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' })}</div>
    <div>${safeHtml(msg.content)}</div>
  </div>`;
  container.appendChild(bubble);
  container.scrollTop = container.scrollHeight;
}

// ──────────────────────────────────────────────
// реферальная программа
// ──────────────────────────────────────────────
async function loadReferralPage() {
  try {
    const res = await apiFetch('/api/referral/info');
    if (!res.ok) return;
    const data = await res.json();

    // Ссылка и код
    const linkEl = document.getElementById('ref-link-full');
    if (linkEl) linkEl.value = data.referral_link || '';
    const codeEl = document.getElementById('ref-code-display');
    if (codeEl) codeEl.textContent = data.referral_code || '-';

    // Баланс
    const balEl = document.getElementById('ref-bonus-balance');
    if (balEl) balEl.textContent = `${(data.bonus_balance || 0).toLocaleString('ru')} ₽`;

    // Всего заработано
    const totalEl = document.getElementById('ref-total-earned');
    const totalStatEl = document.getElementById('ref-total-earned-stat');
    const earned = `${(data.total_earned || 0).toLocaleString('ru')} ₽`;
    if (totalEl) totalEl.textContent = earned;
    if (totalStatEl) totalStatEl.textContent = earned;

    // Счётчик рефералов
    const countEl = document.getElementById('ref-count');
    if (countEl) countEl.textContent = data.referrals_count || 0;

    // Кнопка вывода
    const wdBtn = document.getElementById('ref-withdraw-btn');
    if (wdBtn) {
      wdBtn.disabled = (data.bonus_balance || 0) < 5000;
      wdBtn.title = (data.bonus_balance || 0) < 5000
        ? `Минимум 5 000 ₽ (у вас ${(data.bonus_balance || 0).toLocaleString('ru')} ₽)` : '';
    }

    // Значок в навбаре
    const badge = document.getElementById('referral-bonus-badge');
    const bal = data.bonus_balance || 0;
    if (badge) {
      badge.style.display = bal > 0 ? 'inline' : 'none';
      badge.textContent = `${bal.toLocaleString('ru')} ₽`;
    }

    // История
    const tbody = document.getElementById('ref-bonuses-tbody');
    if (tbody) {
      if (data.bonuses && data.bonuses.length > 0) {
        tbody.innerHTML = data.bonuses.map(b => `
          <tr>
            <td>${new Date(b.created_at).toLocaleDateString('ru-RU')}</td>
            <td>${escapeHtml(PLAN_LABELS[b.plan] || b.plan || '-')}</td>
            <td>${(b.payment_amount || 0).toLocaleString('ru')} ₽</td>
            <td style="color:var(--green);font-weight:600">+${(b.bonus_amount || 0).toLocaleString('ru')} ₽</td>
          </tr>`).join('');
      } else {
        tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:var(--gray-400);padding:28px">Начислений пока нет</td></tr>';
      }
    }
  } catch (e) {
    console.error('loadReferralPage:', e);
  }
}

function copyReferralLink() {
  const input = document.getElementById('ref-link-full');
  if (!input?.value) return;
  navigator.clipboard.writeText(input.value).then(() => {
    const btn = event?.target;
    if (btn) { const o = btn.textContent; btn.textContent = '✓ Скопировано!'; setTimeout(() => btn.textContent = o, 2000); }
  });
}

async function requestWithdrawal() {
  const balance = tenant?.widget_config?.bonus_balance || 0;
  if (!confirm(`Отправить запрос на вывод ${balance.toLocaleString('ru')} ₽?`)) return;

  const btn = document.getElementById('ref-withdraw-btn');
  const orig = btn?.textContent;
  if (btn) { btn.disabled = true; btn.textContent = 'Отправляем...'; }

  try {
    const res = await apiFetch('/api/referral/withdraw', { method: 'POST' });
    const data = await res.json();
    const msgEl = document.getElementById('referral-withdraw-msg');
    if (msgEl) {
      msgEl.style.display = 'block';
      msgEl.textContent = data.message || data.error || 'Запрос отправлен';
      msgEl.className = `alert ${data.ok ? 'alert-success' : 'alert-error'}`;
    }
    if (data.ok) {
      if (btn) btn.textContent = 'Запрос отправлен';
    } else {
      if (btn) { btn.disabled = false; btn.textContent = orig; }
    }
  } catch {
    if (btn) { btn.disabled = false; btn.textContent = orig; }
  }
}

// ──────────────────────────────────────────────
// HOOK: загружать воронку при переходе на аналитику
// ──────────────────────────────────────────────
const _origShowPage = typeof showPage === 'function' ? showPage : null;

// ──────────────────────────────────────────────
// AUTO-LOGIN при наличии сохранённого токена
// ──────────────────────────────────────────────
(async () => {
  // Сохранить реф-код из URL (если пришли по реферальной ссылке)
  const urlRef = new URLSearchParams(location.search).get('ref');
  if (urlRef) localStorage.setItem('_aiw_ref', urlRef);

  // Проверить ?login_token= в URL (после входа через Telegram-бота)
  const loginToken = new URLSearchParams(location.search).get('login_token');
  if (loginToken) {
    await doTelegramLogin(loginToken);
    return;
  }

  // Проверить ?reset_token= - показать форму сброса
  // Загрузить имя бота для auth-экрана
  loadBotInfo();

  if (authToken) {
    try {
      const res = await fetch(`${API}/api/tenants/me`, {
        headers: { Authorization: `Bearer ${authToken}` }
      });
      if (res.ok) {
        tenant = await res.json();
        enterApp();
      } else {
        localStorage.removeItem('_aiw_jwt');
        authToken = '';
      }
    } catch {
      // нет соединения - пусть пользователь войдёт вручную
    }
  }
})();
