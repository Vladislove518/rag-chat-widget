# RAG Chat Widget (multi-tenant SaaS)

An embeddable AI chat widget for websites. Each client (tenant) uploads its own knowledge base,
the bot answers visitors from it, and a human operator can take over the conversation in Telegram.
Built and launched as my own product (Convspace).

> Demo copy of a project that runs in production. Keys, client data and company names are removed,
> so it won't run as is. The working repos are private, I can show them on a call.

## Features

- RAG over the client's documents: PDF/DOCX/TXT upload -> chunking with overlap -> embeddings
  -> pgvector similarity search -> answer grounded in the top chunks.
- Multi-tenant: every tenant has its own documents, settings, widget key and usage limits.
- Operator handoff: a conversation can be escalated to a manager in Telegram and answered from there;
  replies reach the site visitor in real time over WebSocket.
- Client dashboard: documents, conversations, analytics with UTM sources, integrations (webhooks to CRM).
- Lifecycle emails and cron jobs: trial ending, message limit reached, weekly report, inactive widget.

## Architecture

```
widget/widget.js --HTTP/WebSocket--> backend/server.js (Express)
                                     |- routes/chat.js        RAG answer + operator mode
                                     |- routes/documents.js   upload, parse, embed
                                     |- services/vectorStore  chunking + pgvector search
                                     |- services/telegram     operator handoff
                                     '- services/cron         lifecycle emails
                                     PostgreSQL + pgvector (Supabase, later self-hosted)
dashboard/  tenant admin panel
```

## Stack

Node.js, Express, WebSocket (ws), PostgreSQL + pgvector, OpenAI API (chat + embeddings),
Telegram Bot API, JWT auth, Resend, deployed on a VPS with PM2.

## Run locally

```bash
npm install
cp .env.example .env    # DATABASE_URL, OPENAI_API_KEY, JWT_SECRET, ...
psql "$DATABASE_URL" -f backend/db/schema.sql
npm run dev
```
