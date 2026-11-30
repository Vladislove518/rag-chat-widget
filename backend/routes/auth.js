const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const crypto = require('crypto');
const db = require('../db');
const { sendEmail, passwordResetEmailHtml, welcomeEmailHtml } = require('../services/email');

const JWT_SECRET = process.env.JWT_SECRET;
const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';

// Временные токены для Telegram-входа (in-memory, TTL 10 мин)
const tgLoginTokens = new Map();

// Временные токены для сброса пароля (in-memory, TTL 30 мин)
const resetTokens = new Map();

function cleanExpiredTokens() {
  const now = Date.now();
  for (const [k, v] of tgLoginTokens) { if (v.expiresAt < now) tgLoginTokens.delete(k); }
  for (const [k, v] of resetTokens) { if (v.expiresAt < now) resetTokens.delete(k); }
}
setInterval(cleanExpiredTokens, 60_000);

async function createTgLoginToken(tenantId, chatId, role = 'owner') {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = Date.now() + 10 * 60_000;
  tgLoginTokens.set(token, { tenantId, chatId, role, expiresAt });
  // Сохраняем в Supabase чтобы пережить рестарт PM2
  try {
    const { data: t } = await db.from('tenants').select('widget_config').eq('id', tenantId).single();
    const cfg = t?.widget_config || {};
    const tokens = cfg.pending_tokens || {};
    for (const k of Object.keys(tokens)) {
      if (tokens[k].expiresAt < Date.now()) delete tokens[k];
    }
    tokens[token] = { role, chatId: chatId.toString(), expiresAt };
    cfg.pending_tokens = tokens;
    await db.from('tenants').update({ widget_config: cfg }).eq('id', tenantId);
  } catch {}
  return token;
}

// Сгенерировать уникальный реферальный код
function generateRefCode() {
  return crypto.randomBytes(4).toString('hex').toUpperCase();
}

router.post('/register', async (req, res) => {
  const { name, email, password, ref } = req.body;
  if (!name || !email || !password) return res.status(400).json({ error: 'Укажите имя, email и пароль' });
  if (password.length < 6) return res.status(400).json({ error: 'Пароль минимум 6 символов' });

  try {
    const { data: existing } = await db.from('tenants').select('id').eq('email', email).maybeSingle();
    if (existing) return res.status(409).json({ error: 'Email уже зарегистрирован' });

    const passwordHash = await bcrypt.hash(password, 10);
    const apiKey = 'ak_' + uuidv4().replace(/-/g, '');
    const widgetToken = 'wt_' + uuidv4().replace(/-/g, '');
    const referralCode = generateRefCode();

    // Найти реферера
    let referredBy = null;
    if (ref) {
      const { data: referer } = await db.from('tenants').select('id, messages_limit, messages_used')
        .eq('widget_config->>referral_code', ref).maybeSingle();
      if (referer) referredBy = referer.id;
    }

    const trialEndsAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
    const { data: tenant, error } = await db.from('tenants')
      .insert({
        name, email, password_hash: passwordHash, api_key: apiKey, widget_token: widgetToken,
        messages_limit: 2000,
        trial_ends_at: trialEndsAt,
        widget_config: { referral_code: referralCode, referred_by: referredBy }
      })
      .select('id, name, email, widget_token, api_key')
      .single();

    if (error) throw error;

    // Реферальный бонус начисляется при каждой оплате (в payments.js webhook), не при регистрации

    // Создать дефолтную компанию для нового тенанта
    try {
      const companyToken = 'wt_' + require('crypto').randomUUID().replace(/-/g, '');
      const { data: company } = await db.from('companies').insert({
        name: name + ' / Компания',
        owner_id: tenant.id,
        widget_token: companyToken,
        widget_config: {},
        messages_limit: 2000,
      }).select('id').single();

      if (company) {
        await db.from('company_members').insert({
          company_id: company.id,
          tenant_id: tenant.id,
          role: 'owner',
        });
      }
    } catch (companyErr) {
      console.error('Ошибка создания компании при регистрации:', companyErr.message);
    }

    const token = jwt.sign({ tenantId: tenant.id }, JWT_SECRET, { expiresIn: '30d' });
    res.json({ token, tenant });
  } catch (err) {
    console.error('Ошибка регистрации:', err);
    res.status(500).json({ error: 'Ошибка регистрации' });
  }
});

router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Укажите email и пароль' });

  try {
    const { data: tenant } = await db.from('tenants').select('*').eq('email', email).maybeSingle();
    if (!tenant) return res.status(401).json({ error: 'Неверный email или пароль' });

    const valid = await bcrypt.compare(password, tenant.password_hash);
    if (!valid) return res.status(401).json({ error: 'Неверный email или пароль' });

    const token = jwt.sign({ tenantId: tenant.id }, JWT_SECRET, { expiresIn: '30d' });
    res.json({ token, tenant: { id: tenant.id, name: tenant.name, email: tenant.email } });
  } catch (err) {
    console.error('Ошибка входа:', err);
    res.status(500).json({ error: 'Ошибка входа' });
  }
});

