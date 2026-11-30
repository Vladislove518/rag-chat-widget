// Панель мониторинга - только для суперадмина
// Доступ: /admin в боте (только ADMIN_TG_CHAT_ID) → одноразовая ссылка → пароль

const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const db = require('../db');
const { getLatestResults, runHealthCheck } = require('../services/widgetHealth');
const { logEvent } = require('../services/adminEvents');

const JWT_SECRET = process.env.JWT_SECRET || 'convspace-local-secret-2026';
const ADMIN_PASSWORD = process.env.ADMIN_PANEL_PASSWORD || '9901325Hh';

// Одноразовые токены из бота: token → { expiresAt }
const adminTokens = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of adminTokens) { if (v.expiresAt < now) adminTokens.delete(k); }
}, 60_000);

function generateAdminToken() {
  const token = crypto.randomBytes(24).toString('hex');
  adminTokens.set(token, { expiresAt: Date.now() + 10 * 60_000 });
  return token;
}

function requireAdmin(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader?.replace('Bearer ', '');
  if (!token) return res.status(401).json({ error: 'Не авторизован' });
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    if (payload.role !== 'superadmin') throw new Error('wrong role');
    req.admin = payload;
    next();
  } catch {
    res.status(401).json({ error: 'Сессия истекла' });
  }
}

// POST /api/monitoring/auth - TG токен + пароль → JWT
router.post('/auth', async (req, res) => {
  const { tg_token, password } = req.body;

  if (!tg_token || !adminTokens.has(tg_token)) {
    return res.status(401).json({ error: 'Ссылка недействительна. Запросите новую через /admin в боте.' });
  }
  const entry = adminTokens.get(tg_token);
  if (entry.expiresAt < Date.now()) {
    adminTokens.delete(tg_token);
    return res.status(401).json({ error: 'Ссылка истекла. Запросите новую через /admin.' });
  }
  if (password !== ADMIN_PASSWORD) {
    return res.status(401).json({ error: 'Неверный пароль.' });
  }

  adminTokens.delete(tg_token);
  const sessionJwt = jwt.sign({ role: 'superadmin' }, JWT_SECRET, { expiresIn: '24h' });
  res.json({ ok: true, token: sessionJwt });
});

// GET /api/monitoring/validate - проверить сессию
router.get('/validate', requireAdmin, (req, res) => res.json({ ok: true }));

