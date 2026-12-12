// Vistas del ENTRENADOR: clientes, área del cliente (calendario, comentarios,
// cumplimiento, fotos), biblioteca y actividad.
import {
  esc, uid, today, addDays, startOfWeek, daysBetween, fmtShort, fmtLong, fmtDateTime, dayNum, dayName, monthName,
  computeLabels, itemRx, parseSets, videoHTML, wireVideos, youtubeSearchUrl, norm, workoutStatus, MISS_REASONS,
  toast, openModal, confirmDialog, openVideoModal, icon, autoGrow, compressImage,
} from './util.js';

const WEEKS = 4;
const CLIP_KEY = 'realcoach-clipboard';
const DAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

// ---------- Portapapeles (copiar/pegar entrenamientos y semanas) ----------
const clip = {
  get() { try { return JSON.parse(localStorage.getItem(CLIP_KEY)); } catch { return null; } },
  set(v) { try { localStorage.setItem(CLIP_KEY, JSON.stringify(v)); } catch { /* */ } },
  clear() { try { localStorage.removeItem(CLIP_KEY); } catch { /* */ } },
};
const cleanCopy = (w) => ({
  kind: w.kind || 'workout', title: w.title || '', notes: w.notes || '', warmup: w.warmup || '', cooldown: w.cooldown || '',
  items: (w.items || []).map((it) => ({ ...normItem(it), id: uid() })),
});

// Pasa los ejercicios antiguos (series/reps separados) al formato de texto libre.
function normItem(it) {
  const out = { id: it.id || uid(), kind: it.kind || 'exercise', name: it.name || '', video_url: it.video_url || '', rx: itemRx(it), linked: !!it.linked };
  return out;
}
function libraryMap(exercises) { const m = new Map(); for (const e of exercises) m.set(norm(e.name), e); return m; }
const firstName = (c) => ((c && (c.full_name || c.email)) || 'Cliente').split(' ')[0];

// =====================================================================
//  LISTA DE CLIENTES
// =====================================================================
export async function renderClients(ctx, view) {
  view.innerHTML = `<div class="page"><div class="page-head"><h1>Tus clientes</h1>
    <div class="row gap"><a class="btn ghost" href="#/importar">Importar desde TrueCoach</a><button class="btn primary" id="add-client">+ Agregar cliente</button></div></div>
    <div id="client-list" class="client-grid"><p class="muted">Cargando…</p></div></div>`;
  view.querySelector('#add-client').addEventListener('click', () => addClientDialog(ctx));

  const t = today();
  const [clients, ws] = await Promise.all([ctx.store.listClients(), ctx.store.workoutsBetween(addDays(t, -28), addDays(t, 21))]);
  ctx.cache.clients = clients;
  const list = view.querySelector('#client-list');
  if (!clients.length) {
    list.innerHTML = `<div class="empty"><p>Todavía no tienes clientes.</p><p>Toca <b>+ Agregar cliente</b> para crear su acceso.</p></div>`;
    return;
  }
  const sorted = [...clients].sort((a, b) => (b.active !== false) - (a.active !== false) || (a.full_name || '').localeCompare(b.full_name || ''));
  list.innerHTML = sorted.map((c) => {
    const mine = ws.filter((w) => w.client_id === c.id && w.kind !== 'rest');
    const past = mine.filter((w) => w.date < t);
    const done = past.filter((w) => w.completed_at).length;
    const pct = past.length ? Math.round((done / past.length) * 100) : null;
    const unlogged = past.filter((w) => w.date >= addDays(t, -7) && !w.completed_at && !w.missed_at).length;
    const upcoming = mine.filter((w) => w.date >= t && w.date <= addDays(t, 7)).length;
    const flags = [];
    if (!upcoming) flags.push('<span class="chip warn">Sin programación próxima</span>');
    if (unlogged) flags.push(`<span class="chip unlogged">${unlogged} sin registrar</span>`);
    if (c.active === false) flags.push('<span class="chip">Archivado</span>');
    if (c.has_access === false) flags.push('<span class="chip">Sin acceso a la app</span>');
    return `<a class="client-card ${c.active === false ? 'inactive' : ''}" href="#/cliente/${esc(c.id)}">
      <div class="client-name">${esc(c.full_name || c.email)}</div>
      <div class="client-mail">${esc(c.email || '')}</div>
      <div class="client-stats">
        <div><span class="muted">Cumplimiento 4 sem.</span><b>${pct == null ? '—' : pct + '%'}</b></div>
        <div><span class="muted">Hechos</span><b>${done} de ${past.length}</b></div>
      </div>
      <div class="client-flags">${flags.join('')}</div></a>`;
  }).join('');
}

function accessMessage(name, email, password) {
  const link = location.href.split('#')[0];
  return `Hola ${name.split(' ')[0]} 👋 Te comparto tu acceso a Real Coach, donde verás tus entrenamientos:\n\n${link}\n\nCorreo: ${email}\nContraseña: ${password}\n\nCuando entres, toca el menú del navegador y elige "Agregar a pantalla de inicio" para tenerla como una app.`;
}
function shareBox(msg) {
  return `<p class="muted">Mensaje listo para enviar a tu cliente:</p>
    <pre class="share-msg">${esc(msg)}</pre>
    <div class="row gap">
      <button class="btn" data-copy>Copiar mensaje</button>
      <a class="btn whatsapp" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(msg)}">Enviar por WhatsApp</a>
    </div>`;
}
function wireShare(el, msg) {
  const b = el.querySelector('[data-copy]');
  if (b) b.addEventListener('click', async () => { try { await navigator.clipboard.writeText(msg); toast('Mensaje copiado'); } catch { toast('No se pudo copiar; selecciónalo a mano', 'err'); } });
}

function addClientDialog(ctx) {
  const pw = 'Real' + Math.floor(1000 + Math.random() * 9000);
  const m = openModal(`<div class="modal-head"><h2>Agregar cliente</h2><button class="icon-btn" data-close aria-label="Cerrar">✕</button></div>
    <form class="modal-body form" id="f">
      <label>Nombre completo<input name="full_name" required placeholder="Ej: María López"></label>
      <label>Correo<input name="email" type="email" required placeholder="cliente@correo.com" autocomplete="off"></label>
      <label>Contraseña<input name="password" required minlength="6" value="${pw}"></label>
      <p class="muted small">Usa algo fácil de recordar. Tu cliente entrará con ese correo y esta contraseña.</p>
      <div class="modal-foot"><button type="button" class="btn ghost" data-close>Cancelar</button><button class="btn primary">Crear acceso</button></div>
    </form>`);
  m.el.querySelector('#f').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));
    // Si ya está importado sin acceso, crear otro cliente dejaría su historial aparte.
    const clients = ctx.cache.clients || await ctx.store.listClients();
    const twin = clients.find((c) => c.has_access === false && norm(c.full_name) === norm(fd.full_name));
    if (twin && !confirm(`Ya tienes a ${twin.full_name} importado sin acceso a la app.\n\nSi es la misma persona, cancela y usa "Dar acceso" en su ficha para que conserve su historial.\n\n¿Crear un cliente nuevo de todas formas?`)) return;
    const btn = e.target.querySelector('.btn.primary'); btn.disabled = true; btn.textContent = 'Creando…';
    try {
      await ctx.store.addClient(fd);
      ctx.cache.clients = null;
      const msg = accessMessage(fd.full_name, fd.email, fd.password);
      m.el.querySelector('#f').outerHTML = `<div class="modal-body"><p class="ok-text">✓ Listo, ${esc(fd.full_name)} ya tiene acceso.</p>${shareBox(msg)}
        <div class="modal-foot"><button class="btn primary" data-done>Terminar</button></div></div>`;
      wireShare(m.el, msg);
      m.el.querySelector('[data-done]').addEventListener('click', () => { m.close(); ctx.rerender(); });
    } catch (err) {
      btn.disabled = false; btn.textContent = 'Crear acceso';
      toast(err.message, 'err');
    }
  });
}

