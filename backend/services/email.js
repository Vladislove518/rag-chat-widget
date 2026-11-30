// Email через Resend.com - бесплатно 100 писем/день
// Добавить в .env: RESEND_API_KEY=re_xxxxx и EMAIL_FROM=noreply@yourdomain.ru

const BRAND = 'Convspace';
const BRAND_COLOR = '#2563eb';
const BRAND_URL = process.env.BASE_URL || 'https://convspace.ru';

async function sendEmail({ to, subject, html }) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || !to) return;
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM || `${BRAND} <notifications@convspace.ru>`,
        to: [to],
        subject,
        html
      })
    });
    if (!res.ok) console.error('Email ошибка:', await res.text());
    return res.ok;
  } catch (e) {
    console.error('Email отправка:', e.message);
    return false;
  }
}

// Базовый шаблон письма
function baseEmail({ headerColor = BRAND_COLOR, headerEmoji, headerTitle, headerSub, body, footer }) {
  return `
<!DOCTYPE html>
<html lang="ru">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:20px;background:#f0f4f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
  <div style="max-width:500px;margin:0 auto">
    <div style="background:${headerColor};padding:28px;border-radius:14px 14px 0 0;text-align:center">
      ${headerEmoji ? `<div style="font-size:40px;margin-bottom:8px">${headerEmoji}</div>` : ''}
      <h2 style="color:#fff;margin:0;font-size:20px;font-weight:700">${headerTitle}</h2>
      ${headerSub ? `<p style="color:rgba(255,255,255,0.8);margin:6px 0 0;font-size:14px">${headerSub}</p>` : ''}
    </div>
    <div style="background:#fff;padding:28px;border:1px solid #e2e8f0;border-top:0;border-radius:0 0 14px 14px">
      ${body}
      <div style="margin-top:24px;padding-top:16px;border-top:1px solid #e2e8f0;font-size:12px;color:#94a3b8;text-align:center">
        ${footer || `<strong>${BRAND}</strong> - AI-консультант для вашего сайта`}
        <br><a href="${BRAND_URL}" style="color:#2563eb;text-decoration:none">${BRAND_URL}</a>
      </div>
    </div>
  </div>
</body>
</html>`;
}

// Новый лид (владелец)
function leadEmailHtml({ name, email, phone, pageUrl, utmSource }) {
  const rows = [
    name && `<tr><td style="padding:8px 0;color:#64748b;font-size:14px;width:100px">Имя</td><td style="padding:8px 0;font-size:14px;font-weight:600">${name}</td></tr>`,
    email && `<tr><td style="padding:8px 0;color:#64748b;font-size:14px">Email</td><td style="padding:8px 0;font-size:14px"><a href="mailto:${email}" style="color:#2563eb">${email}</a></td></tr>`,
    phone && `<tr><td style="padding:8px 0;color:#64748b;font-size:14px">Телефон</td><td style="padding:8px 0;font-size:14px;font-weight:600">${phone}</td></tr>`,
    pageUrl && `<tr><td style="padding:8px 0;color:#64748b;font-size:14px">Страница</td><td style="padding:8px 0;font-size:13px">${pageUrl}</td></tr>`,
    utmSource && `<tr><td style="padding:8px 0;color:#64748b;font-size:14px">Источник</td><td style="padding:8px 0;font-size:13px">${utmSource}</td></tr>`,
  ].filter(Boolean).join('');
  return baseEmail({
    headerEmoji: '🎯',
    headerTitle: 'Новый лид!',
    headerSub: name ? `Клиент: ${name}` : 'Посетитель оставил контакт',
    body: `<table style="width:100%;border-collapse:collapse">${rows}</table>`
  });
}

// Новый лид (сотрудник)
function staffLeadEmailHtml({ name, email, phone, pageUrl, utmSource, staffName }) {
  const rows = [
    name && `<tr><td style="padding:8px 0;color:#64748b;font-size:14px;width:100px">Имя</td><td style="padding:8px 0;font-size:14px;font-weight:600">${name}</td></tr>`,
    email && `<tr><td style="padding:8px 0;color:#64748b;font-size:14px">Email</td><td style="padding:8px 0;font-size:14px"><a href="mailto:${email}" style="color:#16a34a">${email}</a></td></tr>`,
    phone && `<tr><td style="padding:8px 0;color:#64748b;font-size:14px">Телефон</td><td style="padding:8px 0;font-size:14px;font-weight:600">${phone}</td></tr>`,
    pageUrl && `<tr><td style="padding:8px 0;color:#64748b;font-size:14px">Страница</td><td style="padding:8px 0;font-size:13px">${pageUrl}</td></tr>`,
    utmSource && `<tr><td style="padding:8px 0;color:#64748b;font-size:14px">Источник</td><td style="padding:8px 0;font-size:13px">${utmSource}</td></tr>`,
  ].filter(Boolean).join('');
  return baseEmail({
    headerColor: '#16a34a',
    headerEmoji: '🎯',
    headerTitle: 'Новый лид для вас!',
    headerSub: staffName ? `Здравствуйте, ${staffName}!` : undefined,
    body: `<table style="width:100%;border-collapse:collapse">${rows}</table>`
  });
}

