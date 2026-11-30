// Планировщик задач - email-триггеры для пользователей
// Зависит от: node-cron, email.js, db.js
const cron = require('node-cron');
const db = require('../db');
const {
  sendEmail, trialEndingEmailHtml, limitExhaustedEmailHtml,
  weeklyReportEmailHtml, noDialogsEmailHtml
} = require('./email');

const BASE_URL = process.env.BASE_URL || 'https://convspace.ru';

// Запустить все задачи
function startCron() {
  // Follow-up сообщения - каждую минуту
  cron.schedule('* * * * *', async () => {
    const { checkFollowUps } = require('./followUp');
    await checkFollowUps().catch(err => console.error('Cron follow-up:', err.message));
  });

  // Health check каждые 3 часа
  cron.schedule('0 */3 * * *', async () => {
    const { runHealthCheck } = require('./widgetHealth');
    const { sendAdminNotification } = require('./telegram');
    await runHealthCheck(sendAdminNotification).catch(err => console.error('Cron health:', err.message));
  });

  // Ежедневно в 10:00 - TG напоминалки о подписке
  cron.schedule('0 10 * * *', async () => {
    await checkSubscriptionReminders();
    if (process.env.RESEND_API_KEY) {
      await checkTrialEnding();
      await checkLimitExhausted();
    }
  });

  // Каждый понедельник в 9:00 - еженедельный отчёт
  if (process.env.RESEND_API_KEY) {
    cron.schedule('0 9 * * 1', async () => {
      await sendWeeklyReports();
      await checkNoDialogs();
    });
  }

  console.log('⏰ Cron-задачи запущены (follow-up каждую мин, health каждые 3ч, напоминалки в 10:00)');
}

// Проверить тенантов у которых триал заканчивается через 2 или 1 день
async function checkTrialEnding() {
  try {
    const res = await db.from('tenants')
      .select('id, name, email, trial_ends_at')
      .not('trial_ends_at', 'is', null)
      .not('email', 'is', null);
    if (res.error?.message?.includes('trial_ends_at')) return; // колонка ещё не добавлена
    const { data: tenants } = res;

    const now = Date.now();
    for (const t of (tenants || [])) {
      if (!t.trial_ends_at || !t.email) continue;
      const msLeft = new Date(t.trial_ends_at).getTime() - now;
      const daysLeft = Math.ceil(msLeft / (1000 * 60 * 60 * 24));

      if (daysLeft === 2 || daysLeft === 1) {
        await sendEmail({
          to: t.email,
          subject: `⏰ Осталось ${daysLeft} ${daysLeft === 1 ? 'день' : 'дня'} пробного доступа - Convspace`,
          html: trialEndingEmailHtml({ name: t.name, daysLeft, dashboardUrl: BASE_URL + '/billing' })
        });
      }
    }
  } catch (err) {
    console.error('Cron checkTrialEnding:', err.message);
  }
}

// Уведомить тенантов у которых закончились сообщения (но ещё не уведомляли сегодня)
async function checkLimitExhausted() {
  try {
    const { data: tenants } = await db.from('tenants')
      .select('id, name, email, messages_used, messages_limit')
      .not('email', 'is', null);

    for (const t of (tenants || [])) {
      if (!t.email) continue;
      const pct = (t.messages_used || 0) / (t.messages_limit || 2000);
      if (pct >= 1.0) {
        // Проверить - не слали ли мы уже сегодня (через widget_config флаг)
        const { data: tenant } = await db.from('tenants').select('widget_config').eq('id', t.id).single();
        const cfg = tenant?.widget_config || {};
        const today = new Date().toISOString().slice(0, 10);
        if (cfg._limit_notified_date === today) continue;

        await sendEmail({
          to: t.email,
          subject: '🚨 Лимит сообщений исчерпан - Convspace',
          html: limitExhaustedEmailHtml({ name: t.name, dashboardUrl: BASE_URL + '/billing' })
        });

        // Сохранить флаг чтобы не спамить (spread верхнего уровня, не затираем вложенное)
        cfg._limit_notified_date = today;
        await db.from('tenants').update({ widget_config: cfg }).eq('id', t.id);
      }
    }
  } catch (err) {
    console.error('Cron checkLimitExhausted:', err.message);
  }
}

// Еженедельный отчёт для каждого тенанта
async function sendWeeklyReports() {
  try {
    const { data: tenants } = await db.from('tenants')
      .select('id, name, email, messages_used, messages_limit')
      .not('email', 'is', null);

    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

    for (const t of (tenants || [])) {
      if (!t.email) continue;
      try {
        // Диалогов за неделю
        const { data: convs } = await db.from('conversations')
          .select('id, contact_name, utm_source')
          .eq('tenant_id', t.id)
          .gte('created_at', weekAgo)
          .not('visitor_id', 'ilike', 'test_%');

        const convCount = convs?.length || 0;
        if (convCount === 0) continue; // не шлём отчёт если нет диалогов

        // Лиды за неделю
        const leads = (convs || []).filter(c => c.contact_name).length;

        // AI-сообщений за неделю
        const convIds = (convs || []).map(c => c.id);
        let aiMessages = 0;
        if (convIds.length) {
          const { data: msgs } = await db.from('messages')
            .select('role').in('conversation_id', convIds);
          aiMessages = (msgs || []).filter(m => m.role === 'assistant').length;
        }

        // Топ UTM источник
        const utmMap = {};
        (convs || []).forEach(c => {
          const src = c.utm_source || 'прямой';
          utmMap[src] = (utmMap[src] || 0) + 1;
        });
        const topUtm = Object.entries(utmMap).sort((a, b) => b[1] - a[1])[0]?.[0];

        await sendEmail({
          to: t.email,
          subject: `📊 Итоги недели: ${convCount} диалогов - Convspace`,
          html: weeklyReportEmailHtml({
            name: t.name,
            conversations: convCount,
            leads,
            aiMessages,
            topUtm,
            dashboardUrl: BASE_URL
          })
        });
      } catch (innerErr) {
        console.error(`Cron weekly report for ${t.email}:`, innerErr.message);
      }
    }
  } catch (err) {
    console.error('Cron sendWeeklyReports:', err.message);
  }
}

