'use strict';
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
     id INT AUTO_INCREMENT PRIMARY KEY,
     name VARCHAR(80) NOT NULL,
     email VARCHAR(120) NOT NULL UNIQUE,
     password_hash VARCHAR(100) NOT NULL,
     role ENUM('superadmin','user') NOT NULL DEFAULT 'user',
     active TINYINT(1) NOT NULL DEFAULT 1,
     created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
   ) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS catalog (
     id INT AUTO_INCREMENT PRIMARY KEY,
     name VARCHAR(100) NOT NULL UNIQUE,
     description VARCHAR(255) NULL,
     active TINYINT(1) NOT NULL DEFAULT 1,
     created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
   ) ENGINE=InnoDB`,
  `CREATE TABLE IF NOT EXISTS records (
     id INT AUTO_INCREMENT PRIMARY KEY,
     title VARCHAR(120) NOT NULL,
     detail VARCHAR(500) NULL,
     amount INT NOT NULL DEFAULT 0,
     event_date DATE NULL,
     status VARCHAR(30) NOT NULL,
     catalog_id INT NOT NULL,
     user_id INT NOT NULL,
     created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
     updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
     CONSTRAINT fk_records_catalog FOREIGN KEY (catalog_id) REFERENCES catalog(id) ON DELETE RESTRICT,
     CONSTRAINT fk_records_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
   ) ENGINE=InnoDB`,
];

function createDb(env) {
  const pool = mysql.createPool({
    host: env.DB_HOST,
    port: Number(env.DB_PORT || 3306),
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    waitForConnections: true,
    connectionLimit: 10,
    dateStrings: true,
  });
  return {
    async query(sql, params = []) {
      const [rows] = await pool.query(sql, params);
      return rows;
    },
    pool,
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function initDb(db, config, env) {
  for (let attempt = 1; ; attempt++) {
    try {
      await db.query('SELECT 1');
      break;
    } catch (err) {
      if (attempt >= 30) throw err;
      console.log(`[db] waiting for MySQL (${attempt}/30): ${err.code || err.message}`);
      await sleep(3000);
    }
  }
  for (const ddl of SCHEMA) await db.query(ddl);

  const [{ total }] = await db.query('SELECT COUNT(*) AS total FROM users WHERE role = "superadmin"');
  if (total === 0) {
    const hash = await bcrypt.hash(env.SUPERADMIN_PASSWORD, 10);
    await db.query('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, "superadmin")', [
      'Super Admin',
      env.SUPERADMIN_EMAIL.toLowerCase(),
      hash,
    ]);
    console.log('[db] superadmin created');
  }
  const [{ items }] = await db.query('SELECT COUNT(*) AS items FROM catalog');
  if (items === 0) {
    for (const [name, description] of config.seedCatalog) {
      await db.query('INSERT INTO catalog (name, description) VALUES (?, ?)', [name, description]);
    }
  }
}

module.exports = { createDb, initDb };