// Cliente importado (sin acceso): crea su cuenta y conserva su historial.
function giveAccessDialog(ctx, client) {
  const pw = 'Real' + Math.floor(1000 + Math.random() * 9000);
  const m = openModal(`<div class="modal-head"><h2>Dar acceso a la app</h2><button class="icon-btn" data-close aria-label="Cerrar">✕</button></div>
    <form class="modal-body form" id="f">
      <p>${esc(client.full_name || '')} conservará todos sus entrenamientos, comentarios y fotos.</p>
      <label>Correo<input name="email" type="email" required placeholder="cliente@correo.com" autocomplete="off"></label>
      <label>Contraseña<input name="password" required minlength="6" value="${pw}"></label>
      <p class="muted small">Tu cliente entrará con ese correo y esta contraseña.</p>
      <div class="modal-foot"><button type="button" class="btn ghost" data-close>Cancelar</button><button class="btn primary">Dar acceso</button></div>
    </form>`);
  m.el.querySelector('#f').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));
    const name = client.full_name || fd.email;
    const btn = e.target.querySelector('.btn.primary'); btn.disabled = true; btn.textContent = 'Creando…';
    try {
      const p = await ctx.store.giveAccess(client.id, { full_name: name, email: fd.email, password: fd.password });
      ctx.cache.clients = null;
      const msg = accessMessage(name, fd.email, fd.password);
      m.el.querySelector('#f').outerHTML = `<div class="modal-body"><p class="ok-text">✓ Listo, ${esc(name)} ya tiene acceso y conserva su historial.</p>${shareBox(msg)}
        <div class="modal-foot"><button class="btn primary" data-done>Terminar</button></div></div>`;
      wireShare(m.el, msg);
      // El cliente ahora vive en su cuenta nueva (otro identificador).
      m.el.querySelector('[data-done]').addEventListener('click', () => {
        m.close();
        const next = `#/cliente/${p.id}`;
        if (location.hash !== next) location.hash = next; else ctx.rerender();
      });
    } catch (err) {
      btn.disabled = false; btn.textContent = 'Dar acceso';
      toast(err.message, 'err');
    }
  });
}

function editClientDialog(ctx, client) {
  const m = openModal(`<div class="modal-head"><h2>Datos del cliente</h2><button class="icon-btn" data-close aria-label="Cerrar">✕</button></div>
    <form class="modal-body form" id="f">
      <label>Nombre<input name="full_name" required value="${esc(client.full_name || '')}"></label>
      <label>Notas privadas (solo tú las ves)<textarea name="notes" rows="4" placeholder="Lesiones, objetivos, horarios…">${esc(client.notes || '')}</textarea></label>
      <label class="check"><input type="checkbox" name="active" ${client.active !== false ? 'checked' : ''}> Cliente activo</label>
      <p class="muted small">Correo de acceso: ${esc(client.email || '')}. Para cambiar su contraseña: Supabase → Authentication → Users.</p>
      <div class="modal-foot"><button type="button" class="btn ghost" data-close>Cancelar</button><button class="btn primary">Guardar</button></div>
    </form>`);
  m.el.querySelector('#f').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await ctx.store.updateProfile(client.id, { full_name: fd.get('full_name'), notes: fd.get('notes'), active: fd.get('active') === 'on' });
      ctx.cache.clients = null; m.close(); toast('Guardado'); ctx.rerender();
    } catch (err) { toast(err.message, 'err'); }
  });
}

// =====================================================================
//  ÁREA DEL CLIENTE: barra lateral + sección
// =====================================================================
const SECTIONS = [
  { key: '', label: 'Calendario', ic: 'cal' },
  { key: 'comentarios', label: 'Comentarios', ic: 'msg' },
  { key: 'cumplimiento', label: 'Cumplimiento', ic: 'chart' },
  { key: 'fotos', label: 'Equipo y fotos', ic: 'cam' },
];

export async function renderClientArea(ctx, view, clientId, section, params) {
  view.innerHTML = `<div class="page wide"><p class="muted">Cargando…</p></div>`;
  const clients = ctx.cache.clients || await ctx.store.listClients();
  ctx.cache.clients = clients;
  const client = clients.find((c) => c.id === clientId);
  if (!client) { view.innerHTML = `<div class="page"><p>No encontré a este cliente.</p><a class="btn" href="#/">Volver</a></div>`; return; }
  const base = `#/cliente/${esc(clientId)}`;
  const sec = SECTIONS.some((s) => s.key === section) ? section : '';

  view.innerHTML = `<div class="client-area">
    <nav class="rail" aria-label="Secciones del cliente">
      <button class="rail-btn" id="rail-clients" aria-haspopup="true">${icon('users', 20)}<span>Clientes</span></button>
      <div class="rail-sep"></div>
      ${SECTIONS.map((s) => `<a class="rail-btn ${s.key === sec ? 'on' : ''}" href="${base}${s.key ? '/' + s.key : ''}">${icon(s.ic, 20)}<span>${s.label}</span></a>`).join('')}
      <a class="rail-btn" href="#/biblioteca">${icon('book', 20)}<span>Biblioteca</span></a>
      <div class="rail-pop" id="rail-pop" hidden>
        <input class="rail-search" placeholder="Buscar cliente…" autocomplete="off">
        <div class="rail-list">${clients.filter((c) => c.active !== false).map((c) => `<a href="#/cliente/${esc(c.id)}${sec ? '/' + sec : ''}" class="${c.id === clientId ? 'on' : ''}" data-n="${esc(norm(c.full_name || c.email))}">${esc(c.full_name || c.email)}</a>`).join('')}
          <a href="#/" class="muted">Ver todos los clientes</a></div>
      </div>
    </nav>
    <div class="client-main">
      <div class="client-head"><h1 class="client-title">${esc(client.full_name || client.email)}
        <button class="icon-btn" id="edit-client" title="Editar datos" aria-label="Editar datos del cliente">✎</button>
        ${client.has_access === false ? '<button class="btn sm primary" id="give-access">Dar acceso a la app</button>' : ''}</h1>
        ${client.notes ? `<p class="client-notes">${esc(client.notes)}</p>` : ''}</div>
      <div id="sec"><p class="muted">Cargando…</p></div>
    </div></div>`;

  const pop = view.querySelector('#rail-pop');
  const closePop = (e) => { if (!pop.contains(e.target)) { pop.hidden = true; document.removeEventListener('click', closePop); } };
  view.querySelector('#rail-clients').addEventListener('click', (e) => {
    e.stopPropagation();
    pop.hidden = !pop.hidden;
    if (!pop.hidden) { pop.querySelector('input').focus(); setTimeout(() => document.addEventListener('click', closePop), 0); }
    else document.removeEventListener('click', closePop);
  });
  pop.querySelector('input').addEventListener('input', (e) => {
    const q = norm(e.target.value);
    pop.querySelectorAll('.rail-list a[data-n]').forEach((a) => { a.hidden = q && !a.dataset.n.includes(q); });
  });
  view.querySelector('#edit-client').addEventListener('click', () => editClientDialog(ctx, client));
  const ga = view.querySelector('#give-access');
  if (ga) ga.addEventListener('click', () => giveAccessDialog(ctx, client));

  const el = view.querySelector('#sec');
  if (sec === 'comentarios') await renderCommentsSection(ctx, el, client);
  else if (sec === 'cumplimiento') await renderCompliance(ctx, el, client, params);
  else if (sec === 'fotos') await renderPhotos(ctx, el, client);
  else await renderCalendar(ctx, el, client, params);
}

