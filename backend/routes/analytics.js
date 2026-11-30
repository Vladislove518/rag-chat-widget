const express = require('express');
const router = express.Router();
const db = require('../db');
const { requireAuth } = require('../middleware/auth');

// Начать запрос с правильным фильтром по компании или тенанту - сразу после select
function convQuery(fields, companyId, tenantId) {
  const q = db.from('conversations').select(fields);
  if (companyId) return q.eq('company_id', companyId);
  return q.eq('tenant_id', tenantId);
}

async function getCompany(companyId) {
  if (!companyId) return null;
  const { data } = await db.from('companies')
    .select('id, name, messages_used, messages_limit')
    .eq('id', companyId)
    .maybeSingle();
  return data || null;
}

router.get('/stats', requireAuth, async (req, res) => {
  const tenantId = req.tenant.id;
  const companyId = req.headers['x-company-id'] || null;
  const fromDate = req.query.from || new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const toDate = req.query.to || new Date().toISOString();

  try {
    const company = await getCompany(companyId);

    const { data: convs } = await convQuery(
      'id, operator_mode, status, utm_source, utm_medium, utm_campaign, created_at, visitor_name, visitor_email, visitor_phone',
      companyId, tenantId
    )
      .not('visitor_id', 'ilike', 'test_%')
      .gte('created_at', fromDate)
      .lte('created_at', toDate);

    const conversations = {
      total_conversations: convs?.length || 0,
      operator_conversations: convs?.filter(c => c.operator_mode).length || 0,
      completed_conversations: convs?.filter(c => c.status === 'completed').length || 0
    };

    const convIds = convs?.map(c => c.id) || [];
    let messages = { total_messages: 0, user_messages: 0, ai_messages: 0, operator_messages: 0 };
    if (convIds.length) {
      const { data: msgs } = await db.from('messages')
        .select('role').in('conversation_id', convIds)
        .gte('created_at', fromDate).lte('created_at', toDate);
      if (msgs) {
        messages = {
          total_messages: msgs.length,
          user_messages: msgs.filter(m => m.role === 'user').length,
          ai_messages: msgs.filter(m => m.role === 'assistant').length,
          operator_messages: msgs.filter(m => m.role === 'operator').length
        };
      }
    }

    const utmMap = {};
    convs?.forEach(c => {
      const key = `${c.utm_source || 'прямой'}|${c.utm_medium || '-'}|${c.utm_campaign || '-'}`;
      if (!utmMap[key]) utmMap[key] = { source: c.utm_source || 'прямой', medium: c.utm_medium || '-', campaign: c.utm_campaign || '-', conversations: 0 };
      utmMap[key].conversations++;
    });
    const utm_sources = Object.values(utmMap).sort((a, b) => b.conversations - a.conversations).slice(0, 20);

    const dayMap = {};
    convs?.forEach(c => {
      const day = new Date(c.created_at).toISOString().slice(0, 10);
      if (!dayMap[day]) dayMap[day] = { date: day, conversations: 0, with_operator: 0, with_contact: 0 };
      dayMap[day].conversations++;
      if (c.operator_mode) dayMap[day].with_operator++;
      if (c.visitor_name || c.visitor_email || c.visitor_phone) dayMap[day].with_contact++;
    });
    const daily = Object.values(dayMap).sort((a, b) => a.date.localeCompare(b.date));

    const messages_used = company ? (company.messages_used || 0) : (req.tenant.messages_used || 0);
    const messages_limit = company ? (company.messages_limit || 2000) : (req.tenant.messages_limit || 2000);

    res.json({ period: { from: fromDate, to: toDate }, conversations, messages, messages_used, messages_limit, utm_sources, daily });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка загрузки статистики' });
  }
});

