const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const { createRouter } = require('./routes');
const { localOnly, corsOrigin } = require('./security');

/**
 * Build the Express app. Dependencies are injected so tests can supply fakes.
 */
function createApp({ db, runner, whatsapp, logger, clientDist }) {
  const app = express();

  app.disable('x-powered-by');
  app.use(localOnly);
  app.use(cors({ origin: corsOrigin, credentials: true }));
  // JSON only: form-encoded bodies (what cross-site HTML forms send) are not accepted
  app.use(express.json({ limit: '2mb' }));

  app.get('/health', (req, res) => {
    res.json({ status: 'ok', whatsapp: whatsapp.getStatus().state, timestamp: new Date().toISOString() });
  });

  app.use('/api', createRouter({ db, runner, whatsapp, logger }));

  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'not_found', message: `Unknown API route: ${req.method} ${req.originalUrl}` });
  });

  // Serve the built React client when present (single-process production mode)
  const distDir = clientDist || path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(path.join(distDir, 'index.html'))) {
    app.use(express.static(distDir));
    app.get('*', (req, res) => res.sendFile(path.join(distDir, 'index.html')));
  }

  return app;
}

module.exports = { createApp };
