const express = require('express');
const router = express.Router();
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { requireCompany } = require('../middleware/company');
const crypto = require('crypto');

// GET /api/companies/invite/:token - публичный маршрут, без авторизации
router.get('/invite/:token', async (req, res) => {
  const { rows } = await db.query(`
    SELECT ci.*, c.id AS company_id, c.name AS company_name, t.name AS owner_name, ci.expires_at
    FROM company_invites ci
    JOIN companies c ON c.id = ci.company_id
    JOIN tenants t ON t.id = c.owner_id
    WHERE ci.token = $1 AND ci.used_at IS NULL AND ci.expires_at > NOW()
    LIMIT 1
  `, [req.params.token]);

  if (!rows[0]) return res.status(404).json({ error: 'Приглашение не найдено или истекло' });
  const data = rows[0];
  res.json({
    company_id: data.company_id,
    company_name: data.company_name,
    owner_name: data.owner_name,
    expires_at: data.expires_at,
  });
});

// Все остальные маршруты требуют авторизации
router.use(requireAuth);

// GET /api/companies - список компаний текущего пользователя
router.get('/', async (req, res) => {
  const { rows } = await db.query(`
    SELECT c.*, cm.role
    FROM companies c
    INNER JOIN company_members cm ON cm.company_id = c.id
    WHERE cm.tenant_id = $1
    ORDER BY c.created_at ASC
  `, [req.tenant.id]);

  res.json({ companies: rows });
});

// POST /api/companies - создать новую компанию
router.post('/', async (req, res) => {
  const { name = 'Новая компания' } = req.body;
  const widget_token = crypto.randomUUID();

  const { data: company, error } = await db
    .from('companies')
    .insert({
      name,
      owner_id: req.tenant.id,
      widget_token,
      widget_config: {},
      messages_limit: 2000,
    })
    .select()
    .single();

  if (error) return res.status(500).json({ error: error.message });

  await db.from('company_members').insert({
    company_id: company.id,
    tenant_id: req.tenant.id,
    role: 'owner',
  });

  res.json({ company: { ...company, role: 'owner' } });
});

// PUT /api/companies/:id - обновить настройки компании
router.put('/:id', requireCompany, async (req, res) => {
  const allowed = ['name', 'widget_config', 'ai_system_prompt'];
  const updates = {};
  for (const key of allowed) {
    if (req.body[key] !== undefined) updates[key] = req.body[key];
  }

  const { data, error } = await db
    .from('companies')
    .update(updates)
    .eq('id', req.params.id)
    .select()
    .single();

  if (error) return res.status(500).json({ error: error.message });
  res.json({ company: data });
});

// DELETE /api/companies/:id - удалить компанию (только owner)
router.delete('/:id', requireCompany, async (req, res) => {
  if (!req.isOwner) return res.status(403).json({ error: 'Только владелец может удалить компанию' });

  const { error } = await db.from('companies').delete().eq('id', req.params.id);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ ok: true });
});

// GET /api/companies/:id/members - список членов
router.get('/:id/members', requireCompany, async (req, res) => {
  const { rows } = await db.query(`
    SELECT cm.*, t.id AS tenant_id, t.name AS tenant_name, t.email AS tenant_email
    FROM company_members cm
    JOIN tenants t ON t.id = cm.tenant_id
    WHERE cm.company_id = $1
  `, [req.params.id]);
  res.json({ members: rows });
});

// DELETE /api/companies/:id/members/:tenantId - удалить члена (только owner)
router.delete('/:id/members/:tenantId', requireCompany, async (req, res) => {
  if (!req.isOwner) return res.status(403).json({ error: 'Только владелец может удалять членов' });
  if (req.params.tenantId === req.tenant.id) {
    return res.status(400).json({ error: 'Нельзя удалить себя' });
  }

  const { error } = await db
    .from('company_members')
    .delete()
    .eq('company_id', req.params.id)
    .eq('tenant_id', req.params.tenantId);

  if (error) return res.status(500).json({ error: error.message });
  res.json({ ok: true });
});

// POST /api/companies/:id/invite - создать инвайт-ссылку (только owner)
router.post('/:id/invite', requireCompany, async (req, res) => {
  if (!req.isOwner) return res.status(403).json({ error: 'Только владелец может создавать приглашения' });

  const { data, error } = await db
    .from('company_invites')
    .insert({
      company_id: req.params.id,
      created_by: req.tenant.id,
    })
    .select()
    .single();

  if (error) return res.status(500).json({ error: error.message });

  const baseUrl = process.env.DASHBOARD_URL || 'https://convspace.ru';
  res.json({
    invite: data,
    url: `${baseUrl}/app?invite=${data.token}`,
  });
});

// GET /api/companies/:id/invites - список активных инвайтов (только owner)
router.get('/:id/invites', requireCompany, async (req, res) => {
  if (!req.isOwner) return res.status(403).json({ error: 'Нет доступа' });

  const { data, error } = await db
    .from('company_invites')
    .select('*')
    .eq('company_id', req.params.id)
    .is('used_at', null)
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false });

  if (error) return res.status(500).json({ error: error.message });
  res.json({ invites: data });
});

// DELETE /api/companies/:id/invites/:inviteId - аннулировать инвайт (только owner)
router.delete('/:id/invites/:inviteId', requireCompany, async (req, res) => {
  if (!req.isOwner) return res.status(403).json({ error: 'Нет доступа' });

  const { error } = await db
    .from('company_invites')
    .delete()
    .eq('id', req.params.inviteId)
    .eq('company_id', req.params.id);

  if (error) return res.status(500).json({ error: error.message });
  res.json({ ok: true });
});

// POST /api/invite/accept - принять приглашение (нужна авторизация)
router.post('/invite/accept', requireAuth, async (req, res) => {
  const { token } = req.body;
  if (!token) return res.status(400).json({ error: 'Не передан token' });

  const { data: invite, error: invErr } = await db
    .from('company_invites')
    .select('*')
    .eq('token', token)
    .is('used_at', null)
    .gt('expires_at', new Date().toISOString())
    .single();

  if (invErr || !invite) return res.status(404).json({ error: 'Приглашение не найдено или истекло' });

  // Проверить, не является ли уже членом
  const { data: existing } = await db
    .from('company_members')
    .select('id')
    .eq('company_id', invite.company_id)
    .eq('tenant_id', req.tenant.id)
    .limit(1);

  if (!existing?.length) {
    await db.from('company_members').insert({
      company_id: invite.company_id,
      tenant_id: req.tenant.id,
      role: 'admin',
    });
  }

  // Пометить инвайт как использованный
  await db.from('company_invites').update({
    used_at: new Date().toISOString(),
    used_by: req.tenant.id,
  }).eq('id', invite.id);

  const { data: company } = await db.from('companies').select('*').eq('id', invite.company_id).single();

  res.json({ ok: true, company: { ...company, role: 'admin' } });
});

module.exports = router;
