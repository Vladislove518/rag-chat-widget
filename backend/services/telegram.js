const TelegramBot = require('node-telegram-bot-api');
const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const { sendEmail, staffLeadEmailHtml } = require('./email');
require('dotenv').config();

let bot = null;
let botUsername = null;

const operatorSessions = new Map();
const visitorSockets = new Map();
const operatorWsSockets = new Map(); // tenantId → Set<WebSocket>

// Верификационные коды: code → { tenantId, expiresAt }
const pendingVerifications = new Map();

// Инвайт-коды: code → { tenantId, expiresAt }
const pendingInvites = new Map();

function createVerificationCode(tenantId) {
  const code = require('crypto').randomBytes(16).toString('hex');
  pendingVerifications.set(code, { tenantId, expiresAt: Date.now() + 30 * 60_000 });
  return code;
}

// Очистка просроченных кодов
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of pendingVerifications) { if (v.expiresAt < now) pendingVerifications.delete(k); }
  for (const [k, v] of pendingInvites) { if (v.expiresAt < now) pendingInvites.delete(k); }
}, 60_000);

function createInviteCode(tenantId) {
  const code = require('crypto').randomBytes(16).toString('hex');
  pendingInvites.set(code, { tenantId, expiresAt: Date.now() + 24 * 60 * 60_000 });
  return code;
}

// Получить фото профиля TG
async function getTgPhotoUrl(chatId) {
  if (!bot) return null;
  try {
    const photos = await bot.getUserProfilePhotos(chatId, { limit: 1 });
    if (photos.total_count > 0) {
      const fileId = photos.photos[0][photos.photos[0].length - 1].file_id;
      return await bot.getFileLink(fileId);
    }
  } catch {}
  return null;
}

function getBotUsername() { return botUsername; }

