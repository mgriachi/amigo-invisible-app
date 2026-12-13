// Capa de datos (SQLite persistente, sin dependencias nativas: usa node:sqlite).
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { generateAssignments, assertValidAssignments } from './draw.js';

export class AppError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const MAX_PARTICIPANTS = 300;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT    NOT NULL,
  status      TEXT    NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed','drawn')),
  archived    INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  drawn_at    INTEGER
);

CREATE TABLE IF NOT EXISTS participants (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id        INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name            TEXT    NOT NULL,
  name_key        TEXT    NOT NULL,
  token_hash      TEXT    NOT NULL UNIQUE,
  added_by_admin  INTEGER NOT NULL DEFAULT 0,
  created_at      INTEGER NOT NULL,
  UNIQUE (event_id, name_key)
);

CREATE TABLE IF NOT EXISTS assignments (
  event_id     INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  giver_id     INTEGER NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  receiver_id  INTEGER NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
  UNIQUE (giver_id),
  UNIQUE (receiver_id),
  CHECK (giver_id <> receiver_id)
);

CREATE TABLE IF NOT EXISTS sessions (
  id_hash     TEXT PRIMARY KEY,
  expires_at  INTEGER NOT NULL
);
`;

export function openStore(file = './data/amigo.db') {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);

  const now = () => Date.now();

  function tx(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  const q = {
    currentEvent: db.prepare('SELECT * FROM events WHERE archived = 0 ORDER BY id DESC LIMIT 1'),
    archiveAll: db.prepare('UPDATE events SET archived = 1 WHERE archived = 0'),
    insertEvent: db.prepare('INSERT INTO events (name, status, created_at) VALUES (?, \'open\', ?)'),
    listEvents: db.prepare(
      `SELECT e.id, e.name, e.status, e.archived, e.created_at, e.drawn_at,
              (SELECT COUNT(*) FROM participants p WHERE p.event_id = e.id) AS count
         FROM events e ORDER BY e.id DESC LIMIT 20`
    ),
    listParticipants: db.prepare(
      'SELECT id, name, added_by_admin, created_at FROM participants WHERE event_id = ? ORDER BY id'
    ),
    countParticipants: db.prepare('SELECT COUNT(*) AS n FROM participants WHERE event_id = ?'),
    insertParticipant: db.prepare(
      'INSERT INTO participants (event_id, name, name_key, token_hash, added_by_admin, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ),
    deleteParticipant: db.prepare('DELETE FROM participants WHERE id = ? AND event_id = ?'),
    setToken: db.prepare('UPDATE participants SET token_hash = ? WHERE id = ? AND event_id = ?'),
    setStatus: db.prepare('UPDATE events SET status = ?, drawn_at = ? WHERE id = ?'),
    insertAssignment: db.prepare(
      'INSERT INTO assignments (event_id, giver_id, receiver_id) VALUES (?, ?, ?)'
    ),
    deleteAssignments: db.prepare('DELETE FROM assignments WHERE event_id = ?'),
    countAssignments: db.prepare('SELECT COUNT(*) AS n FROM assignments WHERE event_id = ?'),
    // Devuelve ÚNICAMENTE la fila del dueño del código (y su destinatario).
    byToken: db.prepare(
      `SELECT p.name AS name, e.id AS event_id, e.name AS event_name, e.status AS status,
              e.archived AS archived, r.name AS receiver
         FROM participants p
         JOIN events e ON e.id = p.event_id
         LEFT JOIN assignments a ON a.giver_id = p.id
         LEFT JOIN participants r ON r.id = a.receiver_id
        WHERE p.token_hash = ?`
    ),
    insertSession: db.prepare('INSERT INTO sessions (id_hash, expires_at) VALUES (?, ?)'),
    getSession: db.prepare('SELECT expires_at FROM sessions WHERE id_hash = ?'),
    deleteSession: db.prepare('DELETE FROM sessions WHERE id_hash = ?'),
    purgeSessions: db.prepare('DELETE FROM sessions WHERE expires_at < ?'),
  };

  function ensureEvent() {
    let ev = q.currentEvent.get();
    if (!ev) {
      q.insertEvent.run(`Navidad ${new Date().getFullYear()}`, now());
      ev = q.currentEvent.get();
    }
    return ev;
  }
  ensureEvent();

  return {
    close: () => db.close(),

    currentEvent: ensureEvent,

    createEvent(name) {
      return tx(() => {
        q.archiveAll.run();
        q.insertEvent.run(name, now());
        return q.currentEvent.get();
      });
    },

    listEvents: () => q.listEvents.all(),
    listParticipants: (eventId) => q.listParticipants.all(eventId),
    countParticipants: (eventId) => q.countParticipants.get(eventId).n,
    countAssignments: (eventId) => q.countAssignments.get(eventId).n,

    /** @param {{adminAdd?:boolean}} opts el organizador puede agregar aunque esté cerrado. */
    addParticipant(eventId, name, nameKey, tokenHash, { adminAdd = false } = {}) {
      return tx(() => {
        const ev = db.prepare('SELECT status FROM events WHERE id = ?').get(eventId);
        if (!ev) throw new AppError(404, 'NO_EVENT', 'El sorteo no existe.');
        if (ev.status === 'drawn') throw new AppError(409, 'DRAWN', 'El sorteo ya se realizó.');
        if (ev.status === 'closed' && !adminAdd) {
          throw new AppError(409, 'CLOSED', 'Las inscripciones están cerradas.');
        }
        if (q.countParticipants.get(eventId).n >= MAX_PARTICIPANTS) {
          throw new AppError(409, 'FULL', 'Se alcanzó el máximo de participantes.');
        }
        try {
          const r = q.insertParticipant.run(eventId, name, nameKey, tokenHash, adminAdd ? 1 : 0, now());
          return Number(r.lastInsertRowid);
        } catch (err) {
          if (String(err.message).includes('UNIQUE') && String(err.message).includes('name_key')) {
            throw new AppError(409, 'DUPLICATE', 'Ya hay alguien anotado con ese nombre.');
          }
          throw err;
        }
      });
    },

    removeParticipant(eventId, id) {
      return tx(() => {
        const ev = db.prepare('SELECT status FROM events WHERE id = ?').get(eventId);
        if (ev?.status === 'drawn') {
          throw new AppError(409, 'DRAWN', 'No se puede eliminar después del sorteo. Reiniciá el sorteo primero.');
        }
        const r = q.deleteParticipant.run(id, eventId);
        if (r.changes === 0) throw new AppError(404, 'NOT_FOUND', 'Participante no encontrado.');
      });
    },

    regenerateToken(eventId, id, tokenHash) {
      return tx(() => {
        const ev = db.prepare('SELECT status FROM events WHERE id = ?').get(eventId);
        if (ev?.status === 'drawn') {
          throw new AppError(409, 'DRAWN', 'Después del sorteo los códigos no se pueden regenerar, para proteger la privacidad.');
        }
        const r = q.setToken.run(tokenHash, id, eventId);
        if (r.changes === 0) throw new AppError(404, 'NOT_FOUND', 'Participante no encontrado.');
      });
    },

    setStatus(eventId, status) {
      return tx(() => {
        const ev = db.prepare('SELECT status FROM events WHERE id = ?').get(eventId);
        if (ev.status === 'drawn') throw new AppError(409, 'DRAWN', 'El sorteo ya se realizó.');
        q.setStatus.run(status, null, eventId);
      });
    },

    /** Realiza el sorteo de forma atómica y guarda las asignaciones. Devuelve la cantidad. */
    draw(eventId) {
      return tx(() => {
        const ev = db.prepare('SELECT status FROM events WHERE id = ?').get(eventId);
        if (ev.status === 'drawn') throw new AppError(409, 'DRAWN', 'El sorteo ya se realizó.');
        const ids = q.listParticipants.all(eventId).map((p) => p.id);
        if (ids.length < 2) {
          throw new AppError(409, 'TOO_FEW', 'Se necesitan al menos 2 participantes para sortear.');
        }
        const pairs = generateAssignments(ids);
        assertValidAssignments(ids, pairs);
        q.deleteAssignments.run(eventId);
        for (const { giver, receiver } of pairs) q.insertAssignment.run(eventId, giver, receiver);
        if (q.countAssignments.get(eventId).n !== ids.length) {
          throw new Error('Verificación final fallida: se revierte el sorteo.');
        }
        q.setStatus.run('drawn', now(), eventId);
        return ids.length;
      });
    },

    /** Borra las asignaciones y deja las inscripciones cerradas. */
    reset(eventId) {
      return tx(() => {
        q.deleteAssignments.run(eventId);
        q.setStatus.run('closed', null, eventId);
      });
    },

    findByTokenHash: (hash) => q.byToken.get(hash) ?? null,

    createSession(idHash, ttlMs) {
      q.purgeSessions.run(now());
      q.insertSession.run(idHash, now() + ttlMs);
    },
    hasSession(idHash) {
      const s = q.getSession.get(idHash);
      return !!s && s.expires_at > now();
    },
    deleteSession: (idHash) => q.deleteSession.run(idHash),
  };
}
