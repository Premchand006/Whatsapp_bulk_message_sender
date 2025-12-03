const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode');
const path = require('path');
const fs = require('fs');
const logger = require('../utils/logger');

let client = null;
let io = null;
let currentQR = null;
let isConnected = false;
let sessionPath = null;

/**
 * Initialize WhatsApp service
 */
function init(socketIO) {
  io = socketIO;
  sessionPath = process.env.WA_SESSION_PATH || './data/wa_session';

  // Ensure session directory exists
  if (!fs.existsSync(sessionPath)) {
    fs.mkdirSync(sessionPath, { recursive: true });
  }

  createClient();
}

/**
 * Create WhatsApp client
 */
function createClient() {
  if (client) {
    logger.warn('WhatsApp client already exists, destroying old client');
    client.destroy();
  }

  const authStrategy = new LocalAuth({
    dataPath: sessionPath
  });

  client = new Client({
    authStrategy,
    puppeteer: {
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-accelerated-2d-canvas',
        '--no-first-run',
        '--no-zygote',
        '--disable-gpu'
      ]
    }
  });

  // QR code event
  client.on('qr', async (qr) => {
    logger.info('QR code generated');
    try {
      // Convert QR to base64 image
      const qrBase64 = await qrcode.toDataURL(qr);
      currentQR = qrBase64;
      
      // Emit to all connected clients
      if (io) {
        io.emit('qr', {
          qrBase64,
          ttl: 60 // QR code valid for 60 seconds
        });
      }
    } catch (error) {
      logger.error('Failed to generate QR code image', { error: error.message });
    }
  });

  // Ready event
  client.on('ready', () => {
    logger.info('WhatsApp client is ready');
    isConnected = true;
    currentQR = null;
    
    if (io) {
      io.emit('status', {
        connected: true,
        message: 'Connected to WhatsApp'
      });
    }
  });

  // Authentication failure
  client.on('auth_failure', (msg) => {
    logger.error('WhatsApp authentication failed', { message: msg });
    isConnected = false;
    
    if (io) {
      io.emit('status', {
        connected: false,
        message: `Authentication failed: ${msg}`
      });
    }
  });

  // Disconnected
  client.on('disconnected', (reason) => {
    logger.warn('WhatsApp client disconnected', { reason });
    isConnected = false;
    
    if (io) {
      io.emit('status', {
        connected: false,
        message: `Disconnected: ${reason}`
      });
    }

    // Clean up
    client = null;
  });

  // Initialize client
  client.initialize().catch(error => {
    logger.error('Failed to initialize WhatsApp client', { error: error.message });
  });
}

/**
 * Get current QR code
 */
function getQR() {
  return currentQR ? {
    qrBase64: currentQR,
    ttl: 60
  } : null;
}

/**
 * Get connection status
 */
function getStatus() {
  return {
    connected: isConnected,
    message: isConnected ? 'Connected to WhatsApp' : 'Not connected'
  };
}

/**
 * Check if client is ready
 */
function isReady() {
  return client && isConnected;
}

/**
 * Send message to a number
 * @param {string} number - WhatsApp number (format: 1234567890@c.us)
 * @param {string} message - Message text
 * @returns {Promise<Object>} Result object
 */
async function sendMessage(number, message) {
  if (!isReady()) {
    throw new Error('WhatsApp client is not ready. Please scan QR code first.');
  }

  try {
    const chatId = number.includes('@') ? number : `${number}@c.us`;
    const result = await client.sendMessage(chatId, message);
    
    return {
      success: true,
      messageId: result.id._serialized,
      timestamp: new Date()
    };
  } catch (error) {
    logger.error('Failed to send WhatsApp message', {
      number,
      error: error.message,
      stack: error.stack
    });
    
    throw error;
  }
}

/**
 * Destroy client
 */
function destroy() {
  if (client) {
    client.destroy();
    client = null;
    isConnected = false;
  }
}

/**
 * Reconnect client
 */
function reconnect() {
  if (client) {
    client.destroy();
  }
  createClient();
}

module.exports = {
  init,
  getQR,
  getStatus,
  isReady,
  sendMessage,
  destroy,
  reconnect
};

