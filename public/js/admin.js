import {
  $, h, api, icon, startSnow, statusPill, avatar, poll, toast, copyText, shareLink, whatsappUrl,
  openModal, confirmDialog, playDrawAnimation, privateLink,
} from './common.js';

startSnow();
$('#emblem').append(icon('key'));

const view = $('#view');
let state = null;
let ui = null; // referencias a elementos del dashboard
let stopPolling = null;

const inviteUrl = () => `${location.origin}/`;

// ---------- Inicio de sesión ----------
function renderLogin(message) {
  stopPolling?.();
  stopPolling = null;
  ui = null;
  const input = h('input', {
    class: 'input', id: 'password', name: 'password', type: 'password', autocomplete: 'current-password',
    placeholder: 'Contraseña del organizador', required: true,
  });
  const err = h('div', { class: 'msg error', id: 'login-error', role: 'alert', hidden: !message, text: message ?? '' });
  const btn = h('button', { class: 'btn btn-primary', id: 'btn-login', type: 'submit' }, icon('lock'), 'Entrar');
  const form = h('form', { class: 'stack', novalidate: true },
    h('div', {}, h('label', { class: 'field', for: 'password', text: 'Contraseña' }), input), err, btn);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.hidden = true;
    btn.disabled = true;
    try {
      await api('/api/admin/login', { method: 'POST', body: { password: input.value } });
      await start();
    } catch (ex) {
      err.textContent = ex.message;
      err.hidden = false;
      btn.disabled = false;
      input.select();
    }
  });
  view.replaceChildren(
    h('div', { class: 'card gilded login' },
      h('div', { class: 'card-head' }, h('h2', { text: 'Acceso del organizador' }), h('span', { class: 'ico' }, icon('lock'))),
      form)
  );
  input.focus();
}

// ---------- Acciones ----------
async function action(fn, okMsg) {
  try {
    const r = await fn();
    if (r?.event) setState(r);
    else if (r?.state) setState(r.state);
    if (okMsg) toast(okMsg);
    return r;
  } catch (e) {
    if (e.status === 401) { renderLogin('Tu sesión venció. Volvé a ingresar.'); return null; }
    toast(e.message);
    return null;
  }
}

function showPrivateLink(name, code, { title = 'Enlace privado' } = {}) {
  const link = privateLink(code);
  const m = openModal([
    h('div', { class: 'modal-ico' }, icon('key')),
    h('h2', { text: title }),
    h('p', { class: 'muted mb', text: `Este es el acceso personal de ${name}. Solo se muestra ahora: enviáselo por un medio privado.` }),
    h('div', { class: 'code-box' },
      h('div', { class: 'label', text: 'Código' }),
      h('div', { class: 'code', id: 'modal-code', text: code })),
    h('div', { class: 'actions' },
      h('button', { class: 'btn btn-gold', id: 'btn-modal-copy', type: 'button', onclick: () => copyText(link, 'Enlace copiado') }, icon('copy'), 'Copiar enlace privado'),
      h('a', { class: 'btn btn-ghost', target: '_blank', rel: 'noopener noreferrer', href: whatsappUrl(`Hola ${name.split(' ')[0]}! Este es tu enlace privado del Amigo Invisible: ${link}`) }, icon('whatsapp'), 'Enviar por WhatsApp'),
      h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => m.close(), text: 'Listo' })
    ),
  ]);
}

async function doToggleStatus() {
  const next = state.event.status === 'open' ? 'closed' : 'open';
  await action(() => api('/api/admin/status', { method: 'POST', body: { status: next } }),
    next === 'closed' ? 'Inscripciones cerradas' : 'Inscripciones reabiertas');
}

async function doDraw() {
  if (state.count < 2) { toast('Se necesitan al menos 2 participantes.'); return; }
  const ok = await confirmDialog({
    title: '¿Hacer el sorteo ahora?',
    text: `Se sortearán ${state.count} personas. Se cerrarán las inscripciones y ya no se podrá agregar ni quitar a nadie (salvo que reinicies el sorteo).`,
    confirmText: 'Sí, sortear', cancelText: 'Todavía no', iconName: 'shuffle',
  });
  if (!ok) return;
  const names = state.participants.map((p) => p.name);
  ui.drawBtn.disabled = true;
  const r = await action(() => api('/api/admin/draw', { method: 'POST' }));
  if (!r) { ui.drawBtn.disabled = false; return; }
  await playDrawAnimation(names, {
    doneText: 'Cada persona ya puede descubrir a quién le regala desde su enlace privado. Nadie —ni vos— puede ver la lista completa.',
  });
}

