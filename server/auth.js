// Utilidades de seguridad: códigos privados, nombres, contraseña y límites de intentos.
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { AppError } from './db.js';

// Alfabeto sin caracteres confusos (sin 0/O, 1/I/L). 31 símbolos x 16 = ~79 bits de entropía.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/** Genera un código privado, p. ej. K7QM-2XPA-9RTD-4HWE (aleatoriedad criptográfica). */
export function generateCode() {
  let raw = '';
  for (let i = 0; i < 16; i++) raw += ALPHABET[randomInt(ALPHABET.length)];
  return raw.match(/.{4}/g).join('-');
}

/** Normaliza lo que escribe el usuario: mayúsculas, sin guiones ni espacios. */
export function normalizeCode(input) {
  if (typeof input !== 'string') return '';
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 64);
}

export const sha256 = (s) => createHash('sha256').update(s).digest('hex');

/** Hash que se guarda en la BD (nunca se guarda el código en claro). */
export function hashCode(input) {
  const norm = normalizeCode(input);
  return norm.length === 16 ? sha256('code:' + norm) : null;
}

export function newSessionId() {
  return randomBytes(32).toString('base64url');
}
export const hashSession = (id) => sha256('session:' + id);

/** Comparación de contraseñas en tiempo constante. */
export function passwordMatches(given, expected) {
  if (typeof given !== 'string') return false;
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

// ---- Nombres ----
const NAME_RE = /^[\p{L}][\p{L}\p{M}'’.\- ]*$/u;

function titleCaseIfNeeded(s) {
  if (s !== s.toLowerCase() && s !== s.toUpperCase()) return s; // ya tiene mayúsculas mixtas
  return s
    .toLowerCase()
    .replace(/(^|[\s\-'’])(\p{L})/gu, (_, sep, ch) => sep + ch.toUpperCase());
}

/** Valida y limpia el nombre. Exige nombre y apellido. */
export function validateName(raw) {
  if (typeof raw !== 'string') throw new AppError(400, 'BAD_NAME', 'Escribí tu nombre y apellido.');
  const name = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (name.length < 3 || name.length > 60 || !NAME_RE.test(name)) {
    throw new AppError(400, 'BAD_NAME', 'Escribí tu nombre y apellido usando solo letras.');
  }
  if (name.split(' ').filter(Boolean).length < 2) {
    throw new AppError(400, 'BAD_NAME', 'Escribí nombre y apellido (por ejemplo: María López).');
  }
  return titleCaseIfNeeded(name);
}

/** Clave para detectar duplicados: ignora mayúsculas, tildes, espacios y signos. */
export function nameKey(name) {
  return name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

// ---- Cookies ----
export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const key = part.slice(0, i).trim();
    try {
      out[key] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      /* cookie inválida: se ignora */
    }
  }
  return out;
}

// ---- Límite de intentos (en memoria) ----
export function createLimiter({ windowMs, max }) {
  const hits = new Map(); // key -> number[] (timestamps)
  function recent(key, now) {
    const arr = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (arr.length) hits.set(key, arr);
    else hits.delete(key);
    return arr;
  }
  return {
    /** ¿Está bloqueada esta clave? */
    blocked(key, now = Date.now()) {
      return recent(key, now).length >= max;
    },
    /** Registra un intento. */
    hit(key, now = Date.now()) {
      const arr = recent(key, now);
      arr.push(now);
      hits.set(key, arr);
    },
    reset(key) {
      hits.delete(key);
    },
    // Limpieza periódica para que el mapa no crezca sin límite.
    sweep(now = Date.now()) {
      for (const key of hits.keys()) recent(key, now);
    },
  };
}
