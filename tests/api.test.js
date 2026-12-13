import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.js';
import { openStore } from '../server/db.js';

const PASSWORD = 'clave-de-prueba-123';

/** Levanta el servidor en un puerto libre. */
async function startServer(dbFile) {
  const store = openStore(dbFile);
  const app = createApp({ store, adminPassword: PASSWORD });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    base,
    store,
    async stop() {
      await new Promise((r) => server.close(r));
      store.close();
    },
  };
}

function makeClient(base) {
  let cookie = '';
  async function call(method, path, body, { csrf = true, extraHeaders = {} } = {}) {
    const headers = { ...extraHeaders };
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (csrf) headers['x-requested-with'] = 'amigo';
    if (cookie) headers.cookie = cookie;
    const res = await fetch(base + path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* no es JSON */
    }
    return { status: res.status, json, text, headers: res.headers };
  }
  return {
    get: (p, o) => call('GET', p, undefined, o),
    post: (p, b, o) => call('POST', p, b ?? {}, o),
    del: (p, o) => call('DELETE', p, undefined, o),
    async login() {
      const r = await call('POST', '/api/admin/login', { password: PASSWORD });
      assert.equal(r.status, 200);
    },
    clearCookie() {
      cookie = '';
    },
  };
}

const NAMES = [
  'Ana García', 'Bruno Pérez', 'Carla Ruiz', 'Diego Sosa', 'Elena Gómez',
  'Fabián Torres', 'Gisela Díaz', 'Hugo Romero', 'Inés Castro', 'Julián Vega',
];

