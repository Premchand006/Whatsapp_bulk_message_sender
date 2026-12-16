/**
 * Simulated WhatsApp service (WA_SIMULATE=true).
 *
 * Same interface as whatsappService, but NOTHING is sent: it is for demos and
 * end-to-end testing of the UI, API and job runner without a phone.
 *
 * Test behaviour by number suffix:
 *   ...0000  -> "not registered on WhatsApp" (permanent failure)
 *   ...1111  -> fails once with a transient error, then succeeds on retry
 */

const logger = require('../utils/logger');

let io = null;
let ready = false;
let sendLatencyMs = 300;
const transientSeen = new Set();

function init(socketIO) {
  io = socketIO;
  sendLatencyMs = parseInt(process.env.WA_SIMULATE_LATENCY_MS || '300', 10);
  logger.warn('WA_SIMULATE=true: WhatsApp is SIMULATED - no real messages will be sent');
  setTimeout(() => {
    ready = true;
    if (io) io.emit('status', getStatus());
  }, 500);
}

function getStatus() {
  return {
    connected: ready,
    state: ready ? 'ready' : 'initializing',
    message: 'SIMULATION MODE - no real messages are sent',
    account: ready ? { name: 'Simulator', number: '0000000000' } : null,
    sessionSaved: false,
    simulated: true
  };
}

function isReady() {
  return ready;
}

function getQR() {
  return null;
}

async function sendMessage(number) {
  if (!ready) throw new Error('WhatsApp client is not ready.');
  await new Promise((r) => setTimeout(r, sendLatencyMs));

  if (number.endsWith('0000')) {
    const err = new Error('This number is not registered on WhatsApp');
    err.code = 'NOT_ON_WHATSAPP';
    err.permanent = true;
    throw err;
  }
  if (number.endsWith('1111') && !transientSeen.has(number)) {
    transientSeen.add(number);
    throw new Error('Simulated temporary network error');
  }
  return { success: true, messageId: `sim-${Date.now()}`, timestamp: new Date() };
}

async function logout() {
  ready = false;
  if (io) io.emit('status', getStatus());
  setTimeout(() => {
    ready = true;
    if (io) io.emit('status', getStatus());
  }, 500);
}

async function destroy() {
  ready = false;
}

async function reconnect() {}

module.exports = { init, getQR, getStatus, isReady, sendMessage, logout, destroy, reconnect };
