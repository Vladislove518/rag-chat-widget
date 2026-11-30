const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const db = require('../db');
const { getChatResponse } = require('../services/openai');
const { searchContext } = require('../services/vectorStore');
const telegramService = require('../services/telegram');
const { sendEmail, leadEmailHtml } = require('../services/email');
const { sendLeadToBitrix24, sendLeadToAmoCRM } = require('./integrations');
const { requireAuth } = require('../middleware/auth');

// Ожидающие уведомления оператора в TG: conversationId → timerId
const pendingOperatorNotifications = new Map();

// Запланировать уведомление оператора в TG с задержкой (cfg.operator_notify_delay минут, по умолч. 10)
function scheduleOperatorNotify({ cfg, telegramChatId, conversationId, visitorMessage, pageUrl, utmSource, visitorName }) {
  if (!telegramChatId) return;
  if (pendingOperatorNotifications.has(conversationId)) {
    clearTimeout(pendingOperatorNotifications.get(conversationId));
  }
  const delayMin = typeof cfg?.operator_notify_delay === 'number' ? cfg.operator_notify_delay : 10;
  const delayMs = delayMin * 60 * 1000;
  if (delayMs === 0) {
    telegramService.notifyOperator({ telegramChatId, conversationId, visitorMessage, pageUrl, utmSource, visitorName });
    return;
  }
  const timer = setTimeout(async () => {
    pendingOperatorNotifications.delete(conversationId);
    try {
      const { data: last } = await db.from('messages').select('role').eq('conversation_id', conversationId).order('created_at', { ascending: false }).limit(1);
      if (last?.[0]?.role !== 'operator') {
        telegramService.notifyOperator({ telegramChatId, conversationId, visitorMessage, pageUrl, utmSource, visitorName });
      }
    } catch {
      telegramService.notifyOperator({ telegramChatId, conversationId, visitorMessage, pageUrl, utmSource, visitorName });
    }
  }, delayMs);
  pendingOperatorNotifications.set(conversationId, timer);
}

// Отменить отложенное уведомление (оператор ответил раньше)
function cancelOperatorNotify(conversationId) {
  if (pendingOperatorNotifications.has(conversationId)) {
    clearTimeout(pendingOperatorNotifications.get(conversationId));
    pendingOperatorNotifications.delete(conversationId);
  }
}

