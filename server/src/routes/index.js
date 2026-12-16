const express = require('express');
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');

const { parseCSV, parseText } = require('../utils/csvParser');
const { renderTemplate, validateTemplate } = require('../utils/templateEngine');
const { normalizeAndMergeEntries } = require('../utils/mergeAndNormalize');

const DEFAULT_TEMPLATE = 'Hello {{name}}! Your number is {{number}}.';
const MAX_RECIPIENTS = 5000;

// Safety floors: these keep sending at a human-like pace regardless of client input
const LIMITS = {
  minDelay: { min: 2, max: 600, def: 5 },
  maxDelay: { min: 2, max: 900, def: 15 },
  maxPerHour: { min: 1, max: 200, def: 50 },
  maxPerDay: { min: 1, max: 1000, def: 500 }
};

function clampInt(value, { min, max, def }) {
  const n = parseInt(value, 10);
  if (Number.isNaN(n)) return def;
  return Math.min(max, Math.max(min, n));
}

function normalizeOptions(options = {}) {
  const minDelay = clampInt(options.minDelay ?? process.env.DEFAULT_MIN_DELAY, LIMITS.minDelay);
  const maxDelay = Math.max(minDelay, clampInt(options.maxDelay ?? process.env.DEFAULT_MAX_DELAY, LIMITS.maxDelay));
  return {
    minDelay,
    maxDelay,
    randomize: options.randomize !== false,
    maxPerHour: clampInt(options.maxPerHour ?? process.env.DEFAULT_MAX_PER_HOUR, LIMITS.maxPerHour),
    maxPerDay: clampInt(options.maxPerDay ?? process.env.DEFAULT_MAX_PER_DAY, LIMITS.maxPerDay),
    skipPreviouslySent: options.skipPreviouslySent !== false
  };
}

function mergeOptions() {
  return {
    minLength: parseInt(process.env.MIN_PHONE_LENGTH || '8', 10),
    defaultCountryCode: process.env.DEFAULT_COUNTRY_CODE || ''
  };
}