function initBot() {
  if (!process.env.TELEGRAM_BOT_TOKEN) {
    console.warn('⚠️  TELEGRAM_BOT_TOKEN не задан - Telegram отключён');
    return null;
  }

  bot = new TelegramBot(process.env.TELEGRAM_BOT_TOKEN, {
    polling: { interval: 1000, autoStart: true, params: { timeout: 30 } }
  });
  console.log('✅ Telegram бот запущен');

  // Узнаём username бота
  bot.getMe().then(me => {
    botUsername = me.username;
    console.log(`🤖 Бот: @${me.username}`);
  });

  // Логируем ошибки polling, но не запускаем polling вручную -
  // node-telegram-bot-api сам переподключается, а ручной startPolling() создаёт 409 Conflict
  bot.on('polling_error', (err) => {
    if (err.code === 'ETELEGRAM' && err.message.includes('409')) return; // норма при рестарте
    console.error('[Bot] polling_error:', err.code, err.message);
  });

  bot.on('message', async (msg) => {
    const chatId = msg.chat.id.toString();
    const text = msg.text || '';
    try {

    // ── /admin - панель мониторинга (только суперадмин) ──
    if (text === '/admin') {
      const ADMIN_ID = process.env.ADMIN_TG_CHAT_ID;
      const baseUrl = process.env.BASE_URL || 'http://localhost:3001';

      if (!ADMIN_ID) {
        // Первый запуск - показываем chat_id чтобы настроить переменную
        await bot.sendMessage(chatId,
          `⚙️ ADMIN_TG_CHAT_ID не задан в .env\n\nВаш chat_id: ${chatId}\n\nДобавьте в .env на сервере:\nADMIN_TG_CHAT_ID=${chatId}\n\nЗатем перезапустите: pm2 restart convspace --update-env`
        );
        return;
      }

      if (chatId !== ADMIN_ID) {
        // Чужой - тихо игнорируем
        return;
      }

      // Генерируем одноразовый токен
      const { generateAdminToken } = require('../routes/monitoring');
      const token = generateAdminToken();
      const url = `${baseUrl}/monitoring?t=${token}`;
      await bot.sendMessage(chatId,
        `🛡 *Панель мониторинга Convspace*\n\n🔗 ${url}\n\n⏰ Ссылка активна 10 минут`,
        { parse_mode: 'Markdown', disable_web_page_preview: true }
      );
      return;
    }

    // ── /start verify_CODE - верификация аккаунта через бот ──
    if (text.startsWith('/start verify_')) {
      const code = text.slice('/start verify_'.length).trim();
      const db = require('../db');
      const pending = pendingVerifications.get(code);
      if (!pending || pending.expiresAt < Date.now()) {
        await bot.sendMessage(chatId, '❌ Код верификации истёк или недействителен. Запросите новый в личном кабинете.');
        return;
      }
      pendingVerifications.delete(code);
      const { tenantId } = pending;
      const { data: t } = await db.from('tenants').select('widget_config').eq('id', tenantId).single();
      const cfg = t?.widget_config || {};
      cfg.tg_verified = true;
      await db.from('tenants').update({ telegram_chat_id: chatId, widget_config: cfg }).eq('id', tenantId);
      await bot.sendMessage(chatId,
        `✅ *Аккаунт Convspace верифицирован!*\n\n` +
        `Теперь вы будете получать уведомления о новых диалогах и лидах сюда.\n\n` +
        `Команды:\n/stats - статистика\n/start - войти в кабинет`,
        { parse_mode: 'Markdown' }
      );
      // Уведомить оператора WS об изменении
      const operatorSockets = operatorWsSockets.get(tenantId);
      if (operatorSockets) {
        for (const ws of operatorSockets) {
          if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'tg_verified' }));
        }
      }
      return;
    }

    // ── /start join_CODE - принятие приглашения в команду ──
    if (text.startsWith('/start join_')) {
      const code = text.slice('/start join_'.length).trim();
      const db = require('../db');
      const invite = pendingInvites.get(code);
      if (!invite || invite.expiresAt < Date.now()) {
        await bot.sendMessage(chatId, '❌ Ссылка-приглашение истекла или недействительна. Попросите владельца отправить новую.');
        return;
      }
      pendingInvites.delete(code);
      const { tenantId } = invite;

      const { data: tenantData } = await db.from('tenants').select('widget_config, name').eq('id', tenantId).single();
      const cfg = tenantData?.widget_config || {};
      const members = cfg.staff_members || [];

      if (members.find(m => m.telegram_chat_id === chatId)) {
        await bot.sendMessage(chatId, '✅ Вы уже состоите в этой команде!');
      } else {
        const fullName = [msg.from.first_name, msg.from.last_name].filter(Boolean).join(' ');
        const photoUrl = await getTgPhotoUrl(chatId);
        members.push({
          telegram_chat_id: chatId,
          name: fullName || msg.from.username || 'Сотрудник',
          tg_username: msg.from.username || null,
          tg_photo_url: photoUrl,
          role: 'manager',
          joined_at: new Date().toISOString()
        });
        cfg.staff_members = members;
        await db.from('tenants').update({ widget_config: cfg }).eq('id', tenantId);
        await bot.sendMessage(chatId,
          `✅ *Добро пожаловать в команду "${tenantData?.name || 'Convspace'}"!*\n\n` +
          `Теперь вы - менеджер. Напишите /start чтобы войти в кабинет и видеть все диалоги.`,
          { parse_mode: 'Markdown' }
        );
        // Уведомить владельца
        const { data: owner } = await db.from('tenants').select('telegram_chat_id').eq('id', tenantId).single();
        if (owner?.telegram_chat_id && owner.telegram_chat_id !== chatId) {
          await bot.sendMessage(owner.telegram_chat_id,
            `👥 ${fullName || 'Новый сотрудник'} принял(а) ваше приглашение и теперь менеджер!`
          ).catch(() => {});
        }
      }
      return;
    }

    // ── /start - авторизация в личном кабинете ──
    if (text === '/start' || text.startsWith('/start ')) {
      const db = require('../db');
      const { createTgLoginToken } = require('../routes/auth');
      const baseUrl = process.env.BASE_URL || 'http://localhost:3001';

      const fullName = [msg.from.first_name, msg.from.last_name].filter(Boolean).join(' ');
      const photoUrl = await getTgPhotoUrl(chatId);

      // шаг 1: Всегда сначала проверяем владельца - владелец всегда приоритетнее сотрудника
      let { data: ownerTenant } = await db.from('tenants').select('*').eq('telegram_chat_id', chatId).maybeSingle();

      if (ownerTenant) {
        // Обновляем фото и имя при каждом /start
        const cfg = ownerTenant.widget_config || {};
        cfg.tg_verified = true;
        if (photoUrl) cfg.tg_photo_url = photoUrl;
        await db.from('tenants').update({
          name: fullName || ownerTenant.name,
          widget_config: cfg
        }).eq('id', ownerTenant.id);

        const loginToken = await createTgLoginToken(ownerTenant.id, chatId, 'owner');
        const loginUrl = `${baseUrl}/app?login_token=${loginToken}`;
        await bot.sendMessage(chatId,
          `👋 Привет, ${msg.from.first_name || 'друг'}!\n\n` +
          `🔗 Войдите в личный кабинет Convspace:\n${loginUrl}\n\n` +
          `⏰ Ссылка действительна 10 минут.\n\n` +
          `💡 Каждый раз когда нужно войти - просто напишите /start`,
          { disable_web_page_preview: true }
        );
        return;
      }

      // шаг 2: Не владелец - может сотрудник?
      const { data: allTenants } = await db.from('tenants').select('id, name, widget_config').not('widget_config', 'is', null);
      const asMember = allTenants?.find(t => (t.widget_config?.staff_members || []).some(m => m.telegram_chat_id === chatId));

      if (asMember) {
        const loginToken = await createTgLoginToken(asMember.id, chatId, 'manager');
        const loginUrl = `${baseUrl}/app?login_token=${loginToken}`;
        await bot.sendMessage(chatId,
          `👋 Привет!\n\n🔗 Войдите в кабинет команды *${asMember.name}*:\n${loginUrl}\n\n⏰ Ссылка действительна 10 минут.`,
          { disable_web_page_preview: true, parse_mode: 'Markdown' }
        );
        return;
      }

      // шаг 3: Новый пользователь - создаём аккаунт
      const apiKey = 'ak_' + uuidv4().replace(/-/g, '');
      const widgetToken = 'wt_' + uuidv4().replace(/-/g, '');
      const syntheticEmail = `tg_${chatId}@convspace.local`;

      const cfg = { tg_verified: true, tg_photo_url: photoUrl };
      const trialEndsAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
      const { data: newTenant, error } = await db.from('tenants').insert({
        name: fullName || msg.from.username || 'Пользователь',
        email: syntheticEmail,
        password_hash: '',
        telegram_chat_id: chatId,
        api_key: apiKey,
        widget_token: widgetToken,
        widget_config: cfg,
        messages_limit: 2000,
        trial_ends_at: trialEndsAt,
        messages_used: 0
      }).select('*').single();

      if (error) {
        console.error('Ошибка создания тенанта:', error);
        await bot.sendMessage(chatId, '❌ Ошибка создания аккаунта. Попробуйте позже.');
        return;
      }
      console.log(`✅ Новый аккаунт: ${fullName} (${chatId})`);

      const loginToken = await createTgLoginToken(newTenant.id, chatId, 'owner');
      const loginUrl = `${baseUrl}/app?login_token=${loginToken}`;
      await bot.sendMessage(chatId,
        `👋 Привет, ${msg.from.first_name || 'друг'}!\n\n` +
        `✅ Аккаунт создан!\n🔗 Войдите в личный кабинет Convspace:\n${loginUrl}\n\n` +
        `⏰ Ссылка действительна 10 минут.\n\n` +
        `💡 Каждый раз когда нужно войти - просто напишите /start`,
        { disable_web_page_preview: true }
      );
      return;
    }

    // ── /stats - краткая статистика ──
    if (text === '/stats') {
      const db = require('../db');
      const { data: tenant } = await db.from('tenants')
        .select('messages_used, messages_limit, name').eq('telegram_chat_id', chatId).maybeSingle();
      if (!tenant) { await bot.sendMessage(chatId, '❌ Аккаунт не найден. Напишите /start'); return; }

      const { count } = await db.from('conversations')
        .select('*', { count: 'exact', head: true }).eq('tenant_id', (await db.from('tenants').select('id').eq('telegram_chat_id', chatId).single()).data?.id);

      await bot.sendMessage(chatId,
        `📊 *Статистика ${tenant.name}*\n\n` +
        `💬 Использовано: ${tenant.messages_used} / ${tenant.messages_limit}\n` +
        `📁 Всего диалогов: ${count || 0}`,
        { parse_mode: 'Markdown' }
      );
      return;
    }

    // ── Ответ оператора посетителю ──
    if (!text || text.startsWith('/')) return;
    const conversationId = operatorSessions.get(chatId);
    if (!conversationId) return;

    const ws = visitorSockets.get(conversationId);
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify({ type: 'message', role: 'operator', content: text, timestamp: new Date().toISOString() }));
    }

    const db = require('../db');
    await db.from('messages').insert({ conversation_id: conversationId, role: 'operator', content: text });
    } catch (err) {
      console.error('[Bot] Ошибка обработки сообщения от', chatId, ':', err.message);
      try { await bot.sendMessage(chatId, '❌ Произошла ошибка. Попробуйте ещё раз.'); } catch {}
    }
  });

  return bot;
}