// Автозахват телефона/email из текста сообщения
async function tryAutoCapture(tenant, conversation, text, { capturePhone, captureEmail }) {
  const phoneMatch = capturePhone ? text.match(/(?:\+?[78])?[\s\-]?\(?(\d{3})\)?[\s\-]?\d{3}[\s\-]?\d{2}[\s\-]?\d{2}/) : null;
  const emailMatch = captureEmail ? text.match(/[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/) : null;
  if (!phoneMatch && !emailMatch) return;
  const { data: cur } = await db.from('conversations')
    .select('visitor_phone, visitor_email, visitor_name, page_url, utm_source, utm_medium, utm_campaign')
    .eq('id', conversation.id).single();
  if (cur?.visitor_phone || cur?.visitor_email) return;
  const phone = phoneMatch ? phoneMatch[0].replace(/[\s\-\(\)]/g, '') : null;
  const email = emailMatch ? emailMatch[0] : null;
  const updates = {};
  if (phone) updates.visitor_phone = phone;
  if (email) updates.visitor_email = email;
  await db.from('conversations').update(updates).eq('id', conversation.id);
  const cfg2 = tenant.widget_config || {};
  const integrations = cfg2.integrations || {};
  const leadPayload = {
    name: cur?.visitor_name || null, email, phone,
    pageUrl: cur?.page_url || conversation.page_url,
    utmSource: cur?.utm_source || conversation.utm_source || '',
    utmMedium: cur?.utm_medium || conversation.utm_medium || '',
    utmCampaign: cur?.utm_campaign || conversation.utm_campaign || ''
  };
  telegramService.notifyLead({
    telegramChatId: tenant.telegram_chat_id || null,
    leadsChatId: integrations.telegram_leads_chat_id || null,
    staffMembers: cfg2.staff_members || [],
    leadTemplate: integrations.tg_lead_template || null,
    ...leadPayload, conversationId: conversation.id
  }).catch(() => {});
  if (cfg2.notification_email) {
    sendEmail({ to: cfg2.notification_email, subject: `🎯 Новый лид${leadPayload.name ? ': ' + leadPayload.name : ''}`, html: leadEmailHtml(leadPayload) }).catch(() => {});
  }
  if (cfg2.integrations?._bitrix24_oauth?.access_token) {
    const { pushLead: b24Push } = require('../services/bitrix24');
    b24Push(tenant.id, leadPayload).catch(() => {});
  } else if (integrations.bitrix24_webhook) {
    sendLeadToBitrix24({ webhookUrl: integrations.bitrix24_webhook, ...leadPayload }).catch(() => {});
  }
  if (integrations.amocrm_subdomain && integrations.amocrm_token) {
    sendLeadToAmoCRM({ subdomain: integrations.amocrm_subdomain, accessToken: integrations.amocrm_token, ...leadPayload }).catch(() => {});
  }
}

async function handleWebSocket(ws, req) {
  const url = new URL(req.url, 'http://localhost');
  const widgetToken = url.searchParams.get('token');
  const visitorId = url.searchParams.get('visitor') || uuidv4();

  // Искать сначала тенанта, затем компанию по widget_token (обратная совместимость)
  let tenant = null;
  let company = null;

  const { data: tenantByToken } = await db.from('tenants').select('*').eq('widget_token', widgetToken).maybeSingle();
  if (tenantByToken) {
    tenant = tenantByToken;
    const { data: comp } = await db.from('companies').select('*').eq('widget_token', widgetToken).maybeSingle();
    company = comp;
  } else {
    const { data: comp } = await db.from('companies').select('*').eq('widget_token', widgetToken).maybeSingle();
    if (comp) {
      company = comp;
      const { data: ownerTenant } = await db.from('tenants').select('*').eq('id', comp.owner_id).maybeSingle();
      tenant = ownerTenant;
    }
  }

  if (!tenant) { ws.close(4001, 'Неверный токен'); return; }

  // Настройки берём из компании если есть, иначе из тенанта
  const effectiveCfg = company?.widget_config || tenant.widget_config || {};

  // Найти или создать диалог
  let conversation;
  let convQuery = db.from('conversations').select('*').eq('visitor_id', visitorId).eq('status', 'active');
  if (company) {
    convQuery = convQuery.eq('company_id', company.id);
  } else {
    convQuery = convQuery.eq('tenant_id', tenant.id);
  }
  const { data: existing } = await convQuery.order('created_at', { ascending: false }).limit(1).maybeSingle();

  if (existing) {
    conversation = existing;
  } else {
    const newConv = { tenant_id: tenant.id, visitor_id: visitorId };
    if (company) newConv.company_id = company.id;
    const { data: created } = await db.from('conversations').insert(newConv).select().single();
    conversation = created;
  }

  if (!conversation) { ws.close(4000, 'Ошибка создания диалога'); return; }

  telegramService.registerVisitorSocket(conversation.id, ws);

  // Отправить историю при подключении
  const { data: history } = await db.from('messages')
    .select('role, content, created_at').eq('conversation_id', conversation.id)
    .order('created_at').limit(50);

  const safeConfig = { ...effectiveCfg };
  delete safeConfig.integrations; // не отправляем токены/вебхуки в виджет
  ws.send(JSON.stringify({
    type: 'history',
    messages: history || [],
    visitorId,
    conversationId: conversation.id,
    widgetConfig: safeConfig
  }));

  // Rate limiting для WebSocket: не более 30 сообщений в минуту
  const wsMessageTimes = [];
  ws.on('message', async (raw) => {
    const now = Date.now();
    wsMessageTimes.push(now);
    const windowStart = now - 60_000;
    while (wsMessageTimes.length && wsMessageTimes[0] < windowStart) wsMessageTimes.shift();
    if (wsMessageTimes.length > 30) {
      ws.send(JSON.stringify({ type: 'error', message: 'Слишком много сообщений, подождите.' }));
      return;
    }

    let data;
    try { data = JSON.parse(raw); } catch { return; }

    // Обновить UTM при первом сообщении (только ненулевые значения)
    if (data.utm || data.pageUrl) {
      const utmUpdate = {};
      if (data.utm?.source) utmUpdate.utm_source = data.utm.source;
      if (data.utm?.medium) utmUpdate.utm_medium = data.utm.medium;
      if (data.utm?.campaign) utmUpdate.utm_campaign = data.utm.campaign;
      if (data.utm?.content) utmUpdate.utm_content = data.utm.content;
      if (data.utm?.term) utmUpdate.utm_term = data.utm.term;
      if (data.pageUrl) utmUpdate.page_url = data.pageUrl;
      if (data.referrer) utmUpdate.referrer = data.referrer;
      if (Object.keys(utmUpdate).length) {
        await db.from('conversations').update(utmUpdate).eq('id', conversation.id);
        Object.assign(conversation, utmUpdate); // синхронизируем локальный объект
      }
    }

    // Сохранение контактов из формы виджета
    if (data.type === 'contacts') {
      const { name, email, phone } = data;
      await db.from('conversations').update({
        visitor_name: name || null,
        visitor_email: email || null,
        visitor_phone: phone || null
      }).eq('id', conversation.id);

      const cfg2 = effectiveCfg;
      const integrations = cfg2.integrations || {};
      const leadPayload = {
        name, email, phone,
        pageUrl: conversation.page_url,
        utmSource: conversation.utm_source || '',
        utmMedium: conversation.utm_medium || '',
        utmCampaign: conversation.utm_campaign || ''
      };

      // Telegram - личный чат + канал лидов + сотрудники
      telegramService.notifyLead({
        telegramChatId: tenant.telegram_chat_id || null,
        leadsChatId: integrations.telegram_leads_chat_id || null,
        staffMembers: cfg2.staff_members || [],
        leadTemplate: integrations.tg_lead_template || null,
        ...leadPayload, conversationId: conversation.id
      }).catch(() => {});

      // Email уведомление
      if (cfg2.notification_email) {
        sendEmail({
          to: cfg2.notification_email,
          subject: `🎯 Новый лид${name ? ': ' + name : ''}`,
          html: leadEmailHtml(leadPayload)
        }).catch(() => {});
      }

      // Bitrix24 - OAuth (приоритет) или старый webhook
      if (cfg2.integrations?._bitrix24_oauth?.access_token) {
        const { pushLead: b24Push } = require('../services/bitrix24');
        b24Push(tenant.id, leadPayload).catch(e => console.error('Bitrix24 OAuth push:', e.message));
      } else if (integrations.bitrix24_webhook) {
        sendLeadToBitrix24({ webhookUrl: integrations.bitrix24_webhook, ...leadPayload }).catch(() => {});
      }

      // AmoCRM
      if (integrations.amocrm_subdomain && integrations.amocrm_token) {
        sendLeadToAmoCRM({ subdomain: integrations.amocrm_subdomain, accessToken: integrations.amocrm_token, ...leadPayload }).catch(() => {});
      }

      // Google Sheets / вебхук
      if (integrations.webhook_url) {
        fetch(integrations.webhook_url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ event: 'new_lead', timestamp: new Date().toISOString(), conversation_id: conversation.id, name: name || '', email: email || '', phone: phone || '', page_url: conversation.page_url || '', utm_source: conversation.utm_source || '', utm_medium: conversation.utm_medium || '', utm_campaign: conversation.utm_campaign || '' })
        }).catch(() => {});
      }

      ws.send(JSON.stringify({ type: 'contacts_saved' }));
      return;
    }

    // Оценка диалога (👍/👎)
    if (data.type === 'rating') {
      const value = data.value === 1 ? 1 : -1;
      await db.from('conversations').update({ rating: value }).eq('id', conversation.id);
      ws.send(JSON.stringify({ type: 'rating_saved' }));
      return;
    }

    if (data.type !== 'message' || !data.content?.trim()) return;
    const userMessage = data.content.trim();

    // Сразу показываем typing - пользователь видит реакцию немедленно
    ws.send(JSON.stringify({ type: 'typing', value: true }));

    // Сохранить сообщение пользователя
    await db.from('messages').insert({ conversation_id: conversation.id, role: 'user', content: userMessage });

    const cfg = effectiveCfg;

    // Уведомление о новом диалоге (только при первом сообщении)
    if (cfg.notification_email) {
      db.from('messages').select('*', { count: 'exact', head: true }).eq('conversation_id', conversation.id).then(({ count }) => {
        if (count === 1) {
          let host = 'сайт'; try { host = new URL(conversation.page_url || '').hostname; } catch {}
          const html = `<div style="font-family:sans-serif;max-width:480px;margin:0 auto;padding:24px;background:#f8fafc;border-radius:12px">
            <h2 style="margin:0 0 8px;color:#1e293b">💬 Новый диалог</h2>
            <p style="margin:0 0 16px;color:#64748b;font-size:14px">На вашем сайте начался новый диалог</p>
            <div style="background:#fff;border-radius:8px;padding:16px;border:1px solid #e2e8f0;font-size:14px;line-height:1.7">
              <b>Страница:</b> ${conversation.page_url || '-'}<br>
              <b>Сообщение:</b> <em>${userMessage}</em>
              ${conversation.utm_source ? `<br><b>Источник:</b> ${conversation.utm_source}` : ''}
            </div>
          </div>`;
          sendEmail({ to: cfg.notification_email, subject: `💬 Новый диалог - ${host}`, html }).catch(() => {});
        }
      }).catch(() => {});
    }

    // Автозахват телефона/email если включён
    if (cfg.auto_capture_phone || cfg.auto_capture_email) {
      tryAutoCapture(tenant, conversation, userMessage, { capturePhone: !!cfg.auto_capture_phone, captureEmail: !!cfg.auto_capture_email }).catch(() => {});
    }

    // Push оператору в реальном времени
    telegramService.pushToOperators(tenant.id, {
      type: 'visitor_message',
      conversationId: conversation.id,
      content: userMessage,
      role: 'user',
      timestamp: new Date().toISOString(),
      contactName: conversation.visitor_name,
      pageUrl: conversation.page_url
    });

    // Проверить режим оператора
    const { data: conv } = await db.from('conversations')
      .select('operator_mode, status').eq('id', conversation.id).single();

    if (conv?.operator_mode && tenant.telegram_chat_id) {
      scheduleOperatorNotify({ cfg, telegramChatId: tenant.telegram_chat_id, conversationId: conversation.id, visitorMessage: userMessage, pageUrl: conversation.page_url, utmSource: conversation.utm_source, visitorName: conversation.visitor_name });
      return;
    }

    // Проверить активность подписки: триал или оплаченный тариф
    const sub = tenant.widget_config?._subscription;
    const tsNow = new Date();
    const hasPaidPlan = !!sub?.plan && !!sub?.expires_at;
    const paidActive = hasPaidPlan && new Date(sub.expires_at) > tsNow;
    const trialActive = !hasPaidPlan && tenant.trial_ends_at && new Date(tenant.trial_ends_at) > tsNow;

    if (!paidActive && !trialActive) {
      const blockMsg = hasPaidPlan
        ? 'Подписка истекла. Для продолжения работы виджета свяжитесь с нами: https://t.me/vladislove_mol'
        : 'Пробный период завершён. Для продолжения подключите тариф: https://t.me/vladislove_mol';
      ws.send(JSON.stringify({ type: 'message', role: 'assistant', content: blockMsg, timestamp: new Date().toISOString() }));
      return;
    }

    // Проверить лимит - берём из компании если есть, иначе из тенанта
    const usageSource = company || tenant;
    if ((usageSource.messages_used || 0) >= (usageSource.messages_limit || 2000)) {
      ws.send(JSON.stringify({ type: 'message', role: 'assistant', content: 'Лимит сообщений исчерпан. Свяжитесь с нами напрямую.', timestamp: new Date().toISOString() }));
      return;
    }

    // Проверить рабочие часы
    if (cfg.working_hours_enabled && cfg.working_hours) {
      const wh = cfg.working_hours;
      const now = new Date();
      const dayMap = { 0:'sun', 1:'mon', 2:'tue', 3:'wed', 4:'thu', 5:'fri', 6:'sat' };
      const today = dayMap[now.getDay()];
      const allowedDays = wh.days || ['mon','tue','wed','thu','fri'];
      const [fH, fM] = (wh.from || '09:00').split(':').map(Number);
      const [tH, tM] = (wh.to || '18:00').split(':').map(Number);
      const nowMin = now.getHours() * 60 + now.getMinutes();
      const fromMin = fH * 60 + fM;
      const toMin = tH * 60 + tM;
      if (!allowedDays.includes(today) || nowMin < fromMin || nowMin > toMin) {
        const offMsg = wh.offline_message || 'Сейчас мы не работаем. Напишите - ответим в рабочее время.';
        await db.from('messages').insert({ conversation_id: conversation.id, role: 'assistant', content: offMsg });
        ws.send(JSON.stringify({ type: 'message', role: 'assistant', content: offMsg, timestamp: new Date().toISOString() }));
        return;
      }
    }

    // Вычислить Telegram chat_id для уведомления по триггеру
    const integrations = cfg.integrations || {};
    const resolveTriggerChatId = (t) => {
      if (t.notify_target === 'group' && t.notify_chat_id) return t.notify_chat_id;
      if (t.notify_target === 'integrations') return integrations.telegram_leads_chat_id || tenant.telegram_chat_id;
      return tenant.telegram_chat_id; // personal (default)
    };

    // Проверить стоп-слова (триггеры)
    const triggers = cfg.triggers || {};
    for (const t of (triggers.stop_words || [])) {
      if ((t.words || []).some(w => userMessage.toLowerCase().includes(w.toLowerCase()))) {
        if (t.action === 'handoff' && !conv?.operator_mode) {
          await db.from('conversations').update({ operator_mode: true }).eq('id', conversation.id);
          const chatId = resolveTriggerChatId(t);
          if (chatId) {
            scheduleOperatorNotify({ cfg, telegramChatId: chatId, conversationId: conversation.id, visitorMessage: userMessage, pageUrl: conversation.page_url, utmSource: conversation.utm_source, visitorName: conversation.visitor_name });
          }
          ws.send(JSON.stringify({ type: 'operator_joined', message: 'Соединяю вас с оператором...' }));
          return;
        } else if (t.action === 'message' && t.text) {
          const reply = t.text;
          await db.from('messages').insert({ conversation_id: conversation.id, role: 'assistant', content: reply });
          ws.send(JSON.stringify({ type: 'message', role: 'assistant', content: reply, timestamp: new Date().toISOString() }));
          return;
        }
      }
    }

    // Проверить триггеры по кол-ву сообщений
    const { count: msgCount } = await db.from('messages').select('*', { count: 'exact', head: true }).eq('conversation_id', conversation.id);
    for (const t of (triggers.message_count || [])) {
      if (msgCount >= t.count) {
        if (t.action === 'handoff' && !conv?.operator_mode) {
          await db.from('conversations').update({ operator_mode: true }).eq('id', conversation.id);
          const chatId = resolveTriggerChatId(t);
          if (chatId) {
            scheduleOperatorNotify({ cfg, telegramChatId: chatId, conversationId: conversation.id, visitorMessage: userMessage, pageUrl: conversation.page_url, utmSource: conversation.utm_source, visitorName: conversation.visitor_name });
          }
          ws.send(JSON.stringify({ type: 'operator_joined', message: 'Соединяю вас с оператором...' }));
          return;
        } else if (t.action === 'message' && t.text && msgCount === t.count) {
          const reply = t.text;
          await db.from('messages').insert({ conversation_id: conversation.id, role: 'assistant', content: reply });
          ws.send(JSON.stringify({ type: 'message', role: 'assistant', content: reply, timestamp: new Date().toISOString() }));
        }
      }
    }

    // Задержка ответа (имитация набора текста)
    const responseDelay = (cfg.response_delay || 0) * 1000;
    if (responseDelay > 0) await new Promise(r => setTimeout(r, responseDelay));

    // Построить системный промпт (роль + задача или полный промпт)
    let systemPrompt = tenant.ai_system_prompt || '';
    if (cfg.ai_role || cfg.ai_task) {
      const parts = [];
      if (cfg.ai_role) parts.push(`РОЛЬ:\n${cfg.ai_role}`);
      if (cfg.ai_task) parts.push(`ЗАДАЧА:\n${cfg.ai_task}`);
      if (tenant.ai_system_prompt) parts.push(`ИНСТРУКЦИИ:\n${tenant.ai_system_prompt}`);
      systemPrompt = parts.join('\n\n');
    }

    const temperature = typeof cfg.temperature === 'number' ? cfg.temperature : 0.7;

    // Принудительный язык ответов
    if (cfg.response_language && cfg.response_language !== 'auto') {
      const langMap = { ru: 'русском', en: 'английском', de: 'немецком', fr: 'французском', es: 'испанском', zh: 'китайском' };
      const langLabel = langMap[cfg.response_language] || cfg.response_language;
      systemPrompt = `Отвечай ТОЛЬКО на ${langLabel} языке, независимо от языка вопроса.\n\n` + systemPrompt;
    }

    // Максимальная длина ответа
    const maxTokens = cfg.max_response_tokens ? parseInt(cfg.max_response_tokens) : undefined;

    try {
      // Параллельно: поиск контекста и история чата
      const [context, { data: histMsgs }] = await Promise.all([
        searchContext(tenant.id, userMessage),
        db.from('messages').select('role, content').eq('conversation_id', conversation.id).order('created_at')
      ]);
      const chatHistory = (histMsgs || []).map(m => ({ role: ['operator', 'follow_up'].includes(m.role) ? 'assistant' : m.role, content: m.content }));

      const aiReply = await getChatResponse({
        userMessage, context,
        systemPrompt,
        history: chatHistory.slice(0, -1),
        temperature,
        maxTokens
      });

      const needsOperator = /не знаю|свяжитесь|менеджер|оператор|не могу|не уверен/i.test(aiReply);

      await db.from('messages').insert({ conversation_id: conversation.id, role: 'assistant', content: aiReply });

      // Тестовые диалоги (из превью настроек) не расходуют лимит
      if (visitorId.startsWith('test_')) {
        ws.send(JSON.stringify({ type: 'typing', value: false }));
        ws.send(JSON.stringify({ type: 'message', role: 'assistant', content: aiReply, timestamp: new Date().toISOString() }));
        return;
      }

      // Инкрементируем messages_used в компании (если есть), иначе в тенанте
      if (company) {
        const newUsed = (company.messages_used || 0) + 1;
        await db.from('companies').update({ messages_used: newUsed }).eq('id', company.id);
        company.messages_used = newUsed;
        const limit = company.messages_limit || 2000;
        if (tenant.telegram_chat_id) {
          if (newUsed === Math.floor(limit * 0.8)) {
            telegramService.notifySystem({ telegramChatId: tenant.telegram_chat_id, message: `⚠️ Компания "${company.name}": использовано 80% сообщений (${newUsed}/${limit}). Пора пополнить тариф!` });
          } else if (newUsed >= limit - 1) {
            telegramService.notifySystem({ telegramChatId: tenant.telegram_chat_id, message: `🚨 Компания "${company.name}": лимит сообщений исчерпан (${newUsed}/${limit}). Виджет перестанет отвечать.` });
          }
        }
      } else {
        const newUsed = (tenant.messages_used || 0) + 1;
        await db.from('tenants').update({ messages_used: newUsed }).eq('id', tenant.id);
        tenant.messages_used = newUsed;
        const limit = tenant.messages_limit || 2000;
        if (tenant.telegram_chat_id) {
          if (newUsed === Math.floor(limit * 0.8)) {
            telegramService.notifySystem({ telegramChatId: tenant.telegram_chat_id, message: `⚠️ Использовано 80% сообщений (${newUsed}/${limit}). Пора пополнить тариф!` });
          } else if (newUsed >= limit - 1) {
            telegramService.notifySystem({ telegramChatId: tenant.telegram_chat_id, message: `🚨 Лимит сообщений исчерпан (${newUsed}/${limit}). Виджет перестанет отвечать.` });
          }
        }
      }

      ws.send(JSON.stringify({ type: 'typing', value: false }));
      ws.send(JSON.stringify({ type: 'message', role: 'assistant', content: aiReply, timestamp: new Date().toISOString() }));

      if (needsOperator && tenant.telegram_chat_id) {
        await db.from('conversations').update({ operator_mode: true }).eq('id', conversation.id);
        scheduleOperatorNotify({ cfg, telegramChatId: tenant.telegram_chat_id, conversationId: conversation.id, visitorMessage: userMessage, pageUrl: conversation.page_url, utmSource: conversation.utm_source, visitorName: conversation.visitor_name });
        ws.send(JSON.stringify({ type: 'operator_joined', message: 'Соединяю вас с оператором...' }));
      }
    } catch (err) {
      console.error('Ошибка AI:', err);
      ws.send(JSON.stringify({ type: 'typing', value: false }));
      ws.send(JSON.stringify({ type: 'message', role: 'assistant', content: 'Произошла ошибка. Попробуйте ещё раз.', timestamp: new Date().toISOString() }));
    }
  });

  ws.on('close', () => telegramService.removeVisitorSocket(conversation.id));
}

