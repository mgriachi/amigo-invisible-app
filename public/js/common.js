// Utilidades compartidas por todas las pantallas.

// ---------- Íconos (SVG propios, trazo fino) ----------
const SVG = (body, extra = '') =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${body}</svg>`;

export const ICONS = {
  tree: SVG('<path d="M12 3l-5 7h3l-4 6h4l-3 4h10l-3-4h4l-4-6h3z"/><path d="M12 20v2"/>'),
  snowflake: SVG('<path d="M12 2v20M4.2 7l15.6 10M4.2 17L19.8 7"/><path d="M9.5 3.8L12 6l2.5-2.2M9.5 20.2L12 18l2.5 2.2M2.8 10.3L6 11l-.7 3.2M21.2 13.7L18 13l.7-3.2M2.8 13.7L6 13l-.7-3.2M21.2 10.3L18 11l.7 3.2"/>'),
  gift: SVG('<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v8a1 1 0 001 1h12a1 1 0 001-1v-8M12 8v13"/><path d="M12 8C10 8 7.5 7.5 7.5 5.5S10 3 12 8c2-5 4.5-4.5 4.5-2.5S14 8 12 8z"/>'),
  star: SVG('<path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.5 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z"/>'),
  copy: SVG('<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2"/>'),
  share: SVG('<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4"/>'),
  check: SVG('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  trash: SVG('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3"/>'),
  key: SVG('<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3M14 9l2 2"/>'),
  lock: SVG('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>'),
  users: SVG('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0113 0M16 4.6a3.5 3.5 0 010 6.8M18 14.5a6.5 6.5 0 013.5 5.5"/>'),
  shuffle: SVG('<path d="M3 7h3c4 0 6 10 10 10h5M3 17h3c1.7 0 3-1.2 4-2.6M21 7h-5c-1.700 0-3 1.200-4 2.600M18 4l3 3-3 3M18 14l3 3-3 3"/>'),
  plus: SVG('<path d="M12 5v14M5 12h14"/>'),
  alert: SVG('<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.5"/>'),
  whatsapp: SVG('<path d="M4 20l1.2-4.1A8 8 0 118.200 18.900z"/><path d="M9 9.500c.3 2.500 2.500 4.700 5 5l1.200-1.200-1.800-1-.8.700c-.9-.3-1.800-1.200-2.100-2.100l.7-.8-1-1.800z"/>'),
  refresh: SVG('<path d="M20 11a8 8 0 00-14-4L4 9M4 4v5h5M4 13a8 8 0 0014 4l2-2M20 20v-5h-5"/>'),
};

export function icon(name, cls = '') {
  const s = document.createElement('span');
  s.className = `icon ${cls}`.trim();
  s.innerHTML = ICONS[name] ?? '';
  return s;
}

// ---------- DOM ----------
/** Crea elementos de forma segura (los textos nunca se interpretan como HTML). */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === false || v == null) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'text') el.textContent = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}
export const $ = (sel, root = document) => root.querySelector(sel);

// ---------- API ----------
export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        'x-requested-with': 'amigo',
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    const err = new Error('No hay conexión. Revisá tu internet e intentá de nuevo.');
    err.offline = true;
    throw err;
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* sin cuerpo */
  }
  if (!res.ok) {
    const err = new Error(data?.error ?? 'Ocurrió un error. Intentá de nuevo.');
    err.status = res.status;
    err.code = data?.code;
    throw err;
  }
  return data;
}

// ---------- Código privado guardado en el dispositivo ----------
const KEY = 'amigo.code';
export const savedCode = {
  get() {
    try { return localStorage.getItem(KEY); } catch { return null; }
  },
  set(code) {
    try { localStorage.setItem(KEY, code); } catch { /* modo privado */ }
  },
  clear() {
    try { localStorage.removeItem(KEY); } catch { /* nada */ }
  },
};
export const privateLink = (code) => `${location.origin}/mi#${code}`;