// GET /api/monitoring/dashboard - всё для дашборда
router.get('/dashboard', requireAdmin, async (req, res) => {
  try {
    const { data: tenants } = await db.from('tenants')
      .select('id, name, email, messages_used, messages_limit, trial_ends_at, widget_config, created_at, telegram_chat_id, widget_token')
      .order('created_at', { ascending: false });

    const health = getLatestResults();
    const healthMap = {};
    for (const h of (health.tenants || [])) healthMap[h.tenant_id] = h;

    const now = Date.now();
    const tenantData = (tenants || []).map(t => {
      const cfg = t.widget_config || {};
      const sub = cfg._subscription || {};
      const h = healthMap[t.id] || {};
      const expiresAt = sub.expires_at || t.trial_ends_at;
      return {
        id: t.id,
        name: t.name || '-',
        email: t.email,
        created_at: t.created_at,
        messages_used: t.messages_used || 0,
        messages_limit: t.messages_limit || 2000,
        widget_token: t.widget_token,
        telegram_chat_id: t.telegram_chat_id,
        trial_ends_at: t.trial_ends_at,
        subscription_plan: sub.plan || (t.trial_ends_at ? 'trial' : 'free'),
        subscription_expires_at: expiresAt || null,
        subscription_expired: expiresAt ? new Date(expiresAt).getTime() < now : false,
        paid_at: sub.paid_at || null,
        paid_amount: sub.amount || null,
        health_status: h.status || 'unknown',
        health_error: h.error_message || null
      };
    });

    const { count: convCount } = await db.from('conversations').select('*', { count: 'exact', head: true });
    const { count: msgCount } = await db.from('messages').select('*', { count: 'exact', head: true });

    // Новые за 7 дней
    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const { count: newTenants } = await db.from('tenants')
      .select('*', { count: 'exact', head: true }).gte('created_at', weekAgo);

    let events = [];
    try {
      const { data: evts } = await db.from('admin_events')
        .select('*').order('created_at', { ascending: false }).limit(100);
      events = evts || [];
    } catch {}

    res.json({
      tenants: tenantData,
      health: {
        checkedAt: health.checkedAt,
        aiStatus: health.aiStatus,
        aiError: health.aiError,
        aiResponseMs: health.aiResponseMs
      },
      stats: {
        total_tenants: tenants?.length || 0,
        new_tenants_7d: newTenants || 0,
        total_conversations: convCount || 0,
        total_messages: msgCount || 0
      },
      events
    });
  } catch (err) {
    console.error('[Monitoring] dashboard error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/monitoring/run-check - ручной запуск проверки
router.post('/run-check', requireAdmin, async (req, res) => {
  try {
    const { sendAdminNotification } = require('../services/telegram');
    const result = await runHealthCheck(sendAdminNotification);
    res.json({ ok: true, checkedAt: result.checkedAt, aiStatus: result.aiStatus });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/monitoring/payment - зафиксировать оплату тенанта
router.post('/payment', requireAdmin, async (req, res) => {
  const { tenant_id, plan, amount, months } = req.body;
  if (!tenant_id) return res.status(400).json({ error: 'tenant_id обязателен' });

  try {
    const { data: tenant } = await db.from('tenants')
      .select('widget_config, name, telegram_chat_id, messages_limit')
      .eq('id', tenant_id).single();
    if (!tenant) return res.status(404).json({ error: 'Тенант не найден' });

    const cfg = tenant.widget_config || {};
    const paidMonths = parseInt(months) || 1;

    // Продлить от текущей даты истечения или от сейчас
    const currentExpiry = cfg._subscription?.expires_at
      ? new Date(cfg._subscription.expires_at) : new Date();
    const baseDate = Math.max(currentExpiry.getTime(), Date.now());
    const newExpiry = new Date(baseDate + paidMonths * 30 * 24 * 60 * 60 * 1000);

    cfg._subscription = {
      plan: plan || 'standard',
      expires_at: newExpiry.toISOString(),
      paid_at: new Date().toISOString(),
      amount: parseInt(amount) || 2990,
      tg_3d_sent: false,
      tg_1d_sent: false,
      tg_expired_sent: false
    };

    // При Стандарт план устанавливаем лимит 2000 сообщений
    const newLimit = (plan === 'individual') ? (tenant.messages_limit || 2000) : 2000;

    await db.from('tenants').update({
      widget_config: cfg,
      trial_ends_at: null,
      messages_limit: newLimit
    }).eq('id', tenant_id);

    await logEvent(tenant_id, tenant.name, 'payment', {
      plan: plan || 'standard',
      amount: parseInt(amount) || 2990,
      months: paidMonths,
      expires_at: newExpiry.toISOString()
    });

    // Уведомить клиента в TG
    if (tenant.telegram_chat_id) {
      const { sendTgMessage } = require('../services/telegram');
      const planLabel = plan === 'individual' ? 'Индивидуальный' : 'Стандарт';
      await sendTgMessage(tenant.telegram_chat_id,
        `✅ *Оплата подтверждена!*\n\nТариф: ${planLabel}\nСумма: ${parseInt(amount) || 2990} ₽\nПодписка до: ${newExpiry.toLocaleDateString('ru-RU')}\n\nСпасибо! 🎉`,
        { parse_mode: 'Markdown' }
      ).catch(() => {});
    }

    res.json({ ok: true, expires_at: newExpiry.toISOString() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/monitoring/update-tenant - обновить лимит/заметки тенанта
router.post('/update-tenant', requireAdmin, async (req, res) => {
  const { tenant_id, messages_limit, note } = req.body;
  if (!tenant_id) return res.status(400).json({ error: 'tenant_id обязателен' });
  try {
    const updates = {};
    if (messages_limit !== undefined) updates.messages_limit = parseInt(messages_limit);
    if (note !== undefined) {
      const { data: t } = await db.from('tenants').select('widget_config').eq('id', tenant_id).single();
      const cfg = t?.widget_config || {};
      cfg._admin_note = note;
      updates.widget_config = cfg;
    }
    await db.from('tenants').update(updates).eq('id', tenant_id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = { router, generateAdminToken };
