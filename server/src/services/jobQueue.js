const { Queue, Worker, QueueEvents } = require('bullmq');
const Redis = require('ioredis');
const logger = require('../utils/logger');
const db = require('../database/db');
const { renderTemplate } = require('../utils/templateEngine');
const { formatForWhatsApp } = require('../utils/phoneNormalizer');

let redisConnection = null;
let messageQueue = null;
let worker = null;
let queueEvents = null;
let io = null;
let whatsappService = null;

// Rate limiting tracking
const rateLimitTracker = {
  hourly: new Map(), // jobId -> { count, resetTime }
  daily: new Map()   // jobId -> { count, resetTime }
};

/**
 * Initialize job queue
 */
function init(socketIO, waService) {
  io = socketIO;
  whatsappService = waService;

  // Redis connection
  redisConnection = new Redis({
    host: process.env.REDIS_HOST || 'localhost',
    port: parseInt(process.env.REDIS_PORT || '6379'),
    password: process.env.REDIS_PASSWORD || undefined,
    maxRetriesPerRequest: null
  });

  // Create queue
  messageQueue = new Queue('whatsapp-messages', {
    connection: redisConnection
  });

  // Create queue events
  queueEvents = new QueueEvents('whatsapp-messages', {
    connection: redisConnection
  });

  // Create worker
  worker = new Worker(
    'whatsapp-messages',
    async (job) => {
      return await processMessage(job);
    },
    {
      connection: redisConnection,
      concurrency: 1, // Process one message at a time (sequential)
      limiter: {
        max: 1,
        duration: 1000 // At least 1 second between jobs
      }
    }
  );

  // Worker event handlers
  worker.on('completed', async (job) => {
    logger.info(`Job ${job.id} completed`);
    const jobId = job.data.jobId;
    updateJobProgress(jobId);
    emitProgress(jobId);
    
    // Check if job is complete
    const jobData = db.getJob(jobId);
    if (jobData && (jobData.sent + jobData.failed) >= jobData.total) {
      db.updateJobStatus(jobId, 'completed');
      if (io) {
        io.to(`job:${jobId}`).emit('log', {
          level: 'info',
          text: `Job ${jobId} completed`,
          ts: new Date().toISOString()
        });
      }
    }
  });

  worker.on('failed', async (job, err) => {
    logger.error(`Job ${job.id} failed`, { error: err.message });
    const jobId = job.data?.jobId;
    if (jobId) {
      updateJobProgress(jobId);
      emitProgress(jobId);
    }
  });

  // Queue events
  queueEvents.on('completed', ({ jobId }) => {
    logger.debug(`Queue event: job ${jobId} completed`);
  });

  queueEvents.on('failed', ({ jobId, failedReason }) => {
    logger.error(`Queue event: job ${jobId} failed`, { reason: failedReason });
  });
}

/**
 * Process a single message job
 */