// Уведомить тенантов у которых 0 диалогов за 7 дней (с активным аккаунтом)
async function checkNoDialogs() {
  try {
    const { data: tenants } = await db.from('tenants')
      .select('id, name, email, created_at')
      .not('email', 'is', null);

    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const monthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

    for (const t of (tenants || [])) {
      if (!t.email) continue;
      // Только тенанты старше 3 дней (дать время установить виджет)
      if (new Date(t.created_at) > new Date(Date.now() - 3 * 24 * 60 * 60 * 1000)) continue;
      // Только те кто был зарегистрирован не более 30 дней назад
      if (new Date(t.created_at) < new Date(monthAgo)) continue;

      const { count } = await db.from('conversations')
        .select('*', { count: 'exact', head: true })
        .eq('tenant_id', t.id)
        .gte('created_at', weekAgo)
        .not('visitor_id', 'ilike', 'test_%');

      if (count === 0) {
        await sendEmail({
          to: t.email,
          subject: '💤 Виджет не получал сообщений 7 дней - Convspace',
          html: noDialogsEmailHtml({ name: t.name, dashboardUrl: BASE_URL + '/install' })
        });
      }
    }
  } catch (err) {
    console.error('Cron checkNoDialogs:', err.message);
  }
}

// TG-напоминалки о подписке (триал и оплата)
async function checkSubscriptionReminders() {
  try {
    const { sendTgMessage, sendAdminNotification } = require('./telegram');
    const { logEvent } = require('./adminEvents');

    const subRes = await db.from('tenants')
      .select('id, name, telegram_chat_id, trial_ends_at, widget_config')
      .not('telegram_chat_id', 'is', null);
    if (subRes.error?.message?.includes('trial_ends_at')) return;
    const { data: tenants } = subRes;

    const now = Date.now();

    for (const t of (tenants || [])) {
      if (!t.telegram_chat_id) continue;
      const cfg = t.widget_config || {};
      const sub = cfg._subscription || {};

      // Определяем дату истечения: оплаченная подписка или триал
      const expiresAt = sub.expires_at || t.trial_ends_at;
      if (!expiresAt) continue;

      const expMs = new Date(expiresAt).getTime();
      const daysLeft = Math.ceil((expMs - now) / 86400000);
      const isPaid = !!sub.plan;
      const planLabel = sub.plan === 'individual' ? 'Индивидуальный' : 'Стандарт';
      const typeLabel = isPaid ? `тариф "${planLabel}"` : 'пробный период';

      let sentFlag = null;
      let messageText = null;

      // Для бесплатного триала - только уведомление об окончании, не напоминалки за 3/1 день
      if (!isPaid && daysLeft > 0) continue;

      if (daysLeft === 3 && !sub.tg_3d_sent) {
        sentFlag = 'tg_3d_sent';
        messageText = `⏰ *Напоминание*\n\nВаш ${typeLabel} заканчивается через 3 дня - ${new Date(expiresAt).toLocaleDateString('ru-RU')}.\n\n` +
          (isPaid ? 'Напишите нам для продления.' : 'Подключите тариф Стандарт чтобы продолжить работу.') +
          '\n\n👉 https://t.me/vladislove_mol';
      } else if (daysLeft === 1 && !sub.tg_1d_sent) {
        sentFlag = 'tg_1d_sent';
        messageText = `🚨 *Последний день!*\n\nВаш ${typeLabel} истекает завтра.\n\n` +
          'Свяжитесь с нами чтобы не потерять доступ: https://t.me/vladislove_mol';
      } else if (daysLeft <= 0 && !sub.tg_expired_sent) {
        sentFlag = 'tg_expired_sent';
        messageText = `❌ *${isPaid ? 'Подписка' : 'Пробный период'} завершён*\n\n` +
          'Виджет приостановлен. Напишите нам для возобновления: https://t.me/vladislove_mol';
        await logEvent(t.id, t.name, 'trial_expired', { expires_at: expiresAt });
      }

      if (sentFlag && messageText) {
        await sendTgMessage(t.telegram_chat_id, messageText, { parse_mode: 'Markdown', disable_web_page_preview: true });

        // Уведомить суперадмина тоже
        const adminMsg = daysLeft <= 0
          ? `⏰ Истёк ${typeLabel}: *${t.name}*`
          : `🔔 Напоминание отправлено (${daysLeft}д): *${t.name}*`;
        await sendAdminNotification(adminMsg).catch(() => {});

        // Сохранить флаг
        sub[sentFlag] = true;
        cfg._subscription = sub;
        await db.from('tenants').update({ widget_config: cfg }).eq('id', t.id);
      }
    }
  } catch (err) {
    console.error('Cron checkSubscriptionReminders:', err.message);
  }
}

module.exports = { startCron };
