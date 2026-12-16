/**
 * Sequential, database-backed job runner.
 *
 * Exactly one message is sent at a time across the whole application (there is
 * a single WhatsApp session). All state lives in SQLite, so pause / resume /
 * stop / retry are simple status changes and jobs survive a server restart.
 *
 * Processing loop (one job at a time, oldest active job first):
 *   1. wait until WhatsApp is connected
 *   2. wait until the hourly / daily rate limits allow another message
 *   3. send to the next pending recipient (retrying transient errors)
 *   4. sleep the configured (optionally randomised) delay
 */

const { renderTemplate } = require('../utils/templateEngine');

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

class JobRunner {
  /**
   * @param {Object} deps
   * @param {Object} deps.db            - database module
   * @param {Object} deps.whatsapp      - { isReady(), sendMessage(number, text) }
   * @param {Object} [deps.io]          - Socket.IO server (optional)
   * @param {Object} [deps.logger]
   * @param {Function} [deps.now]       - clock, for tests
   * @param {Function} [deps.random]    - RNG, for tests
   * @param {number} [deps.maxAttempts] - attempts per recipient for transient errors
   * @param {number} [deps.connectionPollMs]
   * @param {number} [deps.delayScaleMs] - ms per configured "second" of delay (tests use 1)
   */
  constructor({
    db,
    whatsapp,
    io = null,
    logger = console,
    now = () => Date.now(),
    random = Math.random,
    maxAttempts = 3,
    connectionPollMs = 5000,
    delayScaleMs = 1000
  }) {
    this.db = db;
    this.whatsapp = whatsapp;
    this.io = io;
    this.logger = logger;
    this.now = now;
    this.random = random;
    this.maxAttempts = maxAttempts;
    this.connectionPollMs = connectionPollMs;
    this.delayScaleMs = delayScaleMs;

    this.loopPromise = null;
    this.wakeHandle = null;
    this.stopped = false;
  }

  // ------------------------------------------------------------ public API

  /** Called once at boot: clean up interrupted sends and continue active jobs */
  recover() {
    const interrupted = this.db.failInterruptedSends();
    if (interrupted > 0) {
      this.logger.warn(`Marked ${interrupted} interrupted send(s) as failed after restart`);
    }
    this.kick();
  }

  /** Create and start a job */
  startJob(jobId, template, entries, options) {
    this.db.createJob(jobId, template, entries, options);
    this.log(jobId, 'info', `Job created with ${entries.length} recipient(s)`);
    this.emitProgress(jobId);
    this.kick();
    return jobId;
  }

  pause(jobId) {
    const job = this.requireJob(jobId);
    if (job.status !== 'active') {
      throw this.httpError(409, `Cannot pause a job that is ${job.status}`);
    }
    this.db.updateJobStatus(jobId, 'paused');
    this.log(jobId, 'warn', 'Job paused');
    this.emitProgress(jobId);
    this.wake();
  }

  resume(jobId) {
    const job = this.requireJob(jobId);
    if (job.status !== 'paused') {
      throw this.httpError(409, `Cannot resume a job that is ${job.status}`);
    }
    this.db.updateJobStatus(jobId, 'active');
    this.log(jobId, 'info', 'Job resumed');
    this.emitProgress(jobId);
    this.kick();
  }

  stop(jobId) {
    const job = this.requireJob(jobId);
    if (!['active', 'paused'].includes(job.status)) {
      throw this.httpError(409, `Cannot stop a job that is ${job.status}`);
    }
    this.db.updateJobStatus(jobId, 'stopped');
    const cancelled = this.db.setRecipientsStatus(jobId, 'pending', 'cancelled');
    this.log(jobId, 'warn', `Job stopped (${cancelled} pending message(s) cancelled)`);
    this.emitProgress(jobId);
    this.wake();
  }

