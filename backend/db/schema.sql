-- Расширение для векторного поиска
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Клиенты (бизнесы, которые используют виджет)
CREATE TABLE IF NOT EXISTS tenants (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name VARCHAR(255) NOT NULL,
  email VARCHAR(255) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL DEFAULT '',  -- хэш пароля (bcrypt)
  api_key VARCHAR(255) UNIQUE NOT NULL,            -- ключ для API
  widget_token VARCHAR(255) UNIQUE NOT NULL,       -- токен для виджета на сайте
  telegram_chat_id BIGINT,                       -- куда слать уведомления оператору
  widget_config JSONB DEFAULT '{
    "primaryColor": "#2563eb",
    "title": "Онлайн-консультант",
    "greeting": "Привет! Чем могу помочь?",
    "placeholder": "Напишите вопрос...",
    "position": "right"
  }'::jsonb,
  ai_system_prompt TEXT DEFAULT 'Ты вежливый помощник. Отвечай на вопросы на основе предоставленной информации. Если не знаешь ответа - скажи об этом честно.',
  messages_used INT DEFAULT 0,
  messages_limit INT DEFAULT 10000,
  created_at TIMESTAMP DEFAULT NOW()
);

-- Диалоги посетителей
CREATE TABLE IF NOT EXISTS conversations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
  visitor_id VARCHAR(255) NOT NULL,             -- случайный ID браузера
  visitor_name VARCHAR(255),
  visitor_email VARCHAR(255),
  visitor_phone VARCHAR(255),
  utm_source VARCHAR(255),
  utm_medium VARCHAR(255),
  utm_campaign VARCHAR(255),
  utm_content VARCHAR(255),
  utm_term VARCHAR(255),
  page_url TEXT,
  referrer TEXT,
  status VARCHAR(50) DEFAULT 'active',          -- active, completed, handed_off
  operator_mode BOOLEAN DEFAULT false,           -- true = оператор подключился
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

-- Сообщения
CREATE TABLE IF NOT EXISTS messages (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  conversation_id UUID REFERENCES conversations(id) ON DELETE CASCADE,
  role VARCHAR(50) NOT NULL,                    -- user, assistant, operator
  content TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT NOW()
);

-- Документы базы знаний
CREATE TABLE IF NOT EXISTS documents (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
  filename VARCHAR(255) NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  chunk_count INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT NOW()
);

-- Чанки документов с векторами (1536 - размер эмбеддингов text-embedding-3-small)
CREATE TABLE IF NOT EXISTS document_chunks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID REFERENCES tenants(id) ON DELETE CASCADE,
  document_id UUID REFERENCES documents(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  embedding vector(1536),
  created_at TIMESTAMP DEFAULT NOW()
);

-- Индекс для быстрого косинусного поиска
CREATE INDEX IF NOT EXISTS document_chunks_embedding_idx
  ON document_chunks USING ivfflat (embedding vector_cosine_ops)
  WITH (lists = 100);

-- Функция: обновление updated_at у диалогов
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER conversations_updated_at
  BEFORE UPDATE ON conversations
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

-- Функция косинусного поиска чанков (используется векторным хранилищем)
CREATE OR REPLACE FUNCTION search_chunks(
  query_embedding vector(1536),
  p_tenant_id uuid,
  top_k int DEFAULT 4,
  threshold float DEFAULT 0.3
)
RETURNS TABLE(content text, similarity float)
LANGUAGE sql STABLE
AS $$
  SELECT content, 1 - (embedding <=> query_embedding) AS similarity
  FROM document_chunks
  WHERE tenant_id = p_tenant_id
    AND 1 - (embedding <=> query_embedding) > threshold
  ORDER BY embedding <=> query_embedding
  LIMIT top_k;
$$;
