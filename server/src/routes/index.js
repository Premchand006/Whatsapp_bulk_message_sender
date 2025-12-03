const express = require('express');
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');
const router = express.Router();

const { parseCSV, parseText } = require('../utils/csvParser');
const { renderTemplate, validateTemplate } = require('../utils/templateEngine');
const db = require('../database/db');
const whatsappService = require('../services/whatsappService');
const jobQueue = require('../services/jobQueue');
const logger = require('../utils/logger');
const { normalizeAndMergeEntries } = require('../utils/mergeAndNormalize');

// Configure multer for file uploads
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024 // 5MB max
  }
});

/**
 * POST /api/validate
 * Validate input data and return preview
 */
router.post('/validate', upload.single('csvFile'), async (req, res) => {
  try {
    const { rawText } = req.body;
    const file = req.file;

    if (!rawText && !file) {
      return res.status(400).json({
        error: 'validation_error',
        message: 'Either rawText or CSV file is required'
      });
    }

    let textEntries = [];
    let csvEntries = [];

    // Parse text entries if provided
    if (rawText && typeof rawText === 'string' && rawText.trim().length > 0) {
      try {
        textEntries = parseText(rawText);
      } catch (err) {
        logger.error('Text parsing failed', { error: err.message });
        return res.status(400).json({
          error: 'validation_error',
          message: 'Failed to parse text input',
          details: err.message
        });
      }
    }

    // Parse CSV entries if file provided
    if (file) {
      try {
        csvEntries = await parseCSV(file.buffer);
      } catch (err) {
        logger.error('CSV parsing failed', { error: err.message });
        return res.status(400).json({
          error: 'validation_error',
          message: 'Failed to parse CSV file',
          details: err.message
        });
      }
    }

    // Normalize, validate, and merge both sources
    const minLength = parseInt(process.env.MIN_PHONE_LENGTH || '8', 10);
    const {
      entries,
      duplicatesRemoved,
      sourceCounts
    } = normalizeAndMergeEntries(textEntries, csvEntries, { minLength });

    if (!entries || entries.length === 0) {
      return res.status(400).json({
        error: 'validation_error',
        message: 'No valid entries found after normalization and deduplication'
      });
    }

    const template = req.body.template || 'Hello {{name}}! Your number is {{number}}.';

    // Generate preview (first 3 personalized messages)
    const preview = entries.slice(0, 3).map((entry) => ({
      number: entry.number,
      name: entry.name,
      exampleMessage: renderTemplate(template, entry)
    }));

    res.json({
      entries,
      preview,
      duplicatesRemoved,
      sourceCounts,
      total: entries.length
    });
  } catch (error) {
    logger.error('Validation error', { error: error.message });
    res.status(500).json({
      error: 'internal_error',
      message: 'Unexpected error during validation',
      details: error.message
    });
  }
});

/**
 * POST /api/start
 * Start a new sending job
 */