// =====================================================================
//  COMENTARIOS (bloques reutilizables)
// =====================================================================
function threadHTML(list, client, workoutId, itemId, { compact = false } = {}) {
  const msgs = list.map((c) => `<div class="cmt ${c.author_role === 'coach' ? 'me' : ''}">
      <span class="cmt-who">${c.author_role === 'coach' ? 'Tú' : esc(firstName(client))}</span>
      <span class="cmt-body pre">${esc(c.body)}</span>
      <span class="cmt-time">${esc(fmtDateTime(c.created_at))}</span></div>`).join('');
  return `<div class="thread ${compact ? 'compact' : ''}" data-w="${esc(workoutId)}" data-item="${esc(itemId || '')}">
    ${msgs}
    <div class="cmt-new"><textarea rows="1" placeholder="${itemId ? 'Comentario sobre este ejercicio…' : 'Comentario sobre el entrenamiento…'}"></textarea>
      <button class="btn sm" data-send>Enviar</button></div></div>`;
}
function wireThreads(root, ctx, onAdded) {
  root.querySelectorAll('.thread').forEach((th) => {
    const ta = th.querySelector('textarea');
    const btn = th.querySelector('[data-send]');
    ta.addEventListener('input', () => autoGrow(ta));
    const send = async () => {
      const body = ta.value.trim(); if (!body) return;
      btn.disabled = true;
      try {
        const c = await ctx.store.addComment({ workout_id: th.dataset.w, item_id: th.dataset.item || null, body });
        ta.value = ''; onAdded(c);
      } catch (err) { toast(err.message, 'err'); btn.disabled = false; }
    };
    btn.addEventListener('click', send);
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } });
  });
}

