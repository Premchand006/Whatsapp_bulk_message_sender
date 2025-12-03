const winston = require('winston');
const path = require('path');
const fs = require('fs');

const logLevel = process.env.LOG_LEVEL || 'info';
const logFile = process.env.LOG_FILE || './logs/wa_sender_log.jsonl';

// Ensure log directory exists
const logDir = path.dirname(logFile);
if (!fs.existsSync(logDir)) {
  fs.mkdirSync(logDir, { recursive: true });
}

// Create file stream for JSONL logging
const fileStream = fs.createWriteStream(logFile, { flags: 'a' });

// Winston logger for console and file
const logger = winston.createLogger({
  level: logLevel,
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  transports: [
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.simple()
      )
    }),
    new winston.transports.File({
      filename: path.join(logDir, 'error.log'),
      level: 'error'
    }),
    new winston.transports.File({
      filename: path.join(logDir, 'combined.log')
    })
  ]
});

// JSONL logger function
const logToJSONL = (level, message, meta = {}) => {
  const logEntry = {
    timestamp: new Date().toISOString(),
    level,
    message,
    ...meta
  };
  
  fileStream.write(JSON.stringify(logEntry) + '\n');
  
  // Also log to winston
  logger[level](message, meta);
};

// Export logger with JSONL support
module.exports = {
  error: (message, meta) => {
    logToJSONL('error', message, meta);
  },
  warn: (message, meta) => {
    logToJSONL('warn', message, meta);
  },
  info: (message, meta) => {
    logToJSONL('info', message, meta);
  },
  debug: (message, meta) => {
    logToJSONL('debug', message, meta);
  },
  logToJSONL
};

