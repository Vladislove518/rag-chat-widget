// Логирование событий платформы - регистрации, оплаты, ошибки и т.п.
// Требует таблицу admin_events в Supabase (см. backend/db/setup.sql)

const db = require('../db');

async function logEvent(tenantId, tenantName, eventType, eventData = {}) {
  try {
    await db.from('admin_events').insert({
      tenant_id: tenantId || null,
      tenant_name: tenantName || null,
      event_type: eventType,
      event_data: eventData
    });
  } catch {
    // Таблица может ещё не быть создана - просто логируем в консоль
    console.log(`[AdminEvent] ${eventType} | ${tenantName || tenantId} | ${JSON.stringify(eventData)}`);
  }
}

module.exports = { logEvent };
