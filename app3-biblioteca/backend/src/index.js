'use strict';
const config = require('../app.config.json');
const { createDb, initDb } = require('./db');
const { createApp } = require('./app');

const required = ['DB_HOST', 'DB_NAME', 'DB_USER', 'DB_PASSWORD', 'JWT_SECRET', 'SUPERADMIN_EMAIL', 'SUPERADMIN_PASSWORD'];
const missing = required.filter((k) => !process.env[k]);
if (missing.length) {
  console.error(`Missing environment variables: ${missing.join(', ')}`);
  process.exit(1);
}

(async () => {
  const db = createDb(process.env);
  await initDb(db, config, process.env);
  const app = createApp({ db, config, jwtSecret: process.env.JWT_SECRET });
  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => console.log(`[api] ${config.name} listening on ${port}`));
})().catch((err) => {
  console.error('[fatal]', err);
  process.exit(1);
});