// Ответ оператора из дашборда
router.post('/conversations/:id/reply', requireAuth, async (req, res) => {
  const { content } = req.body;
  const conversationId = req.params.id;
  if (!content?.trim()) return res.status(400).json({ error: 'Пустое сообщение' });

  const { data: conv } = await db.from('conversations').select('tenant_id').eq('id', conversationId).single();
  if (!conv || conv.tenant_id !== req.tenant.id) return res.status(403).json({ error: 'Доступ запрещён' });

  await db.from('messages').insert({ conversation_id: conversationId, role: 'operator', content: content.trim() });

  // Оператор ответил - отменяем отложенное TG-уведомление
  cancelOperatorNotify(conversationId);

  // Отправить посетителю если он сейчас онлайн
  const ws = telegramService.getVisitorSocket(conversationId);
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify({ type: 'message', role: 'operator', content: content.trim(), timestamp: new Date().toISOString() }));
  }

  await db.from('conversations').update({ operator_mode: true, updated_at: new Date().toISOString() }).eq('id', conversationId);
  res.json({ ok: true });
});

router.get('/conversations', requireAuth, async (req, res) => {
  const { search, limit = 100, date_from, date_to } = req.query;
  let query = db.from('conversations').select('*').eq('tenant_id', req.tenant.id).order('updated_at', { ascending: false }).limit(parseInt(limit) * 3);
  if (search?.trim()) {
    const s = search.trim();
    query = query.or(`visitor_name.ilike.%${s}%,visitor_email.ilike.%${s}%,visitor_phone.ilike.%${s}%,page_url.ilike.%${s}%`);
  }
  if (date_from) query = query.gte('created_at', date_from);
  if (date_to) query = query.lte('created_at', date_to + 'T23:59:59Z');

  const { data: convs } = await query;
  if (!convs?.length) return res.json([]);

  // Считаем кол-во сообщений на каждый диалог
  const { data: msgData } = await db.from('messages')
    .select('conversation_id').in('conversation_id', convs.map(c => c.id)).limit(50000);

  const countMap = {};
  for (const m of (msgData || [])) countMap[m.conversation_id] = (countMap[m.conversation_id] || 0) + 1;

  const result = convs
    .filter(c => countMap[c.id] > 0)
    .map(c => ({ ...c, message_count: countMap[c.id] || 0 }))
    .slice(0, parseInt(limit));

  res.json(result);
});

router.get('/conversations/export.csv', requireAuth, async (req, res) => {
  const { data } = await db.from('conversations')
    .select('id,visitor_name,visitor_email,visitor_phone,page_url,utm_source,utm_medium,utm_campaign,created_at,status')
    .eq('tenant_id', req.tenant.id).order('created_at', { ascending: false }).limit(5000);

  const rows = data || [];
  const header = 'ID,Имя,Email,Телефон,Страница,UTM Source,UTM Medium,UTM Campaign,Дата\n';
  const csv = header + rows.map(r =>
    [r.id, r.visitor_name, r.visitor_email, r.visitor_phone, r.page_url, r.utm_source, r.utm_medium, r.utm_campaign, r.created_at]
      .map(v => v ? `"${String(v).replace(/"/g, '""')}"` : '').join(',')
  ).join('\n');

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="contacts.csv"');
  res.send('﻿' + csv); // BOM для Excel
});

router.get('/conversations/:id/messages', requireAuth, async (req, res) => {
  const { data } = await db.from('messages').select('*').eq('conversation_id', req.params.id).order('created_at');
  res.json(data || []);
});

module.exports = { router, handleWebSocket };
