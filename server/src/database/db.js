const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

let db = null;

/**
 * Recipient statuses:
 *   pending   - waiting to be sent
 *   sending   - send in progress
 *   sent      - delivered to WhatsApp
 *   failed    - permanently failed (after retries, or not on WhatsApp)
 *   skipped   - skipped because the number was already messaged before
 *   cancelled - job was stopped before this recipient was processed
 *
 * Job statuses: active, paused, stopped, completed
 */

/**
 * Initialize database and create tables
 * @param {string} [dbPath] - defaults to DB_PATH env or ./data/wa_sender.db; ':memory:' for tests
 */
function init(dbPath = process.env.DB_PATH || './data/wa_sender.db') {
  if (dbPath !== ':memory:') {
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      template TEXT NOT NULL,
      total INTEGER NOT NULL,
      sent INTEGER DEFAULT 0,
      failed INTEGER DEFAULT 0,
      options TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS recipients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id TEXT NOT NULL,
      position INTEGER NOT NULL,
      number TEXT NOT NULL,
      name TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      attempts INTEGER NOT NULL DEFAULT 0,
      message TEXT,
      error TEXT,
      wa_message_id TEXT,
      sent_at INTEGER,
      updated_at INTEGER,
      FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS errors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id TEXT,
      number TEXT,
      error_type TEXT NOT NULL,
      error_message TEXT NOT NULL,
      stack_trace TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS sent_numbers (
      number TEXT PRIMARY KEY,
      timestamp INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_recipients_job ON recipients(job_id, status, position);
    CREATE INDEX IF NOT EXISTS idx_recipients_sent_at ON recipients(status, sent_at);
    CREATE INDEX IF NOT EXISTS idx_errors_job_id ON errors(job_id);
  `);

  return db;
}

function getDB() {
  if (!db) {
    throw new Error('Database not initialized. Call init() first.');
  }
  return db;
}

// ---------------------------------------------------------------- jobs

/**
 * Create a job together with its recipients (single transaction)
 */
function createJob(jobId, template, entries, options) {
  const d = getDB();
  const insertJob = d.prepare(`
    INSERT INTO jobs (id, status, template, total, options)
    VALUES (?, 'active', ?, ?, ?)
  `);
  const insertRecipient = d.prepare(`
    INSERT INTO recipients (job_id, position, number, name, status, updated_at)
    VALUES (?, ?, ?, ?, 'pending', ?)
  `);

  d.transaction(() => {
    insertJob.run(jobId, template, entries.length, JSON.stringify(options || {}));
    const now = Date.now();
    entries.forEach((e, i) => insertRecipient.run(jobId, i, e.number, e.name || null, now));
  })();

  return jobId;
}

function updateJobStatus(jobId, status) {
  getDB().prepare(`
    UPDATE jobs SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
  `).run(status, jobId);
}

function getJob(jobId) {
  const job = getDB().prepare('SELECT * FROM jobs WHERE id = ?').get(jobId);
  if (job) {
    job.options = JSON.parse(job.options);
  }
  return job;
}

/**
 * Oldest job that is currently active (FIFO processing order)
 */
function getNextActiveJob() {
  const job = getDB().prepare(`
    SELECT * FROM jobs WHERE status = 'active' ORDER BY created_at ASC, rowid ASC LIMIT 1
  `).get();
  if (job) job.options = JSON.parse(job.options);
  return job;
}

function listJobs(limit = 20) {
  const rows = getDB().prepare(`
    SELECT * FROM jobs ORDER BY created_at DESC, rowid DESC LIMIT ?
  `).all(limit);
  return rows.map((job) => ({ ...job, options: JSON.parse(job.options) }));
}

/**
 * Counts of recipients per status for a job; also caches sent/failed on the job row
 */
function getJobCounts(jobId) {
  const rows = getDB().prepare(`
    SELECT status, COUNT(*) AS c FROM recipients WHERE job_id = ? GROUP BY status
  `).all(jobId);
  const counts = { pending: 0, sending: 0, sent: 0, failed: 0, skipped: 0, cancelled: 0 };
  rows.forEach((r) => { counts[r.status] = r.c; });

  getDB().prepare(`UPDATE jobs SET sent = ?, failed = ? WHERE id = ?`)
    .run(counts.sent, counts.failed, jobId);

  return counts;
}

// ---------------------------------------------------------------- recipients

function getNextPendingRecipient(jobId) {
  return getDB().prepare(`
    SELECT * FROM recipients WHERE job_id = ? AND status = 'pending'
    ORDER BY position ASC LIMIT 1
  `).get(jobId);
}

function getRecipient(id) {
  return getDB().prepare('SELECT * FROM recipients WHERE id = ?').get(id);
}

/**
 * Update a recipient. `fields` may contain status, attempts, message, error,
 * wa_message_id, sent_at.
 */
function updateRecipient(id, fields) {
  const allowed = ['status', 'attempts', 'message', 'error', 'wa_message_id', 'sent_at'];
  const keys = Object.keys(fields).filter((k) => allowed.includes(k));
  if (keys.length === 0) return;
  const sets = keys.map((k) => `${k} = @${k}`).join(', ');
  getDB().prepare(`UPDATE recipients SET ${sets}, updated_at = @updated_at WHERE id = @id`)
    .run({ ...fields, id, updated_at: Date.now() });
}

function getJobRecipients(jobId, { status, limit = 1000, offset = 0 } = {}) {
  if (status) {
    return getDB().prepare(`
      SELECT * FROM recipients WHERE job_id = ? AND status = ?
      ORDER BY position ASC LIMIT ? OFFSET ?
    `).all(jobId, status, limit, offset);
  }
  return getDB().prepare(`
    SELECT * FROM recipients WHERE job_id = ? ORDER BY position ASC LIMIT ? OFFSET ?
  `).all(jobId, limit, offset);
}

/**
 * Most recently processed recipient (the one currently/last being sent)
 */
function getCurrentRecipient(jobId) {
  return getDB().prepare(`
    SELECT * FROM recipients WHERE job_id = ? AND status != 'pending' AND status != 'cancelled'
    ORDER BY updated_at DESC, position DESC LIMIT 1
  `).get(jobId);
}

/**
 * Move every recipient of a job with status `from` to status `to`
 * @returns {number} rows changed
 */
function setRecipientsStatus(jobId, from, to, { resetAttempts = false, error } = {}) {
  const extra = resetAttempts ? ', attempts = 0, error = NULL' : (error !== undefined ? ', error = @error' : '');
  return getDB().prepare(`
    UPDATE recipients SET status = @to, updated_at = @now${extra}
    WHERE job_id = @jobId AND status = @from
  `).run({ jobId, from, to, now: Date.now(), error }).changes;
}

/**
 * Recipients left in "sending" by a crash/restart: delivery state is unknown,
 * so they are marked failed (the user can retry) rather than silently re-sent.
 */
function failInterruptedSends() {
  return getDB().prepare(`
    UPDATE recipients
    SET status = 'failed', error = 'Interrupted by server restart (delivery unknown) - use Retry failed to resend',
        updated_at = ?
    WHERE status = 'sending'
  `).run(Date.now()).changes;
}

/**
 * Number of successful sends (across all jobs) since `sinceMs`, and the
 * timestamp of the oldest one in that window.
 */
function getSentStatsSince(sinceMs) {
  return getDB().prepare(`
    SELECT COUNT(*) AS count, MIN(sent_at) AS oldest
    FROM recipients WHERE status = 'sent' AND sent_at >= ?
  `).get(sinceMs);
}

// ---------------------------------------------------------------- global dedupe

function hasNumberBeenSent(number) {
  return !!getDB().prepare('SELECT number FROM sent_numbers WHERE number = ?').get(number);
}

function markNumberAsSent(number) {
  getDB().prepare(`
    INSERT OR REPLACE INTO sent_numbers (number, timestamp) VALUES (?, ?)
  `).run(number, Date.now());
}

// ---------------------------------------------------------------- errors

function recordError(jobId, number, errorType, errorMessage, stackTrace = null) {
  getDB().prepare(`
    INSERT INTO errors (job_id, number, error_type, error_message, stack_trace)
    VALUES (?, ?, ?, ?, ?)
  `).run(jobId, number, errorType, errorMessage, stackTrace);
}

function getJobErrors(jobId, limit = 100) {
  return getDB().prepare(`
    SELECT * FROM errors WHERE job_id = ? ORDER BY id DESC LIMIT ?
  `).all(jobId, limit);
}

function close() {
  if (db) {
    db.close();
    db = null;
  }
}

module.exports = {
  init,
  getDB,
  createJob,
  updateJobStatus,
  getJob,
  getNextActiveJob,
  listJobs,
  getJobCounts,
  getNextPendingRecipient,
  getRecipient,
  updateRecipient,
  getJobRecipients,
  getCurrentRecipient,
  setRecipientsStatus,
  failInterruptedSends,
  getSentStatsSince,
  hasNumberBeenSent,
  markNumberAsSent,
  recordError,
  getJobErrors,
  close
};