async function processMessage(job) {
  const { jobId, number, name, template, options } = job.data;

  try {
    // Prevent duplicate sending at worker level using persistent table
    if (db.hasNumberBeenSent(number)) {
      const message = renderTemplate(template, { name, number });

      // Record as duplicate_skipped for audit
      db.recordMessage(jobId, number, name, message, 'duplicate_skipped', 'duplicate_skipped');

      if (io) {
        io.to(`job:${jobId}`).emit('log', {
          level: 'info',
          text: `Skipping ${number} (${name}) - already sent previously (duplicate_skipped)`,
          ts: new Date().toISOString()
        });
      }

      // Treat as successful skip
      return {
        success: true,
        skipped: true,
        reason: 'duplicate_skipped',
        number
      };
    }

    // Check rate limits
    if (!checkRateLimits(jobId, options)) {
      throw new Error('Rate limit exceeded');
    }

    // Render message template
    const message = renderTemplate(template, { name, number });

    // Format number for WhatsApp
    const whatsappNumber = formatForWhatsApp(number);

    // Send message
    const result = await whatsappService.sendMessage(whatsappNumber, message);

    // Record success
    db.recordMessage(jobId, number, name, message, 'sent');

    // Mark number as sent globally
    db.markNumberAsSent(number);

    // Update rate limit counters
    updateRateLimitCounters(jobId, options);

    // Emit log
    if (io) {
      io.to(`job:${jobId}`).emit('log', {
        level: 'info',
        text: `Message sent to ${number} (${name})`,
        ts: new Date().toISOString()
      });
    }

    return {
      success: true,
      number,
      messageId: result.messageId
    };
  } catch (error) {
    // Record error
    db.recordError(
      jobId,
      number,
      error.name || 'SendError',
      error.message,
      error.stack
    );

    // Record failed message
    const message = renderTemplate(template, { name, number });
    db.recordMessage(jobId, number, name, message, 'failed', error.message);

    // Emit log
    if (io) {
      io.to(`job:${jobId}`).emit('log', {
        level: 'error',
        text: `Failed to send to ${number}: ${error.message}`,
        ts: new Date().toISOString()
      });
    }

    throw error;
  }
}

/**
 * Check rate limits
 */
function checkRateLimits(jobId, options) {
  const now = Date.now();
  const hour = 60 * 60 * 1000;
  const day = 24 * hour;

  // Check hourly limit
  if (options.maxPerHour) {
    const hourly = rateLimitTracker.hourly.get(jobId) || { count: 0, resetTime: now + hour };
    if (now > hourly.resetTime) {
      hourly.count = 0;
      hourly.resetTime = now + hour;
    }
    if (hourly.count >= options.maxPerHour) {
      return false;
    }
  }

  // Check daily limit
  if (options.maxPerDay) {
    const daily = rateLimitTracker.daily.get(jobId) || { count: 0, resetTime: now + day };
    if (now > daily.resetTime) {
      daily.count = 0;
      daily.resetTime = now + day;
    }
    if (daily.count >= options.maxPerDay) {
      return false;
    }
  }

  return true;
}

/**
 * Update rate limit counters
 */
function updateRateLimitCounters(jobId, options) {
  const now = Date.now();
  const hour = 60 * 60 * 1000;
  const day = 24 * hour;

  // Update hourly counter
  if (options.maxPerHour) {
    const hourly = rateLimitTracker.hourly.get(jobId) || { count: 0, resetTime: now + hour };
    if (now > hourly.resetTime) {
      hourly.count = 0;
      hourly.resetTime = now + hour;
    }
    hourly.count++;
    rateLimitTracker.hourly.set(jobId, hourly);
  }

  // Update daily counter
  if (options.maxPerDay) {
    const daily = rateLimitTracker.daily.get(jobId) || { count: 0, resetTime: now + day };
    if (now > daily.resetTime) {
      daily.count = 0;
      daily.resetTime = now + day;
    }
    daily.count++;
    rateLimitTracker.daily.set(jobId, daily);
  }
}

/**
 * Add messages to queue
 */
async function addMessagesToQueue(jobId, entries, template, options) {
  const jobs = [];

  for (const entry of entries) {
    // Calculate delay
    let delay = 0;
    if (options.randomize) {
      const minDelay = (options.minDelay || 5) * 1000; // Convert to ms
      const maxDelay = (options.maxDelay || 15) * 1000;
      delay = Math.floor(Math.random() * (maxDelay - minDelay + 1)) + minDelay;
    } else {
      delay = (options.minDelay || 5) * 1000;
    }

    // Add cumulative delay for sequential processing
    if (jobs.length > 0) {
      delay += jobs[jobs.length - 1].opts.delay || 0;
    }

    const job = await messageQueue.add(
      `message-${jobId}-${entry.number}`,
      {
        jobId,
        number: entry.number,
        name: entry.name,
        template,
        options
      },
      {
        delay,
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 5000
        }
      }
    );

    jobs.push(job);
  }

  return jobs;
}