// ---------- Mensajes ----------
export function toast(text) {
  document.querySelectorAll('.toast').forEach((t) => t.remove());
  const t = h('div', { class: 'toast', role: 'status', text });
  document.body.append(t);
  setTimeout(() => t.remove(), 3000);
}

export async function copyText(text, okMsg = 'Copiado') {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = h('textarea', { 'aria-hidden': 'true' });
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    try { document.execCommand('copy'); } catch { /* nada */ }
    ta.remove();
  }
  toast(okMsg);
}

export async function shareLink({ title, text, url }) {
  if (navigator.share) {
    try {
      await navigator.share({ title, text, url });
      return;
    } catch (e) {
      if (e?.name === 'AbortError') return;
    }
  }
  await copyText(url, 'Enlace copiado');
}

export const whatsappUrl = (text) => `https://wa.me/?text=${encodeURIComponent(text)}`;

// ---------- Datos varios ----------
export const STATUS = {
  open: { label: 'Inscripciones abiertas', cls: 'open' },
  closed: { label: 'Inscripciones cerradas', cls: 'closed' },
  drawn: { label: 'Sorteo realizado', cls: 'drawn' },
};

export function statusPill(status) {
  const s = STATUS[status] ?? STATUS.open;
  return h('span', { class: `pill ${s.cls}` }, h('span', { class: 'dot' }), s.label);
}

export function avatar(name, i = 0) {
  const initial = (name.trim()[0] ?? '?').toUpperCase();
  return h('span', { class: `avatar c${(i % 3) + 1}`, 'aria-hidden': 'true', text: initial });
}

/** Ejecuta fn ahora y cada `ms` milisegundos (se pausa si la pestaña está oculta). */
export function poll(fn, ms = 4000) {
  let busy = false;
  const tick = async () => {
    if (busy || document.hidden) return;
    busy = true;
    try { await fn(); } catch { /* se reintenta en el próximo ciclo */ } finally { busy = false; }
  };
  tick();
  const id = setInterval(tick, ms);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  return () => clearInterval(id);
}

// ---------- Modal ----------
export function openModal(content, { dismissible = true } = {}) {
  const overlay = h('div', { class: 'overlay', role: 'dialog', 'aria-modal': 'true' });
  const modal = h('div', { class: 'modal' }, content);
  overlay.append(modal);
  const close = () => { overlay.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape' && dismissible) close(); };
  document.addEventListener('keydown', onKey);
  if (dismissible) overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
  document.body.append(overlay);
  modal.querySelector('input, button')?.focus({ preventScroll: true });
  return { close, overlay, modal };
}

export function confirmDialog({ title, text, confirmText = 'Confirmar', cancelText = 'Cancelar', danger = false, iconName = 'alert' }) {
  return new Promise((resolve) => {
    const done = (v) => { m.close(); resolve(v); };
    const m = openModal(
      [
        h('div', { class: `modal-ico ${danger ? 'danger' : ''}` }, icon(iconName)),
        h('h2', { text: title }),
        h('p', { class: 'muted', text }),
        h('div', { class: 'actions' },
          h('button', { class: `btn ${danger ? 'btn-primary' : 'btn-gold'}`, type: 'button', onclick: () => done(true), text: confirmText }),
          h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => done(false), text: cancelText })
        ),
      ],
      { dismissible: true }
    );
    m.overlay.addEventListener('click', (e) => { if (e.target === m.overlay) resolve(false); });
  });
}

// ---------- Confeti discreto ----------
export function confetti(container, n = 42) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const colors = ['#e2c06e', '#c7414c', '#4fb286', '#f6e2a8'];
  const layer = h('div', { class: 'confetti', 'aria-hidden': 'true' });
  for (let i = 0; i < n; i++) {
    const p = h('i');
    p.style.setProperty('--x', `${Math.random() * 100}%`);
    p.style.setProperty('--c', colors[i % colors.length]);
    p.style.setProperty('--r', `${Math.random() * 360}deg`);
    p.style.setProperty('--d', `${2.2 + Math.random() * 1.8}s`);
    p.style.setProperty('--delay', `${Math.random() * 0.6}s`);
    layer.append(p);
  }
  container.append(layer);
  setTimeout(() => layer.remove(), 5000);
}

