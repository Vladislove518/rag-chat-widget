require('dotenv').config();
const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const cors = require('cors');
const path = require('path');
const rateLimit = require('express-rate-limit');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ noServer: true });
const wssOperator = new WebSocket.Server({ noServer: true });

// Rate limiting
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Слишком много запросов, попробуйте позже' }
});
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: { error: 'Слишком много попыток входа, попробуйте через 15 минут' }
});

// Middlewares
app.use(cors({ origin: ['https://convspace.ru', 'http://localhost:3000', 'http://localhost:3001'] }));
app.use((req, res, next) => {
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});
app.use(express.json());
app.use('/api/', apiLimiter);
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);
app.use('/api/auth/forgot-password', authLimiter);

// Статика: виджет, дашборд и загрузки
app.use('/widget.js', express.static(path.join(__dirname, '../widget/widget.js')));
app.use('/widget.v1.js', express.static(path.join(__dirname, '../widget/widget.js')));
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));
// Лендинг на главной, дашборд на /app
app.use('/app', express.static(path.join(__dirname, '../dashboard'), { extensions: ['html'] }));
app.use('/', express.static(path.join(__dirname, '../landing'), { extensions: ['html'] }));

// API-роуты
app.use('/api/auth', require('./routes/auth'));
app.use('/api/tenants', require('./routes/tenants'));
app.use('/api/companies', require('./routes/companies'));
app.use('/api/documents', require('./routes/documents'));
app.use('/api/analytics', require('./routes/analytics'));
app.use('/api/integrations', require('./routes/integrations'));
app.use('/api/upload', require('./routes/upload'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/payments', require('./routes/payments'));
app.use('/api/referral', require('./routes/referral'));

// Панель мониторинга
const { router: monitoringRouter } = require('./routes/monitoring');
app.use('/api/monitoring', monitoringRouter);
app.get('/monitoring', (req, res) => {
  res.sendFile(path.join(__dirname, '../dashboard/monitoring.html'));
});

// Суперадмин панель
app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, '../dashboard/admin.html'));
});

const { router: chatRouter, handleWebSocket } = require('./routes/chat');
app.use('/api/chat', chatRouter);

// WebSocket upgrade routing
server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/ws') {
    wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req));
  } else if (url.pathname === '/ws-operator') {
    wssOperator.handleUpgrade(req, socket, head, ws => wssOperator.emit('connection', ws, req));
  } else {
    socket.destroy();
  }
});

// WebSocket - чат виджета
wss.on('connection', (ws, req) => {
  handleWebSocket(ws, req).catch(err => {
    console.error('WebSocket ошибка:', err);
    ws.close();
  });
});

// WebSocket - оператор (дашборд)
const jwt = require('jsonwebtoken');
const { registerOperatorSocket, removeOperatorSocket } = require('./services/telegram');
wssOperator.on('connection', async (ws, req) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const token = url.searchParams.get('token');
    if (!token) { ws.close(4001, 'no token'); return; }

    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const db = require('./db');
    const { data: tenant } = await db.from('tenants').select('id').eq('id', payload.tenantId).single();
    if (!tenant) { ws.close(4001, 'not found'); return; }

    registerOperatorSocket(tenant.id, ws);
    ws.send(JSON.stringify({ type: 'connected' }));

    ws.on('close', () => removeOperatorSocket(tenant.id, ws));
  } catch {
    ws.close(4001, 'auth error');
  }
});

// Telegram бот
const { initBot } = require('./services/telegram');
initBot();

// Cron-задачи (email уведомления)
const { startCron } = require('./services/cron');
startCron();

// Запуск
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`🚀 Convspace сервер: http://localhost:${PORT}`);
  console.log(`📡 WebSocket: ws://localhost:${PORT}/ws`);
  console.log(`🗄️  Дашборд: http://localhost:${PORT}`);
  console.log(`🔐 Админка: /api/admin/tenants (X-Admin-Secret)`);
});