/**
 * Pause job queue
 */
async function pauseJob(jobId) {
  // Pause all jobs for this jobId
  const jobs = await messageQueue.getJobs(['waiting', 'active', 'delayed']);
  const jobIds = jobs
    .filter(job => job.data.jobId === jobId)
    .map(job => job.id);

  for (const id of jobIds) {
    await messageQueue.getJob(id).then(job => {
      if (job) {
        job.remove();
      }
    });
  }

  db.updateJobStatus(jobId, 'paused');
  logger.info(`Job ${jobId} paused`);
}

/**
 * Resume job
 */
async function resumeJob(jobId) {
  // Get job details
  const job = db.getJob(jobId);
  if (!job) {
    throw new Error('Job not found');
  }

  // Get all messages for this job
  const allMessages = db.getJobMessages(jobId, 10000);
  const sentMessages = new Set(allMessages.filter(m => m.status === 'sent').map(m => m.number));
  
  // Get failed and pending messages (not yet sent)
  const failedMessages = allMessages.filter(msg => msg.status === 'failed');
  
  // Re-add failed messages to queue
  const template = job.template;
  const options = job.options;

  let cumulativeDelay = 0;
  for (const msg of failedMessages) {
    // Calculate delay
    let delay = cumulativeDelay;
    if (options.randomize) {
      const minDelay = (options.minDelay || 5) * 1000;
      const maxDelay = (options.maxDelay || 15) * 1000;
      delay += Math.floor(Math.random() * (maxDelay - minDelay + 1)) + minDelay;
    } else {
      delay += (options.minDelay || 5) * 1000;
    }
    cumulativeDelay = delay;

    await messageQueue.add(
      `message-${jobId}-${msg.number}`,
      {
        jobId,
        number: msg.number,
        name: msg.name,
        template,
        options
      },
      {
        delay,
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 5000
        }
      }
    );
  }

  db.updateJobStatus(jobId, 'active');
  logger.info(`Job ${jobId} resumed`);
}

/**
 * Stop job
 */
async function stopJob(jobId) {
  // Remove all jobs for this jobId
  const jobs = await messageQueue.getJobs(['waiting', 'active', 'delayed']);
  const jobIds = jobs
    .filter(job => job.data.jobId === jobId)
    .map(job => job.id);

  for (const id of jobIds) {
    await messageQueue.getJob(id).then(job => {
      if (job) {
        job.remove();
      }
    });
  }

  db.updateJobStatus(jobId, 'stopped');
  logger.info(`Job ${jobId} stopped`);
}

/**
 * Update job progress in database
 */
function updateJobProgress(jobId) {
  const messages = db.getJobMessages(jobId, 10000);
  // Treat duplicate_skipped as effectively "sent" for progress purposes
  const sent = messages.filter(m => m.status === 'sent' || m.status === 'duplicate_skipped').length;
  const failed = messages.filter(m => m.status === 'failed').length;

  db.updateJobProgress(jobId, sent, failed);
}

/**
 * Emit progress update
 */
function emitProgress(jobId) {
  if (!io) return;

  const job = db.getJob(jobId);
  if (!job) return;

  const messages = db.getJobMessages(jobId, 10000);
  const currentMessage = messages[messages.length - 1];

  io.to(`job:${jobId}`).emit('progress', {
    jobId,
    sent: job.sent,
    failed: job.failed,
    total: job.total,
    currentNumber: currentMessage ? currentMessage.number : null
  });
}

/**
 * Close queue connections
 */
async function close() {
  if (worker) {
    await worker.close();
  }
  if (queueEvents) {
    await queueEvents.close();
  }
  if (messageQueue) {
    await messageQueue.close();
  }
  if (redisConnection) {
    await redisConnection.quit();
  }
}

module.exports = {
  init,
  addMessagesToQueue,
  pauseJob,
  resumeJob,
  stopJob,
  close
};

