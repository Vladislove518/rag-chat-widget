const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const db = require('../db');
const b24 = require('../services/bitrix24');

// ────────────────────────────────────────────────────
// TELEGRAM
// ────────────────────────────────────────────────────

router.get('/telegram/verify', requireAuth, async (req, res) => {
  const { token } = req.query;
  if (!token) return res.status(400).json({ error: 'Токен не передан' });
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/getMe`);
    const data = await r.json();
    res.json(data.ok ? { ok: true, bot: data.result } : { ok: false, error: 'Неверный токен' });
  } catch { res.status(500).json({ error: 'Ошибка соединения' }); }
});

router.get('/telegram/chat-id', requireAuth, async (req, res) => {
  const { token } = req.query;
  if (!token) return res.status(400).json({ error: 'Токен не передан' });
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/getUpdates?limit=10`);
    const data = await r.json();
    if (data.ok && data.result.length > 0) {
      const last = data.result[data.result.length - 1];
      const chatId = last.message?.chat?.id;
      const name = last.message?.from?.first_name || '';
      if (chatId) return res.json({ ok: true, chat_id: chatId.toString(), name });
    }
    res.json({ ok: false, error: 'Нет новых сообщений. Напишите /start боту.' });
  } catch { res.status(500).json({ error: 'Ошибка получения обновлений' }); }
});

// ────────────────────────────────────────────────────
// WEBHOOK TEST
// ────────────────────────────────────────────────────

router.post('/webhook/test', requireAuth, async (req, res) => {
  const { url } = req.body;
  if (!url) return res.status(400).json({ error: 'URL не передан' });
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: 'test', timestamp: new Date().toISOString(), source: 'Convspace' })
    });
    res.json({ ok: true, status: r.status });
  } catch (e) { res.json({ ok: false, error: e.message }); }
});

// ────────────────────────────────────────────────────
// BITRIX24 - OAuth (новая интеграция)
// ────────────────────────────────────────────────────

