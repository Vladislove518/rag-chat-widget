const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const db = require('../db');

router.get('/me', requireAuth, (req, res) => {
  const t = req.tenant;
  // Реферальный код из widget_config
  const refCode = t.widget_config?.referral_code || null;
  res.json({
    id: t.id, name: t.name, email: t.email,
    widget_token: t.widget_token, api_key: t.api_key,
    widget_config: t.widget_config, ai_system_prompt: t.ai_system_prompt,
    messages_used: t.messages_used, messages_limit: t.messages_limit,
    telegram_chat_id: t.telegram_chat_id,
    trial_ends_at: t.trial_ends_at,
    referral_code: refCode,
    widget_snippet: `<script src="${process.env.BASE_URL}/widget.js" data-token="${t.widget_token}" defer></script>`
  });
});

router.put('/settings', requireAuth, async (req, res) => {
  const { widget_config, ai_system_prompt, telegram_chat_id, name } = req.body;
  const updates = {};
  if (widget_config !== undefined) updates.widget_config = widget_config;
  if (ai_system_prompt !== undefined) updates.ai_system_prompt = ai_system_prompt;
  if (telegram_chat_id !== undefined) updates.telegram_chat_id = telegram_chat_id || null;
  if (name && name.trim()) updates.name = name.trim();

  const { error } = await db.from('tenants').update(updates).eq('id', req.tenant.id);
  if (error) return res.status(500).json({ error: 'Ошибка сохранения настроек' });
  res.json({ success: true });
});

// Сменить пароль (из настроек, зная старый пароль)
router.post('/change-password', requireAuth, async (req, res) => {
  const bcrypt = require('bcryptjs');
  const { current_password, new_password } = req.body;
  if (!current_password || !new_password) return res.status(400).json({ error: 'Укажите текущий и новый пароль' });
  if (new_password.length < 6) return res.status(400).json({ error: 'Новый пароль минимум 6 символов' });

  try {
    const { data: tenant } = await db.from('tenants').select('password_hash').eq('id', req.tenant.id).single();
    const valid = await bcrypt.compare(current_password, tenant.password_hash);
    if (!valid) return res.status(401).json({ error: 'Неверный текущий пароль' });

    const hash = await bcrypt.hash(new_password, 10);
    await db.from('tenants').update({ password_hash: hash }).eq('id', req.tenant.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'Ошибка смены пароля' });
  }
});

// Удалить аккаунт - полная очистка всех данных
router.delete('/account', requireAuth, async (req, res) => {
  const tenantId = req.tenant.id;
  try {
    // Удалить в порядке зависимостей
    const { data: convs } = await db.from('conversations').select('id').eq('tenant_id', tenantId);
    const convIds = (convs || []).map(c => c.id);
    if (convIds.length) {
      await db.from('messages').delete().in('conversation_id', convIds);
    }
    await db.from('conversations').delete().eq('tenant_id', tenantId);
    await db.from('documents').delete().eq('tenant_id', tenantId);
    await db.from('tenants').delete().eq('id', tenantId);
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete account error:', err);
    res.status(500).json({ error: 'Ошибка удаления аккаунта' });
  }
});

module.exports = router;
