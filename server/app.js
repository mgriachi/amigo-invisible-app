// Aplicación Express: rutas públicas, rutas privadas de participante y panel del organizador.
import express from 'express';
import helmet from 'helmet';
import { fileURLToPath } from 'node:url';
import { AppError } from './db.js';
import {
  createLimiter,
  generateCode,
  hashCode,
  hashSession,
  nameKey,
  newSessionId,
  parseCookies,
  passwordMatches,
  validateName,
} from './auth.js';

const SESSION_COOKIE = 'ai_admin';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 horas
const PUBLIC_DIR = fileURLToPath(new URL('../public/', import.meta.url));

export function createApp({ store, adminPassword, trustProxy = false }) {
  if (!adminPassword || adminPassword.length < 8) {
    throw new Error('ADMIN_PASSWORD es obligatoria y debe tener al menos 8 caracteres.');
  }

  const app = express();
  app.disable('x-powered-by');
  if (trustProxy) app.set('trust proxy', trustProxy);

  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          'default-src': ["'self'"],
          'script-src': ["'self'"],
          'style-src': ["'self'"],
          'img-src': ["'self'", 'data:'],
          'font-src': ["'self'"],
          'connect-src': ["'self'"],
          'frame-ancestors': ["'none'"],
          'object-src': ["'none'"],
          'upgrade-insecure-requests': null,
        },
      },
      referrerPolicy: { policy: 'no-referrer' },
    })
  );

  // Límites de intentos
  const registerLimiter = createLimiter({ windowMs: 10 * 60 * 1000, max: 200 });
  const codeFailLimiter = createLimiter({ windowMs: 10 * 60 * 1000, max: 20 });
  const loginFailLimiter = createLimiter({ windowMs: 15 * 60 * 1000, max: 8 });
  const sweeper = setInterval(() => {
    registerLimiter.sweep();
    codeFailLimiter.sweep();
    loginFailLimiter.sweep();
  }, 5 * 60 * 1000);
  sweeper.unref();

  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.set('X-Robots-Tag', 'noindex, nofollow');
    next();
  });
  app.use(express.json({ limit: '2kb' }));

  const wrap = (fn) => (req, res, next) => {
    try {
      fn(req, res, next);
    } catch (err) {
      next(err);
    }
  };

  // =====================  RUTAS PÚBLICAS  =====================

  /** Estado público: SOLO nombres y contador. Nunca asignaciones ni ids. */
  app.get(
    '/api/state',
    wrap((req, res) => {
      const ev = store.currentEvent();
      const participants = store.listParticipants(ev.id).map((p) => p.name);
      res.json({
        event: { id: ev.id, name: ev.name, status: ev.status },
        count: participants.length,
        participants,
      });
    })
  );

  /** Inscripción. Devuelve el código privado UNA sola vez (solo se guarda su hash). */
  app.post(
    '/api/register',
    wrap((req, res) => {
      if (registerLimiter.blocked(req.ip)) {
        throw new AppError(429, 'RATE', 'Demasiados intentos. Probá de nuevo en unos minutos.');
      }
      registerLimiter.hit(req.ip);
      const name = validateName(req.body?.name);
      const ev = store.currentEvent();
      const code = generateCode();
      store.addParticipant(ev.id, name, nameKey(name), hashCode(code));
      res.status(201).json({ name, code });
    })
  );

  /**
   * Resultado privado. El código viaja en el cuerpo (no en la URL ni en logs).
   * Solo devuelve datos del dueño del código.
   */
  app.post(
    '/api/me',
    wrap((req, res) => {
      if (codeFailLimiter.blocked(req.ip)) {
        throw new AppError(429, 'RATE', 'Demasiados intentos fallidos. Esperá unos minutos.');
      }
      const hash = hashCode(req.body?.code);
      const row = hash ? store.findByTokenHash(hash) : null;
      if (!row) {
        codeFailLimiter.hit(req.ip);
        throw new AppError(404, 'INVALID_CODE', 'Ese código no es válido. Revisalo e intentá de nuevo.');
      }
      const current = row.archived === 0;
      const drawn = row.status === 'drawn' && !!row.receiver;
      res.json({
        name: row.name,
        eventName: row.event_name,
        current,
        status: row.status,
        drawn,
        ...(drawn ? { receiver: row.receiver } : {}),
      });
    })
  );

  // =====================  PANEL DEL ORGANIZADOR  =====================

  function sessionFrom(req) {
    const id = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    return id && store.hasSession(hashSession(id)) ? id : null;
  }

  function requireAdmin(req, res, next) {
    if (!sessionFrom(req)) throw new AppError(401, 'UNAUTHORIZED', 'Iniciá sesión como organizador.');
    next();
  }

  // Protección CSRF: las acciones que modifican datos exigen un encabezado propio y
  // un Origin que coincida con el sitio (la cookie además es SameSite=Strict).
  function csrfGuard(req, res, next) {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.headers.origin;
    if (origin) {
      let host = '';
      try {
        host = new URL(origin).host;
      } catch {
        /* inválido */
      }
      if (host !== req.headers.host) throw new AppError(403, 'CSRF', 'Origen no permitido.');
    }
    if (req.headers['x-requested-with'] !== 'amigo') {
      throw new AppError(403, 'CSRF', 'Solicitud no permitida.');
    }
    next();
  }

  const admin = express.Router();
  admin.use(csrfGuard);

  admin.post(
    '/login',
    wrap((req, res) => {
      if (loginFailLimiter.blocked(req.ip)) {
        throw new AppError(429, 'RATE', 'Demasiados intentos. Esperá unos minutos.');
      }
      if (!passwordMatches(req.body?.password, adminPassword)) {
        loginFailLimiter.hit(req.ip);
        throw new AppError(401, 'BAD_PASSWORD', 'Contraseña incorrecta.');
      }
      loginFailLimiter.reset(req.ip);
      const id = newSessionId();
      store.createSession(hashSession(id), SESSION_TTL_MS);
      res.cookie(SESSION_COOKIE, id, {
        httpOnly: true,
        sameSite: 'strict',
        secure: req.secure,
        maxAge: SESSION_TTL_MS,
        path: '/',
      });
      res.json({ ok: true });
    })
  );

  admin.post('/logout', (req, res) => {
    const id = sessionFrom(req);
    if (id) store.deleteSession(hashSession(id));
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  admin.get('/session', (req, res) => res.json({ authenticated: !!sessionFrom(req) }));

  /** Estado completo para el organizador. NO incluye asignaciones. */
  function adminState() {
    const ev = store.currentEvent();
    const participants = store.listParticipants(ev.id).map((p) => ({
      id: p.id,
      name: p.name,
      addedByAdmin: !!p.added_by_admin,
      createdAt: p.created_at,
    }));
    return {
      event: { id: ev.id, name: ev.name, status: ev.status, createdAt: ev.created_at, drawnAt: ev.drawn_at },
      count: participants.length,
      canDraw: ev.status !== 'drawn' && participants.length >= 2,
      participants,
      history: store
        .listEvents()
        .filter((e) => e.id !== ev.id)
        .map((e) => ({ name: e.name, status: e.status, count: e.count, createdAt: e.created_at })),
    };
  }

  admin.get('/state', requireAdmin, wrap((req, res) => res.json(adminState())));

  admin.post(
    '/event',
    requireAdmin,
    wrap((req, res) => {
      const name = typeof req.body?.name === 'string' ? req.body.name.replace(/\s+/g, ' ').trim() : '';
      if (name.length < 2 || name.length > 60) {
        throw new AppError(400, 'BAD_EVENT', 'Escribí un nombre para el sorteo (2 a 60 caracteres).');
      }
      store.createEvent(name);
      res.status(201).json(adminState());
    })
  );

  admin.post(
    '/participants',
    requireAdmin,
    wrap((req, res) => {
      const name = validateName(req.body?.name);
      const ev = store.currentEvent();
      const code = generateCode();
      store.addParticipant(ev.id, name, nameKey(name), hashCode(code), { adminAdd: true });
      // El código se muestra una única vez para que el organizador se lo entregue a esa persona.
      res.status(201).json({ name, code, state: adminState() });
    })
  );

  admin.delete(
    '/participants/:id',
    requireAdmin,
    wrap((req, res) => {
      const id = Number.parseInt(req.params.id, 10);
      if (!Number.isInteger(id)) throw new AppError(400, 'BAD_ID', 'Participante inválido.');
      store.removeParticipant(store.currentEvent().id, id);
      res.json(adminState());
    })
  );

  /** Nuevo código para quien lo perdió (solo antes del sorteo). */
  admin.post(
    '/participants/:id/code',
    requireAdmin,
    wrap((req, res) => {
      const id = Number.parseInt(req.params.id, 10);
      if (!Number.isInteger(id)) throw new AppError(400, 'BAD_ID', 'Participante inválido.');
      const code = generateCode();
      store.regenerateToken(store.currentEvent().id, id, hashCode(code));
      res.json({ code });
    })
  );

  admin.post(
    '/status',
    requireAdmin,
    wrap((req, res) => {
      const status = req.body?.status;
      if (status !== 'open' && status !== 'closed') {
        throw new AppError(400, 'BAD_STATUS', 'Estado inválido.');
      }
      store.setStatus(store.currentEvent().id, status);
      res.json(adminState());
    })
  );

  admin.post(
    '/draw',
    requireAdmin,
    wrap((req, res) => {
      const count = store.draw(store.currentEvent().id);
      res.json({ ok: true, count, state: adminState() });
    })
  );

  admin.post(
    '/reset',
    requireAdmin,
    wrap((req, res) => {
      if (req.body?.confirm !== 'REINICIAR') {
        throw new AppError(400, 'NO_CONFIRM', 'Falta la confirmación.');
      }
      store.reset(store.currentEvent().id);
      res.json(adminState());
    })
  );

  app.use('/api/admin', admin);

  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'No encontrado.', code: 'NOT_FOUND' });
  });

  // =====================  ARCHIVOS ESTÁTICOS  =====================
  app.use(
    express.static(PUBLIC_DIR, {
      extensions: ['html'],
      setHeaders(res, path) {
        if (path.endsWith('.woff2')) res.set('Cache-Control', 'public, max-age=31536000, immutable');
        else res.set('Cache-Control', 'no-cache');
        if (/[\\/](mi|admin)\.html$/.test(path)) res.set('X-Robots-Tag', 'noindex, nofollow');
      },
    })
  );

  app.use((req, res) => {
    res.status(404).sendFile('index.html', { root: PUBLIC_DIR });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof AppError) {
      return res.status(err.status).json({ error: err.message, code: err.code });
    }
    if (err?.type === 'entity.parse.failed' || err?.type === 'entity.too.large') {
      return res.status(400).json({ error: 'Solicitud inválida.', code: 'BAD_REQUEST' });
    }
    console.error(err);
    res.status(500).json({ error: 'Ocurrió un error inesperado.', code: 'SERVER' });
  });

  return app;
}