test('flujo completo: inscripción, duplicados, sorteo y privacidad', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'amigo-'));
  const dbFile = join(dir, 'test.db');
  let srv = await startServer(dbFile);
  t.after(async () => {
    await srv.stop().catch(() => {});
    rmSync(dir, { recursive: true, force: true });
  });
  const pub = makeClient(srv.base);
  const admin = makeClient(srv.base);

  // --- estado inicial ---
  let r = await pub.get('/api/state');
  assert.equal(r.status, 200);
  assert.equal(r.json.event.status, 'open');
  assert.equal(r.json.count, 0);

  // --- validación de nombres ---
  assert.equal((await pub.post('/api/register', { name: 'Madonna' })).status, 400, 'solo un nombre');
  assert.equal((await pub.post('/api/register', { name: '   ' })).status, 400);
  assert.equal((await pub.post('/api/register', { name: '<b>x</b> y' })).status, 400, 'sin HTML');
  assert.equal((await pub.post('/api/register', {})).status, 400);
  assert.equal((await pub.post('/api/register', { name: 12345 })).status, 400);

  // --- inscripción simultánea desde varios "dispositivos" ---
  const codes = {};
  const results = await Promise.all(
    NAMES.map((name) => makeClient(srv.base).post('/api/register', { name }))
  );
  results.forEach((res, i) => {
    assert.equal(res.status, 201, res.text);
    assert.match(res.json.code, /^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/);
    codes[NAMES[i]] = res.json.code;
  });
  assert.equal(new Set(Object.values(codes)).size, NAMES.length, 'códigos únicos');

  // --- duplicados (mayúsculas, tildes, espacios) ---
  for (const dup of ['ana garcia', 'ANA   GARCÍA', ' Ana García ', 'ana garcía.']) {
    const d = await pub.post('/api/register', { name: dup });
    assert.equal(d.status, 409, `debería rechazar duplicado: ${dup}`);
    assert.equal(d.json.code, 'DUPLICATE');
  }

  // --- el estado público no filtra códigos ni ids ---
  r = await pub.get('/api/state');
  assert.equal(r.json.count, NAMES.length);
  assert.deepEqual([...r.json.participants].sort(), [...NAMES].sort());
  for (const c of Object.values(codes)) assert.ok(!r.text.includes(c));

  // --- sin sesión no se accede al panel ---
  assert.equal((await pub.get('/api/admin/state')).status, 401);
  assert.equal((await pub.post('/api/admin/draw')).status, 401);
  assert.equal((await pub.del('/api/admin/participants/1')).status, 401);

  // --- login ---
  assert.equal((await admin.post('/api/admin/login', { password: 'incorrecta' })).status, 401);
  assert.equal((await admin.post('/api/admin/login', { password: PASSWORD }, { csrf: false })).status, 403, 'CSRF');
  await admin.login();
  r = await admin.get('/api/admin/state');
  assert.equal(r.status, 200);
  assert.equal(r.json.canDraw, true);
  assert.equal(r.json.participants.length, NAMES.length);

  // --- CSRF / Origin ajeno ---
  assert.equal((await admin.post('/api/admin/draw', {}, { csrf: false })).status, 403);
  assert.equal((await admin.post('/api/admin/draw', {}, { extraHeaders: { origin: 'https://evil.example' } })).status, 403);

  // --- el organizador agrega y elimina ---
  r = await admin.post('/api/admin/participants', { name: 'Zoe Agregada' });
  assert.equal(r.status, 201);
  const zoeCode = r.json.code;
  const zoeId = r.json.state.participants.find((p) => p.name === 'Zoe Agregada').id;
  assert.equal((await admin.post('/api/admin/participants', { name: 'zoe agregada' })).status, 409);
  r = await admin.del(`/api/admin/participants/${zoeId}`);
  assert.equal(r.status, 200);
  assert.equal(r.json.count, NAMES.length);
  assert.equal((await pub.post('/api/me', { code: zoeCode })).status, 404, 'el código de un eliminado deja de servir');

  // --- cerrar inscripciones ---
  await admin.post('/api/admin/status', { status: 'closed' });
  assert.equal((await pub.post('/api/register', { name: 'Tarde Llegado' })).status, 409);
  await admin.post('/api/admin/status', { status: 'open' });

  // --- antes del sorteo, nadie ve destinatario ---
  r = await pub.post('/api/me', { code: codes[NAMES[0]] });
  assert.equal(r.status, 200);
  assert.equal(r.json.drawn, false);
  assert.equal(r.json.receiver, undefined);

  // --- SORTEO ---
  r = await admin.post('/api/admin/draw');
  assert.equal(r.status, 200);
  assert.equal(r.json.count, NAMES.length);
  assert.equal((await admin.post('/api/admin/draw')).status, 409, 'no se puede sortear dos veces');
  assert.equal((await pub.post('/api/register', { name: 'Otro Nuevo' })).status, 409);
  assert.equal((await admin.post('/api/admin/participants', { name: 'Otro Nuevo' })).status, 409);
  assert.equal((await admin.del(`/api/admin/participants/${r.json.state.participants[0].id}`)).status, 409);

  // --- cada uno recibe exactamente un destinatario válido ---
  const gives = {};
  for (const name of NAMES) {
    const me = await pub.post('/api/me', { code: codes[name] });
    assert.equal(me.status, 200);
    assert.equal(me.json.name, name);
    assert.equal(me.json.drawn, true);
    assert.ok(NAMES.includes(me.json.receiver));
    assert.notEqual(me.json.receiver, name, 'nadie se saca a sí mismo');
    // La respuesta contiene solo los campos permitidos
    assert.deepEqual(Object.keys(me.json).sort(), ['current', 'drawn', 'eventName', 'name', 'receiver', 'status']);
    gives[name] = me.json.receiver;
  }
  assert.equal(new Set(Object.values(gives)).size, NAMES.length, 'sin destinatarios repetidos');
  assert.equal(srv.store.countAssignments(srv.store.currentEvent().id), NAMES.length);

  // --- privacidad: ninguna otra ruta filtra asignaciones ---
  const sensitive = /receiver|assignment|giver|destinatario/i;
  const everything = [
    await pub.get('/api/state'),
    await admin.get('/api/admin/state'),
    await admin.get('/api/admin/session'),
  ];
  for (const res of everything) {
    assert.ok(!sensitive.test(res.text), `filtración en respuesta: ${res.text.slice(0, 120)}`);
  }
  // No existen rutas que expongan asignaciones, ni siquiera con sesión de organizador
  for (const path of ['/api/assignments', '/api/admin/assignments', '/api/admin/results', '/api/results', '/api/me/1', '/api/participants/1', '/api/admin/participants/1']) {
    const a = await admin.get(path);
    assert.ok(a.status === 404 || a.status === 405, `${path} => ${a.status}`);
    assert.ok(!sensitive.test(a.text));
    assert.equal((await pub.get(path)).status === 200, false);
  }
  // El código viaja por POST: por GET no devuelve nada
  assert.notEqual((await pub.get(`/api/me?code=${codes[NAMES[0]]}`)).status, 200);

  // --- códigos inválidos / alterados dan la misma respuesta genérica ---
  const good = codes[NAMES[1]];
  const tampered = good.slice(0, -1) + (good.endsWith('A') ? 'B' : 'A');
  const bad = [tampered, 'AAAA-AAAA-AAAA-AAAA', '', 'x', "' OR 1=1 --", { $ne: 1 }, [good], null, 12345];
  const bodies = new Set();
  for (const code of bad) {
    const b = await pub.post('/api/me', { code });
    assert.equal(b.status, 404);
    bodies.add(b.text);
  }
  assert.equal(bodies.size, 1, 'misma respuesta para cualquier código inválido');

  // --- formato flexible del código (minúsculas, espacios) sigue siendo del mismo dueño ---
  const sloppy = codes[NAMES[2]].toLowerCase().replaceAll('-', ' ');
  r = await pub.post('/api/me', { code: sloppy });
  assert.equal(r.json.name, NAMES[2]);

  // --- persistencia: reiniciar el servidor y la base ---
  await srv.stop();
  srv = await startServer(dbFile);
  const pub2 = makeClient(srv.base);
  for (const name of NAMES) {
    const me = await pub2.post('/api/me', { code: codes[name] });
    assert.equal(me.status, 200);
    assert.equal(me.json.receiver, gives[name], 'el resultado se mantiene tras reiniciar');
  }
  assert.equal((await pub2.get('/api/admin/state')).status, 401, 'la sesión admin es independiente');

  // --- reinicio del sorteo con confirmación ---
  const admin2 = makeClient(srv.base);
  await admin2.login();
  assert.equal((await admin2.post('/api/admin/reset', {})).status, 400, 'pide confirmación');
  r = await admin2.post('/api/admin/reset', { confirm: 'REINICIAR' });
  assert.equal(r.status, 200);
  assert.equal(r.json.event.status, 'closed');
  assert.equal(srv.store.countAssignments(r.json.event.id), 0);
  const after = await pub2.post('/api/me', { code: codes[NAMES[0]] });
  assert.equal(after.json.drawn, false);
  assert.equal(after.json.receiver, undefined);

  // --- nuevo sorteo archiva el anterior ---
  r = await admin2.post('/api/admin/event', { name: 'Oficina 2027' });
  assert.equal(r.status, 201);
  assert.equal(r.json.count, 0);
  assert.equal(r.json.event.status, 'open');
  assert.equal(r.json.history.length, 1);
  const old = await pub2.post('/api/me', { code: codes[NAMES[0]] });
  assert.equal(old.json.current, false);
});

