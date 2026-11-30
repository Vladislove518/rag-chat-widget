const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { saveDocument, deleteDocumentChunks } = require('../services/vectorStore');

const upload = multer({
  dest: path.join(__dirname, '../../uploads'),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ['.pdf', '.txt', '.docx'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowed.includes(ext)) cb(null, true);
    else cb(new Error('Поддерживаются только PDF, TXT, DOCX'));
  }
});

async function extractText(filePath, originalName) {
  const ext = path.extname(originalName).toLowerCase();
  if (ext === '.txt') return fs.readFileSync(filePath, 'utf-8');
  if (ext === '.pdf') {
    const pdfParse = require('pdf-parse');
    const data = await pdfParse(fs.readFileSync(filePath));
    return data.text;
  }
  if (ext === '.docx') {
    const mammoth = require('mammoth');
    const result = await mammoth.extractRawText({ path: filePath });
    return result.value;
  }
  throw new Error('Неподдерживаемый формат');
}

router.post('/upload', requireAuth, upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Файл не загружен' });

  const tenantId = req.tenant.id;
  const documentId = uuidv4();

  try {
    const text = await extractText(req.file.path, req.file.originalname);
    if (!text?.trim()) {
      fs.unlinkSync(req.file.path);
      return res.status(400).json({ error: 'Не удалось извлечь текст из файла' });
    }

    await db.from('documents').insert({
      id: documentId, tenant_id: tenantId,
      filename: req.file.filename, original_name: req.file.originalname
    });

    res.json({ id: documentId, name: req.file.originalname, status: 'processing' });

    saveDocument(tenantId, documentId, text, req.file.originalname)
      .then(n => console.log(`✅ "${req.file.originalname}" → ${n} чанков`))
      .catch(err => console.error(`❌ Ошибка векторизации:`, err))
      .finally(() => { if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path); });

  } catch (err) {
    if (fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    res.status(500).json({ error: err.message || 'Ошибка обработки файла' });
  }
});

router.get('/', requireAuth, async (req, res) => {
  const { data, error } = await db.from('documents')
    .select('id, original_name, chunk_count, created_at')
    .eq('tenant_id', req.tenant.id)
    .order('created_at', { ascending: false });
  if (error) return res.status(500).json({ error: 'Ошибка загрузки списка' });
  res.json(data);
});

router.delete('/:id', requireAuth, async (req, res) => {
  const { data: doc } = await db.from('documents')
    .select('id').eq('id', req.params.id).eq('tenant_id', req.tenant.id).maybeSingle();
  if (!doc) return res.status(404).json({ error: 'Документ не найден' });

  await deleteDocumentChunks(req.params.id);
  await db.from('documents').delete().eq('id', req.params.id);
  res.json({ success: true });
});

module.exports = router;