// Приветственное письмо после регистрации
function welcomeEmailHtml({ name, widgetToken, dashboardUrl }) {
  return baseEmail({
    headerEmoji: '🚀',
    headerTitle: `Добро пожаловать в ${BRAND}!`,
    headerSub: 'Ваш AI-консультант готов к работе',
    body: `
      <p style="font-size:15px;color:#1e293b;margin-bottom:20px">Привет${name ? `, ${name}` : ''}! 👋</p>
      <p style="font-size:14px;color:#475569;line-height:1.7;margin-bottom:20px">
        Ваш аккаунт создан. У вас есть <strong>3 дня бесплатного</strong> доступа ко всем функциям.
      </p>
      <div style="background:#f0f4ff;border-radius:12px;padding:16px;margin-bottom:20px">
        <div style="font-size:13px;font-weight:600;color:#2563eb;margin-bottom:8px">Быстрый старт:</div>
        <ol style="font-size:14px;color:#475569;margin:0;padding-left:20px;line-height:2">
          <li>Зайдите в <strong>Настройки</strong> - настройте бота</li>
          <li>Загрузите <strong>Базу знаний</strong> - прайс, FAQ</li>
          <li>Скопируйте <strong>код виджета</strong> на сайт</li>
          <li>Подключите <strong>Telegram</strong> - получайте лиды мгновенно</li>
        </ol>
      </div>
      <a href="${dashboardUrl || BRAND_URL}" style="display:block;background:#2563eb;color:#fff;text-decoration:none;text-align:center;padding:14px;border-radius:10px;font-size:15px;font-weight:600">Перейти в личный кабинет →</a>
    `
  });
}

// Сброс пароля
function passwordResetEmailHtml({ name, resetUrl }) {
  return baseEmail({
    headerEmoji: '🔐',
    headerTitle: 'Сброс пароля',
    headerSub: 'Ссылка действует 30 минут',
    body: `
      <p style="font-size:15px;color:#1e293b;margin-bottom:16px">Привет${name ? `, ${name}` : ''}!</p>
      <p style="font-size:14px;color:#475569;line-height:1.7;margin-bottom:20px">
        Мы получили запрос на сброс пароля вашего аккаунта ${BRAND}. Если это были не вы - просто проигнорируйте это письмо.
      </p>
      <a href="${resetUrl}" style="display:block;background:#2563eb;color:#fff;text-decoration:none;text-align:center;padding:14px;border-radius:10px;font-size:15px;font-weight:600;margin-bottom:16px">Сбросить пароль →</a>
      <p style="font-size:12px;color:#94a3b8;text-align:center">Ссылка действует 30 минут</p>
    `
  });
}

// Триал заканчивается
function trialEndingEmailHtml({ name, daysLeft, dashboardUrl }) {
  return baseEmail({
    headerColor: '#ea580c',
    headerEmoji: '⏰',
    headerTitle: `Осталось ${daysLeft} ${daysLeft === 1 ? 'день' : 'дня'}!`,
    headerSub: 'Ваш пробный период заканчивается',
    body: `
      <p style="font-size:15px;color:#1e293b;margin-bottom:16px">Привет${name ? `, ${name}` : ''}!</p>
      <p style="font-size:14px;color:#475569;line-height:1.7;margin-bottom:20px">
        Ваш бесплатный пробный период заканчивается через <strong>${daysLeft} ${daysLeft === 1 ? 'день' : 'дня'}</strong>.
        После окончания виджет перестанет отвечать клиентам.
      </p>
      <div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:10px;padding:16px;margin-bottom:20px">
        <div style="font-size:14px;color:#9a3412;font-weight:600">Тариф Стандарт - 3 500 ₽/мес</div>
        <ul style="font-size:13px;color:#7c2d12;margin:8px 0 0;padding-left:16px;line-height:1.8">
          <li>2 000 сообщений в месяц</li>
          <li>База знаний, интеграции</li>
          <li>Telegram + Email уведомления</li>
        </ul>
      </div>
      <a href="${dashboardUrl || BRAND_URL + '/billing'}" style="display:block;background:#ea580c;color:#fff;text-decoration:none;text-align:center;padding:14px;border-radius:10px;font-size:15px;font-weight:600">Продолжить использование →</a>
    `
  });
}

// Лимит исчерпан
function limitExhaustedEmailHtml({ name, dashboardUrl }) {
  return baseEmail({
    headerColor: '#dc2626',
    headerEmoji: '🚨',
    headerTitle: 'Лимит сообщений исчерпан',
    headerSub: 'Виджет временно не отвечает клиентам',
    body: `
      <p style="font-size:15px;color:#1e293b;margin-bottom:16px">Привет${name ? `, ${name}` : ''}!</p>
      <p style="font-size:14px;color:#475569;line-height:1.7;margin-bottom:20px">
        Вы использовали все сообщения на этот месяц. Ваш виджет сейчас не отвечает посетителям сайта.
      </p>
      <a href="${dashboardUrl || BRAND_URL + '/billing'}" style="display:block;background:#dc2626;color:#fff;text-decoration:none;text-align:center;padding:14px;border-radius:10px;font-size:15px;font-weight:600;margin-bottom:16px">Пополнить лимит →</a>
      <p style="font-size:12px;color:#94a3b8;text-align:center">Напишите нам - поможем быстро</p>
    `
  });
}

