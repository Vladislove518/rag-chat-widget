const db = require('../db');
const { getEmbedding } = require('./openai');

function splitIntoChunks(text, chunkSize = 500, overlap = 50) {
  const words = text.split(/\s+/).filter(Boolean);
  const chunks = [];
  let i = 0;
  while (i < words.length) {
    const chunk = words.slice(i, i + chunkSize).join(' ');
    if (chunk.trim()) chunks.push(chunk.trim());
    i += chunkSize - overlap;
  }
  return chunks;
}

async function saveDocument(tenantId, documentId, text, filename) {
  const chunks = splitIntoChunks(text);
  console.log(`📄 Разбиваем "${filename}" на ${chunks.length} чанков`);

  for (const chunk of chunks) {
    const embedding = await getEmbedding(chunk);
    await db.from('document_chunks').insert({
      tenant_id: tenantId,
      document_id: documentId,
      content: chunk,
      embedding: JSON.stringify(embedding)
    });
  }

  await db.from('documents').update({ chunk_count: chunks.length }).eq('id', documentId);
  return chunks.length;
}

async function searchContext(tenantId, query, topK = 4) {
  try {
    const embedding = await getEmbedding(query);
    const { data, error } = await db.rpc('search_chunks', {
      query_embedding: JSON.stringify(embedding),
      p_tenant_id: tenantId,
      top_k: topK,
      threshold: 0.3
    });
    if (!error && data?.length) return data.map(r => r.content).join('\n\n---\n\n');
  } catch {
    // embeddings недоступны - используем простой текстовый поиск
  }

  // Fallback: поиск по ключевым словам
  const keywords = query.toLowerCase().split(/\s+/).filter(w => w.length > 3);
  if (!keywords.length) return null;

  const { data: chunks } = await db.from('document_chunks')
    .select('content')
    .eq('tenant_id', tenantId)
    .limit(100);

  if (!chunks?.length) return null;

  const scored = chunks.map(c => {
    const text = c.content.toLowerCase();
    const score = keywords.reduce((s, kw) => s + (text.includes(kw) ? 1 : 0), 0);
    return { content: c.content, score };
  }).filter(c => c.score > 0).sort((a, b) => b.score - a.score).slice(0, topK);

  return scored.length ? scored.map(c => c.content).join('\n\n---\n\n') : null;
}

async function deleteDocumentChunks(documentId) {
  await db.from('document_chunks').delete().eq('document_id', documentId);
}

module.exports = { saveDocument, searchContext, deleteDocumentChunks };
