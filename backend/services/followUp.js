const db = require('../db');
const { getChatResponse } = require('./openai');
const telegramService = require('./telegram');

async function checkFollowUps() {
  const { data: tenants } = await db.from('tenants')
    .select('id, messages_used, messages_limit, widget_config');

  if (!tenants?.length) return;

  const now = Date.now();

  for (const tenant of tenants) {
    const cfg = tenant.widget_config || {};
    const fu = cfg.follow_up || {};

    if (!fu.enabled) continue;

    const delayMs = (fu.delay_minutes || 5) * 60 * 1000;
    const maxCount = fu.max_count || 1;
    const mode = fu.mode || 'fixed';

    // Лимит - не тратим follow-up если сообщения кончились
    if ((tenant.messages_used || 0) >= (tenant.messages_limit || 2000)) continue;

    const { data: convs } = await db.from('conversations')
      .select('id')
      .eq('tenant_id', tenant.id)
      .eq('status', 'active')
      .not('visitor_id', 'ilike', 'test_%');

    if (!convs?.length) continue;

    for (const conv of convs) {
      try {
        const { data: msgs } = await db.from('messages')
          .select('role, content, created_at')
          .eq('conversation_id', conv.id)
          .order('created_at', { ascending: false })
          .limit(20);

        if (!msgs?.length) continue;

        const lastMsg = msgs[0];

        // Последнее сообщение должно быть от бота
        if (lastMsg.role !== 'assistant') continue;

        // Прошло больше delay_minutes
        if (now - new Date(lastMsg.created_at).getTime() < delayMs) continue;

        // Не превышен лимит follow-up в этом диалоге
        const followUpCount = msgs.filter(m => m.role === 'follow_up').length;
        if (followUpCount >= maxCount) continue;

        // Генерация текста
        let content;
        if (mode === 'ai') {
          const history = msgs.slice(0, 10).reverse().map(m => ({
            role: ['assistant', 'follow_up', 'operator'].includes(m.role) ? 'assistant' : 'user',
            content: m.content
          }));
          const instruction = fu.instruction ||
            'Исходя из контекста диалога, напомни о себе и предложи помочь с тем, что спрашивал собеседник. Будь кратким, 1–2 предложения.';
          try {
            content = await getChatResponse({
              userMessage: '[Отправь короткое follow-up сообщение]',
              systemPrompt: instruction,
              context: '',
              history,
              maxTokens: 150,
              temperature: 0.7
            });
          } catch {
            content = fu.text || 'Кстати, если остались вопросы - я здесь!';
          }
        } else {
          content = fu.text || 'Привет! Если есть вопросы - я здесь, готов помочь 😊';
        }

        // Сохранить в БД как follow_up
        await db.from('messages').insert({
          conversation_id: conv.id,
          role: 'follow_up',
          content
        });

        // Пушнуть в реальном времени если виджет открыт
        const ws = telegramService.getVisitorSocket(conv.id);
        if (ws?.readyState === 1) {
          ws.send(JSON.stringify({
            type: 'message',
            role: 'assistant',
            content,
            timestamp: new Date().toISOString()
          }));
        }

        console.log(`[FollowUp] Диалог ${conv.id}: отправлено (${mode})`);
      } catch (err) {
        console.error(`[FollowUp] Диалог ${conv.id}:`, err.message);
      }
    }
  }
}

module.exports = { checkFollowUps };
