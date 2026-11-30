const OpenAI = require('openai');
require('dotenv').config();

const chatClient = new OpenAI({
  apiKey: process.env.APINET_KEY,
  baseURL: 'https://apinet.cloud/v1'
});

const embeddingClient = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY
});

// Приоритет: сначала дешевле, потом дороже
// apinet.cloud может убрать любую модель без предупреждения
const MODEL_PRIORITY = [
  'gpt-4o-mini',
  'gpt-4.1-mini',
  'gpt-5.4-mini',
  'gpt-4.1',
  'gpt-4o',
  'gpt-5.4',
];

// Кеш активной модели - не тестируем на каждый запрос
let cachedModel = process.env.APINET_MODEL || null;
let cacheTime = process.env.APINET_MODEL ? Date.now() : 0;
const CACHE_TTL = 30 * 60 * 1000; // 30 минут

// Коды ошибок, означающие "эта модель недоступна, пробуй следующую"
function isModelUnavailable(e) {
  return e.status === 400 || e.status === 404 || e.status === 503 || e.code === 'model_not_found';
}

async function findActiveModel() {
  const now = Date.now();
  if (cachedModel && now - cacheTime < CACHE_TTL) return cachedModel;

  for (const model of MODEL_PRIORITY) {
    try {
      await chatClient.chat.completions.create({
        model,
        messages: [{ role: 'user', content: 'test' }],
        max_tokens: 1
      });
      cachedModel = model;
      cacheTime = now;
      console.log(`[AI] Активная модель: ${model}`);
      return model;
    } catch (e) {
      if (isModelUnavailable(e)) {
        console.warn(`[AI] ${model} недоступна (${e.status})`);
        continue;
      }
      // 429 rate limit - модель есть, но запросов много → используем её
      if (e.status === 429) {
        cachedModel = model;
        cacheTime = now;
        return model;
      }
      // Любая другая ошибка - пробуем следующую
      console.warn(`[AI] ${model} ошибка: ${e.status} ${e.message}`);
    }
  }
  throw new Error('Нет доступных AI-моделей');
}

async function getEmbedding(text) {
  const response = await embeddingClient.embeddings.create({
    model: 'text-embedding-3-small',
    input: text.slice(0, 8000)
  });
  return response.data[0].embedding;
}

async function getChatResponse({ userMessage, context, systemPrompt, history = [], temperature = 0.7, maxTokens }) {
  const messages = [
    {
      role: 'system',
      content: `${systemPrompt}\n\n${context ? `Информация из базы знаний:\n${context}` : ''}\n\nОтвечай кратко и по делу. Если информации нет в базе знаний - честно скажи, что не знаешь, и предложи связаться с менеджером.`
    },
    ...history.slice(-6),
    { role: 'user', content: userMessage }
  ];

  // Пробуем кешированную модель
  let model = await findActiveModel();

  try {
    const response = await chatClient.chat.completions.create({
      model,
      messages,
      max_tokens: maxTokens || 500,
      temperature
    });
    return response.choices[0].message.content;
  } catch (e) {
    // Кешированная модель отвалилась - сбрасываем кеш и перебираем все
    if (isModelUnavailable(e) || e.status === 429) {
      console.warn(`[AI] Кешированная модель ${model} отвалилась (${e.status}), перебираю...`);
      cachedModel = null;
      cacheTime = 0;

      for (const fallback of MODEL_PRIORITY.filter(m => m !== model)) {
        try {
          const response = await chatClient.chat.completions.create({
            model: fallback,
            messages,
            max_tokens: maxTokens || 500,
            temperature
          });
          cachedModel = fallback;
          cacheTime = Date.now();
          console.log(`[AI] Переключился на: ${fallback}`);
          return response.choices[0].message.content;
        } catch (fe) {
          if (isModelUnavailable(fe)) { console.warn(`[AI] fallback ${fallback} тоже недоступна`); continue; }
          throw fe;
        }
      }
    }
    throw e;
  }
}

module.exports = { getEmbedding, getChatResponse };