// Еженедельный отчёт
function weeklyReportEmailHtml({ name, conversations, leads, aiMessages, topUtm, dashboardUrl }) {
  return baseEmail({
    headerEmoji: '📊',
    headerTitle: 'Ваш отчёт за неделю',
    headerSub: `${BRAND} - итоги 7 дней`,
    body: `
      <p style="font-size:15px;color:#1e293b;margin-bottom:20px">Привет${name ? `, ${name}` : ''}! Вот что произошло за последние 7 дней:</p>
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;margin-bottom:20px">
        <div style="text-align:center;background:#f0f4ff;border-radius:10px;padding:16px">
          <div style="font-size:28px;font-weight:700;color:#2563eb">${conversations}</div>
          <div style="font-size:12px;color:#64748b;margin-top:4px">Диалогов</div>
        </div>
        <div style="text-align:center;background:#f0fdf4;border-radius:10px;padding:16px">
          <div style="font-size:28px;font-weight:700;color:#16a34a">${leads}</div>
          <div style="font-size:12px;color:#64748b;margin-top:4px">Лидов</div>
        </div>
        <div style="text-align:center;background:#fff7ed;border-radius:10px;padding:16px">
          <div style="font-size:28px;font-weight:700;color:#ea580c">${aiMessages}</div>
          <div style="font-size:12px;color:#64748b;margin-top:4px">AI-ответов</div>
        </div>
      </div>
      ${topUtm ? `<div style="background:#f8fafc;border-radius:10px;padding:14px;margin-bottom:20px;font-size:13px;color:#475569">🏆 Лучший источник трафика: <strong>${topUtm}</strong></div>` : ''}
      <a href="${dashboardUrl || BRAND_URL}" style="display:block;background:#2563eb;color:#fff;text-decoration:none;text-align:center;padding:12px;border-radius:10px;font-size:14px;font-weight:600">Открыть детальную аналитику →</a>
    `
  });
}

// 0 диалогов - напоминание
function noDialogsEmailHtml({ name, dashboardUrl }) {
  return baseEmail({
    headerColor: '#7c3aed',
    headerEmoji: '💤',
    headerTitle: 'Виджет не получал сообщений',
    headerSub: 'За последние 7 дней - 0 диалогов',
    body: `
      <p style="font-size:15px;color:#1e293b;margin-bottom:16px">Привет${name ? `, ${name}` : ''}!</p>
      <p style="font-size:14px;color:#475569;line-height:1.7;margin-bottom:20px">
        За последнюю неделю ваш виджет не получил ни одного сообщения. Возможные причины:
      </p>
      <ul style="font-size:14px;color:#475569;line-height:2;margin-bottom:20px;padding-left:20px">
        <li>Виджет не установлен на сайт</li>
        <li>Посетителей мало - попробуйте рекламу</li>
        <li>Виджет не видно - проверьте настройки позиции</li>
      </ul>
      <a href="${dashboardUrl || BRAND_URL + '/install'}" style="display:block;background:#7c3aed;color:#fff;text-decoration:none;text-align:center;padding:14px;border-radius:10px;font-size:15px;font-weight:600">Проверить установку →</a>
    `
  });
}

// Реферальный бонус
function referralBonusEmailHtml({ name, referredName, bonusMessages, dashboardUrl }) {
  return baseEmail({
    headerColor: '#16a34a',
    headerEmoji: '🎁',
    headerTitle: 'Вы получили бонус!',
    headerSub: `+${bonusMessages} сообщений на счёт`,
    body: `
      <p style="font-size:15px;color:#1e293b;margin-bottom:16px">Привет${name ? `, ${name}` : ''}!</p>
      <p style="font-size:14px;color:#475569;line-height:1.7;margin-bottom:20px">
        ${referredName ? `<strong>${referredName}</strong> зарегистрировался` : 'Новый пользователь зарегистрировался'} по вашей реферальной ссылке.
        Мы зачислили вам <strong>+${bonusMessages} сообщений</strong>!
      </p>
      <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:16px;text-align:center;margin-bottom:20px">
        <div style="font-size:32px;font-weight:700;color:#16a34a">+${bonusMessages}</div>
        <div style="font-size:13px;color:#166534">сообщений добавлено</div>
      </div>
      <a href="${dashboardUrl || BRAND_URL}" style="display:block;background:#16a34a;color:#fff;text-decoration:none;text-align:center;padding:12px;border-radius:10px;font-size:14px;font-weight:600">Открыть кабинет →</a>
    `
  });
}

module.exports = {
  sendEmail,
  leadEmailHtml,
  staffLeadEmailHtml,
  welcomeEmailHtml,
  passwordResetEmailHtml,
  trialEndingEmailHtml,
  limitExhaustedEmailHtml,
  weeklyReportEmailHtml,
  noDialogsEmailHtml,
  referralBonusEmailHtml
};
