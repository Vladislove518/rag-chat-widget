// Суперадмин панель - управление всеми тенантами
// Доступ: заголовок X-Admin-Secret: <значение из .env ADMIN_SECRET>

const express = require('express');
const router = express.Router();
const db = require('../db');

function requireAdmin(req, res, next) {
  const secret = process.env.ADMIN_SECRET;
  if (!secret) return res.status(403).json({ error: 'Суперадмин не настроен' });
  const provided = req.headers['x-admin-secret'];
  if (provided !== secret) return res.status(403).json({ error: 'Неверный ключ суперадмина' });
  next();
}

// Список всех тенантов
router.get('/tenants', requireAdmin, async (req, res) => {
  try {
    const { data: tenants, error } = await db.from('tenants')
      .select('id, name, email, messages_used, messages_limit, telegram_chat_id, created_at, trial_ends_at')
      .order('created_at', { ascending: false })
      .limit(500);
    if (error) throw error;
    res.json(tenants || []);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Получить одного тенанта со статистикой
router.get('/tenants/:id', requireAdmin, async (req, res) => {
  try {
    const { data: tenant } = await db.from('tenants').select('*').eq('id', req.params.id).single();
    if (!tenant) return res.status(404).json({ error: 'Не найден' });
    const { data: convStats } = await db.from('conversations')
      .select('id', { count: 'exact', head: true }).eq('tenant_id', req.params.id);
    res.json({ ...tenant, conversation_count: convStats });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Полное обновление тенанта (имя, email, промпт, лимиты, trial)
router.put('/tenants/:id', requireAdmin, async (req, res) => {
  const allowed = ['name', 'email', 'ai_system_prompt', 'messages_limit', 'messages_used', 'trial_ends_at'];
  const updates = {};
  for (const key of allowed) {
    if (req.body[key] !== undefined) {
      if (key === 'messages_limit' || key === 'messages_used') updates[key] = parseInt(req.body[key]);
      else updates[key] = req.body[key] || null;
    }
  }
  if (!Object.keys(updates).length) return res.status(400).json({ error: 'Нечего обновлять' });
  try {
    const { data, error } = await db.from('tenants').update(updates).eq('id', req.params.id).select().single();
    if (error) throw error;
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Изменить лимит сообщений
router.put('/tenants/:id/limit', requireAdmin, async (req, res) => {
  const { messages_limit, messages_used } = req.body;
  const updates = {};
  if (messages_limit !== undefined) updates.messages_limit = parseInt(messages_limit);
  if (messages_used !== undefined) updates.messages_used = parseInt(messages_used);
  if (!Object.keys(updates).length) return res.status(400).json({ error: 'Нечего обновлять' });

  try {
    const { error } = await db.from('tenants').update(updates).eq('id', req.params.id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Активировать подписку вручную (когда клиент оплатил)
router.post('/tenants/:id/activate', requireAdmin, async (req, res) => {
  const { months = 1 } = req.body;
  const monthsInt = parseInt(months);
  if (!monthsInt || monthsInt < 1) return res.status(400).json({ error: 'Укажи months (целое число)' });

  try {
    const { data: t } = await db.from('tenants').select('widget_config, name, email').eq('id', req.params.id).single();
    if (!t) return res.status(404).json({ error: 'Тенант не найден' });

    const cfg = t.widget_config || {};
    const expiresAt = new Date();
    expiresAt.setMonth(expiresAt.getMonth() + monthsInt);

    cfg._subscription = {
      plan: 'standard_' + monthsInt,
      expires_at: expiresAt.toISOString(),
      activated_manually: true,
      paid_at: new Date().toISOString(),
      months: monthsInt,
      tg_3d_sent: false,
      tg_1d_sent: false,
      tg_expired_sent: false,
    };

    await db.from('tenants').update({
      messages_used: 0,
      messages_limit: 2000,
      widget_config: cfg,
    }).eq('id', req.params.id);

    console.log(`[Admin] Активирована подписка: ${t.name} (${t.email}), ${monthsInt} мес, до ${expiresAt.toISOString()}`);
    res.json({ ok: true, name: t.name, email: t.email, expires_at: expiresAt.toISOString(), months: monthsInt });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Сбросить счётчик использования
router.post('/tenants/:id/reset-usage', requireAdmin, async (req, res) => {
  try {
    await db.from('tenants').update({ messages_used: 0 }).eq('id', req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Удалить тенанта
router.delete('/tenants/:id', requireAdmin, async (req, res) => {
  const tenantId = req.params.id;
  try {
    const { data: convs } = await db.from('conversations').select('id').eq('tenant_id', tenantId);
    const convIds = (convs || []).map(c => c.id);
    if (convIds.length) await db.from('messages').delete().in('conversation_id', convIds);
    await db.from('conversations').delete().eq('tenant_id', tenantId);
    await db.from('documents').delete().eq('tenant_id', tenantId);
    await db.from('tenants').delete().eq('id', tenantId);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Список всех компаний
router.get('/companies', requireAdmin, async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT c.id, c.name, c.owner_id, c.widget_token, c.messages_used, c.messages_limit, c.created_at,
             t.name AS tenant_name, t.email AS tenant_email
      FROM companies c
      LEFT JOIN tenants t ON t.id = c.owner_id
      ORDER BY c.created_at DESC
      LIMIT 500
    `);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Полное обновление компании
router.put('/companies/:id', requireAdmin, async (req, res) => {
  const allowed = ['name', 'ai_system_prompt', 'messages_limit', 'messages_used'];
  const updates = {};
  for (const key of allowed) {
    if (req.body[key] !== undefined) {
      if (key === 'messages_limit' || key === 'messages_used') updates[key] = parseInt(req.body[key]);
      else updates[key] = req.body[key];
    }
  }
  if (!Object.keys(updates).length) return res.status(400).json({ error: 'Нечего обновлять' });
  try {
    const { data, error } = await db.from('companies').update(updates).eq('id', req.params.id).select().single();
    if (error) throw error;
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Изменить лимит компании
router.put('/companies/:id/limit', requireAdmin, async (req, res) => {
  const { messages_limit, messages_used } = req.body;
  const updates = {};
  if (messages_limit !== undefined) updates.messages_limit = parseInt(messages_limit);
  if (messages_used !== undefined) updates.messages_used = parseInt(messages_used);
  if (!Object.keys(updates).length) return res.status(400).json({ error: 'Нечего обновлять' });
  try {
    const { error } = await db.from('companies').update(updates).eq('id', req.params.id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Удалить компанию
router.delete('/companies/:id', requireAdmin, async (req, res) => {
  const companyId = req.params.id;
  try {
    const { data: convs } = await db.from('conversations').select('id').eq('company_id', companyId);
    const convIds = (convs || []).map(c => c.id);
    if (convIds.length) await db.from('messages').delete().in('conversation_id', convIds);
    await db.from('conversations').delete().eq('company_id', companyId);
    await db.from('company_members').delete().eq('company_id', companyId);
    await db.from('company_invites').delete().eq('company_id', companyId);
    await db.from('documents').delete().eq('company_id', companyId);
    await db.from('companies').delete().eq('id', companyId);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Сбросить всю статистику (удалить все диалоги + обнулить счётчики)
router.post('/reset-all', requireAdmin, async (req, res) => {
  try {
    await db.from('messages').delete().neq('id', '00000000-0000-0000-0000-000000000000');
    await db.from('conversations').delete().neq('id', '00000000-0000-0000-0000-000000000000');
    await db.from('tenants').update({ messages_used: 0 }).neq('id', '00000000-0000-0000-0000-000000000000');
    await db.from('companies').update({ messages_used: 0 }).neq('id', '00000000-0000-0000-0000-000000000000');
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Лента событий (admin_events + последние регистрации)
router.get('/events', requireAdmin, async (req, res) => {
  try {
    const { rows } = await db.query(`
      SELECT id, tenant_id, tenant_name, event_type, event_data, created_at
      FROM admin_events
      ORDER BY created_at DESC
      LIMIT 200
    `);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Статистика платформы
router.get('/stats', requireAdmin, async (req, res) => {
  try {
    const { count: tenantCount } = await db.from('tenants').select('*', { count: 'exact', head: true });
    const { count: convCount } = await db.from('conversations').select('*', { count: 'exact', head: true });
    const { count: msgCount } = await db.from('messages').select('*', { count: 'exact', head: true });

    // Тенанты за последние 7 дней
    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const { data: recentConvs } = await db.from('conversations')
      .select('tenant_id').gte('created_at', weekAgo);
    const active7d = new Set((recentConvs || []).map(c => c.tenant_id)).size;

    res.json({
      total_tenants: tenantCount,
      active_7d: active7d,
      total_conversations: convCount,
      total_messages: msgCount
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