router.post('/start', async (req, res) => {
  try {
    const { entries, template, options } = req.body;

    // Validate inputs
    if (!entries || !Array.isArray(entries) || entries.length === 0) {
      return res.status(400).json({
        error: 'validation_error',
        message: 'Entries array is required'
      });
    }

    if (!template || typeof template !== 'string') {
      return res.status(400).json({
        error: 'validation_error',
        message: 'Template is required'
      });
    }

    // Validate template
    const templateValidation = validateTemplate(template);
    if (!templateValidation.valid) {
      return res.status(400).json({
        error: 'validation_error',
        message: 'Invalid template',
        details: templateValidation.errors
      });
    }

    // Validate options
    const jobOptions = {
      minDelay: parseInt(options?.minDelay) || 5,
      maxDelay: parseInt(options?.maxDelay) || 15,
      randomize: options?.randomize !== false, // Default true
      maxPerHour: parseInt(options?.maxPerHour) || 50,
      maxPerDay: parseInt(options?.maxPerDay) || 500,
      saveSession: options?.saveSession === true
    };

    // Check WhatsApp connection
    if (!whatsappService.isReady()) {
      return res.status(400).json({
        error: 'whatsapp_not_connected',
        message: 'WhatsApp is not connected. Please scan QR code first.'
      });
    }

    // Server-side normalization & deduplication safeguard
    const minLength = parseInt(process.env.MIN_PHONE_LENGTH || '8', 10);
    const {
      entries: normalizedEntries,
      duplicatesRemoved
    } = normalizeAndMergeEntries(entries, [], { minLength });

    if (!normalizedEntries || normalizedEntries.length === 0) {
      return res.status(400).json({
        error: 'validation_error',
        message: 'No valid entries after normalization and deduplication'
      });
    }

    // Generate job ID
    const jobId = `job-${uuidv4()}`;

    // Create job in database with deduped total
    db.createJob(jobId, template, normalizedEntries.length, jobOptions);

    // Update job status to active
    db.updateJobStatus(jobId, 'active');

    // Add messages to queue
    await jobQueue.addMessagesToQueue(jobId, normalizedEntries, template, jobOptions);

    logger.info(`Job ${jobId} started with ${normalizedEntries.length} messages (duplicates removed: ${duplicatesRemoved})`);

    res.json({ jobId });
  } catch (error) {
    logger.error('Start job error', { error: error.message });
    res.status(500).json({
      error: 'internal_error',
      message: 'Unexpected error starting job',
      details: error.message
    });
  }
});

/**
 * POST /api/control
 * Control job execution (pause/resume/stop)
 */
router.post('/control', async (req, res) => {
  try {
    const { jobId, action } = req.body;

    if (!jobId || !action) {
      return res.status(400).json({ error: 'jobId and action are required' });
    }

    if (!['pause', 'resume', 'stop'].includes(action)) {
      return res.status(400).json({ error: 'Invalid action. Must be pause, resume, or stop' });
    }

    switch (action) {
      case 'pause':
        await jobQueue.pauseJob(jobId);
        break;
      case 'resume':
        await jobQueue.resumeJob(jobId);
        break;
      case 'stop':
        await jobQueue.stopJob(jobId);
        break;
    }

    res.json({ success: true, jobId, action });
  } catch (error) {
    logger.error('Control job error', { error: error.message });
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/status/:jobId
 * Get job status
 */
router.get('/status/:jobId', (req, res) => {
  try {
    const { jobId } = req.params;
    const job = db.getJob(jobId);

    if (!job) {
      return res.status(404).json({ error: 'Job not found' });
    }

    const messages = db.getJobMessages(jobId, 1);
    const currentMessage = messages[0];

    res.json({
      jobId: job.id,
      status: job.status,
      sent: job.sent || 0,
      failed: job.failed || 0,
      total: job.total,
      currentNumber: currentMessage ? currentMessage.number : null,
      createdAt: job.created_at,
      updatedAt: job.updated_at
    });
  } catch (error) {
    logger.error('Get status error', { error: error.message });
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/qr
 * Get current QR code
 */
router.get('/qr', (req, res) => {
  try {
    const qr = whatsappService.getQR();
    if (!qr) {
      return res.status(404).json({ error: 'No QR code available. Please wait for QR generation.' });
    }
    res.json(qr);
  } catch (error) {
    logger.error('Get QR error', { error: error.message });
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/logs
 * Get logs for a job
 */
router.get('/logs', (req, res) => {
  try {
    const { jobId, limit = 100 } = req.query;

    if (!jobId) {
      return res.status(400).json({ error: 'jobId is required' });
    }

    const messages = db.getJobMessages(jobId, parseInt(limit));
    const errors = db.getJobErrors(jobId, parseInt(limit));

    res.json({
      messages,
      errors,
      total: messages.length + errors.length
    });
  } catch (error) {
    logger.error('Get logs error', { error: error.message });
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;