test('no se puede sortear con menos de 2 participantes', async (t) => {
  const srv = await startServer(':memory:');
  t.after(() => srv.stop());
  const admin = makeClient(srv.base);
  await admin.login();
  let r = await admin.post('/api/admin/draw');
  assert.equal(r.status, 409);
  assert.equal(r.json.code, 'TOO_FEW');
  await admin.post('/api/admin/participants', { name: 'Solo Uno' });
  r = await admin.post('/api/admin/draw');
  assert.equal(r.status, 409);
  assert.equal(r.json.code, 'TOO_FEW');
  await admin.post('/api/admin/participants', { name: 'Solo Dos' });
  r = await admin.post('/api/admin/draw');
  assert.equal(r.status, 200);
});

test('100 personas se inscriben a la vez y todas reciben un destinatario distinto', async (t) => {
  const srv = await startServer(':memory:');
  t.after(() => srv.stop());
  const people = Array.from({ length: 100 }, (_, i) => ({
    name: `Persona${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))} Apellido${i}`.replace(/\d/g, (d) => 'abcdefghij'[d]),
  }));
  const regs = await Promise.all(
    people.map((p) => makeClient(srv.base).post('/api/register', { name: p.name }))
  );
  regs.forEach((x) => assert.equal(x.status, 201, x.text));
  const admin = makeClient(srv.base);
  await admin.login();
  assert.equal((await admin.post('/api/admin/draw')).status, 200);
  const receivers = new Set();
  const pub = makeClient(srv.base);
  for (const reg of regs) {
    const me = await pub.post('/api/me', { code: reg.json.code });
    assert.notEqual(me.json.receiver, me.json.name);
    receivers.add(me.json.receiver);
  }
  assert.equal(receivers.size, 100);
});

