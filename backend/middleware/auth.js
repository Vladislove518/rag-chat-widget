const jwt = require('jsonwebtoken');
const db = require('../db');

const JWT_SECRET = process.env.JWT_SECRET;

async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Токен не передан' });
  }
  const token = authHeader.slice(7);
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const { data, error } = await db.from('tenants').select('*').eq('id', payload.tenantId).single();
    if (error || !data) return res.status(401).json({ error: 'Аккаунт не найден' });
    req.tenant = data;
    next();
  } catch {
    return res.status(401).json({ error: 'Неверный или просроченный токен' });
  }
}

async function requireWidgetToken(req, res, next) {
  const token = req.query.token || req.body.token;
  if (!token) return res.status(401).json({ error: 'Widget token не передан' });
  try {
    const { data, error } = await db.from('tenants').select('*').eq('widget_token', token).single();
    if (error || !data) return res.status(401).json({ error: 'Неверный widget token' });
    req.tenant = data;
    next();
  } catch {
    res.status(500).json({ error: 'Ошибка проверки токена' });
  }
}

module.exports = { requireAuth, requireWidgetToken };
