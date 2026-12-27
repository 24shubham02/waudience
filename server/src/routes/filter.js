/**
 * src/routes/filter.js — WhatsApp Number Validator & Background Worker Routes
 * -------------------------------------------------------------------------
 */

const express = require('express');
const router = express.Router();
const path = require('path');
const multer = require('multer');
const { requireAuth } = require('../middleware/auth');
const filterQueue = require('../services/filterQueue');
const db = require('../db');

// Configure multer storage for file uploads up to 50MB
const uploadDir = path.join(__dirname, '../../data/uploads');
const upload = multer({
  dest: uploadDir,
  limits: { fileSize: 50 * 1024 * 1024 } // 50MB
});

router.use(requireAuth);

/**
 * POST /api/filter/upload
 * Accepts Excel (.xlsx, .xls), CSV, TXT files or rawText string.
 * Queues validation task in the background worker.
 */
router.post('/upload', upload.single('file'), async (req, res) => {
  try {
    const inputPath = req.file ? req.file.path : null;
    const originalName = req.file ? req.file.originalname : '';
    const rawText = req.body ? req.body.rawText : '';
    const taskType = (req.body && req.body.taskType) ? String(req.body.taskType).trim().toLowerCase() : 'validator';
    const enrichBusiness = taskType === 'business' || (req.body && (req.body.enrichBusiness === true || req.body.enrichBusiness === 'true'));

    if (!inputPath && (!rawText || !rawText.trim())) {
      return res.status(400).json({
        ok: false,
        error: 'Please upload an Excel/CSV file or paste phone numbers.'
      });
    }

    const { numbers, total, fileName } = filterQueue.parseNumbers(inputPath, rawText, originalName);

    if (total === 0) {
      return res.status(400).json({
        ok: false,
        error: 'No valid phone numbers found. Numbers must have 7 to 15 digits.'
      });
    }

    const task = filterQueue.createFilterTask({
      userId: req.user.id,
      numbers,
      fileName,
      taskType,
      enrichBusiness
    });

    db.recordActivity(req.user.id, {
      tool: taskType === 'business' ? 'Business Leads Finder' : 'Number Validator',
      action: 'Queued bulk validation',
      details: `${total.toLocaleString()} numbers (${fileName})`,
      ip: req.ip || ''
    });

    const actionLabel = taskType === 'business' ? 'B2B business qualification' : 'active WhatsApp verification';
    return res.json({
      ok: true,
      message: `Enqueued ${total.toLocaleString()} numbers for background ${actionLabel}.`,
      task
    });
  } catch (err) {
    console.error('[Upload/Enqueue Error]', err);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * GET /api/filter/tasks
 * Returns user's task history (optionally filtered by ?type=validator or ?type=business)
 */
router.get('/tasks', (req, res) => {
  try {
    let tasks = filterQueue.getTasksForUser(req.user.id);
    if (req.query && req.query.type) {
      const qType = String(req.query.type).toLowerCase();
      tasks = tasks.filter((t) => (t.taskType || 'validator') === qType);
    }
    return res.json({ ok: true, tasks });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * GET /api/filter/tasks/:id
 * Live status & progress of a specific task
 */
router.get('/tasks/:id', (req, res) => {
  try {
    const task = filterQueue.getTask(req.params.id);
    if (!task || task.userId !== req.user.id) {
      return res.status(404).json({ ok: false, error: 'Task not found.' });
    }
    return res.json({ ok: true, task });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * POST /api/filter/tasks/:id/cancel
 * Cancels a running or pending task
 */
router.post('/tasks/:id/cancel', (req, res) => {
  try {
    filterQueue.cancelTask(req.params.id, req.user.id);
    return res.json({ ok: true, message: 'Validation task cancelled.' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * DELETE /api/filter/tasks/:id
 * Deletes task metadata and result files
 */
router.delete('/tasks/:id', (req, res) => {
  try {
    filterQueue.deleteTask(req.params.id, req.user.id);
    return res.json({ ok: true, message: 'Task deleted successfully.' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * GET /api/filter/tasks/:id/download/:type
 * Streams result file: active-csv, all-csv, vcf
 */
router.get('/tasks/:id/download/:type', (req, res) => {
  try {
    const { filePath, downloadName } = filterQueue.getResultFilePath(
      req.params.id,
      req.user.id,
      req.params.type
    );

    res.download(filePath, downloadName, (err) => {
      if (err && !res.headersSent) {
        res.status(500).json({ ok: false, error: 'Failed to download result file.' });
      }
    });
  } catch (err) {
    return res.status(400).json({ ok: false, error: err.message });
  }
});

/**
 * Legacy POST /api/filter/validate-numbers for backward compatibility
 */
router.post('/validate-numbers', async (req, res) => {
  try {
    const { numbers, rawText, enrichBusiness } = req.body;
    let textInput = rawText;
    if (Array.isArray(numbers) && numbers.length > 0) {
      textInput = numbers.join('\n');
    }

    const { numbers: cleanList, total, fileName } = filterQueue.parseNumbers(null, textInput, 'quick_check.txt');
    if (total === 0) {
      return res.status(400).json({ ok: false, error: 'No phone numbers provided to validate.' });
    }

    const task = filterQueue.createFilterTask({
      userId: req.user.id,
      numbers: cleanList,
      fileName,
      enrichBusiness: Boolean(enrichBusiness)
    });

    db.recordActivity(req.user.id, {
      tool: enrichBusiness ? 'Business Leads Finder' : 'Number Validator',
      action: 'Validated numbers',
      details: `${total.toLocaleString()} numbers`,
      ip: req.ip || ''
    });

    return res.json({
      ok: true,
      queued: true,
      task
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

module.exports = router;