  /** Re-queue all failed recipients of a job and (re)activate it */
  retryFailed(jobId) {
    const job = this.requireJob(jobId);
    const requeued = this.db.setRecipientsStatus(jobId, 'failed', 'pending', { resetAttempts: true });
    if (requeued === 0) {
      throw this.httpError(409, 'There are no failed messages to retry');
    }
    if (job.status !== 'paused') {
      this.db.updateJobStatus(jobId, 'active');
    }
    this.log(jobId, 'info', `Retrying ${requeued} failed message(s)`);
    this.emitProgress(jobId);
    this.kick();
    return requeued;
  }

  getSummary(jobId) {
    const job = this.db.getJob(jobId);
    if (!job) return null;
    const counts = this.db.getJobCounts(jobId);
    const current = this.db.getCurrentRecipient(jobId);
    return {
      jobId: job.id,
      status: job.status,
      total: job.total,
      sent: counts.sent,
      failed: counts.failed,
      skipped: counts.skipped,
      pending: counts.pending + counts.sending,
      cancelled: counts.cancelled,
      currentNumber: current ? current.number : null,
      template: job.template,
      options: job.options,
      createdAt: job.created_at,
      updatedAt: job.updated_at
    };
  }

  /** Stop the processing loop (server shutdown) */
  async shutdown() {
    this.stopped = true;
    this.wake();
    if (this.loopPromise) {
      await this.loopPromise.catch(() => {});
    }
  }

  /** Resolve when the loop is idle (used by tests) */
  async idle() {
    while (this.loopPromise) {
      await this.loopPromise;
    }
  }

  // ------------------------------------------------------------ loop

  /** Ensure the processing loop is running, and interrupt any wait */
  kick() {
    if (this.stopped) return;
    if (this.loopPromise) {
      this.wake();
      return;
    }
    this.loopPromise = this.loop()
      .catch((err) => this.logger.error('Job runner loop crashed', { error: err.message, stack: err.stack }))
      .finally(() => {
        this.loopPromise = null;
      });
  }

  async loop() {
    while (!this.stopped) {
      const job = this.db.getNextActiveJob();
      if (!job) return;
      await this.processJob(job.id);
    }
  }

  isActive(jobId) {
    const job = this.db.getJob(jobId);
    return !this.stopped && job && job.status === 'active';
  }

  async processJob(jobId) {
    let waitingLogged = false;

    while (this.isActive(jobId)) {
      const recipient = this.db.getNextPendingRecipient(jobId);
      if (!recipient) {
        this.db.updateJobStatus(jobId, 'completed');
        const s = this.getSummary(jobId);
        this.log(jobId, 'info', `Job completed: ${s.sent} sent, ${s.failed} failed, ${s.skipped} skipped`);
        this.emitProgress(jobId);
        return;
      }

      // 1. WhatsApp connection
      if (!this.whatsapp.isReady()) {
        if (!waitingLogged) {
          this.log(jobId, 'warn', 'WhatsApp is not connected - waiting for connection before sending');
          waitingLogged = true;
        }
        await this.sleep(this.connectionPollMs);
        continue;
      }
      if (waitingLogged) {
        this.log(jobId, 'info', 'WhatsApp connected - continuing');
        waitingLogged = false;
      }

      // 2. Rate limits (global across all jobs)
      const job = this.db.getJob(jobId);
      const waitMs = this.rateLimitWaitMs(job.options);
      if (waitMs > 0) {
        this.log(jobId, 'warn', `Rate limit reached - waiting ${Math.ceil(waitMs / 60000)} minute(s) before the next message`);
        await this.sleep(Math.min(waitMs, 60 * 1000));
        continue;
      }

      // 3. Send
      const outcome = await this.sendOne(job, recipient);

      // 4. Delay before the next message (only when there is a next one)
      if (outcome !== 'skipped' && this.isActive(jobId) && this.db.getNextPendingRecipient(jobId)) {
        await this.sleep(this.nextDelayMs(job.options));
      }
    }
  }

