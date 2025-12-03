require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

const logger = require('./utils/logger');
const db = require('./database/db');
const whatsappService = require('./services/whatsappService');
const jobQueue = require('./services/jobQueue');
const routes = require('./routes');

const app = express();
const server = http.createServer(app);

// Initialize Socket.IO
const io = new Server(server, {
  cors: {
    origin: process.env.FRONTEND_URL || 'http://localhost:5173',
    methods: ['GET', 'POST'],
    credentials: true
  }
});

// Middleware
app.use(cors({
  origin: process.env.FRONTEND_URL || 'http://localhost:5173',
  credentials: true
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Ensure data and logs directories exist
const dataDir = path.dirname(process.env.DB_PATH || './data/wa_sender.db');
const logsDir = path.dirname(process.env.LOG_FILE || './logs/wa_sender_log.jsonl');
[dataDir, logsDir].forEach(dir => {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
});

// Initialize database
db.init();

// Initialize WhatsApp service
whatsappService.init(io);

// Initialize job queue
jobQueue.init(io, whatsappService);

// Routes
app.use('/api', routes);

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Socket.IO connection handling
io.on('connection', (socket) => {
  logger.info(`Client connected: ${socket.id}`);

  // Subscribe to job updates
  socket.on('subscribeJob', (jobId) => {
    socket.join(`job:${jobId}`);
    logger.info(`Client ${socket.id} subscribed to job ${jobId}`);
  });

  // Emit current WhatsApp status
  const status = whatsappService.getStatus();
  socket.emit('status', status);

  socket.on('disconnect', () => {
    logger.info(`Client disconnected: ${socket.id}`);
  });
});

// Make io available to routes
app.set('io', io);

const PORT = process.env.PORT || 3001;

server.listen(PORT, () => {
  logger.info(`Server running on port ${PORT}`);
  logger.info(`Environment: ${process.env.NODE_ENV || 'development'}`);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  logger.info('SIGTERM received, shutting down gracefully');
  server.close(() => {
    logger.info('HTTP server closed');
    whatsappService.destroy();
    jobQueue.close();
    db.close();
    process.exit(0);
  });
});

process.on('SIGINT', () => {
  logger.info('SIGINT received, shutting down gracefully');
  server.close(() => {
    logger.info('HTTP server closed');
    whatsappService.destroy();
    jobQueue.close();
    db.close();
    process.exit(0);
  });
});

