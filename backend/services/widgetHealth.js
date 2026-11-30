// Сервис мониторинга виджетов - проверка каждые 3 часа
// Что проверяет:
//  1. AI-сервис (тестовый запрос к apinet.cloud)
//  2. Каждый тенант: токен, лимит сообщений, статус подписки
// Результаты сохраняются в widget_health_logs (создать таблицу через backend/db/setup.sql)

const db = require('../db');
const { getChatResponse } = require('./openai');

let latestResults = {
  checkedAt: null,
  aiStatus: null,
  aiError: null,
  aiResponseMs: null,
  tenants: []
};

async function runHealthCheck(notifyAdmin) {
  const checkedAt = new Date().toISOString();
  console.log(`[Health] Запуск проверки: ${checkedAt}`);

  // 1. Проверка AI
  let aiStatus = 'ok';
  let aiError = null;
  const aiStart = Date.now();
  try {
    await getChatResponse({
      userMessage: 'ping',
      systemPrompt: 'Reply with single word: ok',
      context: '',
      history: [],
      maxTokens: 5,
      temperature: 0
    });
  } catch (err) {
    aiStatus = 'error';
    aiError = err.message?.slice(0, 200) || 'Неизвестная ошибка';
    console.error('[Health] AI недоступен:', aiError);
  }
  const aiResponseMs = Date.now() - aiStart;

  // 2. Загрузить всех тенантов
  let tenants, dbErr;
  const fullSelect = await db.from('tenants')
    .select('id, name, widget_token, messages_used, messages_limit, widget_config, created_at, telegram_chat_id')
    .order('created_at', { ascending: true });
  tenants = fullSelect.data;
  dbErr = fullSelect.error;

  if (dbErr) {
    console.error('[Health] Ошибка БД:', dbErr.message);
    if (notifyAdmin) await notifyAdmin(`[Мониторинг] Ошибка загрузки тенантов: ${dbErr.message}`).catch(() => {});
    return latestResults;
  }

  const results = [];
  const errors = [];
  const now = Date.now();

  for (const t of (tenants || [])) {
    const cfg = t.widget_config || {};
    const sub = cfg._subscription || {};

    let status = 'ok';
    let errorMsg = null;

    if (!t.widget_token) {
      status = 'no_token';
      errorMsg = 'Виджет не настроен';
    } else if (aiStatus === 'error') {
      status = 'ai_error';
      errorMsg = aiError;
    }

    const usagePct = (t.messages_used || 0) / (t.messages_limit || 2000);
    if (usagePct >= 1.0 && status === 'ok') {
      status = 'limit_reached';
      errorMsg = `Лимит: ${t.messages_used}/${t.messages_limit}`;
    }

    // Проверяем истечение триала/подписки
    const expiresAt = sub.expires_at || t.trial_ends_at;
    const isExpired = expiresAt && new Date(expiresAt).getTime() < now;

    const result = {
      tenant_id: t.id,
      tenant_name: t.name || '-',
      widget_token: t.widget_token,
      status,
      error_message: errorMsg,
      messages_used: t.messages_used || 0,
      messages_limit: t.messages_limit || 2000,
      usage_pct: Math.round(usagePct * 100),
      trial_ends_at: t.trial_ends_at,
      subscription_plan: sub.plan || (t.trial_ends_at ? 'trial' : null),
      subscription_expires_at: expiresAt || null,
      subscription_expired: isExpired,
      paid_at: sub.paid_at || null,
      telegram_chat_id: t.telegram_chat_id,
      created_at: t.created_at
    };

    results.push(result);
    if (status !== 'ok' && status !== 'no_token') errors.push(result);

    // Сохранить в лог
    try {
      await db.from('widget_health_logs').insert({
        tenant_id: t.id,
        status,
        error_message: errorMsg,
        response_time_ms: aiResponseMs
      });
    } catch { /* таблица ещё не создана */ }
  }

  latestResults = { checkedAt, aiStatus, aiError, aiResponseMs, tenants: results };

  // 3. Уведомить об ошибках
  if (notifyAdmin && (aiStatus === 'error' || errors.length > 0)) {
    const time = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    let msg = `⚠️ *Мониторинг ${time}*\n\n`;
    if (aiStatus === 'error') msg += `🤖 AI НЕДОСТУПЕН: ${aiError}\n\n`;
    for (const e of errors) {
      const icon = e.status === 'limit_reached' ? '📵' : '❌';
      msg += `${icon} ${e.tenant_name}: ${e.error_message}\n`;
    }
    await notifyAdmin(msg).catch(() => {});
  } else if (aiStatus === 'ok') {
    console.log(`[Health] ✅ OK - ${results.length} тенантов, AI: ${aiResponseMs}ms`);
  }

  return latestResults;
}

function getLatestResults() {
  return latestResults;
}

module.exports = { runHealthCheck, getLatestResults };