  async sendOne(job, recipient) {
    const jobId = job.id;
    const { number, name } = recipient;
    const options = job.options || {};
    const message = renderTemplate(job.template, { name, number });

    if (options.skipPreviouslySent !== false && this.db.hasNumberBeenSent(number)) {
      this.db.updateRecipient(recipient.id, {
        status: 'skipped',
        message,
        error: 'Already messaged in an earlier job'
      });
      this.log(jobId, 'info', `Skipped ${number} (${name}) - already messaged in an earlier job`);
      this.emitProgress(jobId);
      return 'skipped';
    }

    const attempts = recipient.attempts + 1;
    this.db.updateRecipient(recipient.id, { status: 'sending', attempts, message });
    this.emitProgress(jobId);

    try {
      const result = await this.whatsapp.sendMessage(number, message);
      this.db.updateRecipient(recipient.id, {
        status: 'sent',
        error: null,
        wa_message_id: result && result.messageId ? result.messageId : null,
        sent_at: this.now()
      });
      this.db.markNumberAsSent(number);
      this.log(jobId, 'info', `Sent to ${number} (${name})`);
      this.emitProgress(jobId);
      return 'sent';
    } catch (error) {
      this.db.recordError(jobId, number, error.code || error.name || 'SendError', error.message, error.stack);

      // A disconnect mid-send is not the recipient's fault: retry without using up an attempt
      const disconnected = !this.whatsapp.isReady();
      const permanent = error.permanent === true;
      const giveUp = permanent || (!disconnected && attempts >= this.maxAttempts);

      this.db.updateRecipient(recipient.id, {
        status: giveUp ? 'failed' : 'pending',
        attempts: disconnected && !permanent ? recipient.attempts : attempts,
        error: error.message
      });

      if (giveUp) {
        this.log(jobId, 'error', `Failed to send to ${number} (${name}): ${error.message}`);
      } else {
        this.log(jobId, 'warn', `Send to ${number} failed (attempt ${attempts}/${this.maxAttempts}): ${error.message} - will retry`);
      }
      this.emitProgress(jobId);
      return giveUp ? 'failed' : 'retry';
    }
  }

  // ------------------------------------------------------------ helpers

  rateLimitWaitMs(options = {}) {
    const now = this.now();
    let wait = 0;

    const check = (limit, windowMs) => {
      if (!limit || limit <= 0) return;
      const { count, oldest } = this.db.getSentStatsSince(now - windowMs);
      if (count >= limit && oldest) {
        wait = Math.max(wait, oldest + windowMs - now + 1000);
      }
    };

    check(options.maxPerHour, HOUR);
    check(options.maxPerDay, DAY);
    return wait;
  }

  nextDelayMs(options = {}) {
    const min = Math.max(0, Number(options.minDelay) || 0);
    const max = Math.max(min, Number(options.maxDelay) || min);
    const seconds = options.randomize === false ? min : min + this.random() * (max - min);
    return Math.round(seconds * this.delayScaleMs);
  }

  /** Interruptible sleep: wake() (pause/stop/resume/new job) ends it early */
  sleep(ms) {
    return new Promise((resolve) => {
      const timer = setTimeout(done, ms);
      const self = this;
      function done() {
        clearTimeout(timer);
        if (self.wakeHandle === done) self.wakeHandle = null;
        resolve();
      }
      this.wakeHandle = done;
    });
  }

  wake() {
    if (this.wakeHandle) this.wakeHandle();
  }

  requireJob(jobId) {
    const job = this.db.getJob(jobId);
    if (!job) throw this.httpError(404, 'Job not found');
    return job;
  }

  httpError(status, message) {
    const err = new Error(message);
    err.status = status;
    return err;
  }

  log(jobId, level, text) {
    const entry = { jobId, level, text, ts: new Date(this.now()).toISOString() };
    if (this.logger[level]) this.logger[level](`[${jobId}] ${text}`);
    if (this.io) this.io.emit('log', entry);
  }

  emitProgress(jobId) {
    if (!this.io) return;
    const summary = this.getSummary(jobId);
    if (summary) this.io.emit('progress', summary);
  }
}

module.exports = { JobRunner };
