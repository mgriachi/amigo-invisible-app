import { $, h, api, icon, startSnow, savedCode, confetti, confirmDialog } from './common.js';

startSnow();
$('#emblem').append(icon('gift'));

const view = $('#view');
let timer = null;

function normalize(c) {
  return (c ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

// El código viene en el "fragmento" del enlace (#...): el navegador nunca lo envía al servidor
// ni lo deja en registros. Lo guardamos en el dispositivo y lo quitamos de la barra de direcciones.
let code = normalize(location.hash.slice(1));
if (code.length === 16) {
  history.replaceState(null, '', '/mi');
} else {
  code = normalize(savedCode.get());
}

function backButton() {
  return h('a', { class: 'btn btn-ghost mt-lg', id: 'btn-home', href: '/' }, 'Volver a la página principal');
}

// ---------- Ingreso manual del código ----------
function renderEntry(errorText) {
  clearInterval(timer);
  const input = h('input', {
    class: 'input mono', id: 'code', name: 'code', type: 'text', inputmode: 'text', autocomplete: 'off',
    autocapitalize: 'characters', spellcheck: 'false', maxlength: '24', placeholder: 'XXXX-XXXX-XXXX-XXXX', required: true,
  });
  const err = h('div', { class: 'msg error', id: 'code-error', role: 'alert', hidden: !errorText, text: errorText ?? '' });
  const btn = h('button', { class: 'btn btn-gold', id: 'btn-see', type: 'submit' }, icon('key'), 'Ver mi resultado');
  const form = h('form', { class: 'stack', novalidate: true },
    h('div', {}, h('label', { class: 'field', for: 'code', text: 'Tu código personal' }), input),
    err, btn);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const c = normalize(input.value);
    if (c.length !== 16) {
      err.textContent = 'El código tiene 16 letras y números (por ejemplo K7QM-2XPA-9RTD-4HWE).';
      err.hidden = false;
      return;
    }
    code = c;
    load();
  });
  input.addEventListener('input', () => {
    const raw = normalize(input.value).slice(0, 16);
    input.value = (raw.match(/.{1,4}/g) ?? []).join('-');
  });
  view.replaceChildren(
    h('div', { class: 'card gilded' },
      h('div', { class: 'card-head' }, h('h2', { text: 'Ingresá tu código' }), h('span', { class: 'ico' }, icon('lock'))),
      h('p', { class: 'muted mb', text: 'Lo recibiste al anotarte. También funciona desde tu enlace privado.' }),
      form,
      backButton())
  );
}

// ---------- Estados ----------
function renderLoading() {
  view.replaceChildren(h('div', { class: 'card center' }, h('p', { class: 'muted', text: 'Buscando tu resultado…' })));
}

function firstName(full) { return full.split(' ')[0]; }

function forgetLink() {
  return h('div', { class: 'center mt-lg' },
    h('button', {
      class: 'link-btn', id: 'btn-forget', type: 'button', text: 'Cerrar sesión en este dispositivo',
      onclick: async () => {
        const ok = await confirmDialog({
          title: '¿Cerrar sesión?',
          text: 'Este dispositivo va a olvidar tu código. Vas a necesitar tu enlace privado para volver a entrar.',
          confirmText: 'Cerrar sesión', cancelText: 'Volver',
        });
        if (!ok) return;
        savedCode.clear();
        code = '';
        renderEntry();
      },
    }));
}

function renderWaiting(me) {
  view.replaceChildren(
    h('div', { class: 'card gilded center' },
      h('p', { class: 'hello muted', text: 'Hola,' }),
      h('h2', { text: me.name }),
      h('div', { class: 'gift-art' }, icon('gift')),
      h('p', { class: 'big-msg', text: 'Todavía no se hizo el sorteo' }),
      h('p', { class: 'muted mt', text: 'Esta página se actualiza sola. Cuando el organizador haga el sorteo, vas a poder descubrir a quién le regalás.' }),
      backButton()),
    forgetLink()
  );
}

function renderGift(me) {
  const nameEl = h('div', { class: 'reveal-name', id: 'receiver', 'aria-live': 'polite', text: '• • • • •' });
  const hint = h('p', { class: 'reveal-hint', text: 'Asegurate de que nadie esté mirando tu pantalla.' });
  const msg = h('p', { class: 'big-msg', id: 'final-msg', hidden: true, text: '¡Ya sabés a quién sorprender esta Navidad!' });
  const card = h('div', { class: 'card gilded gift-card' });
  const revealBtn = h('button', { class: 'btn btn-gold block', id: 'btn-reveal', type: 'button' }, icon('gift'), 'Tocar para descubrir');
  revealBtn.addEventListener('click', () => {
    nameEl.textContent = me.receiver;
    nameEl.classList.add('shown');
    revealBtn.hidden = true;
    hint.hidden = true;
    msg.hidden = false;
    msg.classList.add('shown');
    confetti(card);
  });
  card.append(
    h('p', { class: 'hello' }, 'Hola, ', h('strong', { text: me.name })),
    h('div', { class: 'gift-art' }, icon('gift')),
    h('p', { class: 'reveal-hint', text: 'Tu amigo invisible es…' }),
    nameEl, hint, msg, revealBtn, backButton()
  );
  view.replaceChildren(card, forgetLink());
}

// ---------- Carga ----------
let shown = '';
async function load(silent = false) {
  if (!silent) renderLoading();
  let me;
  try {
    me = await api('/api/me', { method: 'POST', body: { code } });
  } catch (e) {
    if (e.status === 404) {
      savedCode.clear();
      code = '';
      renderEntry(e.message);
    } else if (!silent) {
      view.replaceChildren(h('div', { class: 'card' },
        h('div', { class: 'msg error', role: 'alert', text: e.message }),
        h('button', { class: 'btn btn-gold mt', type: 'button', onclick: () => load(), text: 'Reintentar' }),
        backButton()));
    }
    return;
  }
  savedCode.set(code);
  const key = me.drawn ? `drawn:${me.receiver}` : 'wait';
  if (silent && key === shown) return;
  shown = key;
  if (me.drawn) {
    clearInterval(timer);
    renderGift(me);
  } else {
    renderWaiting(me);
    clearInterval(timer);
    timer = setInterval(() => { if (!document.hidden) load(true); }, 5000);
  }
}

if (code.length === 16) load();
else renderEntry();
