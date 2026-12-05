'use strict';
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { body, param, query, validationResult } = require('express-validator');

function createApp({ db, config, jwtSecret, loginLimit = 10 }) {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(express.json({ limit: '50kb' }));

  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

  const validate = (req, res, next) => {
    const result = validationResult(req);
    if (result.isEmpty()) return next();
    return res.status(422).json({
      error: 'Datos inválidos',
      details: result.array().map((e) => ({ field: e.path, msg: e.msg })),
    });
  };

  // Verifies the JWT and that the account is still active.
  const auth = wrap(async (req, res, next) => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'No autenticado' });
    let payload;
    try {
      payload = jwt.verify(token, jwtSecret);
    } catch {
      return res.status(401).json({ error: 'Token inválido o expirado' });
    }
    const rows = await db.query('SELECT id, name, role, active FROM users WHERE id = ?', [payload.id]);
    if (!rows.length || !rows[0].active) return res.status(401).json({ error: 'Cuenta no disponible' });
    req.user = { id: rows[0].id, name: rows[0].name, role: rows[0].role };
    return next();
  });

  const requireRole = (...roles) => (req, res, next) =>
    roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'No tienes permisos para esta acción' });

  const signToken = (u) => jwt.sign({ id: u.id, role: u.role }, jwtSecret, { expiresIn: '8h' });
  const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, active: !!u.active });

  // ---------- health ----------
  app.get('/health', async (req, res) => {
    try {
      await db.query('SELECT 1');
      res.json({ status: 'ok', app: config.name });
    } catch {
      res.status(503).json({ status: 'db_unavailable' });
    }
  });

  // ---------- auth ----------
  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: loginLimit,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Demasiados intentos, intenta más tarde' },
  });

  const passwordRule = body('password')
    .isString().isLength({ min: 8, max: 72 }).withMessage('La contraseña debe tener entre 8 y 72 caracteres')
    .matches(/[A-Za-z]/).withMessage('La contraseña debe incluir letras')
    .matches(/\d/).withMessage('La contraseña debe incluir números');

  app.post(
    '/auth/register',
    loginLimiter,
    body('name').isString().trim().isLength({ min: 2, max: 80 }).withMessage('Nombre de 2 a 80 caracteres'),
    body('email').isEmail().withMessage('Correo inválido').normalizeEmail(),
    passwordRule,
    validate,
    wrap(async (req, res) => {
      const exists = await db.query('SELECT id FROM users WHERE email = ?', [req.body.email]);
      if (exists.length) return res.status(409).json({ error: 'El correo ya está registrado' });
      const hash = await bcrypt.hash(req.body.password, 10);
      const result = await db.query('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, "user")', [
        req.body.name, req.body.email, hash,
      ]);
      const user = { id: result.insertId, name: req.body.name, email: req.body.email, role: 'user', active: 1 };
      res.status(201).json({ token: signToken(user), user: publicUser(user) });
    })
  );

  app.post(
    '/auth/login',
    loginLimiter,
    body('email').isEmail().withMessage('Correo inválido').normalizeEmail(),
    body('password').isString().notEmpty().withMessage('Contraseña requerida'),
    validate,
    wrap(async (req, res) => {
      const rows = await db.query('SELECT * FROM users WHERE email = ?', [req.body.email]);
      const user = rows[0];
      const ok = user && user.active && (await bcrypt.compare(req.body.password, user.password_hash));
      if (!ok) return res.status(401).json({ error: 'Credenciales incorrectas' });
      res.json({ token: signToken(user), user: publicUser(user) });
    })
  );

  app.get('/auth/me', auth, wrap(async (req, res) => {
    const rows = await db.query('SELECT id, name, email, role, active FROM users WHERE id = ?', [req.user.id]);
    res.json({ user: publicUser(rows[0]) });
  }));

  // ---------- catalog (superadmin CRUD, everyone reads) ----------
  const catalogRules = [
    body('name').isString().trim().isLength({ min: 2, max: 100 }).withMessage('Nombre de 2 a 100 caracteres'),
    body('description').optional({ values: 'null' }).isString().trim().isLength({ max: 255 }).withMessage('Máximo 255 caracteres'),
    body('active').optional().isBoolean().withMessage('Valor inválido').toBoolean(),
  ];
  const idRule = param('id').isInt({ min: 1 }).withMessage('Id inválido').toInt();

  app.get('/catalog', auth, wrap(async (req, res) => {
    const sql = req.user.role === 'superadmin'
      ? 'SELECT id, name, description, active FROM catalog ORDER BY name'
      : 'SELECT id, name, description, active FROM catalog WHERE active = 1 ORDER BY name';
    res.json(await db.query(sql));
  }));

  app.post('/catalog', auth, requireRole('superadmin'), ...catalogRules, validate, wrap(async (req, res) => {
    try {
      const r = await db.query('INSERT INTO catalog (name, description, active) VALUES (?, ?, ?)', [
        req.body.name, req.body.description || null, req.body.active === false ? 0 : 1,
      ]);
      res.status(201).json({ id: r.insertId });
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Ya existe un elemento con ese nombre' });
      throw err;
    }
  }));

  app.put('/catalog/:id', auth, requireRole('superadmin'), idRule, ...catalogRules, validate, wrap(async (req, res) => {
    try {
      const r = await db.query('UPDATE catalog SET name = ?, description = ?, active = ? WHERE id = ?', [
        req.body.name, req.body.description || null, req.body.active === false ? 0 : 1, req.params.id,
      ]);
      if (!r.affectedRows) return res.status(404).json({ error: 'No encontrado' });
      res.json({ ok: true });
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'Ya existe un elemento con ese nombre' });
      throw err;
    }
  }));

  app.delete('/catalog/:id', auth, requireRole('superadmin'), idRule, validate, wrap(async (req, res) => {
    try {
      const r = await db.query('DELETE FROM catalog WHERE id = ?', [req.params.id]);
      if (!r.affectedRows) return res.status(404).json({ error: 'No encontrado' });
      res.json({ ok: true });
    } catch (err) {
      if (err.code === 'ER_ROW_IS_REFERENCED_2') {
        return res.status(409).json({ error: 'Está en uso por registros existentes; desactívalo en su lugar' });
      }
      throw err;
    }
  }));

  // ---------- records ----------
  const recordRules = [
    body('title').isString().trim().isLength({ min: 2, max: 120 }).withMessage('Título de 2 a 120 caracteres'),
    body('detail').optional({ values: 'null' }).isString().trim().isLength({ max: 500 }).withMessage('Máximo 500 caracteres'),
    body('amount').optional({ values: 'null' }).isInt({ min: 0, max: 1000000 }).withMessage('Cantidad inválida').toInt(),
    body('eventDate').optional({ values: 'falsy' }).isISO8601({ strict: true }).withMessage('Fecha inválida (AAAA-MM-DD)'),
    body('status').isIn(config.statuses).withMessage(`Estado debe ser: ${config.statuses.join(', ')}`),
    body('catalogId').isInt({ min: 1 }).withMessage('Selecciona un elemento del catálogo').toInt(),
  ];

  const recordSelect = `SELECT r.id, r.title, r.detail, r.amount, r.event_date AS eventDate, r.status,
      r.catalog_id AS catalogId, c.name AS catalogName, r.user_id AS userId, u.name AS userName, r.created_at AS createdAt
    FROM records r JOIN catalog c ON c.id = r.catalog_id JOIN users u ON u.id = r.user_id`;

  app.get(
    '/records',
    auth,
    query('q').optional().isString().trim().isLength({ max: 100 }),
    query('status').optional().isString().isIn(config.statuses),
    validate,
    wrap(async (req, res) => {
      const where = [];
      const params = [];
      if (req.user.role !== 'superadmin') { where.push('r.user_id = ?'); params.push(req.user.id); }
      if (req.query.status) { where.push('r.status = ?'); params.push(req.query.status); }
      if (req.query.q) { where.push('(r.title LIKE ? OR r.detail LIKE ?)'); params.push(`%${req.query.q}%`, `%${req.query.q}%`); }
      const sql = `${recordSelect} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY r.id DESC LIMIT 500`;
      res.json(await db.query(sql, params));
    })
  );

  const catalogExists = async (id) => (await db.query('SELECT id FROM catalog WHERE id = ? AND active = 1', [id])).length > 0;

  app.post('/records', auth, ...recordRules, validate, wrap(async (req, res) => {
    if (!(await catalogExists(req.body.catalogId))) return res.status(422).json({ error: 'Elemento de catálogo inválido' });
    const r = await db.query(
      'INSERT INTO records (title, detail, amount, event_date, status, catalog_id, user_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [req.body.title, req.body.detail || null, req.body.amount || 0, req.body.eventDate || null, req.body.status, req.body.catalogId, req.user.id]
    );
    res.status(201).json({ id: r.insertId });
  }));

  const loadOwned = async (req, res) => {
    const rows = await db.query('SELECT id, user_id FROM records WHERE id = ?', [req.params.id]);
    if (!rows.length) { res.status(404).json({ error: 'No encontrado' }); return null; }
    if (req.user.role !== 'superadmin' && rows[0].user_id !== req.user.id) {
      res.status(403).json({ error: 'No tienes permisos sobre este registro' });
      return null;
    }
    return rows[0];
  };

  app.put('/records/:id', auth, idRule, ...recordRules, validate, wrap(async (req, res) => {
    if (!(await loadOwned(req, res))) return;
    if (!(await catalogExists(req.body.catalogId))) return res.status(422).json({ error: 'Elemento de catálogo inválido' });
    await db.query(
      'UPDATE records SET title = ?, detail = ?, amount = ?, event_date = ?, status = ?, catalog_id = ? WHERE id = ?',
      [req.body.title, req.body.detail || null, req.body.amount || 0, req.body.eventDate || null, req.body.status, req.body.catalogId, req.params.id]
    );
    res.json({ ok: true });
  }));

  app.delete('/records/:id', auth, idRule, validate, wrap(async (req, res) => {
    if (!(await loadOwned(req, res))) return;
    await db.query('DELETE FROM records WHERE id = ?', [req.params.id]);
    res.json({ ok: true });
  }));

  // ---------- users (superadmin) ----------
  app.get('/users', auth, requireRole('superadmin'), wrap(async (req, res) => {
    res.json(await db.query('SELECT id, name, email, role, active, created_at AS createdAt FROM users ORDER BY id'));
  }));

  app.put(
    '/users/:id',
    auth,
    requireRole('superadmin'),
    idRule,
    body('name').isString().trim().isLength({ min: 2, max: 80 }),
    body('role').isIn(['superadmin', 'user']).withMessage('Rol inválido'),
    body('active').isBoolean().toBoolean(),
    validate,
    wrap(async (req, res) => {
      if (req.params.id === req.user.id && (req.body.role !== 'superadmin' || !req.body.active)) {
        return res.status(409).json({ error: 'No puedes quitarte permisos ni desactivarte a ti mismo' });
      }
      const r = await db.query('UPDATE users SET name = ?, role = ?, active = ? WHERE id = ?', [
        req.body.name, req.body.role, req.body.active ? 1 : 0, req.params.id,
      ]);
      if (!r.affectedRows) return res.status(404).json({ error: 'No encontrado' });
      res.json({ ok: true });
    })
  );

  app.delete('/users/:id', auth, requireRole('superadmin'), idRule, validate, wrap(async (req, res) => {
    if (req.params.id === req.user.id) return res.status(409).json({ error: 'No puedes eliminarte a ti mismo' });
    const r = await db.query('DELETE FROM users WHERE id = ?', [req.params.id]);
    if (!r.affectedRows) return res.status(404).json({ error: 'No encontrado' });
    res.json({ ok: true });
  }));

  // ---------- dashboard ----------
  app.get('/stats', auth, wrap(async (req, res) => {
    const own = req.user.role === 'superadmin' ? '' : 'WHERE user_id = ?';
    const params = req.user.role === 'superadmin' ? [] : [req.user.id];
    const byStatus = await db.query(`SELECT status, COUNT(*) AS total FROM records ${own} GROUP BY status`, params);
    const [{ records }] = await db.query(`SELECT COUNT(*) AS records FROM records ${own}`, params);
    const [{ catalog }] = await db.query('SELECT COUNT(*) AS catalog FROM catalog WHERE active = 1');
    const out = { records, catalog, byStatus };
    if (req.user.role === 'superadmin') {
      const [{ users }] = await db.query('SELECT COUNT(*) AS users FROM users');
      out.users = users;
    }
    res.json(out);
  }));

  app.use((req, res) => res.status(404).json({ error: 'Ruta no encontrada' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON inválido' });
    console.error('[error]', err);
    res.status(500).json({ error: 'Error interno del servidor' });
  });

  return app;
}

module.exports = { createApp };
