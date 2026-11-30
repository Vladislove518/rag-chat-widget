const db = require('../db');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');

const CLIENT_ID = process.env.BITRIX24_CLIENT_ID || '';
const CLIENT_SECRET = process.env.BITRIX24_CLIENT_SECRET || '';
const BASE_URL = process.env.BASE_URL || 'https://convspace.ru';
const REDIRECT_URI = BASE_URL + '/api/integrations/bitrix24/callback';
const TOKEN_URL = 'https://oauth.bitrix.info/oauth/token/';
const JWT_SECRET = process.env.JWT_SECRET || 'convspace-local-secret-2026';

function isConfigured() {
  return !!(CLIENT_ID && CLIENT_SECRET);
}

function buildState(tenantId) {
  return jwt.sign({ tenantId, nonce: crypto.randomBytes(8).toString('hex') }, JWT_SECRET, { expiresIn: '10m' });
}

function parseState(state) {
  return jwt.verify(state, JWT_SECRET);
}

function getAuthUrl(portalDomain, tenantId) {
  const state = buildState(tenantId);
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: 'code',
    redirect_uri: REDIRECT_URI,
    state
  });
  return `https://${portalDomain}/oauth/authorize/?${params.toString()}`;
}

async function exchangeCode(code) {
  const r = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      redirect_uri: REDIRECT_URI,
      code
    })
  });
  const data = await r.json();
  if (data.error) throw new Error(data.error_description || data.error);
  return data;
}

async function doRefresh(refreshToken) {
  const r = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      refresh_token: refreshToken
    })
  });
  const data = await r.json();
  if (data.error) throw new Error(data.error_description || data.error);
  return data;
}

async function getValidToken(tenantId) {
  const { data: tenant } = await db.from('tenants').select('widget_config').eq('id', tenantId).single();
  const cfg = tenant?.widget_config || {};
  const b24 = cfg.integrations?._bitrix24_oauth;
  if (!b24?.access_token) throw new Error('Bitrix24 не подключён');

  // Обновить токен если истекает через минуту
  const expiresAt = new Date(b24.expires_at).getTime();
  if (Date.now() + 60000 >= expiresAt) {
    const refreshed = await doRefresh(b24.refresh_token);
    b24.access_token = refreshed.access_token;
    b24.refresh_token = refreshed.refresh_token;
    b24.expires_at = new Date(Date.now() + refreshed.expires_in * 1000).toISOString();
    if (refreshed.client_endpoint) b24.client_endpoint = refreshed.client_endpoint;
    cfg.integrations._bitrix24_oauth = b24;
    await db.from('tenants').update({ widget_config: cfg }).eq('id', tenantId);
  }

  return { token: b24.access_token, endpoint: b24.client_endpoint };
}

async function callApi(endpoint, accessToken, method, params = {}) {
  const url = `${endpoint}${method}.json`;
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ auth: accessToken, ...params })
  });
  const data = await r.json();
  if (data.error) throw new Error(`${data.error}: ${data.error_description || ''}`);
  return data.result;
}

async function getFunnels(tenantId) {
  const { token, endpoint } = await getValidToken(tenantId);
  const result = await callApi(endpoint, token, 'crm.dealcategory.list');
  return [{ ID: '0', NAME: 'Основная воронка' }, ...(result || [])];
}

async function getStages(tenantId, entityType, funnelId) {
  const { token, endpoint } = await getValidToken(tenantId);
  if (entityType === 'deal') {
    const result = await callApi(endpoint, token, 'crm.dealcategory.stage.list', { id: funnelId || 0 });
    return (result || []).map(s => ({ id: s.STATUS_ID, name: s.NAME }));
  } else {
    const result = await callApi(endpoint, token, 'crm.status.list', { filter: { ENTITY_ID: 'STATUS' } });
    return (result || []).map(s => ({ id: s.STATUS_ID, name: s.NAME }));
  }
}

const DEFAULT_FIELD_MAP = {
  name: 'NAME',
  email: 'EMAIL',
  phone: 'PHONE',
  page_url: 'SOURCE_DESCRIPTION',
  utm_source: 'UTM_SOURCE',
  utm_medium: 'UTM_MEDIUM',
  utm_campaign: 'UTM_CAMPAIGN',
  chat: 'COMMENTS'
};

async function pushLead(tenantId, leadData) {
  const { data: tenant } = await db.from('tenants').select('widget_config').eq('id', tenantId).single();
  const cfg = tenant?.widget_config || {};
  const b24 = cfg.integrations?._bitrix24_oauth;
  if (!b24?.access_token) return null;

  const { token, endpoint } = await getValidToken(tenantId);
  const entityType = b24.entity_type || 'lead';
  const fieldMap = b24.field_map || DEFAULT_FIELD_MAP;
  const statusId = b24.status_id || 'NEW';
  const funnelId = b24.funnel_id;

  const fields = {
    TITLE: `Лид с сайта${leadData.name ? ': ' + leadData.name : ''}`,
    SOURCE_ID: 'WEB'
  };

  if (entityType === 'deal') {
    fields.STAGE_ID = statusId;
    if (funnelId && funnelId !== '0') fields.CATEGORY_ID = funnelId;
  } else {
    fields.STATUS_ID = statusId;
  }

  const values = {
    name: leadData.name,
    email: leadData.email,
    phone: leadData.phone,
    page_url: leadData.pageUrl,
    utm_source: leadData.utmSource,
    utm_medium: leadData.utmMedium,
    utm_campaign: leadData.utmCampaign,
    chat: leadData.chatTranscript
  };

  for (const [widgetField, bitrixField] of Object.entries(fieldMap)) {
    if (!bitrixField || !values[widgetField]) continue;
    if (bitrixField === 'EMAIL') fields.EMAIL = [{ VALUE: values[widgetField], VALUE_TYPE: 'WORK' }];
    else if (bitrixField === 'PHONE') fields.PHONE = [{ VALUE: values[widgetField], VALUE_TYPE: 'WORK' }];
    else fields[bitrixField] = values[widgetField];
  }

  const method = entityType === 'deal' ? 'crm.deal.add' : 'crm.lead.add';
  return await callApi(endpoint, token, method, { fields });
}

module.exports = { isConfigured, getAuthUrl, exchangeCode, parseState, getFunnels, getStages, pushLead, DEFAULT_FIELD_MAP, REDIRECT_URI };
