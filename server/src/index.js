require('dotenv').config();
const http = require('http');
const { Server } = require('socket.io');

const logger = require('./utils/logger');
const db = require('./database/db');
const simulate = String(process.env.WA_SIMULATE).toLowerCase() === 'true' || process.argv.includes('--simulate');
const whatsappService = simulate
  ? require('./services/simulatedWhatsapp')
  : require('./services/whatsappService');
const { JobRunner } = require('./services/jobRunner');
const { createApp } = require('./app');
const { allowSocketRequest, corsOrigin } = require('./security');

// Database (simulation uses a separate file so fake sends never affect real
// duplicate-protection or rate limits)
const realDbPath = process.env.DB_PATH || './data/wa_sender.db';
db.init(simulate ? realDbPath.replace(/(\.db)?$/, '.simulation.db') : realDbPath);

// Job runner (Socket.IO server attached below)
const runner = new JobRunner({ db, whatsapp: whatsappService, logger });

const app = createApp({ db, runner, whatsapp: whatsappService, logger });
const server = http.createServer(app);

const io = new Server(server, {
  // Reject WebSocket/polling connections from other websites (they would
  // otherwise receive QR codes, account info and recipient data)
  allowRequest: allowSocketRequest,
  cors: {
    origin: corsOrigin,
    methods: ['GET', 'POST'],
    credentials: true
  }
});
runner.io = io;

io.on('connection', (socket) => {
  logger.debug(`Client connected: ${socket.id}`);

  // Send current state immediately so a freshly opened page is up to date
  socket.emit('status', whatsappService.getStatus());
  const qr = whatsappService.getQR();
  if (qr) socket.emit('qr', qr);

  // Kept for API compatibility; progress/log events are broadcast to all clients
  socket.on('subscribeJob', (jobId) => {
    if (typeof jobId === 'string') {
      socket.join(`job:${jobId}`);
      const summary = runner.getSummary(jobId);
      if (summary) socket.emit('progress', summary);
    }
  });

  socket.on('disconnect', () => {
    logger.debug(`Client disconnected: ${socket.id}`);
  });
});

// WhatsApp client (launches headless Chrome)
whatsappService.init(io);

// Continue any jobs that were active before a restart
runner.recover();

const PORT = parseInt(process.env.PORT || '3001', 10);
const HOST = process.env.HOST || '127.0.0.1';

server.listen(PORT, HOST, () => {
  logger.info(`Server running on http://${HOST}:${PORT}`);
  logger.info(`Environment: ${process.env.NODE_ENV || 'development'}`);
});

server.on('error', (err) => {
  logger.error(`HTTP server error: ${err.message}`);
  if (err.code === 'EADDRINUSE') {
    logger.error(`Port ${PORT} is already in use. Change PORT in server/.env or stop the other process.`);
    process.exit(1);
  }
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`${signal} received, shutting down gracefully`);

  const force = setTimeout(() => process.exit(1), 15000);
  force.unref();

  try {
    await runner.shutdown();
    io.close();
    await new Promise((resolve) => server.close(resolve));
    await whatsappService.destroy();
    db.close();
  } catch (err) {
    logger.error('Error during shutdown', { error: err.message });
  }
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled promise rejection', { reason: reason && reason.message ? reason.message : String(reason) });
});
