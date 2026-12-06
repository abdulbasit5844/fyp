const fs = require('fs');
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const config = require('./config');
const errorHandler = require('./middleware/errorHandler');

function createApp() {
  const app = express();
  app.set('trust proxy', 'loopback'); // behind nginx on EC2
  app.disable('x-powered-by');
  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'img-src': ["'self'", 'data:', 'blob:', 'https://*.tile.openstreetmap.org'],
        'upgrade-insecure-requests': config.cookieSecure ? [] : null,
      },
    },
    strictTransportSecurity: config.cookieSecure,
  }));
  // Compression would hold back the live event stream.
  app.use(compression({ filter: (req, res) => !req.path.endsWith('/stream') && compression.filter(req, res) }));
  app.use(cookieParser());

  app.use('/api', require('./routes'));
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

  // The React app (built into ../public); every other path is one of its pages.
  const index = path.join(config.publicDir, 'index.html');
  app.use(express.static(config.publicDir, { index: false, maxAge: '7d', setHeaders: (res, p) => {
    if (p.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
  } }));
  app.get(/.*/, (req, res) => {
    if (!fs.existsSync(index)) return res.status(503).send('Dashboard not built yet: run "npm run build" in dashboard/web');
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(index);
  });

  app.use(errorHandler);
  return app;
}

module.exports = createApp;
