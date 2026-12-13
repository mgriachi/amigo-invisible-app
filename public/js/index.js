import {
  $, h, api, icon, poll, toast, startSnow, statusPill, avatar, savedCode, privateLink,
  copyText, whatsappUrl, confirmDialog, playDrawAnimation,
} from './common.js';

startSnow();
$('#emblem').append(icon('tree'));
$('#how-icon').append(icon('star'));
$('#people-icon').append(icon('users'));

const myArea = $('#my-area');
const chipsEl = $('#chips');
const countEl = $('#count');

let state = null;        // último estado público
let me = null;           // datos del participante de este dispositivo (si hay código guardado)
let lastStatus = null;
let lastKey = '';
let chipsKey = '';
let knownNames = null;

// ---------- Participantes ----------
function renderParticipants(s) {
  const key = s.participants.join('\u0000');
  if (key !== chipsKey) {
    const first = knownNames === null;
    chipsEl.replaceChildren(
      ...s.participants.map((name, i) =>
        h('span', { class: `chip${!first && !knownNames.has(name) ? ' new' : ''}` },
          avatar(name, i), h('span', { class: 'name', text: name }))
      )
    );
    knownNames = new Set(s.participants);
    chipsKey = key;
  }
  const prev = Number(countEl.textContent);
  countEl.textContent = String(s.count);
  if (prev !== s.count) {
    countEl.classList.remove('bump');
    void countEl.offsetWidth;
    countEl.classList.add('bump');
  }
  $('#count-label').textContent = s.count === 1 ? 'persona anotada' : 'personas anotadas';
  $('#empty').hidden = s.count > 0;
}

// ---------- Mi sección (formulario / tarjeta personal) ----------
function renderMyArea() {
  const status = state.event.status;

  // 1) Este dispositivo ya tiene un participante del sorteo actual
  if (me && me.current) {
    const code = savedCode.get();
    const link = privateLink(code);
    const children = [
      h('div', { class: 'card-head' },
        h('h2', { text: `¡Hola, ${me.name.split(' ')[0]}!` }),
        h('span', { class: 'ico' }, icon('gift'))),
    ];
    if (status === 'drawn' && me.drawn) {
      children.push(
        h('p', { class: 'muted', text: 'El sorteo ya se realizó. Tocá el botón para descubrir a quién le toca tu regalo.' }),
        h('a', { class: 'btn btn-gold mt', id: 'btn-reveal', href: '/mi' }, icon('gift'), 'Descubrir mi amigo invisible')
      );
    } else {
      children.push(
        h('div', { class: 'msg ok', text: 'Ya estás anotado/a. Esta página se actualiza sola cuando el organizador haga el sorteo.' })
      );
    }
    children.push(
      h('div', { class: 'mt-lg' },
        h('div', { class: 'section-title', text: 'Tu enlace privado' }),
        h('div', { class: 'code-box' },
          h('div', { class: 'label', text: 'Tu código personal' }),
          h('div', { class: 'code', id: 'my-code', text: code })),
        h('p', { class: 'muted small mt', text: 'Es tu llave para ver el resultado, aunque cambies de celular. Guardalo y no lo compartas con nadie.' }),
        h('div', { class: 'stack mt' },
          h('button', { class: 'btn btn-ghost', id: 'btn-copy', type: 'button', onclick: () => copyText(link, 'Enlace copiado') }, icon('copy'), 'Copiar mi enlace privado'),
          h('a', { class: 'btn btn-ghost', id: 'btn-wa', target: '_blank', rel: 'noopener noreferrer', href: whatsappUrl(`Mi enlace privado del Amigo Invisible: ${link}`) }, icon('whatsapp'), 'Guardarlo en WhatsApp')
        )
      ),
      h('div', { class: 'center mt-lg' },
        h('button', { class: 'link-btn', id: 'btn-not-me', type: 'button', onclick: forgetDevice, text: `No soy ${me.name.split(' ')[0]}` })
      )
    );
    mount(h('div', { class: 'card gilded' }, ...children));
    return;
  }

  // 2) Inscripciones abiertas: formulario
  if (status === 'open') {
    const input = h('input', {
      class: 'input', id: 'name', name: 'name', type: 'text', autocomplete: 'name', autocapitalize: 'words',
      maxlength: '60', required: true, placeholder: 'Ej.: María López', enterkeyhint: 'go',
    });
    const err = h('div', { class: 'msg error', id: 'form-error', role: 'alert', hidden: true });
    const btn = h('button', { class: 'btn btn-primary', id: 'btn-join', type: 'submit' }, icon('star'), 'Anotarme al sorteo');
    const form = h('form', { class: 'stack', id: 'join-form', novalidate: true },
      h('div', {}, h('label', { class: 'field', for: 'name', text: 'Tu nombre y apellido' }), input),
      err, btn
    );
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.hidden = true;
      btn.disabled = true;
      try {
        const r = await api('/api/register', { method: 'POST', body: { name: input.value } });
        savedCode.set(r.code);
        await refreshMe();
        renderMyArea();
        await refresh();
        toast('¡Listo! Ya estás anotado/a 🎄');
        $('#my-area').scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch (ex) {
        err.textContent = ex.message;
        err.hidden = false;
        btn.disabled = false;
      }
    });
    mount(h('div', { class: 'card gilded' },
      h('div', { class: 'card-head' }, h('h2', { text: 'Sumate al sorteo' }), h('span', { class: 'ico' }, icon('gift'))),
      form));
    return;
  }

  // 3) Cerrado o sorteado y este dispositivo no está anotado
  const msg = status === 'drawn'
    ? 'El sorteo ya se realizó. Si te anotaste, ingresá tu código personal para ver a quién le regalás.'
    : 'Las inscripciones están cerradas. Si ya te anotaste desde otro dispositivo, podés ingresar tu código personal.';
  mount(h('div', { class: 'card gilded' },
    h('div', { class: 'card-head' }, h('h2', { text: status === 'drawn' ? 'Sorteo realizado' : 'Inscripciones cerradas' }), h('span', { class: 'ico' }, icon('lock'))),
    h('p', { class: 'muted', text: msg }),
    h('a', { class: 'btn btn-gold mt', id: 'btn-enter-code', href: '/mi' }, icon('key'), 'Ingresar mi código')));
}