async function doReset() {
  const ok = await confirmDialog({
    title: '¿Reiniciar el sorteo?',
    text: 'Se borrarán TODAS las asignaciones. Los participantes mantienen su código, pero dejarán de ver su resultado hasta que vuelvas a sortear. Esta acción no se puede deshacer.',
    confirmText: 'Sí, reiniciar', cancelText: 'Cancelar', danger: true,
  });
  if (!ok) return;
  await action(() => api('/api/admin/reset', { method: 'POST', body: { confirm: 'REINICIAR' } }), 'Sorteo reiniciado');
}

function doNewEvent() {
  const input = h('input', {
    class: 'input', id: 'new-event-name', type: 'text', maxlength: '60', required: true,
    value: `Navidad ${new Date().getFullYear()}`, placeholder: 'Ej.: Navidad familia García',
  });
  const err = h('div', { class: 'msg error', role: 'alert', hidden: true });
  const form = h('form', { class: 'stack', novalidate: true },
    h('div', {}, h('label', { class: 'field', for: 'new-event-name', text: 'Nombre del nuevo sorteo' }), input),
    err,
    h('div', { class: 'actions' },
      h('button', { class: 'btn btn-gold', id: 'btn-create-event', type: 'submit', text: 'Crear nuevo sorteo' }),
      h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => m.close(), text: 'Cancelar' })
    ));
  const m = openModal([
    h('div', { class: 'modal-ico' }, icon('plus')),
    h('h2', { text: 'Nuevo sorteo' }),
    h('p', { class: 'muted mb', text: 'El sorteo actual se guarda en el historial y la página pública empieza de cero. Los enlaces privados anteriores siguen mostrando su resultado.' }),
    form,
  ]);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const r = await action(() => api('/api/admin/event', { method: 'POST', body: { name: input.value } }), 'Nuevo sorteo creado');
    if (r) m.close();
  });
  input.select();
}

async function doRemove(p) {
  const ok = await confirmDialog({
    title: `¿Eliminar a ${p.name}?`,
    text: 'Su código privado dejará de funcionar. Podrá volver a anotarse si las inscripciones siguen abiertas.',
    confirmText: 'Eliminar', danger: true, iconName: 'trash',
  });
  if (!ok) return;
  await action(() => api(`/api/admin/participants/${p.id}`, { method: 'DELETE' }), 'Participante eliminado');
}

async function doRegen(p) {
  const ok = await confirmDialog({
    title: `¿Nuevo enlace para ${p.name.split(' ')[0]}?`,
    text: 'El enlace anterior dejará de funcionar. Usalo si esa persona lo perdió.',
    confirmText: 'Generar nuevo enlace', iconName: 'key',
  });
  if (!ok) return;
  const r = await action(() => api(`/api/admin/participants/${p.id}/code`, { method: 'POST' }));
  if (r) showPrivateLink(p.name, r.code, { title: 'Nuevo enlace privado' });
}