// =====================================================================
//  CALENDARIO (la parrilla, editable dentro de la celda)
// =====================================================================
async function renderCalendar(ctx, root, client, params) {
  const clientId = client.id;
  const start = params.get('d') ? startOfWeek(params.get('d')) : addDays(startOfWeek(today()), -7);
  const end = addDays(start, WEEKS * 7 - 1);
  const [workouts, exercises] = await Promise.all([
    ctx.store.listWorkouts(clientId, start, end),
    ctx.cache.exercises ? Promise.resolve(ctx.cache.exercises) : ctx.store.listExercises(),
  ]);
  ctx.cache.exercises = exercises;
  let comments = await ctx.store.listComments(workouts.map((w) => w.id));
  const lib = libraryMap(exercises);
  const t = today();

  let editing = null;   // { draft, dirty, isNew }
  let menuDate = null;  // día con el menú ＋ abierto

  const byDate = () => { const m = {}; for (const w of workouts) (m[w.date] = m[w.date] || []).push(w); for (const k in m) m[k].sort((a, b) => (a.position || 0) - (b.position || 0)); return m; };
  const commentsFor = (wid, itemId) => comments.filter((c) => c.workout_id === wid && (itemId === undefined || (c.item_id || null) === (itemId || null)));

  const startEdit = (w) => {
    const draft = JSON.parse(JSON.stringify(w));
    draft.items = (draft.items || []).map(normItem);
    editing = { draft, dirty: false, isNew: !w.id, openThreads: new Set() };
    menuDate = null; draw();
    const first = root.querySelector('.tc-card.editing .ed-title');
    if (first && editing.isNew) first.focus();
    const card = root.querySelector('.tc-card.editing');
    if (card) card.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  const cancelEdit = async () => {
    if (editing && editing.dirty && !await confirmDialog('¿Salir sin guardar los cambios?', 'Salir sin guardar')) return;
    editing = null; draw();
  };

  // ---------- Tarjeta en modo lectura ----------
  function viewCard(w) {
    const st = workoutStatus(w);
    const ncom = commentsFor(w.id).length;
    if (w.kind === 'rest') {
      return `<div class="tc-card rest" data-id="${esc(w.id)}" draggable="true" tabindex="0">
        <div class="tc-head"><span class="tc-title">${esc(w.title || 'Descanso')}</span>
          <span class="tc-tools"><button class="tc-ico" data-copy="${esc(w.id)}" title="Copiar">${icon('copy', 15)}</button></span></div>
        ${w.notes ? `<div class="tc-intro pre">${esc(w.notes)}</div>` : ''}</div>`;
    }
    const items = w.items || [];
    const labels = computeLabels(items);
    const past = w.date < t;
    const mark = w.completed_at ? 'ok' : w.missed_at ? 'no' : past ? 'no' : 'todo';
    const rows = items.map((raw, i) => {
      const it = normItem(raw);
      const res = (w.results || {})[it.id];
      const m = res && res.text ? 'ok' : mark;
      const grouped = it.linked || (i > 0 && items[i - 1].linked);
      return `<div class="tc-ex ${grouped ? 'ss' : ''} ${it.linked ? 'ss-start' : ''}">
        <span class="tc-mark m-${m}" aria-hidden="true"></span>
        <div class="tc-ex-body"><div class="tc-ex-name"><b>${labels[i]})</b> ${esc(it.name || (it.kind === 'circuit' ? 'Circuito' : 'Ejercicio'))}</div>
          ${it.rx ? `<div class="tc-rx pre">${esc(it.rx)}</div>` : ''}</div></div>`;
    }).join('');
    return `<div class="tc-card st-${st.key}" data-id="${esc(w.id)}" draggable="true" tabindex="0">
      <div class="tc-head"><span class="tc-title">${esc(w.title || 'Entrenamiento')}</span>
        <span class="tc-tools"><button class="tc-ico" data-copy="${esc(w.id)}" title="Copiar">${icon('copy', 15)}</button></span></div>
      ${w.notes ? `<div class="tc-intro pre">${esc(w.notes)}</div>` : ''}
      ${w.warmup ? `<div class="tc-block"><b>Calentamiento</b><div class="pre">${esc(w.warmup)}</div></div>` : ''}
      ${rows}
      ${w.cooldown ? `<div class="tc-block"><b>Vuelta a la calma</b><div class="pre">${esc(w.cooldown)}</div></div>` : ''}
      ${(st.key !== 'pending' && st.key !== 'today') || ncom ? `<div class="tc-foot">
        ${st.key !== 'pending' && st.key !== 'today' ? `<span class="chip ${st.key}">${st.text}${w.missed_reason ? ' · ' + esc(w.missed_reason) : ''}</span>` : ''}
        ${ncom ? `<span class="tc-ncom">${icon('msg', 13)} ${ncom}</span>` : ''}</div>` : ''}
    </div>`;
  }

  // ---------- Tarjeta en modo edición (dentro de la celda) ----------
  function editCard() {
    const d = editing.draft;
    const isRest = d.kind === 'rest';
    const labels = computeLabels(d.items);
    const saved = !editing.isNew;
    const canStatus = saved && !isRest && d.date <= t;
    const st = workoutStatus(d);
    const statusBar = canStatus ? `<div class="ed-status">
        <span class="muted small">Estado:</span>
        <button class="seg ${st.key === 'done' ? 'on ok' : ''}" data-st="done">✓ Hecho</button>
        <button class="seg ${st.key === 'missed' ? 'on no' : ''}" data-st="missed">✕ Faltó</button>
        <button class="seg ${st.key === 'unlogged' || st.key === 'today' ? 'on' : ''}" data-st="clear">Sin registrar</button>
        ${st.key === 'missed' ? `<select class="ed-reason" aria-label="Motivo"><option value="">Motivo…</option>${MISS_REASONS.map((r) => `<option ${d.missed_reason === r ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select>` : ''}
      </div>` : '';
    const items = d.items.map((it, i) => {
      const last = i === d.items.length - 1;
      const res = (d.results || {})[it.id];
      const sets = it.kind === 'exercise' ? parseSets(it.rx) : null;
      const hasVid = !!it.video_url;
      return `<div class="ed-item ${it.kind}" data-i="${i}">
          <div class="ed-item-top">
            <span class="ed-lbl">${labels[i]})</span>
            <input class="ed-name" ${it.kind === 'exercise' ? 'list="lib-names"' : ''} value="${esc(it.name)}" placeholder="${it.kind === 'circuit' ? 'Nombre del circuito (ej. Circuito A)' : 'Ejercicio (obligatorio)'}" autocomplete="off">
            <button class="tc-ico ${hasVid ? 'has' : ''}" data-vid title="${hasVid ? 'Ver video' : 'Agregar video'}">${icon('play', 14)}</button>
            <button class="tc-ico" data-up title="Subir" ${i === 0 ? 'disabled' : ''}>↑</button>
            <button class="tc-ico" data-down title="Bajar" ${last ? 'disabled' : ''}>↓</button>
            <button class="tc-ico" data-rm title="Quitar">✕</button>
          </div>
          <div class="ed-vid" hidden><input class="ed-vurl" value="${esc(it.video_url)}" placeholder="Enlace de YouTube">
            ${it.name ? `<a class="small" target="_blank" rel="noopener" href="${esc(youtubeSearchUrl(it.name))}">Buscar</a>` : ''}
            ${hasVid ? '<button class="linkish small" data-watch>Ver</button>' : ''}</div>
          <textarea class="ed-rx" rows="2" placeholder="${it.kind === 'circuit' ? 'Ejercicios del circuito, rondas, tiempo…' : 'Series, reps, tempo, descanso, indicaciones…'}">${esc(it.rx)}</textarea>
          ${it.kind === 'exercise' && it.rx.trim() ? `<div class="ed-sets ${sets ? '' : 'warn'}">${sets ? `${sets} series` : 'No detecto el número de series (ej. "4 sets")'}</div>` : ''}
          ${res && res.text ? `<div class="client-result"><b>${esc(firstName(client))} hizo:</b> ${esc(res.text)}</div>` : ''}
          ${saved && (commentsFor(d.id, it.id).length || editing.openThreads.has(it.id)) ? threadHTML(commentsFor(d.id, it.id), client, d.id, it.id, { compact: true })
            : saved ? `<button class="linkish small cmt-add" data-cmt="${esc(it.id)}">${icon('msg', 12)} Comentar</button>` : ''}
        </div>
        ${!last ? `<button class="ss-toggle ${it.linked ? 'on' : ''}" data-link="${i}">${it.linked ? '− Superset' : '+ Superset'}</button>` : ''}`;
    }).join('');
    return `<div class="tc-card editing ${isRest ? 'rest' : ''}" data-edit>
      ${statusBar}
      ${d.client_comment ? `<div class="client-result">💬 ${esc(d.client_comment)}</div>` : ''}
      <input class="ed-title" value="${esc(d.title || '')}" placeholder="${isRest ? 'Descanso' : 'Nombre (opcional)'}">
      <textarea class="ed-intro" rows="1" placeholder="${isRest ? 'Instrucciones (opcional)' : 'Introducción o indicaciones generales (opcional)'}">${esc(d.notes || '')}</textarea>
      ${isRest ? '' : `
        <textarea class="ed-warm" rows="1" placeholder="Agregar calentamiento">${esc(d.warmup || '')}</textarea>
        <div class="ed-items">${items || '<p class="muted small center">Agrega el primer ejercicio 👇</p>'}</div>
        <div class="ed-add"><button class="btn sm" data-add="exercise">+ Ejercicio</button><button class="btn sm ghost" data-add="circuit">+ Circuito</button></div>
        <textarea class="ed-cool" rows="1" placeholder="Agregar vuelta a la calma">${esc(d.cooldown || '')}</textarea>
        ${saved ? `<div class="ed-sec">Comentarios del entrenamiento</div>${threadHTML(commentsFor(d.id, null), client, d.id, null)}` : ''}`}
      <div class="ed-foot">
        <button class="btn sm primary" data-save>Guardar</button>
        <button class="btn sm ghost" data-cancel>Cancelar</button>
        <span class="spacer"></span>
        ${saved ? `<button class="tc-ico" data-del title="Eliminar">${icon('trash', 16)}</button>` : ''}
      </div>
    </div>`;
  }

  // ---------- Dibujo de la parrilla ----------
  function draw() {
    const map = byDate();
    const c = clip.get();
    // Como en una hoja de cálculo: al editar, se ensancha toda la columna de ese día.
    const ei = editing ? daysBetween(startOfWeek(editing.draft.date), editing.draft.date) : -1;
    const cols = Array.from({ length: 7 }, (_, i) => (i === ei ? 'minmax(320px, 2.6fr)' : 'minmax(0, 1fr)')).join(' ');
    const weeks = [];
    for (let wk = 0; wk < WEEKS; wk++) {
      const ws = addDays(start, wk * 7);
      const dates = Array.from({ length: 7 }, (_, d) => addDays(ws, d));
      const cells = dates.map((date, i) => {
        const list = map[date] || [];
        const isNewHere = editing && editing.isNew && editing.draft.date === date;
        const cards = list.map((w) => (editing && !editing.isNew && editing.draft.id === w.id ? editCard() : viewCard(w))).join('') + (isNewHere ? editCard() : '');
        return `<div class="cal-day ${date === t ? 'is-today' : ''} ${date < t ? 'is-past' : ''}" data-date="${date}">
          <div class="cal-day-head">
            <span class="cal-dname">${DAYS[i]}</span>
            <button class="tc-ico add" data-menu="${date}" title="Agregar">${icon('plus', 15)}</button>
            ${c && c.type === 'workout' ? `<button class="tc-ico" data-paste="${date}" title="Pegar aquí">📋</button>` : ''}
            <span class="cal-dnum">${dayNum(date) === 1 ? monthName(date).slice(0, 3) + ' ' : ''}${dayNum(date)}</span>
          </div>
          ${menuDate === date ? `<div class="day-menu">
            <button data-new="workout">Entrenamiento</button>
            <button data-new="rest">Día de descanso</button>
            ${c && c.type === 'workout' ? '<button data-new="paste">Pegar lo copiado</button>' : ''}</div>` : ''}
          <div class="cal-cards">${cards}</div>
        </div>`;
      }).join('');
      weeks.push(`<section class="cal-week">
        <div class="cal-week-head"><span>Semana del ${dayNum(ws)} de ${monthName(ws)}</span>
          <span class="week-actions">
            <button class="linkish small" data-copyweek="${ws}">Copiar semana</button>
            ${c && c.type === 'week' ? `<button class="btn sm" data-pasteweek="${ws}">Pegar semana aquí</button>` : ''}
          </span></div>
        <div class="cal-row" style="grid-template-columns:${cols}">${cells}</div></section>`);
    }
    root.innerHTML = `
      <div class="cal-toolbar">
        <button class="btn sm ghost" data-nav="0">Hoy</button>
        <button class="icon-btn sm" data-nav="-7" aria-label="Semana anterior">‹</button>
        <button class="icon-btn sm" data-nav="7" aria-label="Semana siguiente">›</button>
        <h2 class="cal-month">${esc(monthName(addDays(start, 7)).replace(/^./, (x) => x.toUpperCase()))} ${addDays(start, 7).slice(0, 4)}</h2>
      </div>
      ${c ? `<div class="clip-bar">📋 Copiado: <b>${esc(c.label)}</b>. ${c.type === 'week' ? 'Toca "Pegar semana aquí" en la semana que quieras.' : 'Toca 📋 en el día donde lo quieras pegar (sirve también en otro cliente).'}
        <button class="btn sm ghost" id="clip-clear">Cancelar</button></div>` : ''}
      <div class="cal-dayheads" style="grid-template-columns:${cols}">${DAYS.map((d) => `<span>${d}</span>`).join('')}</div>
      ${weeks.join('')}
      <datalist id="lib-names">${[...lib.values()].map((e) => `<option value="${esc(e.name)}">`).join('')}</datalist>`;
    wire();
  }

  // ---------- Eventos ----------
  function wire() {
    const go = (d) => { location.hash = `#/cliente/${clientId}?d=${d}`; };
    root.querySelectorAll('[data-nav]').forEach((b) => b.addEventListener('click', () => {
      const n = Number(b.dataset.nav); if (n === 0) location.hash = `#/cliente/${clientId}`; else go(addDays(start, n));
    }));
    const cc = root.querySelector('#clip-clear');
    if (cc) cc.addEventListener('click', () => { clip.clear(); draw(); });

    root.querySelectorAll('[data-menu]').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation(); menuDate = menuDate === b.dataset.menu ? null : b.dataset.menu; draw();
    }));
    root.querySelectorAll('.day-menu [data-new]').forEach((b) => b.addEventListener('click', async () => {
      const date = b.closest('.cal-day').dataset.date;
      const pos = (byDate()[date] || []).length;
      if (b.dataset.new === 'paste') { await pasteOn(date); return; }
      if (editing && editing.dirty && !await confirmDialog('Tienes cambios sin guardar en otro entrenamiento. ¿Descartarlos?', 'Descartar')) return;
      const rest = b.dataset.new === 'rest';
      startEdit({ client_id: clientId, date, position: pos, kind: rest ? 'rest' : 'workout', title: rest ? 'Rest day' : '', notes: '', warmup: '', cooldown: '', items: [] });
    }));
    root.querySelectorAll('[data-paste]').forEach((b) => b.addEventListener('click', () => pasteOn(b.dataset.paste)));

    root.querySelectorAll('.tc-card:not(.editing)').forEach((el) => el.addEventListener('click', async (e) => {
      if (e.target.closest('[data-copy]')) return;
      if (editing && editing.dirty && !await confirmDialog('Tienes cambios sin guardar. ¿Descartarlos?', 'Descartar')) return;
      startEdit(workouts.find((x) => x.id === el.dataset.id));
    }));
    root.querySelectorAll('.tc-card [data-copy]').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation();
      const w = workouts.find((x) => x.id === b.dataset.copy);
      clip.set({ type: 'workout', label: w.title || 'Entrenamiento', data: cleanCopy(w) });
      toast('Copiado. Toca 📋 en otro día.'); draw();
    }));
    root.querySelectorAll('[data-copyweek]').forEach((b) => b.addEventListener('click', () => {
      const ws = b.dataset.copyweek;
      const list = workouts.filter((w) => w.date >= ws && w.date <= addDays(ws, 6));
      if (!list.length) { toast('Esa semana está vacía', 'err'); return; }
      clip.set({ type: 'week', label: `semana del ${fmtShort(ws)} (${list.length})`, data: list.map((w) => ({ offset: daysBetween(ws, w.date), position: w.position || 0, ...cleanCopy(w) })) });
      toast('Semana copiada'); draw();
    }));
    root.querySelectorAll('[data-pasteweek]').forEach((b) => b.addEventListener('click', async () => {
      const cp = clip.get(); if (!cp || cp.type !== 'week') return;
      const ws = b.dataset.pasteweek;
      try {
        const saved = await ctx.store.saveWorkouts(cp.data.map(({ offset, ...w }) => ({ ...w, client_id: clientId, date: addDays(ws, offset) })));
        workouts.push(...saved); toast('Semana pegada'); draw();
      } catch (err) { toast(err.message, 'err'); }
    }));

    // Arrastrar y soltar (Ctrl/Alt = copiar)
    root.querySelectorAll('.tc-card[draggable]').forEach((el) => el.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/plain', el.dataset.id); e.dataTransfer.effectAllowed = 'copyMove';
    }));
    root.querySelectorAll('.cal-day').forEach((day) => {
      day.addEventListener('dragover', (e) => { e.preventDefault(); day.classList.add('drop'); });
      day.addEventListener('dragleave', () => day.classList.remove('drop'));
      day.addEventListener('drop', async (e) => {
        e.preventDefault(); day.classList.remove('drop');
        const w = workouts.find((x) => x.id === e.dataTransfer.getData('text/plain'));
        if (!w) return;
        const date = day.dataset.date;
        const pos = (byDate()[date] || []).length;
        try {
          if (e.ctrlKey || e.altKey || e.metaKey) workouts.push(await ctx.store.saveWorkout({ ...cleanCopy(w), client_id: clientId, date, position: pos }));
          else if (w.date !== date) Object.assign(w, await ctx.store.saveWorkout({ ...w, date, position: pos }));
          draw();
        } catch (err) { toast(err.message, 'err'); }
      });
    });

    if (editing) wireEditor();
  }

  async function pasteOn(date) {
    const cp = clip.get(); if (!cp || cp.type !== 'workout') return;
    try {
      workouts.push(await ctx.store.saveWorkout({ ...cleanCopy(cp.data), client_id: clientId, date, position: (byDate()[date] || []).length }));
      menuDate = null; toast('Pegado'); draw();
    } catch (err) { toast(err.message, 'err'); }
  }

  function wireEditor() {
    const card = root.querySelector('.tc-card.editing');
    if (!card) return;
    const d = editing.draft;
    const dirty = () => { editing.dirty = true; };
    card.querySelectorAll('textarea').forEach(autoGrow);
    const bind = (sel, key) => { const el = card.querySelector(sel); if (el) el.addEventListener('input', () => { d[key] = el.value; dirty(); if (el.tagName === 'TEXTAREA') autoGrow(el); }); };
    bind('.ed-title', 'title'); bind('.ed-intro', 'notes'); bind('.ed-warm', 'warmup'); bind('.ed-cool', 'cooldown');

    card.querySelectorAll('.ed-item').forEach((el) => {
      const i = Number(el.dataset.i);
      const it = d.items[i];
      const name = el.querySelector('.ed-name');
      const rx = el.querySelector('.ed-rx');
      const vrow = el.querySelector('.ed-vid');
      const vurl = el.querySelector('.ed-vurl');
      name.addEventListener('input', () => { it.name = name.value; dirty(); });
      name.addEventListener('change', () => {
        const hit = lib.get(norm(name.value));
        if (hit && it.kind === 'exercise') { it.name = hit.name; if (hit.video_url) it.video_url = hit.video_url; if (!it.rx && hit.notes) it.rx = hit.notes; draw(); focusRx(i); }
      });
      rx.addEventListener('input', () => {
        it.rx = rx.value; dirty(); autoGrow(rx);
        const s = el.querySelector('.ed-sets');
        if (s && it.kind === 'exercise') { const n = parseSets(it.rx); s.className = 'ed-sets' + (n ? '' : ' warn'); s.textContent = n ? `${n} series` : 'No detecto el número de series (ej. "4 sets")'; }
      });
      el.querySelector('[data-vid]').addEventListener('click', () => {
        if (it.video_url && vrow.hidden) { openVideoModal(it.video_url, it.name); return; }
        vrow.hidden = !vrow.hidden; if (!vrow.hidden) vurl.focus();
      });
      el.querySelector('[data-vid]').addEventListener('contextmenu', (e) => { e.preventDefault(); vrow.hidden = !vrow.hidden; });
      vurl.addEventListener('change', () => { it.video_url = vurl.value.trim(); dirty(); draw(); });
      const watch = el.querySelector('[data-watch]');
      if (watch) watch.addEventListener('click', () => openVideoModal(it.video_url, it.name));
      el.querySelector('[data-up]').addEventListener('click', () => move(i, i - 1));
      el.querySelector('[data-down]').addEventListener('click', () => move(i, i + 1));
      el.querySelector('[data-rm]').addEventListener('click', () => {
        if (i > 0 && !it.linked) d.items[i - 1].linked = false;
        d.items.splice(i, 1); dirty(); draw();
      });
    });
    card.querySelectorAll('[data-link]').forEach((b) => b.addEventListener('click', () => {
      const it = d.items[Number(b.dataset.link)]; it.linked = !it.linked; dirty(); draw();
    }));
    card.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => {
      d.items.push({ id: uid(), kind: b.dataset.add, name: '', video_url: '', rx: '', linked: false }); dirty(); draw();
      const all = root.querySelectorAll('.tc-card.editing .ed-name'); if (all.length) all[all.length - 1].focus();
    }));

    // Estado (hecho / faltó / sin registrar): se guarda al momento.
    card.querySelectorAll('[data-st]').forEach((b) => b.addEventListener('click', async () => {
      const status = b.dataset.st;
      try {
        const w = await ctx.store.setStatus(d.id, status, status === 'missed' ? (d.missed_reason || null) : null);
        Object.assign(workouts.find((x) => x.id === d.id), w);
        d.completed_at = w.completed_at; d.missed_at = w.missed_at; d.missed_reason = w.missed_reason; draw();
      } catch (err) { toast(err.message, 'err'); }
    }));
    const reason = card.querySelector('.ed-reason');
    if (reason) reason.addEventListener('change', async () => {
      try {
        const w = await ctx.store.setStatus(d.id, 'missed', reason.value || null);
        Object.assign(workouts.find((x) => x.id === d.id), w); d.missed_reason = w.missed_reason; draw();
      } catch (err) { toast(err.message, 'err'); }
    });

    card.querySelectorAll('[data-cmt]').forEach((b) => b.addEventListener('click', () => {
      editing.openThreads.add(b.dataset.cmt); draw();
      const ta = root.querySelector(`.tc-card.editing .thread[data-item="${b.dataset.cmt}"] textarea`); if (ta) ta.focus();
    }));
    wireThreads(card, ctx, (c) => { comments.push(c); draw(); });

    card.querySelector('[data-cancel]').addEventListener('click', cancelEdit);
    card.querySelector('[data-save]').addEventListener('click', save);
    const del = card.querySelector('[data-del]');
    if (del) del.addEventListener('click', async () => {
      if (!await confirmDialog('¿Eliminar este entrenamiento? No se puede deshacer.', 'Eliminar')) return;
      try {
        await ctx.store.deleteWorkout(d.id);
        workouts.splice(workouts.findIndex((x) => x.id === d.id), 1);
        editing = null; toast('Eliminado'); draw();
      } catch (err) { toast(err.message, 'err'); }
    });
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); cancelEdit(); }
      if (e.key === 's' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); }
    });
  }

  function focusRx(i) { const el = root.querySelector(`.tc-card.editing .ed-item[data-i="${i}"] .ed-rx`); if (el) el.focus(); }
  function move(a, b) {
    const items = editing.draft.items;
    if (b < 0 || b >= items.length) return;
    [items[a], items[b]] = [items[b], items[a]];
    items[items.length - 1].linked = false;
    editing.dirty = true; draw();
  }

  async function save() {
    const d = editing.draft;
    d.items = d.items.filter((it) => (it.name || '').trim() || (it.rx || '').trim());
    if (d.items.length) d.items[d.items.length - 1].linked = false;
    if (d.kind !== 'rest' && d.items.some((it) => it.kind === 'exercise' && !it.name.trim())) { toast('A un ejercicio le falta el nombre', 'err'); return; }
    const btn = root.querySelector('.tc-card.editing [data-save]'); if (btn) { btn.disabled = true; btn.textContent = 'Guardando…'; }
    try {
      for (const it of d.items) {
        if (it.kind === 'exercise' && it.name.trim() && it.video_url && !lib.get(norm(it.name))) {
          try { const ex = await ctx.store.saveExercise({ name: it.name.trim(), video_url: it.video_url, notes: '' }); lib.set(norm(ex.name), ex); exercises.push(ex); } catch { /* ya existe */ }
        }
      }
      const w = await ctx.store.saveWorkout(d);
      const i = workouts.findIndex((x) => x.id === w.id);
      if (i >= 0) workouts[i] = w; else workouts.push(w);
      editing = null; toast('Guardado'); draw();
    } catch (err) { if (btn) { btn.disabled = false; btn.textContent = 'Guardar'; } toast(err.message, 'err'); }
  }

  // Cerrar el menú ＋ al tocar fuera
  root.addEventListener('click', (e) => { if (menuDate && !e.target.closest('.day-menu') && !e.target.closest('[data-menu]')) { menuDate = null; draw(); } });

  draw();
  const openId = params.get('w');
  if (openId) { const w = workouts.find((x) => x.id === openId); if (w) startEdit(w); }
  else if (window.innerWidth < 900) { const td = root.querySelector('.cal-day.is-today'); if (td) setTimeout(() => td.scrollIntoView({ block: 'start' }), 30); }
}