function mount(node) {
  myArea.replaceChildren(node);
}

async function forgetDevice() {
  const ok = await confirmDialog({
    title: '¿Anotar a otra persona?',
    text: 'Este dispositivo va a olvidar tu código. Asegurate de haber copiado tu enlace privado: sin él no vas a poder ver tu resultado.',
    confirmText: 'Sí, ya lo guardé',
    cancelText: 'Volver',
  });
  if (!ok) return;
  savedCode.clear();
  me = null;
  renderMyArea();
}

// ---------- Datos ----------
async function refreshMe() {
  const code = savedCode.get();
  if (!code) { me = null; return; }
  try {
    me = await api('/api/me', { method: 'POST', body: { code } });
  } catch (e) {
    if (e.status === 404) { savedCode.clear(); me = null; }
    // errores de red: se conserva lo último conocido
  }
}

async function refresh() {
  const s = await api('/api/state');
  const firstLoad = state === null;
  state = s;
  const viewKey = `${s.event.id}:${s.event.status}`;

  $('#event-name').textContent = s.event.name;
  $('#status-row').replaceChildren(statusPill(s.event.status));
  renderParticipants(s);

  const changed = lastKey !== viewKey;
  if (firstLoad || (changed && savedCode.get())) await refreshMe();

  if (firstLoad || changed) renderMyArea();

  // El organizador acaba de hacer el sorteo mientras mirábamos la página
  if (!firstLoad && lastStatus !== 'drawn' && s.event.status === 'drawn' && lastKey.split(':')[0] === String(s.event.id)) {
    const actions = me && me.current ? [{ text: 'Descubrir mi amigo invisible', onClick: () => { location.href = '/mi'; } }] : [];
    playDrawAnimation(s.participants, {
      doneText: me && me.current
        ? 'Tocá el botón para descubrir, en secreto, a quién le toca tu regalo.'
        : 'Si te anotaste, ingresá tu código personal para ver a quién le regalás.',
      actions,
    });
  }
  lastStatus = s.event.status;
  lastKey = viewKey;
}

poll(refresh, 4000);
