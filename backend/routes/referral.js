const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { sendAdminNotification } = require('../services/telegram');

const BASE_URL = process.env.BASE_URL || 'https://convspace.ru';

function generateRefCode() {
  return crypto.randomBytes(4).toString('hex').toUpperCase();
}

// GET /api/referral/info - код, баланс, история, счётчик рефералов
router.get('/info', requireAuth, async (req, res) => {
  const tenant = req.tenant;
  const cfg = tenant.widget_config || {};
  let refCode = cfg.referral_code;

  // Генерируем код для старых пользователей
  if (!refCode) {
    refCode = generateRefCode();
    cfg.referral_code = refCode;
    await db.from('tenants').update({ widget_config: cfg }).eq('id', tenant.id);
  }

  const referralLink = `${BASE_URL}/app?ref=${refCode}`;
  const bonusBalance = cfg.bonus_balance || 0;
  const bonusHistory = cfg.bonus_history || [];

  // Считаем количество привлечённых пользователей
  let referralsCount = 0;
  try {
    const { data: referrals } = await db.from('tenants')
      .select('id')
      .eq('widget_config->>referred_by', tenant.id);
    referralsCount = referrals?.length || 0;
  } catch {}

  const totalEarned = bonusHistory.reduce((s, b) => s + (b.bonus_amount || 0), 0);

  res.json({
    referral_code: refCode,
    referral_link: referralLink,
    bonus_balance: bonusBalance,
    total_earned: totalEarned,
    referrals_count: referralsCount,
    bonuses: bonusHistory.slice(0, 20),
  });
});

// POST /api/referral/apply - привязать реферера (вызывается при первом входе с ?ref=CODE)
router.post('/apply', requireAuth, async (req, res) => {
  const { ref_code } = req.body;
  if (!ref_code) return res.status(400).json({ error: 'Нет кода' });

  const tenant = req.tenant;
  const cfg = tenant.widget_config || {};

  // Уже привязан
  if (cfg.referred_by) return res.json({ ok: true, already: true });
  // Нельзя использовать свой код
  if (ref_code === cfg.referral_code) return res.status(400).json({ error: 'Нельзя использовать свой код' });

  // Найти реферера по referral_code
  const { data: referrer } = await db.from('tenants')
    .select('id')
    .eq('widget_config->>referral_code', ref_code)
    .maybeSingle();

  if (!referrer) return res.status(404).json({ error: 'Реферальный код не найден' });

  cfg.referred_by = referrer.id;
  await db.from('tenants').update({ widget_config: cfg }).eq('id', tenant.id);
  res.json({ ok: true });
});

// POST /api/referral/withdraw - запрос на вывод бонусов
router.post('/withdraw', requireAuth, async (req, res) => {
  const tenant = req.tenant;
  const balance = tenant.widget_config?.bonus_balance || 0;

  if (balance < 5000) {
    return res.status(400).json({
      error: `Минимальная сумма для вывода - 5 000 ₽. У вас ${balance.toLocaleString('ru')} ₽`,
    });
  }

  const msg = `💸 Запрос вывода бонусов\nПользователь: ${tenant.name || 'неизвестно'} (${tenant.email || 'без email'})\nСумма: ${balance.toLocaleString('ru')} ₽\nID тенанта: ${tenant.id}`;
  await sendAdminNotification(msg).catch(() => {});

  res.json({
    ok: true,
    message: `Запрос принят. Переведём ${balance.toLocaleString('ru')} ₽ в течение 3 рабочих дней.`,
  });
});

module.exports = router;
