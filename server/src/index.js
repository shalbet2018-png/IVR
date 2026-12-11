// Start the SimuFlow backend:  node src/index.js
const { createApp, loadConfig } = require('./app');
const cfg = loadConfig();
const app = createApp(cfg);
app.listen(cfg.port, cfg.host, () => {
  console.log(`SimuFlow server on port ${cfg.port}`);
  console.log(`Payments: ${app.locals.mpesa.mock ? 'TEST MODE (no M-Pesa keys set)' : 'M-Pesa ' + cfg.mpesa.env}`);
  if (cfg.sip.enabled) app.locals.sip.start();
  if (!process.env.APP_SECRET) console.warn('WARNING: set APP_SECRET to a long random value in production.');
});