// ---------- Dashboard ----------
function buildDashboard() {
  // Estado general
  const eventName = h('h2', { id: 'event-title' });
  const statusSlot = h('div', { id: 'status-slot' });
  const statCount = h('div', { class: 'v', id: 'stat-count', text: '0' });
  const statDraw = h('div', { class: 'v', id: 'stat-draw', text: '—' });
  const note = h('div', { class: 'msg info small', id: 'state-note', hidden: true });

  const toggleBtn = h('button', { class: 'btn btn-ghost', id: 'btn-toggle', type: 'button', onclick: doToggleStatus });
  const drawBtn = h('button', { class: 'btn btn-primary', id: 'btn-draw', type: 'button', onclick: doDraw }, icon('shuffle'), 'Iniciar el sorteo');
  const resetBtn = h('button', { class: 'btn btn-danger', id: 'btn-reset', type: 'button', onclick: doReset }, icon('refresh'), 'Reiniciar el sorteo');
  const newBtn = h('button', { class: 'btn btn-ghost', id: 'btn-new-event', type: 'button', onclick: doNewEvent }, icon('plus'), 'Crear nuevo sorteo');

  const overview = h('div', { class: 'card gilded' },
    h('div', { class: 'card-head' }, eventName, statusSlot),
    h('div', { class: 'stats' },
      h('div', { class: 'stat' }, h('div', { class: 'k', text: 'Participantes' }), statCount),
      h('div', { class: 'stat' }, h('div', { class: 'k', text: 'Sorteo' }), statDraw)),
    note,
    h('div', { class: 'stack mt-lg' }, drawBtn, toggleBtn, resetBtn)
  );

  // Compartir
  const urlInput = h('input', { class: 'input', id: 'invite-url', readonly: true, value: inviteUrl(), 'aria-label': 'Enlace de invitación' });
  const share = h('div', { class: 'card' },
    h('div', { class: 'card-head' }, h('h2', { text: 'Invitar personas' }), h('span', { class: 'ico' }, icon('share'))),
    h('p', { class: 'muted mb', text: 'Compartí este enlace. Cada persona se anota desde su propio celular.' }),
    h('div', { class: 'share-row' }, urlInput,
      h('button', { class: 'icon-btn', id: 'btn-copy-invite', type: 'button', 'aria-label': 'Copiar enlace', onclick: () => copyText(inviteUrl(), 'Enlace copiado') }, icon('copy'))),
    h('div', { class: 'stack mt' },
      h('button', { class: 'btn btn-gold', id: 'btn-share', type: 'button', onclick: () => shareLink({ title: 'Amigo Invisible de Navidad', text: 'Anotate al Amigo Invisible de Navidad 🎄', url: inviteUrl() }) }, icon('share'), 'Compartir invitación'),
      h('a', { class: 'btn btn-ghost', id: 'btn-wa-invite', target: '_blank', rel: 'noopener noreferrer', href: whatsappUrl(`Anotate al Amigo Invisible de Navidad 🎄 ${inviteUrl()}`) }, icon('whatsapp'), 'Enviar por WhatsApp'))
  );

  // Participantes
  const list = h('ul', { class: 'plist', id: 'plist' });
  const empty = h('p', { class: 'empty', id: 'plist-empty', text: 'Todavía no hay participantes.' });
  const addInput = h('input', { class: 'input', id: 'add-name', type: 'text', maxlength: '60', placeholder: 'Nombre y apellido', autocapitalize: 'words', 'aria-label': 'Nombre y apellido a agregar' });
  const addBtn = h('button', { class: 'btn btn-gold', id: 'btn-add', type: 'submit' }, icon('plus'), 'Agregar');
  const addErr = h('div', { class: 'msg error', role: 'alert', hidden: true });
  const addForm = h('form', { class: 'stack mt-lg', id: 'add-form', novalidate: true },
    h('div', { class: 'section-title', text: 'Agregar participante' }), addInput, addErr, addBtn);
  addForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    addErr.hidden = true;
    addBtn.disabled = true;
    try {
      const r = await api('/api/admin/participants', { method: 'POST', body: { name: addInput.value } });
      setState(r.state);
      addInput.value = '';
      showPrivateLink(r.name, r.code, { title: 'Participante agregado' });
    } catch (ex) {
      if (ex.status === 401) return renderLogin('Tu sesión venció. Volvé a ingresar.');
      addErr.textContent = ex.message;
      addErr.hidden = false;
    } finally {
      addBtn.disabled = false;
    }
  });

  const peopleCount = h('span', { class: 'muted small', id: 'people-count' });
  const people = h('div', { class: 'card gilded' },
    h('div', { class: 'card-head' }, h('h2', { text: 'Participantes' }), peopleCount),
    list, empty, addForm);

  const history = h('details', { class: 'card hist', id: 'history', hidden: true },
    h('summary', { text: 'Sorteos anteriores' }), h('ul', { id: 'history-list' }));

  const logout = h('button', { class: 'link-btn', id: 'btn-logout', type: 'button', text: 'Cerrar sesión',
    onclick: async () => { await api('/api/admin/logout', { method: 'POST' }).catch(() => {}); renderLogin(); } });

  view.replaceChildren(
    h('div', { class: 'grid-2' },
      h('div', {}, overview, h('div', { class: 'stack mt-lg' }, newBtn), share),
      h('div', {}, people, history)),
    h('div', { class: 'center mt-lg' }, logout)
  );

  ui = { eventName, statusSlot, statCount, statDraw, note, toggleBtn, drawBtn, resetBtn, list, empty, addForm, peopleCount, history, urlInput };
}

