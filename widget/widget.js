(function () {
  'use strict';

  const script = document.currentScript || document.querySelector('script[data-token]');
  const TOKEN = script?.getAttribute('data-token');
  if (!TOKEN) return console.error('[AIWidget] data-token не указан');

  const BASE_URL = script.src.replace('/widget.js', '');
  const WS_URL = BASE_URL.replace(/^http/, 'ws') + '/ws';

  const _ICONS = {
    'chat-bubble':    '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    'chat-dots':      '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><circle cx="9" cy="10" r="1.2" fill="white"/><circle cx="12" cy="10" r="1.2" fill="white"/><circle cx="15" cy="10" r="1.2" fill="white"/>',
    'message-circle': '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>',
    'headset':        '<path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/>',
    'sparkles':       '<path d="M12 3l1.5 4.5L18 9l-4.5 1.5L12 15l-1.5-4.5L6 9l4.5-1.5L12 3z"/><path d="M5 17l.75 2.25L8 20l-2.25.75L5 23l-.75-2.25L2 20l2.25-.75L5 17z"/><path d="M19 1l.5 1.5L21 3l-1.5.5L19 5l-.5-1.5L17 3l1.5-.5L19 1z"/>',
    'robot':          '<rect x="3" y="11" width="18" height="10" rx="2"/><rect x="9" y="7" width="6" height="4" rx="1"/><line x1="12" y1="7" x2="12" y2="4"/><circle cx="12" cy="3" r="1"/><circle cx="8" cy="16" r="1.5" fill="white"/><circle cx="16" cy="16" r="1.5" fill="white"/><line x1="9.5" y1="19" x2="14.5" y2="19"/>',
    'lightning':      '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
    'heart':          '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>',
    'question':       '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17" stroke-width="3"/>',
    'smile':          '<circle cx="12" cy="12" r="10"/><path d="M8 13s1.5 2 4 2 4-2 4-2"/><line x1="9" y1="9" x2="9.01" y2="9" stroke-width="3"/><line x1="15" y1="9" x2="15.01" y2="9" stroke-width="3"/>',
    'star':           '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
    'phone':          '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07A19.5 19.5 0 0 1 4.72 12a19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 3.66 1h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L7.91 8.69a16 16 0 0 0 6.29 6.29l1.06-1.06a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/>',
    'send':           '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
    'ai-chip':        '<rect x="9" y="9" width="6" height="6"/><path d="M9 1v2M15 1v2M9 21v2M15 21v2M1 9h2M1 15h2M21 9h2M21 15h2"/><rect x="2" y="2" width="20" height="20" rx="3"/>',
    'zap-chat':       '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><polyline points="9 10 12 7 15 10"/><line x1="12" y1="7" x2="12" y2="13"/>',
    'hands':          '<path d="M18 11.5V9a2 2 0 0 0-2-2v0a2 2 0 0 0-2 2v1.4"/><path d="M14 10V8a2 2 0 0 0-2-2v0a2 2 0 0 0-2 2v2"/><path d="M10 9.9V9a2 2 0 0 0-2-2v0a2 2 0 0 0-2 2v5"/><path d="M6 14v0a4 4 0 0 0 4 4h4a4 4 0 0 0 4-4v-2.5"/><path d="M18 11.5a2 2 0 0 1 2 2V14"/>',
  };

  let visitorId = localStorage.getItem('_aiw_vid');
  if (!visitorId) {
    visitorId = 'v_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
    localStorage.setItem('_aiw_vid', visitorId);
  }

  function getUTM() {
    const p = new URLSearchParams(location.search);
    return { source: p.get('utm_source'), medium: p.get('utm_medium'), campaign: p.get('utm_campaign'), content: p.get('utm_content'), term: p.get('utm_term') };
  }

  // ──────────────────────────────────────────────
  // Стили
  // ──────────────────────────────────────────────
  const style = document.createElement('style');
  style.textContent = `
    #_aiw-root * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; }
    #_aiw-btn {
      position: fixed; bottom: 24px; right: 24px; z-index: 99999;
      width: 56px; height: 56px; border-radius: 50%; border: none; cursor: pointer;
      background: var(--aiw-color, #2563eb); color: var(--aiw-text-color, #fff);
      box-shadow: 0 4px 16px rgba(0,0,0,0.2);
      display: flex; align-items: center; justify-content: center;
      transition: transform 0.2s, box-shadow 0.2s, opacity 0.3s;
      opacity: 0;
    }
    #_aiw-btn:hover { transform: scale(1.08); box-shadow: 0 6px 20px rgba(0,0,0,0.25); }
    #_aiw-socials { position: fixed; bottom: 24px; right: 24px; width: 56px; height: 56px; z-index: 99997; pointer-events: none; }
    @media (max-width: 480px) { #_aiw-socials { bottom: 16px; right: 16px; } }
    .aiw-soc-btn { position: absolute; width: 40px; height: 40px; top: 8px; left: 8px; border-radius: 50%; display: flex; align-items: center; justify-content: center; box-shadow: 0 3px 12px rgba(0,0,0,0.25); text-decoration: none; transform: scale(0); opacity: 0; transition: transform 0.28s cubic-bezier(.34,1.56,.64,1), opacity 0.18s; pointer-events: none; }
    .aiw-soc-btn svg { width: 20px; height: 20px; }
    #_aiw-socials.active .aiw-soc-btn { opacity: 1; pointer-events: all; transform: translate(var(--sx), var(--sy)) scale(1); }
    #_aiw-btn svg { width: 26px; height: 26px; }
    #_aiw-badge {
      position: absolute; top: -4px; right: -4px; background: #ef4444;
      color: #fff; border-radius: 50%; width: 18px; height: 18px;
      font-size: 11px; font-weight: 700; display: none;
      align-items: center; justify-content: center;
    }
    /* Проактивный пузырь */
    #_aiw-proactive {
      position: fixed; bottom: 92px; right: 24px; z-index: 99997;
      background: #fff; border-radius: 12px 12px 2px 12px;
      padding: 12px 16px; font-size: 14px; color: #1e293b;
      box-shadow: 0 4px 20px rgba(0,0,0,0.15);
      max-width: 240px; cursor: pointer;
      animation: _aiw-pop 0.3s cubic-bezier(.34,1.56,.64,1);
      display: none;
    }
    #_aiw-proactive::after {
      content: ''; position: absolute; bottom: -8px; right: 16px;
      border: 8px solid transparent; border-top-color: #fff; border-bottom: 0;
    }
    #_aiw-proactive-close {
      position: absolute; top: 6px; right: 8px; background: none; border: none;
      cursor: pointer; font-size: 16px; color: #94a3b8; line-height: 1;
    }
    @keyframes _aiw-pop { from { transform: scale(0.8) translateY(8px); opacity: 0; } to { transform: scale(1) translateY(0); opacity: 1; } }
    /* Окно чата */
    #_aiw-window {
      position: fixed; bottom: 92px; right: 24px; z-index: 99998;
      width: 360px; border-radius: 16px;
      background: #fff; box-shadow: 0 8px 40px rgba(0,0,0,0.18);
      display: flex; flex-direction: column; overflow: hidden;
      transform: scale(0.9) translateY(16px); opacity: 0;
      transition: transform 0.25s cubic-bezier(.34,1.56,.64,1), opacity 0.2s;
      pointer-events: none; max-height: 580px;
    }
    #_aiw-window._aiw-open { transform: scale(1) translateY(0); opacity: 1; pointer-events: all; }
    #_aiw-header {
      padding: 14px 16px 12px;
      background: var(--aiw-color, #2563eb); color: var(--aiw-text-color, #fff);
      display: flex; align-items: center; gap: 10px; flex-shrink: 0;
    }
    #_aiw-header-avatar {
      width: 38px; height: 38px; border-radius: 50%; background: rgba(255,255,255,0.2);
      display: flex; align-items: center; justify-content: center;
      font-size: 18px; flex-shrink: 0; overflow: hidden;
    }
    #_aiw-header-avatar img { width: 100%; height: 100%; object-fit: cover; border-radius: 50%; }
    #_aiw-header-title { font-size: 15px; font-weight: 600; }
    #_aiw-header-sub { font-size: 11px; opacity: 0.85; margin-top: 2px; display: flex; align-items: center; gap: 5px; }
    #_aiw-header-sub::before { content: ''; width: 7px; height: 7px; border-radius: 50%; background: #4ade80; display: inline-block; }
    #_aiw-header-sub.no-dot::before { display: none; }
    #_aiw-close-btn {
      margin-left: auto; background: none; border: none; color: rgba(255,255,255,0.8);
      cursor: pointer; font-size: 20px; line-height: 1; padding: 4px;
    }
    #_aiw-close-btn:hover { color: #fff; }
    /* Сообщения */
    #_aiw-messages {
      flex: 1; overflow-y: auto; padding: 12px;
      display: flex; flex-direction: column; gap: 8px;
      scrollbar-width: thin; scrollbar-color: #e5e7eb transparent;
    }
    .aiw-msg-wrap { display: flex; flex-direction: column; }
    .aiw-msg-wrap._aiw-user { align-items: flex-end; }
    .aiw-msg-wrap._aiw-assistant, .aiw-msg-wrap._aiw-operator { align-items: flex-start; }
    .aiw-msg {
      max-width: 82%; padding: 9px 12px; border-radius: 12px;
      font-size: var(--aiw-font-size, 14px); line-height: 1.45; word-break: break-word;
    }
    .aiw-msg-user { background: var(--aiw-color, #2563eb); color: var(--aiw-text-color, #fff); border-bottom-right-radius: 3px; }
    .aiw-msg-assistant, .aiw-msg-operator { background: #f1f5f9; color: #1e293b; border-bottom-left-radius: 3px; }
    .aiw-msg-operator { border-left: 3px solid var(--aiw-color, #2563eb); }
    /* Рейтинг */
    .aiw-rating { display: flex; gap: 6px; margin-top: 6px; }
    .aiw-rating button {
      background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px;
      padding: 4px 10px; cursor: pointer; font-size: 14px;
      transition: all 0.15s;
    }
    .aiw-rating button:hover { background: #f1f5f9; border-color: #cbd5e1; }
    .aiw-rating button.aiw-rated { background: #eff6ff; border-color: #bfdbfe; }
    .aiw-rating-done { font-size: 12px; color: #64748b; margin-top: 6px; }
    /* Typing */
    .aiw-typing { display: flex; gap: 4px; align-items: center; padding: 10px 12px; background: #f1f5f9; border-radius: 12px; max-width: 70px; }
    .aiw-typing span { width: 7px; height: 7px; border-radius: 50%; background: #94a3b8; animation: _aiw-bounce 1.2s infinite; }
    .aiw-typing span:nth-child(2) { animation-delay: 0.2s; }
    .aiw-typing span:nth-child(3) { animation-delay: 0.4s; }
    @keyframes _aiw-bounce { 0%,80%,100%{transform:translateY(0)} 40%{transform:translateY(-6px)} }
    /* Быстрые ответы */
    #_aiw-quick-replies { display: flex; flex-wrap: wrap; gap: 6px; padding: 0 12px 10px; flex-shrink: 0; }
    .aiw-qr {
      padding: 6px 14px; border: 1px solid var(--aiw-color, #2563eb);
      color: var(--aiw-color, #2563eb); border-radius: 20px; background: #fff;
      font-size: 13px; cursor: pointer; transition: all 0.15s; white-space: nowrap;
    }
    .aiw-qr:hover { background: var(--aiw-color, #2563eb); color: #fff; }
    /* Форма контактов */
    #_aiw-contacts-form {
      padding: 14px 14px 10px; border-top: 1px solid #e5e7eb; flex-shrink: 0; display: none;
    }
    #_aiw-contacts-form .aiw-cf-title { font-size: 14px; font-weight: 600; margin-bottom: 10px; color: #1e293b; }
    #_aiw-contacts-form input {
      width: 100%; border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px 12px;
      font-size: 13px; margin-bottom: 8px; outline: none;
    }
    #_aiw-contacts-form input:focus { border-color: var(--aiw-color, #2563eb); }
    #_aiw-contacts-submit {
      width: 100%; padding: 9px; border: none; border-radius: 8px;
      background: var(--aiw-color, #2563eb); color: #fff; font-size: 14px;
      font-weight: 600; cursor: pointer;
    }
    /* Форма сообщения */
    #_aiw-form {
      display: flex; gap: 8px; padding: 10px 12px;
      border-top: 1px solid #e5e7eb; flex-shrink: 0;
    }
    #_aiw-input {
      flex: 1; border: 1px solid #e5e7eb; border-radius: 10px;
      padding: 9px 12px; font-size: var(--aiw-font-size, 14px); outline: none; resize: none;
      max-height: 80px; overflow-y: auto; line-height: 1.4;
      transition: border-color 0.2s;
    }
    #_aiw-input:focus { border-color: var(--aiw-color, #2563eb); }
    #_aiw-send {
      width: 38px; height: 38px; border: none; border-radius: 10px; cursor: pointer;
      background: var(--aiw-color, #2563eb); color: #fff; flex-shrink: 0;
      display: flex; align-items: center; justify-content: center;
      transition: opacity 0.2s;
    }
    #_aiw-send:disabled { opacity: 0.4; cursor: default; }
    #_aiw-send svg { width: 18px; height: 18px; fill: currentColor; }
    #_aiw-operator-banner {
      background: #eff6ff; border-top: 1px solid #bfdbfe;
      padding: 8px 12px; font-size: 12px; color: #1d4ed8;
      text-align: center; display: none; flex-shrink: 0;
    }
    @media (max-width: 480px) {
      #_aiw-btn { right: 16px; bottom: 16px; }
      #_aiw-proactive { right: 80px; bottom: 22px; max-width: 200px; }
    }
  `;
  document.head.appendChild(style);

  // ──────────────────────────────────────────────
  // HTML виджета
  // ──────────────────────────────────────────────
  const root = document.createElement('div');
  root.id = '_aiw-root';
  root.innerHTML = `
    <div id="_aiw-proactive" role="button" tabindex="0">
      <button id="_aiw-proactive-close" aria-label="Закрыть">×</button>
      <span id="_aiw-proactive-text"></span>
    </div>
    <button id="_aiw-btn" aria-label="Открыть чат">
      <svg id="_aiw-btn-icon" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
      </svg>
      <div id="_aiw-badge"></div>
    </button>
    <div id="_aiw-socials"></div>
    <div id="_aiw-window">
      <div id="_aiw-header">
        <div id="_aiw-header-avatar">💬</div>
        <div style="flex:1">
          <div id="_aiw-header-title">Онлайн-консультант</div>
          <div id="_aiw-header-sub">Онлайн</div>
        </div>
        <button id="_aiw-close-btn" aria-label="Закрыть">×</button>
      </div>
      <div id="_aiw-messages"></div>
      <div id="_aiw-quick-replies"></div>
      <div id="_aiw-operator-banner">👤 Оператор подключился</div>
      <div id="_aiw-contacts-form">
        <div class="aiw-cf-title" id="_aiw-cf-title">Оставьте контакты</div>
        <div id="_aiw-cf-fields"></div>
        <button id="_aiw-contacts-submit">Отправить</button>
      </div>
      <form id="_aiw-form">
        <textarea id="_aiw-input" placeholder="Напишите вопрос..." rows="1"></textarea>
        <button id="_aiw-send" type="submit">
          <svg viewBox="0 0 24 24"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z"/></svg>
        </button>
      </form>
    </div>
  `;
  document.body.appendChild(root);

  const btn = document.getElementById('_aiw-btn');
  const win = document.getElementById('_aiw-window');
  const msgs = document.getElementById('_aiw-messages');
  const input = document.getElementById('_aiw-input');
  const form = document.getElementById('_aiw-form');
  const sendBtn = document.getElementById('_aiw-send');
  const badge = document.getElementById('_aiw-badge');
  const operatorBanner = document.getElementById('_aiw-operator-banner');
  const quickRepliesEl = document.getElementById('_aiw-quick-replies');
  const contactsForm = document.getElementById('_aiw-contacts-form');
  const proactiveEl = document.getElementById('_aiw-proactive');

  let isOpen = false;
  let unread = 0;
  let ws = null;
  let typing = null;
  let utmSent = false;
  let config = {};
  let ratingGiven = false;
  let lastAssistantWrap = null;
  let contactsShown = false;
  let historyData = null;
  const pageOpenTime = Date.now(); // время захода на страницу

  // ──────────────────────────────────────────────
  // Применить конфиг
  // ──────────────────────────────────────────────
  function applyConfig(c) {
    try { _applyConfigInner(c); } catch(e) { console.error('[aiw] applyConfig error:', e); }
    btn.style.opacity = '1';
  }
  function _applyConfigInner(c) {
    config = c;
    // Выбираем мобильные или десктопные настройки
    const isMobile = window.innerWidth <= 768;
    if (isMobile && (c.mob_width || c.mob_height || c.mob_position)) {
      c = Object.assign({}, c, {
        custom_width: c.mob_width || c.custom_width,
        custom_height: c.mob_height || c.custom_height,
        position: c.mob_position || c.position,
        msg_align: c.mob_msg_align || c.msg_align
      });
    }

    // Цвет
    if (c.primaryColor) root.style.setProperty('--aiw-color', c.primaryColor);
    root.style.setProperty('--aiw-text-color', c.textColor === 'black' ? '#111' : '#fff');

    // Размер шрифта
    const fontSizeMap = { small: '12px', medium: '14px', large: '16px' };
    root.style.setProperty('--aiw-font-size', fontSizeMap[c.fontSize] || '14px');

    // Заголовок и подзаголовок
    document.getElementById('_aiw-header-title').textContent = c.title || c.bot_name || 'Онлайн-консультант';
    const subEl = document.getElementById('_aiw-header-sub');
    subEl.textContent = c.bot_subtitle || 'Онлайн';
    subEl.classList.toggle('no-dot', c.show_online_dot === false);
    if (c.placeholder) input.placeholder = c.placeholder;

    // Аватар бота
    const avatarEl = document.getElementById('_aiw-header-avatar');
    if (c.bot_avatar_url) {
      avatarEl.innerHTML = `<img src="${c.bot_avatar_url}" alt="avatar">`;
    } else if (c.bot_avatar_emoji) {
      avatarEl.textContent = c.bot_avatar_emoji;
    }

    // Иконка кнопки
    if (c.widget_icon && _ICONS[c.widget_icon]) {
      document.getElementById('_aiw-btn-icon').innerHTML = _ICONS[c.widget_icon];
    }

    // Позиция виджета (право по умолчанию)
    const isLeft = c.position === 'left';
    btn.style.left = isLeft ? '24px' : 'auto';
    btn.style.right = isLeft ? 'auto' : '24px';
    win.style.left = isLeft ? '24px' : 'auto';
    win.style.right = isLeft ? 'auto' : '24px';
    proactiveEl.style.left = isLeft ? '24px' : 'auto';
    proactiveEl.style.right = isLeft ? 'auto' : '24px';

    // Размер и форма виджета
    const customW = c.custom_width ? c.custom_width + 'px' : null;
    const customH = c.custom_height ? c.custom_height + 'px' : null;
    const mobH = c.mob_height ? c.mob_height + 'px' : null;
    const sizes = { small: '320px', medium: '360px', large: '420px' };
    if (isMobile) {
      // На мобилке всегда шторка снизу на всю ширину экрана
      win.style.width = '100vw';
      win.style.right = '0';
      win.style.left = '0';
      win.style.bottom = '0';
      win.style.borderRadius = '16px 16px 0 0';
      const mh = mobH || customH || '85vh';
      win.style.maxHeight = mh;
      win.style.height = mh;
    } else {
      // Десктоп: плавающее окно
      win.style.width = customW || sizes[c.size] || '360px';
      win.style.height = customH || '';
      win.style.maxHeight = customH || '';
      win.style.borderRadius = '16px';
      win.style.bottom = '92px';
    }
    if (c.window_shape === 'wide') {
      if (!customH) win.style.maxHeight = '320px';
    } else if (c.window_shape === 'panel') {
      win.style.borderRadius = isLeft ? '0 16px 16px 0' : '16px 0 0 16px';
      if (!customH) { win.style.height = 'calc(100vh - 80px)'; win.style.maxHeight = 'calc(100vh - 80px)'; }
    }

    // Направление сообщений
    msgs.style.justifyContent = c.msg_align === 'bottom' ? 'flex-end' : 'flex-start';

    // Быстрые ответы
    renderQuickReplies(c.quick_replies || []);

    // Проактивное сообщение
    if (c.proactive_enabled && c.proactive_text && !sessionStorage.getItem('_aiw_proactive_shown')) {
      const delay = (c.proactive_delay || 5) * 1000;
      setTimeout(() => showProactive(c.proactive_text), delay);
    }

    // Автооткрытие
    if (c.auto_open) {
      const maxOpens = c.auto_open_max === 0 ? Infinity : (c.auto_open_max || 1);
      const openCount = parseInt(sessionStorage.getItem('_aiw_auto_opens') || '0');
      if (openCount < maxOpens) {
        setTimeout(() => openWidget(true), (c.auto_open_delay || 5) * 1000);
      }
    }

    // Соцсети - радиальное меню вокруг кнопки
    const socialsEl = document.getElementById('_aiw-socials');
    if (socialsEl) {
      const btnOff = (window.innerWidth <= 480) ? '16px' : '24px';
      socialsEl.style.right = isLeft ? 'auto' : btnOff;
      socialsEl.style.left = isLeft ? btnOff : 'auto';
      socialsEl.style.bottom = btnOff;

      const socialUrls = { vk: a=>`https://vk.com/${a}`, telegram: a=>`https://t.me/${a}`, whatsapp: a=>`https://wa.me/${a.replace(/\D/g,'')}`, instagram: a=>`https://instagram.com/${a}`, youtube: a=>`https://youtube.com/@${a}` };
      const socialColors = { vk:'#0077ff', telegram:'#229ED9', whatsapp:'#25D366', instagram:'#E1306C', youtube:'#FF0000' };
      const socialIcons = {
        vk: '<path d="M13.48 15.5H12C12 15.5 9.5 15.52 7.3 13.3C4.9 10.87 2.78 6.07 2.78 6.07H5.28C5.28 6.07 6.08 8.5 7.58 10.2C9.03 11.85 9.72 12 9.72 12V6.07H12.05V9.97C12.05 9.97 12.75 9.85 13.7 8.72C14.65 7.58 15.3 6.07 15.3 6.07H17.63C17.63 6.07 16.8 7.87 15.55 9.35C14.37 10.75 13.75 11 13.75 11C13.75 11 14.5 11.2 15.28 12C16.87 13.6 18.28 15.5 18.28 15.5H15.88C15.88 15.5 14.62 13.6 13.48 12.5V15.5Z" fill="white"/>',
        telegram: '<path d="M21 5L2 12.5l7 1L17 7l-6 8.5V21l3.5-4 4 3L21 5z" fill="white"/>',
        whatsapp: '<path d="M12 2a10 10 0 0 0-8.65 15L2 22l5.25-1.35A10 10 0 1 0 12 2zm0 18a8 8 0 0 1-4.08-1.12l-.3-.18-3.12.82.83-3.04-.19-.31A8 8 0 1 1 12 20zm4.4-5.95c-.24-.12-1.42-.7-1.64-.78-.22-.08-.38-.12-.54.12s-.62.78-.76.94c-.14.16-.28.18-.52.06-.24-.12-1.01-.37-1.93-1.18-.71-.63-1.19-1.41-1.33-1.65-.14-.24 0-.37.1-.49.1-.1.24-.27.36-.4.12-.13.16-.24.24-.4.08-.16.04-.3-.02-.42-.06-.12-.54-1.3-.74-1.78-.2-.46-.4-.4-.54-.4h-.46c-.16 0-.42.06-.64.3-.22.24-.84.82-.84 2s.86 2.32.98 2.48c.12.16 1.7 2.6 4.12 3.64.58.25 1.03.4 1.38.5.58.18 1.1.16 1.52.1.46-.08 1.42-.58 1.62-1.14.2-.56.2-1.04.14-1.14-.06-.1-.22-.16-.46-.28z" fill="white"/>',
        instagram: '<path d="M12 2.163c3.204 0 3.584.012 4.85.07 1.366.062 2.633.334 3.608 1.31.974.975 1.246 2.242 1.308 3.608.058 1.265.069 1.645.069 4.849s-.012 3.584-.07 4.85c-.062 1.366-.334 2.633-1.31 3.608-.975.974-2.242 1.246-3.608 1.308C15.584 21.988 15.204 22 12 22s-3.584-.012-4.85-.07c-1.366-.062-2.633-.334-3.608-1.31C2.568 19.646 2.296 18.38 2.234 17.013 2.175 15.748 2.163 15.368 2.163 12s.012-3.584.07-4.85C2.295 5.784 2.567 4.517 3.542 3.542c.975-.974 2.242-1.246 3.608-1.308C8.416 2.175 8.796 2.163 12 2.163zm0-2.163c-3.259 0-3.667.014-4.947.072C5.69.163 4.204.535 3.014 1.725 1.824 2.915 1.452 4.4 1.38 5.748 1.32 7.028 1.306 7.436 1.306 12c0 4.564.014 4.972.072 6.252.072 1.349.444 2.834 1.634 4.024 1.19 1.19 2.675 1.562 4.024 1.634 1.28.058 1.688.072 6.252.072s4.972-.014 6.252-.072c1.349-.072 2.834-.444 4.024-1.634 1.19-1.19 1.562-2.675 1.634-4.024.058-1.28.072-1.688.072-6.252s-.014-4.972-.072-6.252c-.072-1.349-.444-2.834-1.634-4.024C19.452.535 17.967.163 16.618.091 15.338.033 14.93.019 12 .019zm0 5.838a6.162 6.162 0 1 0 0 12.324 6.162 6.162 0 0 0 0-12.324zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm6.406-11.845a1.44 1.44 0 1 0 0 2.881 1.44 1.44 0 0 0 0-2.881z" fill="white"/>',
        youtube: '<path d="M23.495 6.205a3.007 3.007 0 0 0-2.088-2.088c-1.87-.501-9.396-.501-9.396-.501s-7.507-.01-9.396.501A3.007 3.007 0 0 0 .527 6.205a31.247 31.247 0 0 0-.522 5.805 31.247 31.247 0 0 0 .522 5.783 3.007 3.007 0 0 0 2.088 2.088c1.868.502 9.396.502 9.396.502s7.506 0 9.396-.502a3.007 3.007 0 0 0 2.088-2.088 31.247 31.247 0 0 0 .5-5.783 31.247 31.247 0 0 0-.5-5.805zM9.609 15.601V8.408l6.264 3.602z" fill="white"/>'
      };
      // Углы в градусах для 1-5 кнопок (правая позиция: веер влево-вверх)
      const ANGLES = [[90],[90,140],[75,110,148],[65,95,125,158],[55,85,112,138,165]];
      const R = 74;
      const links = (c.social_links || []).filter(s => s.account).slice(0, 5);
      socialsEl.innerHTML = links.map((s, i) => {
        const deg = ANGLES[Math.min(links.length-1,4)][i];
        const rad = deg * Math.PI / 180;
        const sx = Math.round(R * Math.cos(rad)) * (isLeft ? 1 : -1);
        const sy = Math.round(-R * Math.sin(rad));
        const url = (socialUrls[s.network] || (() => '#'))(s.account || '');
        const bg = socialColors[s.network] || '#64748b';
        const icon = socialIcons[s.network] || '';
        return `<a href="${url}" target="_blank" rel="noopener noreferrer" class="aiw-soc-btn" style="background:${bg};--sx:${sx}px;--sy:${sy}px;transition-delay:${i*35}ms" title="${s.network}"><svg viewBox="0 0 24 24" width="20" height="20">${icon}</svg></a>`;
      }).join('');
    }

  }

  function renderQuickReplies(replies) {
    if (!replies || !replies.length) { quickRepliesEl.style.display = 'none'; return; }
    quickRepliesEl.style.display = 'flex';
    quickRepliesEl.innerHTML = replies.map(r =>
      `<button class="aiw-qr" data-qr="${r.replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;')}">${r}</button>`
    ).join('');
    quickRepliesEl.querySelectorAll('.aiw-qr').forEach(btn => {
      btn.addEventListener('click', () => {
        input.value = btn.dataset.qr;
        quickRepliesEl.innerHTML = '';
        quickRepliesEl.style.display = 'none';
        form.dispatchEvent(new Event('submit'));
      });
    });
  }

  function showProactive(text) {
    document.getElementById('_aiw-proactive-text').textContent = text;
    proactiveEl.style.display = 'block';
    sessionStorage.setItem('_aiw_proactive_shown', '1');
  }

  document.getElementById('_aiw-proactive-close').onclick = (e) => {
    e.stopPropagation();
    proactiveEl.style.display = 'none';
  };
  proactiveEl.onclick = () => {
    proactiveEl.style.display = 'none';
    openWidget();
  };

  // Форма контактов
  function showContactsForm(cfg) {
    if (contactsShown) return;
    contactsShown = true;
    const fields = cfg.contacts_fields || {};
    const required = cfg.contacts_required || false;
    const cfFields = document.getElementById('_aiw-cf-fields');
    cfFields.innerHTML = '';
    if (fields.name) cfFields.innerHTML += `<input id="_aiw-cf-name" type="text" placeholder="Ваше имя${required ? ' *' : ''}" />`;
    if (fields.email) cfFields.innerHTML += `<input id="_aiw-cf-email" type="email" placeholder="Email${required ? ' *' : ''}" />`;
    if (fields.phone) cfFields.innerHTML += `<input id="_aiw-cf-phone" type="tel" placeholder="Телефон${required ? ' *' : ''}" />`;
    if (cfg.contacts_title) document.getElementById('_aiw-cf-title').textContent = cfg.contacts_title;
    contactsForm.style.display = 'block';
    form.style.display = required ? 'none' : 'flex';
  }

  document.getElementById('_aiw-contacts-submit').onclick = () => {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    const cfg = config || {};
    const required = cfg.contacts_required || false;
    const name = document.getElementById('_aiw-cf-name')?.value?.trim() || '';
    const email = document.getElementById('_aiw-cf-email')?.value?.trim() || '';
    const phone = document.getElementById('_aiw-cf-phone')?.value?.trim() || '';
    const fields = cfg.contacts_fields || {};
    if (required) {
      if (fields.name && !name) { document.getElementById('_aiw-cf-name').style.borderColor = '#ef4444'; return; }
      if (fields.email && !email) { document.getElementById('_aiw-cf-email').style.borderColor = '#ef4444'; return; }
      if (fields.phone && !phone) { document.getElementById('_aiw-cf-phone').style.borderColor = '#ef4444'; return; }
    }
    ws.send(JSON.stringify({ type: 'contacts', name, email, phone }));
    contactsForm.style.display = 'none';
    form.style.display = 'flex';
    addMessage('assistant', 'Спасибо! Мы свяжемся с вами в ближайшее время.');
  };

  // ──────────────────────────────────────────────
  // WebSocket
  // ──────────────────────────────────────────────
  function connect() {
    ws = new WebSocket(`${WS_URL}?token=${TOKEN}&visitor=${visitorId}`);

    ws.onmessage = (e) => {
      const data = JSON.parse(e.data);

      if (data.type === 'history') {
        historyData = data;
        applyConfig(data.widgetConfig || {});
        // Если уже есть сообщения - кнопки быстрых ответов не показываем
        if (data.messages && data.messages.length > 0) {
          quickRepliesEl.innerHTML = '';
          quickRepliesEl.style.display = 'none';
        }
        // Сервер готов - отправляем UTM сразу после получения истории
        if (!utmSent) {
          utmSent = true;
          ws.send(JSON.stringify({ type: 'utm', utm: getUTM(), pageUrl: location.href, referrer: document.referrer }));
        }
        // Рендерим сообщения только когда виджет открыт
        if (isOpen) renderHistory(data);
        return;
      }

      if (data.type === 'typing') {
        if (data.value) showTyping(); else hideTyping();
        return;
      }

      if (data.type === 'message') {
        hideTyping();
        addMessage(data.role, data.content);
        if (!isOpen) showBadge();

        // Показываем форму контактов после 2-го сообщения ИИ если настроено
        if (data.role === 'assistant' && config.contacts_enabled && !contactsShown) {
          const aiMsgs = document.querySelectorAll('.aiw-msg-wrap._aiw-assistant').length;
          if (aiMsgs >= 2) showContactsForm(config);
        }
        return;
      }

      if (data.type === 'operator_joined') {
        operatorBanner.style.display = 'block';
        return;
      }

      if (data.type === 'contacts_saved' || data.type === 'rating_saved') return;
    };

    ws.onclose = () => {
      showReconnectBanner();
      setTimeout(() => { hideReconnectBanner(); connect(); }, 3000);
    };
    ws.onerror = () => ws.close();
  }

  // ──────────────────────────────────────────────
  // UI
  // ──────────────────────────────────────────────
  function showReconnectBanner() {
    let banner = document.getElementById('_aiw-reconnect');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = '_aiw-reconnect';
      banner.style.cssText = 'padding:8px 14px;background:#fef3c7;color:#92400e;font-size:12px;text-align:center;border-bottom:1px solid #fde68a;';
      banner.textContent = 'Переподключаемся...';
      const chatBody = document.getElementById('_aiw-messages');
      if (chatBody?.parentNode) chatBody.parentNode.insertBefore(banner, chatBody);
    }
    banner.style.display = 'block';
  }
  function hideReconnectBanner() {
    const banner = document.getElementById('_aiw-reconnect');
    if (banner) banner.style.display = 'none';
  }

  function addMessage(role, content, scroll = true) {
    const wrap = document.createElement('div');
    wrap.className = `aiw-msg-wrap _aiw-${role}`;

    const div = document.createElement('div');
    div.className = `aiw-msg aiw-msg-${role}`;
    div.textContent = content;
    wrap.appendChild(div);

    msgs.appendChild(wrap);
    if (scroll) scrollBottom();
  }

  function showTyping() {
    if (typing) return;
    typing = document.createElement('div');
    typing.className = 'aiw-msg-wrap _aiw-assistant';
    const inner = document.createElement('div');
    inner.className = 'aiw-typing';
    inner.innerHTML = '<span></span><span></span><span></span>';
    typing.appendChild(inner);
    msgs.appendChild(typing);
    scrollBottom();
  }

  function hideTyping() {
    if (typing) { typing.remove(); typing = null; }
  }

  function scrollBottom() { msgs.scrollTop = msgs.scrollHeight; }

  function showBadge() {
    unread++;
    badge.textContent = unread > 9 ? '9+' : unread;
    badge.style.display = 'flex';
  }

  function clearBadge() {
    unread = 0;
    badge.style.display = 'none';
  }

  function renderHistory(data) {
    msgs.innerHTML = '';
    if (data.messages?.length) {
      data.messages.forEach(m => addMessage(m.role === 'follow_up' ? 'assistant' : m.role, m.content, false));
    } else {
      addMessage('assistant', config.greeting || 'Привет! Чем могу помочь?', false);
    }
    scrollBottom();
    if (config.contacts_enabled && !data.messages?.length) {
      setTimeout(() => showContactsForm(config), 500);
    }
  }

  let autoOpenTimer = null;

  function openWidget(isAuto = false) {
    if (isOpen) return;
    isOpen = true;
    win.classList.add('_aiw-open');
    proactiveEl.style.display = 'none';
    clearBadge();
    if (window.innerWidth <= 768) btn.style.display = 'none';
    input.focus();
    if (isAuto) {
      const count = parseInt(sessionStorage.getItem('_aiw_auto_opens') || '0') + 1;
      sessionStorage.setItem('_aiw_auto_opens', String(count));
    }
    if (!ws || ws.readyState === WebSocket.CLOSED) {
      connect();
    } else if (historyData && msgs.children.length === 0) {
      renderHistory(historyData);
    }
    scrollBottom();
  }

  function closeWidget() {
    if (!isOpen) return;
    isOpen = false;
    win.classList.remove('_aiw-open');
    if (window.innerWidth <= 768) btn.style.display = '';
    // Повторное авто-открытие
    if (config.auto_open && config.auto_open_reopen) {
      const reopenDelay = config.auto_open_reopen_delay || 30;
      const maxOpens = config.auto_open_reopen_max === 0 ? Infinity : (config.auto_open_reopen_max || 1);
      const reopenCount = parseInt(sessionStorage.getItem('_aiw_reopen_count') || '0');
      if (reopenCount < maxOpens) {
        clearTimeout(autoOpenTimer);
        autoOpenTimer = setTimeout(() => {
          const minTime = (config.auto_open_min_time || 0) * 1000;
          const timeOnPage = Date.now() - pageOpenTime;
          if (timeOnPage >= minTime) {
            const count = parseInt(sessionStorage.getItem('_aiw_reopen_count') || '0') + 1;
            sessionStorage.setItem('_aiw_reopen_count', String(count));
            openWidget(true);
          }
        }, reopenDelay * 1000);
      }
    }
  }

  // Подключаемся при загрузке - чтобы получить конфиг и прогреть соединение
  connect();

  // Соцсети: hover (десктоп) + тап (мобилка)
  const socialsEl2 = document.getElementById('_aiw-socials');
  let socTimer2;
  const showSoc = () => { clearTimeout(socTimer2); socialsEl2.classList.add('active'); };
  const hideSoc = (ms=250) => { socTimer2 = setTimeout(() => socialsEl2.classList.remove('active'), ms); };
  btn.addEventListener('mouseenter', () => { if (socialsEl2.children.length) showSoc(); });
  btn.addEventListener('mouseleave', () => { hideSoc(); });
  socialsEl2.addEventListener('mouseenter', () => clearTimeout(socTimer2));
  socialsEl2.addEventListener('mouseleave', () => hideSoc());

  const hasHover = window.matchMedia('(hover: hover)').matches;
  btn.addEventListener('click', () => {
    if (isOpen) { clearTimeout(autoOpenTimer); closeWidget(); return; }
    const hasSoc = socialsEl2.children.length > 0;
    if (hasSoc && !hasHover) {
      if (!socialsEl2.classList.contains('active')) {
        showSoc();
        clearTimeout(socTimer2);
        socTimer2 = setTimeout(() => socialsEl2.classList.remove('active'), 3500);
        return;
      }
      socialsEl2.classList.remove('active');
    }
    openWidget();
  });

  document.getElementById('_aiw-close-btn').addEventListener('click', () => {
    clearTimeout(autoOpenTimer);
    closeWidget();
  });

  input.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 80) + 'px';
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      form.dispatchEvent(new Event('submit'));
    }
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text || !ws || ws.readyState !== WebSocket.OPEN) return;

    addMessage('user', text);
    input.value = '';
    input.style.height = 'auto';
    sendBtn.disabled = true;
    setTimeout(() => sendBtn.disabled = false, 500);

    // Скрываем быстрые ответы после первого сообщения
    quickRepliesEl.innerHTML = '';
    quickRepliesEl.style.display = 'none';

    const payload = { type: 'message', content: text };
    ws.send(JSON.stringify(payload));
    scrollBottom();
  });

})();