// =====================================================================
//  COMENTARIOS DEL CLIENTE (todos juntos, por fecha)
// =====================================================================
async function renderCommentsSection(ctx, root, client) {
  const rows = await ctx.store.listClientComments(client.id);
  if (!rows.length) { root.innerHTML = '<div class="empty"><p>Todavía no hay comentarios.</p><p class="muted">Aparecen aquí los que tú o tu cliente escriban debajo de un entrenamiento o de un ejercicio.</p></div>'; return; }
  // Un hilo por entrenamiento + ejercicio, el más reciente primero.
  const groups = new Map();
  for (const c of rows) {
    const k = c.workout_id + '|' + (c.item_id || '');
    if (!groups.has(k)) groups.set(k, { w: c.workouts, workout_id: c.workout_id, item_id: c.item_id, list: [], last: c.created_at });
    groups.get(k).list.push(c);
  }
  const draw = () => {
    root.innerHTML = `<div class="cmt-groups">${[...groups.values()].map((g) => {
      const it = g.item_id ? (g.w.items || []).find((x) => x.id === g.item_id) : null;
      const list = [...g.list].sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
      return `<section class="cmt-group">
        <div class="cmt-group-head"><div><b>${esc(fmtShort(g.w.date))}</b> · ${esc(g.w.title || 'Entrenamiento')}${it ? ` · <span class="muted">${esc(it.name)}</span>` : ''}</div>
          <a class="small" href="#/cliente/${esc(client.id)}?d=${esc(g.w.date)}&w=${esc(g.workout_id)}">Abrir en el calendario</a></div>
        ${threadHTML(list, client, g.workout_id, g.item_id)}</section>`;
    }).join('')}</div>`;
    wireThreads(root, ctx, (c) => {
      const k = c.workout_id + '|' + (c.item_id || '');
      groups.get(k).list.push(c); draw();
    });
  };
  draw();
}