function csvEscape(value) {
  const s = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * @param {Object} deps
 * @param {Object} deps.db
 * @param {import('../services/jobRunner').JobRunner} deps.runner
 * @param {Object} deps.whatsapp
 * @param {Object} deps.logger
 */
function createRouter({ db, runner, whatsapp, logger }) {
  const router = express.Router();

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024 }, // 5MB max
    fileFilter: (req, file, cb) => {
      const ok = /\.(csv|txt)$/i.test(file.originalname) || /csv|text\/plain|excel/.test(file.mimetype);
      cb(ok ? null : new Error('Only .csv files are allowed'), ok);
    }
  });

  const handle = (fn) => async (req, res) => {
    try {
      await fn(req, res);
    } catch (error) {
      const status = error.status || 500;
      if (status >= 500) logger.error('API error', { path: req.path, error: error.message, stack: error.stack });
      res.status(status).json({
        error: status >= 500 ? 'internal_error' : 'request_error',
        message: error.message
      });
    }
  };

  /**
   * POST /api/validate
   * Validate input data (text and/or CSV) and return the merged, deduplicated list with a preview
   */
  router.post('/validate', (req, res, next) => {
    upload.single('csvFile')(req, res, (err) => {
      if (err) {
        return res.status(400).json({ error: 'validation_error', message: err.message });
      }
      next();
    });
  }, handle(async (req, res) => {
    const { rawText } = req.body;
    const file = req.file;
    const hasText = typeof rawText === 'string' && rawText.trim().length > 0;

    if (!hasText && !file) {
      return res.status(400).json({
        error: 'validation_error',
        message: 'Provide phone numbers in the text box, upload a CSV file, or both'
      });
    }

    const textEntries = hasText ? parseText(rawText) : [];
    let csvEntries = [];
    if (file) {
      try {
        csvEntries = await parseCSV(file.buffer);
      } catch (err) {
        return res.status(400).json({
          error: 'validation_error',
          message: `Failed to parse CSV file: ${err.message}`
        });
      }
    }

    const { entries, duplicatesRemoved, invalidRemoved, invalidSamples, sourceCounts } =
      normalizeAndMergeEntries(textEntries, csvEntries, mergeOptions());

    if (entries.length === 0) {
      return res.status(400).json({
        error: 'validation_error',
        message: 'No valid phone numbers found. Use international format with country code, e.g. 919876543210',
        invalidRemoved,
        invalidSamples
      });
    }

    if (entries.length > MAX_RECIPIENTS) {
      return res.status(400).json({
        error: 'validation_error',
        message: `Too many recipients (${entries.length}). Maximum per job is ${MAX_RECIPIENTS}.`
      });
    }

    const template = req.body.template || DEFAULT_TEMPLATE;
    const templateValidation = validateTemplate(template);

    const preview = entries.slice(0, 3).map((entry) => ({
      number: entry.number,
      name: entry.name,
      exampleMessage: templateValidation.valid ? renderTemplate(template, entry) : null
    }));

    const alreadyMessaged = entries.filter((e) => db.hasNumberBeenSent(e.number)).length;

    res.json({
      entries,
      preview,
      duplicatesRemoved,
      invalidRemoved,
      invalidSamples,
      alreadyMessaged,
      sourceCounts,
      total: entries.length,
      templateErrors: templateValidation.errors
    });
  }));

  /**
   * POST /api/start
   * Start a new sending job
   */
  router.post('/start', handle(async (req, res) => {
    const { entries, template, options, consent } = req.body || {};

    if (consent !== true) {
      return res.status(400).json({
        error: 'consent_required',
        message: 'You must confirm that all recipients have agreed to receive messages'
      });
    }

    if (!Array.isArray(entries) || entries.length === 0) {
      return res.status(400).json({ error: 'validation_error', message: 'Entries array is required' });
    }

    const templateValidation = validateTemplate(template);
    if (!templateValidation.valid) {
      return res.status(400).json({
        error: 'validation_error',
        message: templateValidation.errors.join(' '),
        details: templateValidation.errors
      });
    }

    if (!whatsapp.isReady()) {
      return res.status(400).json({
        error: 'whatsapp_not_connected',
        message: 'WhatsApp is not connected. Please scan the QR code first.'
      });
    }

    // Server-side normalization & deduplication safeguard
    const { entries: normalizedEntries, duplicatesRemoved } =
      normalizeAndMergeEntries(entries, [], mergeOptions());

    if (normalizedEntries.length === 0) {
      return res.status(400).json({
        error: 'validation_error',
        message: 'No valid entries after normalization and deduplication'
      });
    }
    if (normalizedEntries.length > MAX_RECIPIENTS) {
      return res.status(400).json({
        error: 'validation_error',
        message: `Too many recipients. Maximum per job is ${MAX_RECIPIENTS}.`
      });
    }

    const jobOptions = normalizeOptions(options);
    const jobId = `job-${uuidv4()}`;
    runner.startJob(jobId, template, normalizedEntries, jobOptions);

    logger.info(`Job ${jobId} started with ${normalizedEntries.length} messages (duplicates removed: ${duplicatesRemoved})`);
    res.json({ jobId, total: normalizedEntries.length, options: jobOptions });
  }));

  /**
   * POST /api/control
   * Control job execution (pause / resume / stop / retry)
   */
  router.post('/control', handle(async (req, res) => {
    const { jobId, action } = req.body || {};

    if (!jobId || !action) {
      return res.status(400).json({ error: 'validation_error', message: 'jobId and action are required' });
    }

    switch (action) {
      case 'pause':
        runner.pause(jobId);
        break;
      case 'resume':
        runner.resume(jobId);
        break;
      case 'stop':
        runner.stop(jobId);
        break;
      case 'retry':
        runner.retryFailed(jobId);
        break;
      default:
        return res.status(400).json({
          error: 'validation_error',
          message: 'Invalid action. Must be pause, resume, stop or retry'
        });
    }

    res.json({ success: true, jobId, action, job: runner.getSummary(jobId) });
  }));

  /**
   * POST /api/retry  { jobId } - retry all failed messages of a job
   */
  router.post('/retry', handle(async (req, res) => {
    const { jobId } = req.body || {};
    if (!jobId) {
      return res.status(400).json({ error: 'validation_error', message: 'jobId is required' });
    }
    const requeued = runner.retryFailed(jobId);
    res.json({ success: true, jobId, requeued, job: runner.getSummary(jobId) });
  }));

  /**
   * GET /api/status/:jobId
   */
  router.get('/status/:jobId', handle(async (req, res) => {
    const summary = runner.getSummary(req.params.jobId);
    if (!summary) {
      return res.status(404).json({ error: 'not_found', message: 'Job not found' });
    }
    res.json(summary);
  }));

  /**
   * GET /api/jobs - recent jobs with summaries
   */
  router.get('/jobs', handle(async (req, res) => {
    const limit = Math.min(100, parseInt(req.query.limit, 10) || 20);
    const jobs = db.listJobs(limit).map((job) => runner.getSummary(job.id));
    res.json({ jobs });
  }));

  /**
   * GET /api/jobs/:jobId/recipients?status=failed
   */
  router.get('/jobs/:jobId/recipients', handle(async (req, res) => {
    if (!db.getJob(req.params.jobId)) {
      return res.status(404).json({ error: 'not_found', message: 'Job not found' });
    }
    const recipients = db.getJobRecipients(req.params.jobId, {
      status: req.query.status || undefined,
      limit: Math.min(5000, parseInt(req.query.limit, 10) || 1000),
      offset: parseInt(req.query.offset, 10) || 0
    });
    res.json({ recipients });
  }));

  /**
   * GET /api/jobs/:jobId/export - CSV report of every recipient
   */
  router.get('/jobs/:jobId/export', handle(async (req, res) => {
    const job = db.getJob(req.params.jobId);
    if (!job) {
      return res.status(404).json({ error: 'not_found', message: 'Job not found' });
    }
    const rows = db.getJobRecipients(job.id, { limit: 100000 });
    const header = ['number', 'name', 'status', 'attempts', 'sent_at', 'error', 'message'];
    const lines = [header.join(',')].concat(rows.map((r) => [
      r.number,
      r.name,
      r.status,
      r.attempts,
      r.sent_at ? new Date(r.sent_at).toISOString() : '',
      r.error,
      r.message
    ].map(csvEscape).join(',')));

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${job.id}-report.csv"`);
    res.send('﻿' + lines.join('\r\n'));
  }));

  /**
   * GET /api/logs?jobId=...&limit=100 - recipients and errors for a job
   */
  router.get('/logs', handle(async (req, res) => {
    const { jobId } = req.query;
    const limit = Math.min(1000, parseInt(req.query.limit, 10) || 100);

    if (!jobId) {
      return res.status(400).json({ error: 'validation_error', message: 'jobId is required' });
    }

    const messages = db.getJobRecipients(jobId, { limit });
    const errors = db.getJobErrors(jobId, limit);
    res.json({ messages, errors, total: messages.length + errors.length });
  }));

  /**
   * GET /api/qr - current QR code (404 if none)
   */
  router.get('/qr', handle(async (req, res) => {
    const qr = whatsapp.getQR();
    if (!qr) {
      return res.status(404).json({ error: 'not_found', message: 'No QR code available right now' });
    }
    res.json(qr);
  }));

  /**
   * GET /api/whatsapp/status
   */
  router.get('/whatsapp/status', handle(async (req, res) => {
    res.json(whatsapp.getStatus());
  }));

  /**
   * POST /api/whatsapp/logout - unlink this device and show a new QR code
   */
  router.post('/whatsapp/logout', handle(async (req, res) => {
    await whatsapp.logout();
    res.json({ success: true });
  }));

  return router;
}

module.exports = { createRouter, normalizeOptions, DEFAULT_TEMPLATE };
