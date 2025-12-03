const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const dbPath = process.env.DB_PATH || './data/wa_sender.db';
const dbDir = path.dirname(dbPath);

// Ensure directory exists
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

let db = null;

/**
 * Initialize database and create tables
 */
function init() {
  db = new Database(dbPath);
  db.pragma('journal_mode = WAL');

  // Create jobs table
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
    )
  `);

  // Create messages_sent table
  db.exec(`
    CREATE TABLE IF NOT EXISTS messages_sent (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id TEXT NOT NULL,
      number TEXT NOT NULL,
      name TEXT,
      message TEXT NOT NULL,
      status TEXT NOT NULL,
      error TEXT,
      sent_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (job_id) REFERENCES jobs(id)
    )
  `);

  // Create errors table
  db.exec(`
    CREATE TABLE IF NOT EXISTS errors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id TEXT,
      number TEXT,
      error_type TEXT NOT NULL,
      error_message TEXT NOT NULL,
      stack_trace TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (job_id) REFERENCES jobs(id)
    )
  `);

  // Create sent_numbers table (to prevent duplicate sends)
  db.exec(`
    CREATE TABLE IF NOT EXISTS sent_numbers (
      number TEXT PRIMARY KEY,
      timestamp INTEGER NOT NULL
    )
  `);

  // Create indexes
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_messages_job_id ON messages_sent(job_id);
    CREATE INDEX IF NOT EXISTS idx_messages_status ON messages_sent(status);
    CREATE INDEX IF NOT EXISTS idx_errors_job_id ON errors(job_id);
  `);
}

/**
 * Get database instance
 */
function getDB() {
  if (!db) {
    throw new Error('Database not initialized. Call init() first.');
  }
  return db;
}

/**
 * Create a new job
 */
function createJob(jobId, template, total, options) {
  const stmt = db.prepare(`
    INSERT INTO jobs (id, status, template, total, options)
    VALUES (?, 'pending', ?, ?, ?)
  `);
  stmt.run(jobId, template, total, JSON.stringify(options));
  return jobId;
}

/**
 * Update job status
 */
function updateJobStatus(jobId, status) {
  const stmt = db.prepare(`
    UPDATE jobs 
    SET status = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `);
  stmt.run(status, jobId);
}

/**
 * Update job progress
 */
function updateJobProgress(jobId, sent, failed) {
  const stmt = db.prepare(`
    UPDATE jobs 
    SET sent = ?, failed = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `);
  stmt.run(sent, failed, jobId);
}

/**
 * Get job by ID
 */
function getJob(jobId) {
  const stmt = db.prepare('SELECT * FROM jobs WHERE id = ?');
  const job = stmt.get(jobId);
  if (job) {
    job.options = JSON.parse(job.options);
  }
  return job;
}

/**
 * Record sent message
 */
function recordMessage(jobId, number, name, message, status, error = null) {
  const stmt = db.prepare(`
    INSERT INTO messages_sent (job_id, number, name, message, status, error)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  stmt.run(jobId, number, name, message, status, error);
}

/**
 * Record error
 */
function recordError(jobId, number, errorType, errorMessage, stackTrace = null) {
  const stmt = db.prepare(`
    INSERT INTO errors (job_id, number, error_type, error_message, stack_trace)
    VALUES (?, ?, ?, ?, ?)
  `);
  stmt.run(jobId, number, errorType, errorMessage, stackTrace);
}

/**
 * Get messages for a job
 */
function getJobMessages(jobId, limit = 100) {
  const stmt = db.prepare(`
    SELECT * FROM messages_sent 
    WHERE job_id = ? 
    ORDER BY sent_at DESC 
    LIMIT ?
  `);
  return stmt.all(jobId, limit);
}

/**
 * Check if a number has already been sent to (global)
 * @param {string} number
 * @returns {boolean}
 */
function hasNumberBeenSent(number) {
  const stmt = db.prepare('SELECT number FROM sent_numbers WHERE number = ?');
  const row = stmt.get(number);
  return !!row;
}

/**
 * Mark a number as sent (global)
 * @param {string} number
 */
function markNumberAsSent(number) {
  const now = Date.now();
  const stmt = db.prepare(`
    INSERT OR REPLACE INTO sent_numbers (number, timestamp)
    VALUES (?, ?)
  `);
  stmt.run(number, now);
}

/**
 * Get errors for a job
 */
function getJobErrors(jobId, limit = 100) {
  const stmt = db.prepare(`
    SELECT * FROM errors 
    WHERE job_id = ? 
    ORDER BY created_at DESC 
    LIMIT ?
  `);
  return stmt.all(jobId, limit);
}

/**
 * Close database connection
 */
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
  updateJobProgress,
  getJob,
  recordMessage,
  recordError,
  getJobMessages,
  getJobErrors,
  hasNumberBeenSent,
  markNumberAsSent,
  close
};

