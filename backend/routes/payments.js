const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');

const SHOP_ID = process.env.YOOKASSA_SHOP_ID;
const SECRET_KEY = process.env.YOOKASSA_SECRET_KEY;
const BASE_URL = process.env.BASE_URL || 'https://convspace.ru';

const PLANS = {
  standard_1: { amount: '3500.00', months: 1,  messages_limit: 2000, label: 'Стандарт - 1 месяц' },
  standard_2: { amount: '6300.00', months: 2,  messages_limit: 2000, label: 'Стандарт - 2 месяца (-10%)' },
  standard_3: { amount: '8925.00', months: 3,  messages_limit: 2000, label: 'Стандарт - 3 месяца (-15%)' },
  standard_6: { amount: '14700.00', months: 6, messages_limit: 2000, label: 'Стандарт - 6 месяцев (-30%)' },
};

function ykAuth() {
  return 'Basic ' + Buffer.from(`${SHOP_ID}:${SECRET_KEY}`).toString('base64');
}

// POST /api/payments/create - создать платёж
router.post('/create', requireAuth, async (req, res) => {
  const { plan = 'standard_1', use_bonus = false } = req.body;
  const planInfo = PLANS[plan];
  if (!planInfo) return res.status(400).json({ error: 'Неизвестный тариф' });

  if (!SHOP_ID || !SECRET_KEY) {
    return res.status(503).json({ error: 'Оплата ещё не настроена, свяжитесь с нами' });
  }

  const tenant = req.tenant;
  let finalAmount = parseFloat(planInfo.amount);
  let bonusUsed = 0;
  const bonusBalance = tenant.widget_config?.bonus_balance || 0;

  if (use_bonus && bonusBalance > 0) {
    bonusUsed = Math.min(bonusBalance, Math.floor(finalAmount) - 1);
    if (bonusUsed < 0) bonusUsed = 0;
    finalAmount = finalAmount - bonusUsed;
  }

  const amountStr = finalAmount.toFixed(2);

  try {
    const response = await fetch('https://api.yookassa.ru/v3/payments', {
      method: 'POST',
      headers: {
        'Authorization': ykAuth(),
        'Idempotence-Key': uuidv4(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: { value: amountStr, currency: 'RUB' },
        confirmation: {
          type: 'redirect',
          return_url: `${BASE_URL}/app?payment=success&plan=${plan}`,
        },
        capture: true,
        description: `${planInfo.label} - Convspace`,
        metadata: {
          tenant_id: tenant.id,
          plan,
          bonus_used: String(bonusUsed),
          nominal_amount: planInfo.amount,
        },
      }),
    });

    const payment = await response.json();
    if (!response.ok) {
      console.error('YooKassa create error:', payment);
      return res.status(502).json({ error: payment.description || 'Ошибка создания платежа' });
    }

    res.json({
      payment_id: payment.id,
      confirmation_url: payment.confirmation?.confirmation_url,
      amount: amountStr,
      bonus_used: bonusUsed,
    });
  } catch (err) {
    console.error('Payment create error:', err);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

// POST /api/payments/webhook - вебхук от ЮKassa
router.post('/webhook', async (req, res) => {
  const { event, object } = req.body || {};
  if (event !== 'payment.succeeded') return res.json({ ok: true });

  const paymentId = object?.id;
  const tenantId = object?.metadata?.tenant_id;
  const plan = object?.metadata?.plan || 'standard_1';
  const bonusUsed = parseInt(object?.metadata?.bonus_used || '0', 10);
  const nominalAmount = parseFloat(object?.metadata?.nominal_amount || object?.amount?.value || '0');
  const planInfo = PLANS[plan];

  if (!paymentId || !tenantId || !planInfo) {
    console.error('Webhook: неверные данные', { paymentId, tenantId, plan });
    return res.json({ ok: true });
  }

  // Верификация через ЮKassa API
  try {
    const verifyRes = await fetch(`https://api.yookassa.ru/v3/payments/${paymentId}`, {
      headers: { 'Authorization': ykAuth() },
    });
    const verified = await verifyRes.json();
    if (verified.status !== 'succeeded') {
      console.warn('Webhook: платёж не подтверждён', verified.status);
      return res.json({ ok: true });
    }
  } catch (err) {
    console.error('Webhook verify error:', err);
    return res.status(500).json({ error: 'Verification failed' });
  }

  // Срок подписки = текущая дата + N месяцев
  const months = planInfo.months || 1;
  const expiresAt = new Date();
  expiresAt.setMonth(expiresAt.getMonth() + months);
  const expiresAtISO = expiresAt.toISOString();

  // Обновить тенанта
  try {
    const { data: t } = await db.from('tenants').select('widget_config').eq('id', tenantId).single();
    if (!t) throw new Error('Tenant not found');

    const cfg = t.widget_config || {};
    cfg._subscription = {
      plan,
      expires_at: expiresAtISO,
      last_payment_id: paymentId,
      paid_at: new Date().toISOString(),
      months,
    };

    if (bonusUsed > 0) {
      const currentBal = cfg.bonus_balance || 0;
      cfg.bonus_balance = Math.max(0, currentBal - bonusUsed);
    }

    await db.from('tenants').update({
      messages_used: 0,
      messages_limit: planInfo.messages_limit,
      widget_config: cfg,
    }).eq('id', tenantId);

    console.log(`Payment OK: tenant=${tenantId} plan=${plan} months=${months} expires=${expiresAtISO}`);
  } catch (err) {
    console.error('Webhook DB update error:', err);
    return res.status(500).json({ error: 'DB error' });
  }

  // Начислить 20% реферального бонуса
  try {
    const { data: payingTenant } = await db.from('tenants')
      .select('id, widget_config')
      .eq('id', tenantId)
      .single();

    const referrerId = payingTenant?.widget_config?.referred_by;
    if (referrerId && nominalAmount > 0) {
      const bonusAmount = Math.floor(nominalAmount * 0.20);
      if (bonusAmount > 0) {
        const { data: referrer } = await db.from('tenants')
          .select('id, widget_config')
          .eq('id', referrerId)
          .single();

        if (referrer) {
          const refCfg = referrer.widget_config || {};
          refCfg.bonus_balance = (refCfg.bonus_balance || 0) + bonusAmount;

          const history = refCfg.bonus_history || [];
          history.unshift({
            payment_id: paymentId,
            payment_amount: Math.floor(nominalAmount),
            bonus_amount: bonusAmount,
            plan,
            referred_tenant_id: tenantId,
            created_at: new Date().toISOString(),
          });
          if (history.length > 50) history.length = 50;
          refCfg.bonus_history = history;

          await db.from('tenants').update({ widget_config: refCfg }).eq('id', referrer.id);
          console.log(`Referral bonus: +${bonusAmount}₽ to ${referrer.id}`);
        }
      }
    }
  } catch (err) {
    console.error('Referral bonus error:', err);
  }

  res.json({ ok: true });
});

// GET /api/payments/status/:paymentId
router.get('/status/:paymentId', requireAuth, async (req, res) => {
  if (!SHOP_ID) return res.status(503).json({ error: 'Не настроено' });
  try {
    const r = await fetch(`https://api.yookassa.ru/v3/payments/${req.params.paymentId}`, {
      headers: { 'Authorization': ykAuth() },
    });
    const p = await r.json();
    res.json({ status: p.status, id: p.id, metadata: p.metadata });
  } catch {
    res.status(500).json({ error: 'Ошибка проверки' });
  }
});

module.exports = router;