// Telegram-вход: обменять временный токен на JWT
router.post('/telegram-token', async (req, res) => {
  const { token } = req.body;
  if (!token) return res.status(400).json({ error: 'Токен не передан' });

  let session = tgLoginTokens.get(token);
  // Если не в памяти (сервер перезапускался) - ищем в Supabase
  if (!session) {
    try {
      const { data: tenants } = await db.from('tenants').select('id, widget_config');
      const found = tenants?.find(t => {
        const pt = t.widget_config?.pending_tokens || {};
        return pt[token] && pt[token].expiresAt > Date.now();
      });
      if (found) {
        const pt = found.widget_config.pending_tokens[token];
        session = { tenantId: found.id, chatId: pt.chatId, role: pt.role, expiresAt: pt.expiresAt };
        delete found.widget_config.pending_tokens[token];
        await db.from('tenants').update({ widget_config: found.widget_config }).eq('id', found.id);
      }
    } catch {}
  }
  if (!session || session.expiresAt < Date.now()) {
    return res.status(401).json({ error: 'Ссылка истекла или недействительна' });
  }
  tgLoginTokens.delete(token);

  try {
    const { data: tenant } = await db.from('tenants').select('*').eq('id', session.tenantId).single();
    if (!tenant) return res.status(404).json({ error: 'Аккаунт не найден' });

    const jwtToken = jwt.sign({ tenantId: tenant.id, role: session.role || 'owner' }, JWT_SECRET, { expiresIn: '30d' });
    const { password_hash, ...safeTenant } = tenant;
    res.json({ token: jwtToken, tenant: safeTenant, role: session.role || 'owner' });
  } catch (err) {
    res.status(500).json({ error: 'Ошибка входа' });
  }
});

// Сброс пароля: шаг 1 - запросить ссылку
router.post('/forgot-password', async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ error: 'Укажите email' });

  try {
    const { data: tenant } = await db.from('tenants').select('id, name, email').eq('email', email).maybeSingle();
    // Всегда отвечаем одинаково (безопасность)
    if (!tenant) return res.json({ ok: true });

    const resetToken = crypto.randomBytes(32).toString('hex');
    resetTokens.set(resetToken, { tenantId: tenant.id, expiresAt: Date.now() + 30 * 60_000 });

    const resetUrl = `${BASE_URL}/?reset_token=${resetToken}`;
    sendEmail({
      to: tenant.email,
      subject: 'Сброс пароля Convspace',
      html: passwordResetEmailHtml({ name: tenant.name, resetUrl })
    }).catch(() => {});

    res.json({ ok: true });
  } catch (err) {
    console.error('Forgot password error:', err);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

// Сброс пароля: шаг 2 - применить новый пароль
router.post('/reset-password', async (req, res) => {
  const { token, password } = req.body;
  if (!token || !password) return res.status(400).json({ error: 'Укажите токен и пароль' });
  if (password.length < 6) return res.status(400).json({ error: 'Пароль минимум 6 символов' });

  const session = resetTokens.get(token);
  if (!session || session.expiresAt < Date.now()) {
    return res.status(401).json({ error: 'Ссылка истекла или недействительна' });
  }
  resetTokens.delete(token);

  try {
    const passwordHash = await bcrypt.hash(password, 10);
    const { error } = await db.from('tenants').update({ password_hash: passwordHash }).eq('id', session.tenantId);
    if (error) throw error;

    const { data: tenant } = await db.from('tenants').select('id, name, email').eq('id', session.tenantId).single();
    const jwtToken = jwt.sign({ tenantId: session.tenantId }, JWT_SECRET, { expiresIn: '30d' });

    res.json({ ok: true, token: jwtToken, tenant: { id: tenant.id, name: tenant.name, email: tenant.email } });
  } catch (err) {
    console.error('Reset password error:', err);
    res.status(500).json({ error: 'Ошибка сброса пароля' });
  }
});

// Получить имя бота для отображения в UI + новую верификационную ссылку
router.get('/bot-info', (req, res) => {
  const tg = require('../services/telegram');
  res.json({ bot_username: tg.getBotUsername() || null });
});

// Получить новую ссылку верификации через TG
const { requireAuth } = require('../middleware/auth');
router.get('/verify-link', requireAuth, (req, res) => {
  const tg = require('../services/telegram');
  const botUsername = tg.getBotUsername();
  if (!botUsername) return res.json({ link: null });
  const code = tg.createVerificationCode(req.tenant.id);
  res.json({ link: `https://t.me/${botUsername}?start=verify_${code}` });
});

// Пригласить менеджера в команду
router.get('/invite-link', requireAuth, (req, res) => {
  const tg = require('../services/telegram');
  const botUsername = tg.getBotUsername();
  if (!botUsername) return res.json({ link: null });
  const code = tg.createInviteCode(req.tenant.id);
  res.json({ link: `https://t.me/${botUsername}?start=join_${code}`, expires_hours: 24 });
});

module.exports = router;
module.exports.createTgLoginToken = createTgLoginToken;