// Уведомить оператора (handoff)
async function notifyOperator({ telegramChatId, conversationId, visitorMessage, pageUrl, utmSource, visitorName }) {
  if (!bot || !telegramChatId) return;
  operatorSessions.set(telegramChatId.toString(), conversationId);
  const nameLabel = visitorName ? ` от ${visitorName}` : ' от пользователя';
  const utmInfo = utmSource ? `\n📎 Источник: ${utmSource}` : '';
  const pageInfo = pageUrl ? `\n🔗 ${pageUrl}` : '';
  const safeMsg = visitorMessage.replace(/[_*[\]`]/g, '\\$&');
  await bot.sendMessage(telegramChatId,
    `💬 Сообщение${nameLabel}:\n${safeMsg}${pageInfo}${utmInfo}\n\nОтвечайте прямо в этот чат.`
  );
}

// Уведомить оператора о сообщении в активном диалоге
async function sendMessageToOperator({ telegramChatId, message }) {
  if (!bot || !telegramChatId) return;
  await bot.sendMessage(telegramChatId, `👤 ${message}`);
}

// Уведомление о новом лиде (личный чат, канал лидов и сотрудники)
async function notifyLead({ telegramChatId, leadsChatId, staffMembers, leadTemplate, name, email, phone, pageUrl, utmSource, utmMedium, utmCampaign, conversationId }) {
  if (!bot) return;

  // Загружаем диалог если нужна переменная {dialog}
  let dialogText = '';
  if (leadTemplate?.includes('{dialog}') && conversationId) {
    const db = require('../db');
    const { data: msgs } = await db.from('messages')
      .select('role, content')
      .eq('conversation_id', conversationId)
      .not('role', 'eq', 'follow_up')
      .order('created_at')
      .limit(20);
    if (msgs?.length) {
      let raw = msgs.map(m => `${m.role === 'user' ? '👤' : '🤖'} ${m.content}`).join('\n');
      if (raw.length > 2000) raw = raw.slice(0, 2000) + '...';
      dialogText = raw;
    }
  }

  let text;
  if (leadTemplate) {
    text = leadTemplate
      .replace(/\{name\}/g, name || '-')
      .replace(/\{email\}/g, email || '-')
      .replace(/\{phone\}/g, phone || '-')
      .replace(/\{page\}/g, pageUrl || '-')
      .replace(/\{utm_source\}/g, utmSource || '-')
      .replace(/\{utm_medium\}/g, utmMedium || '-')
      .replace(/\{utm_campaign\}/g, utmCampaign || '-')
      .replace(/\{dialog\}/g, dialogText || '-');
  } else {
    const lines = ['🎯 Новый лид!'];
    if (email) lines.push(`Email: ${email}`);
    if (phone) lines.push(`Тел: ${phone}`);
    if (pageUrl) lines.push(`Страница: ${pageUrl}`);
    if (utmSource) lines.push(`Источник: ${utmSource}`);
    if (utmMedium) lines.push(`Канал: ${utmMedium}`);
    if (utmCampaign) lines.push(`Кампания: ${utmCampaign}`);
    text = lines.join('\n');
  }

  const sent = new Set();

  const sendTo = async (chatId) => {
    if (!chatId || sent.has(chatId.toString())) return;
    sent.add(chatId.toString());
    await bot.sendMessage(chatId, text).catch(() => {});
  };

  // Если задан канал лидов - только в него, личка не дублируется
  if (leadsChatId) {
    await sendTo(leadsChatId);
  } else {
    await sendTo(telegramChatId);
  }

  // Уведомить всех сотрудников (TG + email)
  for (const s of (staffMembers || [])) {
    if (s.telegram_chat_id) await sendTo(s.telegram_chat_id);
    if (s.email) {
      sendEmail({
        to: s.email,
        subject: `🎯 Новый лид${name ? ': ' + name : ''}`,
        html: staffLeadEmailHtml({ name, email, phone, pageUrl, utmSource, staffName: s.name })
      }).catch(() => {});
    }
  }
}

// Системное уведомление (ошибки, лимит, etc)
async function notifySystem({ telegramChatId, message }) {
  if (!bot || !telegramChatId) return;
  await bot.sendMessage(telegramChatId, `⚙️ ${message}`).catch(() => {});
}

function registerVisitorSocket(conversationId, ws) { visitorSockets.set(conversationId, ws); }
function removeVisitorSocket(conversationId) { visitorSockets.delete(conversationId); }
function getVisitorSocket(conversationId) { return visitorSockets.get(conversationId); }

// Operator WebSocket management
function registerOperatorSocket(tenantId, ws) {
  if (!operatorWsSockets.has(tenantId)) operatorWsSockets.set(tenantId, new Set());
  operatorWsSockets.get(tenantId).add(ws);
}
function removeOperatorSocket(tenantId, ws) {
  operatorWsSockets.get(tenantId)?.delete(ws);
}
function pushToOperators(tenantId, data) {
  const sockets = operatorWsSockets.get(tenantId);
  if (!sockets) return;
  const payload = JSON.stringify(data);
  for (const ws of sockets) {
    if (ws.readyState === 1) ws.send(payload);
  }
}

// Отправить сообщение суперадмину (для мониторинга)
async function sendAdminNotification(text, opts = {}) {
  const adminId = process.env.ADMIN_TG_CHAT_ID;
  if (!bot || !adminId) return;
  // Без parse_mode - в ошибках могут быть _ которые сломают Markdown
  await bot.sendMessage(adminId, text, opts).catch(() => {});
}

// Отправить сообщение любому chat_id
async function sendTgMessage(chatId, text, opts = {}) {
  if (!bot) return;
  await bot.sendMessage(chatId, text, opts).catch(() => {});
}

module.exports = {
  initBot,
  getBotUsername,
  notifyOperator,
  notifyLead,
  notifySystem,
  sendMessageToOperator,
  sendAdminNotification,
  sendTgMessage,
  registerVisitorSocket,
  removeVisitorSocket,
  getVisitorSocket,
  registerOperatorSocket,
  removeOperatorSocket,
  pushToOperators,
  createVerificationCode,
  createInviteCode
};
