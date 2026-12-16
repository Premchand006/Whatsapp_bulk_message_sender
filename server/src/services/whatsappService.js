const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode');
const fs = require('fs');
const logger = require('../utils/logger');
const { formatForWhatsApp } = require('../utils/phoneNormalizer');

const QR_TTL_SECONDS = 60;
const RECONNECT_DELAY_MS = 5000;

let client = null;
let io = null;
let sessionPath = null;
let saveSession = true;
let reconnectTimer = null;
let shuttingDown = false;

let state = 'initializing'; // initializing | qr | authenticated | ready | disconnected | error
let stateMessage = 'Starting WhatsApp client...';
let currentQR = null;
let accountInfo = null;

/**
 * Initialize WhatsApp service
 */
function init(socketIO) {
  io = socketIO;
  sessionPath = process.env.WA_SESSION_PATH || './data/wa_session';
  saveSession = String(process.env.WA_SESSION_SAVE_ENABLED || 'true').toLowerCase() !== 'false';

  if (!saveSession) {
    // Session saving disabled: always start from a fresh login (QR scan)
    clearSessionFiles();
  }
  fs.mkdirSync(sessionPath, { recursive: true });

  createClient();
}

function clearSessionFiles() {
  try {
    fs.rmSync(sessionPath, { recursive: true, force: true, maxRetries: 4 });
  } catch (err) {
    logger.warn('Could not remove WhatsApp session files', { error: err.message });
  }
}

function setState(newState, message) {
  state = newState;
  stateMessage = message;
  if (io) io.emit('status', getStatus());
}

/**
 * Create WhatsApp client
 */
function createClient() {
  clearTimeout(reconnectTimer);
  currentQR = null;
  accountInfo = null;
  setState('initializing', 'Starting WhatsApp client...');

  const puppeteerOptions = {
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-accelerated-2d-canvas',
      '--no-first-run',
      '--disable-gpu'
    ]
  };
  const executablePath = process.env.PUPPETEER_EXECUTABLE_PATH || process.env.CHROME_PATH;
  if (executablePath) {
    puppeteerOptions.executablePath = executablePath;
  }

  const c = new Client({
    authStrategy: new LocalAuth({ dataPath: sessionPath }),
    puppeteer: puppeteerOptions
  });
  client = c;

  c.on('qr', async (qr) => {
    if (client !== c) return;
    logger.info('QR code generated');
    try {
      currentQR = await qrcode.toDataURL(qr, { margin: 1, width: 300 });
      setState('qr', 'Scan the QR code with WhatsApp on your phone');
      if (io) io.emit('qr', { qrBase64: currentQR, ttl: QR_TTL_SECONDS });
    } catch (error) {
      logger.error('Failed to generate QR code image', { error: error.message });
    }
  });

  c.on('loading_screen', (percent) => {
    if (client !== c) return;
    setState('authenticated', `Loading chats... ${percent}%`);
  });

  c.on('authenticated', () => {
    if (client !== c) return;
    logger.info('WhatsApp authenticated');
    currentQR = null;
    setState('authenticated', 'Authenticated - loading WhatsApp...');
  });

  c.on('ready', () => {
    if (client !== c) return;
    currentQR = null;
    const info = c.info || {};
    accountInfo = {
      name: info.pushname || null,
      number: info.wid ? info.wid.user : null
    };
    logger.info('WhatsApp client is ready', accountInfo);
    setState('ready', 'Connected to WhatsApp');
  });

  c.on('auth_failure', (msg) => {
    if (client !== c) return;
    logger.error('WhatsApp authentication failed', { message: msg });
    setState('error', `Authentication failed: ${msg}. A new QR code will be generated.`);
    scheduleReconnect();
  });

  c.on('disconnected', (reason) => {
    if (client !== c) return;
    logger.warn('WhatsApp client disconnected', { reason });
    accountInfo = null;
    currentQR = null;
    setState('disconnected', `Disconnected (${reason}). Reconnecting...`);
    scheduleReconnect();
  });

  c.initialize().catch((error) => {
    if (client !== c || shuttingDown) return;
    logger.error('Failed to initialize WhatsApp client', { error: error.message });
    setState('error', `Failed to start WhatsApp client: ${error.message}. Retrying...`);
    scheduleReconnect();
  });
}

function scheduleReconnect() {
  if (shuttingDown) return;
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(async () => {
    await destroyClient();
    if (!shuttingDown) createClient();
  }, RECONNECT_DELAY_MS);
}

async function destroyClient() {
  const c = client;
  client = null;
  if (c) {
    try {
      await c.destroy();
    } catch (err) {
      logger.warn('Error destroying WhatsApp client', { error: err.message });
    }
  }
}

function getQR() {
  return currentQR ? { qrBase64: currentQR, ttl: QR_TTL_SECONDS } : null;
}

function getStatus() {
  return {
    connected: state === 'ready',
    state,
    message: stateMessage,
    account: accountInfo,
    sessionSaved: saveSession
  };
}

function isReady() {
  return !!client && state === 'ready';
}

/**
 * Send a text message
 * @param {string} number - digits only, international format
 * @param {string} message
 * @returns {Promise<{success: boolean, messageId: string, timestamp: Date}>}
 * @throws Error with `permanent = true` when the number is not on WhatsApp
 */
async function sendMessage(number, message) {
  if (!isReady()) {
    throw new Error('WhatsApp client is not ready. Please scan the QR code first.');
  }

  const numberId = await client.getNumberId(formatForWhatsApp(number));
  if (!numberId) {
    const err = new Error('This number is not registered on WhatsApp');
    err.code = 'NOT_ON_WHATSAPP';
    err.permanent = true;
    throw err;
  }

  const result = await client.sendMessage(numberId._serialized, message);
  return {
    success: true,
    messageId: result && result.id ? result.id._serialized : null,
    timestamp: new Date()
  };
}

/**
 * Log out the linked device and start a fresh client (new QR code)
 */
async function logout() {
  if (client && isReady()) {
    try {
      await client.logout();
    } catch (err) {
      logger.warn('WhatsApp logout failed, clearing session manually', { error: err.message });
    }
  }
  await destroyClient();
  clearSessionFiles();
  fs.mkdirSync(sessionPath, { recursive: true });
  createClient();
}

/**
 * Destroy client (server shutdown)
 */
async function destroy() {
  shuttingDown = true;
  clearTimeout(reconnectTimer);
  await destroyClient();
  if (!saveSession) clearSessionFiles();
}

async function reconnect() {
  await destroyClient();
  createClient();
}

module.exports = {
  init,
  getQR,
  getStatus,
  isReady,
  sendMessage,
  logout,
  destroy,
  reconnect
};