// Получить URL для авторизации
router.get('/bitrix24/auth-url', requireAuth, async (req, res) => {
  if (!b24.isConfigured()) {
    return res.status(503).json({ error: 'Bitrix24 OAuth не настроен: добавьте BITRIX24_CLIENT_ID и BITRIX24_CLIENT_SECRET в .env сервера' });
  }
  let { portal } = req.query;
  if (!portal) return res.status(400).json({ error: 'Укажите адрес портала' });
  portal = portal.replace(/^https?:\/\//, '').replace(/\/$/, '').toLowerCase();
  if (!portal.includes('.')) return res.status(400).json({ error: 'Неверный формат. Пример: mycompany.bitrix24.ru' });
  const url = b24.getAuthUrl(portal, req.tenantId);
  res.json({ url });
});

// OAuth callback от Bitrix24 (без requireAuth - вызывается Bitrix24)
router.get('/bitrix24/callback', async (req, res) => {
  const { code, state, error: oauthError } = req.query;
  const BASE = process.env.BASE_URL || 'https://convspace.ru';
  const dashUrl = `${BASE}/app?page=integrations`;

  if (oauthError) return res.redirect(`${dashUrl}&b24=error&msg=${encodeURIComponent(oauthError)}`);
  if (!code || !state) return res.redirect(`${dashUrl}&b24=error&msg=missing_params`);

  try {
    const { tenantId } = b24.parseState(state);
    const tokenData = await b24.exchangeCode(code);

    const { data: tenant } = await db.from('tenants').select('widget_config').eq('id', tenantId).single();
    const cfg = tenant?.widget_config || {};
    if (!cfg.integrations) cfg.integrations = {};

    cfg.integrations._bitrix24_oauth = {
      portal_domain: tokenData.domain,
      client_endpoint: tokenData.client_endpoint,
      access_token: tokenData.access_token,
      refresh_token: tokenData.refresh_token,
      expires_at: new Date(Date.now() + tokenData.expires_in * 1000).toISOString(),
      member_id: tokenData.member_id || null,
      entity_type: 'lead',
      status_id: 'NEW',
      funnel_id: null,
      field_map: b24.DEFAULT_FIELD_MAP,
      connected_at: new Date().toISOString()
    };

    await db.from('tenants').update({ widget_config: cfg }).eq('id', tenantId);
    res.redirect(`${dashUrl}&b24=connected`);
  } catch (e) {
    console.error('Bitrix24 callback error:', e.message);
    res.redirect(`${dashUrl}&b24=error&msg=${encodeURIComponent(e.message)}`);
  }
});

// Статус подключения
router.get('/bitrix24/status', requireAuth, async (req, res) => {
  const { data: tenant } = await db.from('tenants').select('widget_config').eq('id', req.tenantId).single();
  const oauth = tenant?.widget_config?.integrations?._bitrix24_oauth;
  if (!oauth?.access_token) return res.json({ connected: false });
  res.json({
    connected: true,
    portal: oauth.portal_domain,
    entity_type: oauth.entity_type || 'lead',
    funnel_id: oauth.funnel_id || null,
    status_id: oauth.status_id || 'NEW',
    field_map: oauth.field_map || b24.DEFAULT_FIELD_MAP,
    connected_at: oauth.connected_at
  });
});

// Воронки (для сделок)
router.get('/bitrix24/funnels', requireAuth, async (req, res) => {
  try {
    const funnels = await b24.getFunnels(req.tenantId);
    res.json({ funnels });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// Стадии
router.get('/bitrix24/stages', requireAuth, async (req, res) => {
  const { entity_type = 'lead', funnel_id } = req.query;
  try {
    const stages = await b24.getStages(req.tenantId, entity_type, funnel_id);
    res.json({ stages });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// Сохранить настройки
router.post('/bitrix24/settings', requireAuth, async (req, res) => {
  const { entity_type, funnel_id, status_id, field_map } = req.body;
  try {
    const { data: tenant } = await db.from('tenants').select('widget_config').eq('id', req.tenantId).single();
    const cfg = tenant?.widget_config || {};
    if (!cfg.integrations?._bitrix24_oauth?.access_token) return res.status(400).json({ error: 'Bitrix24 не подключён' });
    Object.assign(cfg.integrations._bitrix24_oauth, {
      entity_type: entity_type || 'lead',
      funnel_id: funnel_id || null,
      status_id: status_id || 'NEW',
      field_map: field_map || b24.DEFAULT_FIELD_MAP
    });
    await db.from('tenants').update({ widget_config: cfg }).eq('id', req.tenantId);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Тестовый лид
router.post('/bitrix24/test', requireAuth, async (req, res) => {
  try {
    const result = await b24.pushLead(req.tenantId, {
      name: 'Тестовый Лид',
      email: 'test@convspace.ru',
      phone: '+70000000000',
      pageUrl: 'https://example.com/test',
      utmSource: 'convspace',
      utmMedium: 'test',
      utmCampaign: 'test_campaign'
    });
    res.json({ ok: true, id: result });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// Отключить
router.delete('/bitrix24/disconnect', requireAuth, async (req, res) => {
  try {
    const { data: tenant } = await db.from('tenants').select('widget_config').eq('id', req.tenantId).single();
    const cfg = tenant?.widget_config || {};
    if (cfg.integrations) delete cfg.integrations._bitrix24_oauth;
    await db.from('tenants').update({ widget_config: cfg }).eq('id', req.tenantId);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ────────────────────────────────────────────────────
// BITRIX24 - старый Webhook (для обратной совместимости)
// ────────────────────────────────────────────────────

router.post('/bitrix24/verify', requireAuth, async (req, res) => {
  const { webhook_url } = req.body;
  if (!webhook_url) return res.status(400).json({ error: 'URL не передан' });
  try {
    const r = await fetch(webhook_url.replace(/\/$/, '') + '/app.info.json');
    const data = await r.json();
    res.json(data.result ? { ok: true, app: data.result } : { ok: false, error: 'Неверный URL' });
  } catch { res.json({ ok: false, error: 'Не удалось подключиться к Bitrix24' }); }
});

async function sendLeadToBitrix24({ webhookUrl, name, email, phone, pageUrl, utmSource, utmMedium, utmCampaign }) {
  if (!webhookUrl) return;
  const fields = {
    TITLE: `Лид с сайта${name ? ': ' + name : ''}`,
    NAME: name || '',
    SOURCE_ID: 'WEB',
    STATUS_ID: 'NEW',
    SOURCE_DESCRIPTION: pageUrl || ''
  };
  if (email) fields.EMAIL = [{ VALUE: email, VALUE_TYPE: 'WORK' }];
  if (phone) fields.PHONE = [{ VALUE: phone, VALUE_TYPE: 'WORK' }];
  if (utmSource) fields.UTM_SOURCE = utmSource;
  if (utmMedium) fields.UTM_MEDIUM = utmMedium;
  if (utmCampaign) fields.UTM_CAMPAIGN = utmCampaign;
  try {
    const r = await fetch(webhookUrl.replace(/\/$/, '') + '/crm.lead.add.json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields })
    });
    const d = await r.json();
    if (d.error) console.error('Bitrix24 webhook ошибка:', d.error);
    return d.result;
  } catch (e) { console.error('Bitrix24 webhook отправка:', e.message); }
}

// ────────────────────────────────────────────────────
// AMOCRM
// ────────────────────────────────────────────────────

router.post('/amocrm/verify', requireAuth, async (req, res) => {
  const { subdomain, access_token } = req.body;
  if (!subdomain || !access_token) return res.status(400).json({ error: 'Укажите поддомен и токен' });
  try {
    const r = await fetch(`https://${subdomain}.amocrm.ru/api/v4/account`, {
      headers: { Authorization: `Bearer ${access_token}` }
    });
    if (r.ok) {
      const data = await r.json();
      res.json({ ok: true, name: data.name });
    } else {
      res.json({ ok: false, error: 'Неверный токен или поддомен' });
    }
  } catch { res.json({ ok: false, error: 'Не удалось подключиться к AmoCRM' }); }
});

async function sendLeadToAmoCRM({ subdomain, accessToken, name, email, phone, pageUrl, utmSource, utmMedium, utmCampaign }) {
  if (!subdomain || !accessToken) return;
  try {
    const customFields = [];
    if (email) customFields.push({ field_code: 'EMAIL', values: [{ value: email }] });
    if (phone) customFields.push({ field_code: 'PHONE', values: [{ value: phone }] });

    const leadData = [{
      name: `Лид с сайта${name ? ': ' + name : ''}`,
      status_id: 0,
      utm_source: utmSource || null,
      utm_medium: utmMedium || null,
      utm_campaign: utmCampaign || null,
      _embedded: { contacts: [{ first_name: name || '', custom_fields_values: customFields }] }
    }];

    const r = await fetch(`https://${subdomain}.amocrm.ru/api/v4/leads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify(leadData)
    });
    if (!r.ok) console.error('AmoCRM ошибка:', await r.text());
    return r.ok;
  } catch (e) { console.error('AmoCRM отправка:', e.message); }
}

module.exports = router;
module.exports.sendLeadToBitrix24 = sendLeadToBitrix24;
module.exports.sendLeadToAmoCRM = sendLeadToAmoCRM;