router.get('/funnel', requireAuth, async (req, res) => {
  const tenantId = req.tenant.id;
  const companyId = req.headers['x-company-id'] || null;
  const fromDate = req.query.from || new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const toDate = req.query.to || new Date().toISOString();

  try {
    const { data: convs } = await convQuery(
      'id, visitor_name, visitor_email, visitor_phone, operator_mode',
      companyId, tenantId
    )
      .not('visitor_id', 'ilike', 'test_%')
      .gte('created_at', fromDate)
      .lte('created_at', toDate);

    const total = convs?.length || 0;
    const withContact = (convs || []).filter(c => c.visitor_name || c.visitor_email || c.visitor_phone).length;

    res.json({
      funnel: [
        { label: 'Начали диалог', value: total, icon: '💬' },
        { label: 'Оставили контакт', value: withContact, icon: '🎯', pct: total ? Math.round(withContact / total * 100) : 0 }
      ]
    });
  } catch (err) {
    res.status(500).json({ error: 'Ошибка воронки' });
  }
});

router.get('/conversations/:id', requireAuth, async (req, res) => {
  const { data } = await db.from('conversations').select('*').eq('id', req.params.id).eq('tenant_id', req.tenant.id).maybeSingle();
  if (!data) return res.status(404).json({ error: 'Не найдено' });
  res.json(data);
});

router.get('/conversations', requireAuth, async (req, res) => {
  const tenantId = req.tenant.id;
  const companyId = req.headers['x-company-id'] || null;
  const fromDate = req.query.from || new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const toDate = req.query.to ? req.query.to + 'T23:59:59Z' : new Date().toISOString();
  const limit = Math.min(parseInt(req.query.limit) || 30, 100);
  const offset = parseInt(req.query.offset) || 0;
  const minMsgs = parseInt(req.query.min_msgs) || 1;
  const maxMsgs = req.query.max_msgs ? parseInt(req.query.max_msgs) : null;

  try {
    const { data: convs, error } = await convQuery('*', companyId, tenantId)
      .not('visitor_id', 'ilike', 'test_%')
      .gte('created_at', fromDate)
      .lte('created_at', toDate)
      .order('updated_at', { ascending: false })
      .range(offset, offset + limit * 3 - 1);

    if (error) throw error;
    if (!convs?.length) return res.json([]);

    const ids = convs.map(c => c.id);
    const { data: msgs } = await db.from('messages')
      .select('conversation_id, content, created_at')
      .in('conversation_id', ids)
      .order('created_at', { ascending: false })
      .limit(50000);

    const lastMsgMap = {};
    const countMap = {};
    for (const m of (msgs || [])) {
      countMap[m.conversation_id] = (countMap[m.conversation_id] || 0) + 1;
      if (!lastMsgMap[m.conversation_id]) lastMsgMap[m.conversation_id] = m.content;
    }

    const result = convs
      .map(c => ({ ...c, last_message: lastMsgMap[c.id] || null, message_count: countMap[c.id] || 0 }))
      .filter(c => c.message_count >= minMsgs && (maxMsgs === null || c.message_count <= maxMsgs))
      .slice(0, limit);

    res.json(result);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка загрузки диалогов' });
  }
});

router.get('/conversations/export', requireAuth, async (req, res) => {
  const tenantId = req.tenant.id;
  const companyId = req.headers['x-company-id'] || null;
  const from = req.query.from || new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();
  const to = req.query.to || new Date().toISOString();

  try {
    const { data: convs } = await convQuery('*', companyId, tenantId)
      .not('visitor_id', 'ilike', 'test_%')
      .gte('created_at', from)
      .lte('created_at', to)
      .order('created_at', { ascending: false })
      .limit(5000);

    const rows = (convs || []).map(c => {
      const fields = [
        c.id, new Date(c.created_at).toLocaleString('ru'),
        c.visitor_name || '', c.visitor_email || '', c.visitor_phone || '',
        c.utm_source || '', c.utm_medium || '', c.page_url || '',
        c.operator_mode ? 'Оператор' : 'AI',
        c.rating === 1 ? 'Позитивный' : c.rating === -1 ? 'Негативный' : ''
      ].map(v => `"${String(v).replace(/"/g, '""')}"`);
      return fields.join(',');
    });

    const header = '"ID","Дата","Имя","Email","Телефон","UTM Source","UTM Medium","Страница","Тип","Оценка"';
    const csv = '﻿' + header + '\n' + rows.join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="conversations_${Date.now()}.csv"`);
    res.send(csv);
  } catch (err) {
    res.status(500).json({ error: 'Ошибка экспорта' });
  }
});

module.exports = router;