function setState(s) {
  const first = !ui;
  if (first) buildDashboard();
  state = s;
  const drawn = s.event.status === 'drawn';

  ui.eventName.textContent = s.event.name;
  ui.statusSlot.replaceChildren(statusPill(s.event.status));
  ui.statCount.textContent = String(s.count);
  ui.statDraw.textContent = drawn ? 'Realizado' : s.count < 2 ? 'Faltan personas' : 'Listo para sortear';
  ui.peopleCount.textContent = `${s.count} ${s.count === 1 ? 'persona' : 'personas'}`;

  ui.toggleBtn.hidden = drawn;
  ui.toggleBtn.replaceChildren(
    icon(s.event.status === 'open' ? 'lock' : 'check'),
    s.event.status === 'open' ? 'Cerrar inscripciones' : 'Reabrir inscripciones'
  );
  ui.drawBtn.hidden = drawn;
  ui.drawBtn.disabled = !s.canDraw;
  ui.resetBtn.hidden = !drawn;

  ui.note.hidden = false;
  ui.note.textContent = drawn
    ? 'El sorteo está hecho. Cada persona ve su resultado con su enlace privado. Este panel nunca muestra quién le regala a quién.'
    : s.count < 2
      ? 'Se necesitan al menos 2 participantes para poder sortear.'
      : s.event.status === 'open'
        ? 'Las inscripciones están abiertas. Cuando estén todos, iniciá el sorteo.'
        : 'Inscripciones cerradas. Podés reabrirlas o iniciar el sorteo.';

  // lista de participantes (se reconstruye solo si cambia)
  const key = JSON.stringify([drawn, s.participants.map((p) => [p.id, p.name])]);
  if (ui.listKey !== key) {
    ui.listKey = key;
    ui.list.replaceChildren(...s.participants.map((p, i) =>
      h('li', {},
        avatar(p.name, i),
        h('div', { class: 'who' },
          h('div', { class: 'n', text: p.name }),
          p.addedByAdmin ? h('div', { class: 'tag', text: 'Agregado por el organizador' }) : null),
        drawn ? null : h('button', { class: 'icon-btn', type: 'button', title: 'Nuevo enlace privado', 'aria-label': `Nuevo enlace privado para ${p.name}`, onclick: () => doRegen(p) }, icon('key')),
        drawn ? null : h('button', { class: 'icon-btn del', type: 'button', title: 'Eliminar', 'aria-label': `Eliminar a ${p.name}`, onclick: () => doRemove(p) }, icon('trash'))
      )));
  }
  ui.empty.hidden = s.count > 0;
  ui.addForm.hidden = drawn;

  ui.history.hidden = s.history.length === 0;
  $('#history-list', ui.history)?.replaceChildren(
    ...s.history.map((e) => h('li', { text: `${e.name} · ${e.count} participantes · ${e.status === 'drawn' ? 'sorteado' : 'sin sortear'}` })));
}

// ---------- Arranque ----------
async function start() {
  try {
    const sess = await api('/api/admin/session');
    if (!sess.authenticated) return renderLogin();
    const s = await api('/api/admin/state');
    ui = null;
    setState(s);
    stopPolling?.();
    stopPolling = poll(async () => {
      try {
        setState(await api('/api/admin/state'));
      } catch (e) {
        if (e.status === 401) renderLogin('Tu sesión venció. Volvé a ingresar.');
      }
    }, 5000);
  } catch (e) {
    if (e.status === 401) renderLogin();
    else view.replaceChildren(h('div', { class: 'card' }, h('div', { class: 'msg error', text: e.message })));
  }
}

start();