test('regenerar código solo antes del sorteo; después queda bloqueado', async (t) => {
  const srv = await startServer(':memory:');
  t.after(() => srv.stop());
  const admin = makeClient(srv.base);
  await admin.login();
  const a = await admin.post('/api/admin/participants', { name: 'Persona Uno' });
  await admin.post('/api/admin/participants', { name: 'Persona Dos' });
  const id = a.json.state.participants[0].id;
  const pub = makeClient(srv.base);
  const regen = await admin.post(`/api/admin/participants/${id}/code`);
  assert.equal(regen.status, 200);
  assert.equal((await pub.post('/api/me', { code: a.json.code })).status, 404, 'el código viejo deja de servir');
  assert.equal((await pub.post('/api/me', { code: regen.json.code })).status, 200);
  await admin.post('/api/admin/draw');
  assert.equal((await admin.post(`/api/admin/participants/${id}/code`)).status, 409);
});

test('límite de intentos fallidos de código y de login', async (t) => {
  const srv = await startServer(':memory:');
  t.after(() => srv.stop());
  const c = makeClient(srv.base);
  let last;
  for (let i = 0; i < 25; i++) last = await c.post('/api/me', { code: 'AAAA-AAAA-AAAA-AAAA' });
  assert.equal(last.status, 429);

  const c2 = makeClient(srv.base);
  for (let i = 0; i < 8; i++) assert.equal((await c2.post('/api/admin/login', { password: 'mala' + i })).status, 401);
  assert.equal((await c2.post('/api/admin/login', { password: PASSWORD })).status, 429, 'bloqueado aunque acierte');
});

test('cabeceras de seguridad y archivos públicos', async (t) => {
  const srv = await startServer(':memory:');
  t.after(() => srv.stop());
  const home = await fetch(srv.base + '/');
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
  const s = await fetch(srv.base + '/api/state');
  assert.equal(s.headers.get('cache-control'), 'no-store');
  assert.equal((await fetch(srv.base + '/mi')).status, 200);
  assert.equal((await fetch(srv.base + '/admin')).status, 200);
  for (const path of ['/server/db.js', '/../server/db.js', '/data/amigo.db', '/package.json', '/.env']) {
    const leak = await fetch(srv.base + path);
    const body = await leak.text();
    assert.ok(!body.includes('openStore') && !body.includes('"dependencies"') && !body.includes('ADMIN_PASSWORD'), `se filtró ${path}`);
  }
});