// =====================================================================
//  CUMPLIMIENTO (datos duros para mostrarle al cliente)
// =====================================================================
async function renderCompliance(ctx, root, client, params) {
  const N = Number(params.get('sem')) || 8;
  const t = today();
  const first = addDays(startOfWeek(t), -(N - 1) * 7);
  const all = await ctx.store.listWorkouts(client.id, first, t);

  const draw = (all) => {
    const counted = all.filter((w) => w.kind !== 'rest' && (w.date < t || w.completed_at || w.missed_at));
    const weeks = Array.from({ length: N }, (_, i) => {
      const ws = addDays(first, i * 7);
      const ls = counted.filter((w) => w.date >= ws && w.date <= addDays(ws, 6));
      return { ws, done: ls.filter((w) => w.completed_at).length, missed: ls.filter((w) => !w.completed_at && w.missed_at).length, unlogged: ls.filter((w) => !w.completed_at && !w.missed_at).length };
    });
    const tot = weeks.reduce((a, w) => ({ done: a.done + w.done, missed: a.missed + w.missed, unlogged: a.unlogged + w.unlogged }), { done: 0, missed: 0, unlogged: 0 });
    const assigned = tot.done + tot.missed + tot.unlogged;
    const pct = assigned ? Math.round((tot.done / assigned) * 100) : 0;
    const reasons = {};
    for (const w of counted) if (!w.completed_at && w.missed_at) { const r = w.missed_reason || 'Sin motivo indicado'; reasons[r] = (reasons[r] || 0) + 1; }
    const reasonRows = Object.entries(reasons).sort((a, b) => b[1] - a[1]);
    const pending = counted.filter((w) => !w.completed_at).sort((a, b) => (a.date < b.date ? 1 : -1));

    // Gráfico de barras apiladas por semana (hechos + faltó + sin registrar = asignados).
    const max = Math.max(1, ...weeks.map((w) => w.done + w.missed + w.unlogged));
    const W = 640, H = 220, pl = 28, pb = 28, pt = 10, bw = (W - pl) / N;
    const y = (v) => H - pb - (v / max) * (H - pb - pt);
    const ticks = Array.from({ length: Math.min(max, 5) + 1 }, (_, i) => Math.round((i * max) / Math.min(max, 5)));
    const bars = weeks.map((w, i) => {
      const x = pl + i * bw + bw * 0.18, bwi = bw * 0.64;
      let acc = 0;
      const seg = (v, cls) => { if (!v) return ''; const y1 = y(acc + v), y0 = y(acc); acc += v; return `<rect class="${cls}" x="${x}" y="${y1}" width="${bwi}" height="${Math.max(0, y0 - y1)}" rx="3"><title>${v}</title></rect>`; };
      return seg(w.done, 'b-done') + seg(w.missed, 'b-missed') + seg(w.unlogged, 'b-unlogged') +
        `<text class="ax" x="${x + bwi / 2}" y="${H - 9}" text-anchor="middle">${dayNum(w.ws)} ${monthName(w.ws).slice(0, 3)}</text>`;
    }).join('');
    const grid = ticks.map((v) => `<line class="gl" x1="${pl}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text class="ax" x="${pl - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('');

    const summary = `En las últimas ${N} semanas, ${firstName(client)} hizo ${tot.done} de ${assigned} entrenamientos programados (${pct}%).` +
      (tot.missed ? ` Faltó ${tot.missed} ${tot.missed === 1 ? 'vez' : 'veces'}${reasonRows.length ? ' (' + reasonRows.map(([r, n]) => `${r.toLowerCase()}: ${n}`).join(', ') + ')' : ''}.` : '') +
      (tot.unlogged ? ` ${tot.unlogged} sin registrar.` : '');

    root.innerHTML = `<div class="comp">
      <div class="comp-head">
        <div class="seg-group">${[4, 8, 12, 26].map((n) => `<a class="seg ${n === N ? 'on' : ''}" href="#/cliente/${esc(client.id)}/cumplimiento?sem=${n}">${n} sem.</a>`).join('')}</div>
        <span class="spacer"></span>
        <button class="btn sm" id="copy-sum">Copiar resumen</button>
        <button class="btn sm ghost" onclick="window.print()">Imprimir / PDF</button>
      </div>
      <div class="kpis">
        <div class="kpi big"><span>Cumplimiento</span><b>${assigned ? pct + '%' : '—'}</b><small>${tot.done} de ${assigned} hechos</small></div>
        <div class="kpi"><span>Hechos</span><b class="t-done">${tot.done}</b></div>
        <div class="kpi"><span>Faltó</span><b class="t-missed">${tot.missed}</b></div>
        <div class="kpi"><span>Sin registrar</span><b class="t-unlogged">${tot.unlogged}</b></div>
      </div>
      <section class="panel"><h3>Entrenamientos por semana</h3>
        <div class="legend"><span><i class="b-done"></i>Hechos</span><span><i class="b-missed"></i>Faltó</span><span><i class="b-unlogged"></i>Sin registrar</span></div>
        <svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Entrenamientos hechos, faltados y sin registrar por semana">${grid}${bars}</svg>
      </section>
      <div class="comp-cols">
        <section class="panel"><h3>Motivos de las faltas</h3>
          ${reasonRows.length ? reasonRows.map(([r, n]) => `<div class="hbar"><span>${esc(r)}</span><div><i style="width:${(n / reasonRows[0][1]) * 100}%"></i></div><b>${n}</b></div>`).join('') : '<p class="muted">Sin faltas registradas en este periodo.</p>'}
        </section>
        <section class="panel"><h3>No hechos <span class="muted small">(corrige lo que falte antes de mostrarlo)</span></h3>
          ${pending.length ? `<div class="pend">${pending.map((w) => `<div class="pend-row" data-id="${esc(w.id)}">
              <span class="pend-date">${esc(fmtShort(w.date))}</span><span class="grow">${esc(w.title || 'Entrenamiento')}</span>
              ${w.missed_at ? `<span class="chip missed">Faltó${w.missed_reason ? ' · ' + esc(w.missed_reason) : ''}</span>` : '<span class="chip unlogged">Sin registrar</span>'}
              <button class="btn sm ghost" data-st="done" title="Marcar como hecho">✓</button>
              <select data-miss aria-label="Marcar como faltó"><option value="">Faltó…</option>${MISS_REASONS.map((r) => `<option>${esc(r)}</option>`).join('')}</select>
            </div>`).join('')}</div>` : '<p class="muted">Todo lo programado está hecho. 💪</p>'}
        </section>
      </div>
      <p class="muted small">Cuenta solo días pasados (y hoy si ya está marcado). Los días de descanso no cuentan. "Sin registrar" = nadie marcó si se hizo o no.</p>
    </div>`;

    root.querySelector('#copy-sum').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(summary); toast('Resumen copiado'); } catch { toast(summary); }
    });
    root.querySelectorAll('.pend-row').forEach((row) => {
      const w = all.find((x) => x.id === row.dataset.id);
      const apply = async (status, reason) => {
        try { Object.assign(w, await ctx.store.setStatus(w.id, status, reason)); draw(all); } catch (err) { toast(err.message, 'err'); }
      };
      row.querySelector('[data-st]').addEventListener('click', () => apply('done'));
      row.querySelector('[data-miss]').addEventListener('change', (e) => { if (e.target.value) apply('missed', e.target.value); });
    });
  };
  draw(all);
}

// =====================================================================
//  EQUIPO Y FOTOS
// =====================================================================
export async function renderPhotos(ctx, root, client, { isClient = false } = {}) {
  const photos = await ctx.store.listPhotos(client.id);
  const draw = () => {
    root.innerHTML = `<div class="photos">
      <div class="photo-up">
        <label class="btn primary">${icon('cam', 18)} Subir fotos<input type="file" accept="image/*" multiple hidden id="pf"></label>
        <input id="pcap" placeholder="${isClient ? 'Ej: máquina nueva del gimnasio' : 'Descripción (opcional), ej: gimnasio nuevo, máquina Smith'}">
      </div>
      <p class="muted small">${isClient ? 'Sube fotos de las máquinas o del gimnasio donde entrenas para que tu entrenador sepa con qué cuentas.' : 'Fotos del equipo y del gimnasio de tu cliente. Las puede subir él desde su app o tú desde aquí.'}</p>
      ${photos.length ? `<div class="photo-grid">${photos.map((p) => `<figure class="photo" data-id="${esc(p.id)}">
          ${p.url ? `<img src="${esc(p.url)}" alt="${esc(p.caption || 'Foto')}" loading="lazy">` : '<div class="photo-missing">Sin vista previa</div>'}
          <figcaption><span class="pre">${esc(p.caption || '')}</span><small class="muted">${esc(fmtDateTime(p.created_at))}</small></figcaption>
        </figure>`).join('')}</div>` : '<div class="empty"><p>Todavía no hay fotos.</p></div>'}
    </div>`;
    root.querySelector('#pf').addEventListener('change', async (e) => {
      const files = [...e.target.files]; if (!files.length) return;
      const cap = root.querySelector('#pcap').value.trim();
      toast(`Subiendo ${files.length} foto${files.length > 1 ? 's' : ''}…`);
      for (const f of files) {
        try { const blob = await compressImage(f); const p = await ctx.store.uploadPhoto(client.id, blob, cap); photos.unshift(p); }
        catch (err) { toast(err.message, 'err'); }
      }
      const fresh = await ctx.store.listPhotos(client.id); photos.splice(0, photos.length, ...fresh);
      toast('Listo'); draw();
    });
    root.querySelectorAll('.photo').forEach((fig) => fig.addEventListener('click', () => {
      const p = photos.find((x) => x.id === fig.dataset.id);
      const m = openModal(`<div class="modal-head"><h2>${esc(fmtDateTime(p.created_at))}</h2><button class="icon-btn" data-close aria-label="Cerrar">✕</button></div>
        <div class="modal-body">${p.url ? `<img class="photo-big" src="${esc(p.url)}" alt="">` : ''}
          <label class="block">Descripción<textarea id="cap" rows="2">${esc(p.caption || '')}</textarea></label></div>
        <div class="modal-foot"><button class="btn ghost danger-text" id="del">Eliminar</button><span class="spacer"></span>
          <button class="btn ghost" data-close>Cerrar</button><button class="btn primary" id="sv">Guardar</button></div>`, { wide: true });
      m.el.querySelector('#sv').addEventListener('click', async () => {
        try { const u = await ctx.store.updatePhoto(p.id, m.el.querySelector('#cap').value.trim()); p.caption = u.caption; m.close(); draw(); } catch (err) { toast(err.message, 'err'); }
      });
      m.el.querySelector('#del').addEventListener('click', async () => {
        if (!await confirmDialog('¿Eliminar esta foto?', 'Eliminar')) return;
        try { await ctx.store.deletePhoto(p); photos.splice(photos.indexOf(p), 1); m.close(); draw(); } catch (err) { toast(err.message, 'err'); }
      });
    }));
  };
  draw();
}

// =====================================================================
//  BIBLIOTECA DE EJERCICIOS
// =====================================================================
export async function renderLibrary(ctx, view) {
  view.innerHTML = `<div class="page"><div class="page-head"><h1>Biblioteca de ejercicios</h1>
    <button class="btn primary" id="new-ex">+ Nuevo ejercicio</button></div>
    <input class="search" id="q" placeholder="Buscar ejercicio…" autocomplete="off">
    <p class="muted small">Cada ejercicio guarda su video de YouTube. Al escribirlo en un entrenamiento, el video se pone solo.</p>
    <div id="lib" class="lib-list"><p class="muted">Cargando…</p></div></div>`;
  const exercises = await ctx.store.listExercises();
  ctx.cache.exercises = exercises;
  const listEl = view.querySelector('#lib');
  const draw = (q = '') => {
    const nq = norm(q);
    const rows = exercises.filter((e) => !nq || norm(e.name).includes(nq));
    const noVid = exercises.filter((e) => !e.video_url).length;
    listEl.innerHTML = (noVid ? `<p class="muted small">${noVid} de ${exercises.length} ejercicios todavía no tienen video.</p>` : '') +
      (rows.map((e) => `<div class="lib-row" data-id="${esc(e.id)}">
        <button class="vid-dot ${e.video_url ? 'yes' : 'no'}" ${e.video_url ? `data-watch="${esc(e.id)}"` : 'disabled'} title="${e.video_url ? 'Ver video' : 'Sin video'}">${e.video_url ? '▶' : '–'}</button>
        <span class="grow lib-name">${esc(e.name)}</span>
        ${!e.video_url ? `<a class="btn sm ghost" target="_blank" rel="noopener" href="${esc(youtubeSearchUrl(e.name))}">Buscar en YouTube</a>` : ''}
        <button class="btn sm" data-edit="${esc(e.id)}">Editar</button></div>`).join('') || '<p class="muted">No hay resultados.</p>');
    listEl.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => exerciseDialog(ctx, exercises.find((x) => x.id === b.dataset.edit))));
    listEl.querySelectorAll('[data-watch]').forEach((b) => b.addEventListener('click', () => { const e = exercises.find((x) => x.id === b.dataset.watch); openVideoModal(e.video_url, e.name); }));
  };
  draw();
  view.querySelector('#q').addEventListener('input', (e) => draw(e.target.value));
  view.querySelector('#new-ex').addEventListener('click', () => exerciseDialog(ctx, { name: view.querySelector('#q').value || '', video_url: '', notes: '' }));
}

function exerciseDialog(ctx, ex) {
  const m = openModal(`<div class="modal-head"><h2>${ex.id ? 'Editar ejercicio' : 'Nuevo ejercicio'}</h2><button class="icon-btn" data-close aria-label="Cerrar">✕</button></div>
    <form class="modal-body form" id="f">
      <label>Nombre<input name="name" required value="${esc(ex.name)}"></label>
      <label>Video de YouTube<input name="video_url" value="${esc(ex.video_url || '')}" placeholder="https://www.youtube.com/watch?v=…"></label>
      <div class="row gap"><a class="btn sm ghost" id="yt" target="_blank" rel="noopener" href="${esc(youtubeSearchUrl(ex.name || ''))}">Buscar en YouTube</a></div>
      <div id="prev">${videoHTML(ex.video_url, 'Vista previa')}</div>
      <label>Indicaciones por defecto (opcional)<textarea name="notes" rows="3">${esc(ex.notes || '')}</textarea></label>
      <div class="modal-foot">${ex.id ? '<button type="button" class="btn ghost danger-text" id="del">Eliminar</button>' : ''}<span class="spacer"></span>
        <button type="button" class="btn ghost" data-close>Cancelar</button><button class="btn primary">Guardar</button></div>
    </form>`);
  const f = m.el.querySelector('#f');
  wireVideos(m.el);
  f.video_url.addEventListener('change', () => { const p = m.el.querySelector('#prev'); p.innerHTML = videoHTML(f.video_url.value, 'Vista previa'); wireVideos(p); });
  f.name.addEventListener('input', () => { m.el.querySelector('#yt').href = youtubeSearchUrl(f.name.value); });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await ctx.store.saveExercise({ ...ex, name: f.name.value.trim(), video_url: f.video_url.value.trim(), notes: f.notes.value }); ctx.cache.exercises = null; m.close(); toast('Guardado'); ctx.rerender(); }
    catch (err) { toast(err.message, 'err'); }
  });
  const del = m.el.querySelector('#del');
  if (del) del.addEventListener('click', async () => {
    if (!await confirmDialog(`¿Eliminar "${ex.name}" de la biblioteca? Los entrenamientos ya creados no cambian.`, 'Eliminar')) return;
    try { await ctx.store.deleteExercise(ex.id); ctx.cache.exercises = null; m.close(); toast('Eliminado'); ctx.rerender(); } catch (err) { toast(err.message, 'err'); }
  });
}

// =====================================================================
//  ACTIVIDAD (lo que hicieron tus clientes)
// =====================================================================
export async function renderActivity(ctx, view) {
  view.innerHTML = `<div class="page"><h1>Actividad</h1><div id="act"><p class="muted">Cargando…</p></div></div>`;
  const t = today();
  const [clients, done, recent] = await Promise.all([
    ctx.store.listClients(), ctx.store.recentCompleted(40), ctx.store.workoutsBetween(addDays(t, -7), addDays(t, -1)),
  ]);
  ctx.cache.clients = clients;
  const name = (id) => { const c = clients.find((x) => x.id === id); return c ? (c.full_name || c.email) : 'Cliente'; };
  const unlogged = recent.filter((w) => w.kind !== 'rest' && !w.completed_at && !w.missed_at);
  const card = (w, kind) => `<a class="act-card ${kind}" href="#/cliente/${esc(w.client_id)}?d=${esc(w.date)}&w=${esc(w.id)}">
      <div class="act-top"><b>${esc(name(w.client_id))}</b><span class="muted">${kind === 'done' ? esc(fmtDateTime(w.completed_at)) : esc(fmtShort(w.date))}</span></div>
      <div>${esc(w.title || 'Entrenamiento')} · <span class="muted">${esc(fmtShort(w.date))}</span></div>
      ${w.client_comment ? `<div class="act-comment">💬 ${esc(w.client_comment)}</div>` : ''}</a>`;
  view.querySelector('#act').innerHTML = `<h2 class="sec">Completados recientemente</h2>
    ${done.length ? done.map((w) => card(w, 'done')).join('') : '<p class="muted">Aún no hay entrenamientos completados.</p>'}
    <h2 class="sec">Sin registrar (últimos 7 días)</h2>
    ${unlogged.length ? unlogged.map((w) => card(w, 'unlogged')).join('') : '<p class="muted">Nada pendiente. 👌</p>'}`;
}