// ---------- Animación de mezcla del sorteo ----------
// Solo usa los NOMBRES de los participantes: nunca se muestra ningún resultado.
export function playDrawAnimation(names, { doneTitle = '¡Sorteo realizado!', doneText, actions = [] } = {}) {
  return new Promise((resolve) => {
    const pool = names.length ? names : ['…'];
    const sample = pool.slice(0, 10);
    const orbit = h('div', { class: 'orbit' }, ...sample.map((n, i) => {
      const c = h('span', { class: 'chipx', text: n });
      c.style.setProperty('--a', `${(360 / sample.length) * i}deg`);
      return c;
    }));
    const ticker = h('div', { class: 'ticker', 'aria-live': 'off', text: 'Mezclando nombres…' });
    const center = h('div', { class: 'draw-center' }, icon('gift'));
    const stage = h('div', { class: 'draw-stage' },
      h('div', { class: 'rel' }, orbit, center),
      h('h2', { text: 'Sorteando…' }),
      ticker
    );
    const m = openModal(stage, { dismissible: false });
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const tick = setInterval(() => { ticker.textContent = pool[Math.floor(Math.random() * pool.length)] ?? ''; }, 90);
    setTimeout(() => {
      clearInterval(tick);
      const done = h('div', { class: 'draw-done' },
        h('div', { class: 'check' }, icon('check')),
        h('h2', { text: doneTitle }),
        doneText ? h('p', { class: 'muted', text: doneText }) : null,
        h('div', { class: 'actions' },
          ...actions.map((a) => h('button', { class: `btn ${a.cls ?? 'btn-gold'}`, type: 'button', text: a.text, onclick: () => { m.close(); a.onClick?.(); resolve(); } })),
          h('button', { class: 'btn btn-ghost', type: 'button', text: 'Cerrar', onclick: () => { m.close(); resolve(); } })
        )
      );
      m.modal.replaceChildren(done);
      confetti(m.modal);
    }, reduce ? 600 : 3500);
  });
}

// ---------- Nieve sutil ----------
export function startSnow() {
  const canvas = document.getElementById('snow');
  if (!canvas || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const ctx = canvas.getContext('2d');
  let w, h2, flakes = [], raf;
  const resize = () => {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    w = canvas.clientWidth; h2 = canvas.clientHeight;
    canvas.width = w * dpr; canvas.height = h2 * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const count = Math.round(Math.min(60, (w * h2) / 16000));
    flakes = Array.from({ length: count }, () => spawn(true));
  };
  const spawn = (anywhere) => ({
    x: Math.random() * w,
    y: anywhere ? Math.random() * h2 : -10,
    r: 0.8 + Math.random() * 2.2,
    v: 0.25 + Math.random() * 0.7,
    s: Math.random() * Math.PI * 2,
    o: 0.15 + Math.random() * 0.35,
  });
  const frame = () => {
    ctx.clearRect(0, 0, w, h2);
    for (const f of flakes) {
      f.y += f.v; f.s += 0.012; f.x += Math.sin(f.s) * 0.35;
      if (f.y > h2 + 10) Object.assign(f, spawn(false));
      ctx.beginPath();
      ctx.fillStyle = `rgba(255,255,255,${f.o})`;
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
    raf = requestAnimationFrame(frame);
  };
  resize();
  addEventListener('resize', resize);
  document.addEventListener('visibilitychange', () => {
    cancelAnimationFrame(raf);
    if (!document.hidden) raf = requestAnimationFrame(frame);
  });
  raf = requestAnimationFrame(frame);
}
