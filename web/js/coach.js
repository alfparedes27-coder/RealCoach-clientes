// Vistas del ENTRENADOR: clientes, calendario-parrilla, editor, biblioteca, actividad.
import {
  esc, uid, today, addDays, startOfWeek, daysBetween, fmtShort, fmtLong, fmtDateTime, dayNum, dayName, monthName,
  computeLabels, prescription, videoHTML, wireVideos, youtubeSearchUrl, norm, workoutStatus,
  toast, openModal, confirmDialog,
} from './util.js';

const WEEKS = 4;
const CLIP_KEY = 'realcoach-clipboard';

// ---------- Portapapeles (copiar/pegar entrenamientos y semanas) ----------
const clip = {
  get() { try { return JSON.parse(localStorage.getItem(CLIP_KEY)); } catch { return null; } },
  set(v) { try { localStorage.setItem(CLIP_KEY, JSON.stringify(v)); } catch { /* */ } },
  clear() { try { localStorage.removeItem(CLIP_KEY); } catch { /* */ } },
};
const cleanCopy = (w) => ({
  title: w.title || '', warmup: w.warmup || '', cooldown: w.cooldown || '',
  items: (w.items || []).map((it) => ({ ...it, id: uid() })),
});

function libraryMap(exercises) { const m = new Map(); for (const e of exercises) m.set(norm(e.name), e); return m; }

// =====================================================================
//  CLIENTES
// =====================================================================
export async function renderClients(ctx, view) {
  view.innerHTML = `<div class="page"><div class="page-head"><h1>Tus clientes</h1>
    <button class="btn primary" id="add-client">+ Agregar cliente</button></div>
    <div id="client-list" class="client-grid"><p class="muted">Cargando…</p></div></div>`;
  view.querySelector('#add-client').addEventListener('click', () => addClientDialog(ctx));

  const [clients, ws] = await Promise.all([ctx.store.listClients(), ctx.store.workoutsBetween(addDays(today(), -21), addDays(today(), 21))]);
  ctx.cache.clients = clients;
  const list = view.querySelector('#client-list');
  if (!clients.length) {
    list.innerHTML = `<div class="empty"><p>Todavía no tienes clientes.</p><p>Toca <b>+ Agregar cliente</b> para crear su acceso.</p></div>`;
    return;
  }
  const t = today();
  const sorted = [...clients].sort((a, b) => (b.active !== false) - (a.active !== false) || (a.full_name || '').localeCompare(b.full_name || ''));
  list.innerHTML = sorted.map((c) => {
    const mine = ws.filter((w) => w.client_id === c.id);
    const lastDone = mine.filter((w) => w.completed_at).sort((a, b) => (a.completed_at < b.completed_at ? 1 : -1))[0];
    const next = mine.filter((w) => w.date >= t && !w.completed_at).sort((a, b) => (a.date < b.date ? -1 : 1))[0];
    const missed = mine.filter((w) => w.date < t && w.date >= addDays(t, -7) && !w.completed_at).length;
    const upcoming7 = mine.filter((w) => w.date >= t && w.date <= addDays(t, 7)).length;
    const flags = [];
    if (!upcoming7) flags.push('<span class="chip warn">Sin programación próxima</span>');
    if (missed) flags.push(`<span class="chip missed">${missed} sin registrar</span>`);
    if (c.active === false) flags.push('<span class="chip">Inactivo</span>');
    return `<a class="client-card ${c.active === false ? 'inactive' : ''}" href="#/cliente/${esc(c.id)}">
      <div class="client-name">${esc(c.full_name || c.email)}</div>
      <div class="client-mail">${esc(c.email || '')}</div>
      <div class="client-stats">
        <div><span class="muted">Último completado</span><b>${lastDone ? esc(fmtShort(lastDone.date)) : '—'}</b></div>
        <div><span class="muted">Próximo</span><b>${next ? esc(next.date === t ? 'Hoy' : fmtShort(next.date)) : '—'}</b></div>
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
    const btn = e.target.querySelector('.btn.primary'); btn.disabled = true; btn.textContent = 'Creando…';
    try {
      await ctx.store.addClient(fd);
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
//  CALENDARIO DEL CLIENTE (la parrilla)
// =====================================================================
export async function renderClientCalendar(ctx, view, clientId, params) {
  // Por defecto muestra la semana pasada (para ver resultados) + 3 semanas.
  const start = params.get('d') ? startOfWeek(params.get('d')) : addDays(startOfWeek(today()), -7);
  const end = addDays(start, WEEKS * 7 - 1);
  view.innerHTML = `<div class="page wide"><p class="muted">Cargando…</p></div>`;

  const [clients, workouts, exercises] = await Promise.all([
    ctx.cache.clients ? Promise.resolve(ctx.cache.clients) : ctx.store.listClients(),
    ctx.store.listWorkouts(clientId, start, end),
    ctx.store.listExercises(),
  ]);
  ctx.cache.clients = clients;
  ctx.cache.exercises = exercises;
  const client = clients.find((c) => c.id === clientId);
  if (!client) { view.innerHTML = `<div class="page"><p>No encontré a este cliente.</p><a class="btn" href="#/">Volver</a></div>`; return; }

  const byDate = {};
  for (const w of workouts) (byDate[w.date] = byDate[w.date] || []).push(w);
  const t = today();
  const c = clip.get();

  const weeksHTML = [];
  for (let wk = 0; wk < WEEKS; wk++) {
    const ws = addDays(start, wk * 7);
    const days = [];
    for (let d = 0; d < 7; d++) {
      const date = addDays(ws, d);
      const list = byDate[date] || [];
      days.push(`<div class="day ${date === t ? 'is-today' : ''} ${date < t ? 'is-past' : ''}" data-date="${date}">
        <div class="day-head"><span class="day-name">${dayName(date)}</span><span class="day-num">${dayNum(date)}</span>
          <span class="day-actions">
            ${c && c.type === 'workout' ? `<button class="icon-btn sm" data-paste="${date}" title="Pegar aquí">📋</button>` : ''}
            <button class="icon-btn sm add" data-new="${date}" title="Nuevo entrenamiento" aria-label="Nuevo entrenamiento el ${esc(fmtLong(date))}">＋</button>
          </span></div>
        ${list.map((w) => workoutCard(w)).join('')}
      </div>`);
    }
    weeksHTML.push(`<section class="week">
      <div class="week-head"><span>Semana del ${dayNum(ws)} de ${monthName(ws)}</span>
        <span class="week-actions">
          <button class="btn sm ghost" data-copyweek="${ws}">Copiar semana</button>
          ${c && c.type === 'week' ? `<button class="btn sm" data-pasteweek="${ws}">Pegar semana aquí</button>` : ''}
        </span></div>
      <div class="week-grid">${days.join('')}</div></section>`);
  }

  view.innerHTML = `<div class="page wide">
    <div class="page-head">
      <div><a class="back" href="#/">← Clientes</a><h1 class="client-title">${esc(client.full_name || client.email)}
        <button class="icon-btn" id="edit-client" title="Editar datos" aria-label="Editar datos del cliente">✎</button></h1>
        ${client.notes ? `<p class="client-notes">${esc(client.notes)}</p>` : ''}</div>
      <div class="cal-nav">
        <button class="btn ghost" data-nav="-7" aria-label="Semana anterior">◀</button>
        <button class="btn ghost" data-nav="0">Hoy</button>
        <button class="btn ghost" data-nav="7" aria-label="Semana siguiente">▶</button>
      </div>
    </div>
    ${c ? `<div class="clip-bar">📋 Copiado: <b>${esc(c.label)}</b>. ${c.type === 'week' ? 'Toca "Pegar semana aquí" en la semana que quieras.' : 'Toca 📋 en el día donde lo quieras pegar (sirve también en otro cliente).'}
      <button class="btn sm ghost" id="clip-clear">Cancelar</button></div>` : ''}
    <p class="muted small hint">Toca ＋ en un día para crear un entrenamiento. En computadora puedes arrastrar los entrenamientos a otro día (con la tecla Ctrl se copian).</p>
    ${weeksHTML.join('')}
  </div>`;

  const go = (d) => { location.hash = `#/cliente/${clientId}?d=${d}`; };
  view.querySelectorAll('[data-nav]').forEach((b) => b.addEventListener('click', () => {
    const n = Number(b.dataset.nav); if (n === 0) location.hash = `#/cliente/${clientId}`; else go(addDays(start, n));
  }));
  view.querySelector('#edit-client').addEventListener('click', () => editClientDialog(ctx, client));
  const cc = view.querySelector('#clip-clear');
  if (cc) cc.addEventListener('click', () => { clip.clear(); ctx.rerender(); });

  view.querySelectorAll('[data-new]').forEach((b) => b.addEventListener('click', () =>
    openEditor(ctx, { client_id: clientId, date: b.dataset.new, title: '', warmup: '', cooldown: '', items: [], position: (byDate[b.dataset.new] || []).length })));
  view.querySelectorAll('.wcard').forEach((el) => el.addEventListener('click', (e) => {
    if (e.target.closest('[data-copy]')) return;
    const w = workouts.find((x) => x.id === el.dataset.id);
    openEditor(ctx, w);
  }));
  view.querySelectorAll('.wcard [data-copy]').forEach((b) => b.addEventListener('click', (e) => {
    e.stopPropagation();
    const w = workouts.find((x) => x.id === b.dataset.copy);
    clip.set({ type: 'workout', label: w.title || 'Entrenamiento', data: cleanCopy(w) });
    toast('Copiado. Ahora toca 📋 en otro día.'); ctx.rerender();
  }));
  view.querySelectorAll('[data-paste]').forEach((b) => b.addEventListener('click', async () => {
    const cp = clip.get(); if (!cp) return;
    try {
      await ctx.store.saveWorkout({ ...cleanCopy(cp.data), client_id: clientId, date: b.dataset.paste, position: (byDate[b.dataset.paste] || []).length });
      toast('Pegado'); ctx.rerender();
    } catch (err) { toast(err.message, 'err'); }
  }));
  view.querySelectorAll('[data-copyweek]').forEach((b) => b.addEventListener('click', () => {
    const ws = b.dataset.copyweek;
    const list = workouts.filter((w) => w.date >= ws && w.date <= addDays(ws, 6));
    if (!list.length) { toast('Esa semana está vacía', 'err'); return; }
    clip.set({ type: 'week', label: `semana del ${fmtShort(ws)} (${list.length} entrenamientos)`, data: list.map((w) => ({ offset: daysBetween(ws, w.date), position: w.position || 0, ...cleanCopy(w) })) });
    toast('Semana copiada'); ctx.rerender();
  }));
  view.querySelectorAll('[data-pasteweek]').forEach((b) => b.addEventListener('click', async () => {
    const cp = clip.get(); if (!cp || cp.type !== 'week') return;
    const ws = b.dataset.pasteweek;
    try {
      await ctx.store.saveWorkouts(cp.data.map(({ offset, ...w }) => ({ ...w, client_id: clientId, date: addDays(ws, offset) })));
      toast('Semana pegada'); ctx.rerender();
    } catch (err) { toast(err.message, 'err'); }
  }));

  // En el celular, baja directo al día de hoy.
  if (!params.get('d') && window.innerWidth < 900) {
    const td = view.querySelector('.day.is-today');
    if (td) setTimeout(() => td.scrollIntoView({ block: 'start' }), 30);
  }

  // Arrastrar y soltar (computadora)
  view.querySelectorAll('.wcard').forEach((el) => el.addEventListener('dragstart', (e) => {
    e.dataTransfer.setData('text/plain', el.dataset.id); e.dataTransfer.effectAllowed = 'copyMove';
  }));
  view.querySelectorAll('.day').forEach((day) => {
    day.addEventListener('dragover', (e) => { e.preventDefault(); day.classList.add('drop'); });
    day.addEventListener('dragleave', () => day.classList.remove('drop'));
    day.addEventListener('drop', async (e) => {
      e.preventDefault(); day.classList.remove('drop');
      const w = workouts.find((x) => x.id === e.dataTransfer.getData('text/plain'));
      if (!w) return;
      const date = day.dataset.date;
      try {
        if (e.ctrlKey || e.altKey || e.metaKey) await ctx.store.saveWorkout({ ...cleanCopy(w), client_id: clientId, date, position: (byDate[date] || []).length });
        else if (w.date !== date) await ctx.store.saveWorkout({ ...w, date, position: (byDate[date] || []).length });
        ctx.rerender();
      } catch (err) { toast(err.message, 'err'); }
    });
  });
}

function workoutCard(w) {
  const st = workoutStatus(w);
  const items = w.items || [];
  const labels = computeLabels(items);
  const shown = items.slice(0, 6).map((it, i) => `<li><span class="lbl">${labels[i]}</span>${esc(it.name || (it.kind === 'circuit' ? 'Circuito' : 'Ejercicio'))}${it.kind !== 'circuit' && (it.sets || it.reps) ? ` <span class="muted">${esc(prescription({ sets: it.sets, reps: it.reps }))}</span>` : ''}</li>`).join('');
  return `<div class="wcard st-${st.key}" data-id="${esc(w.id)}" draggable="true" tabindex="0">
    <div class="wcard-top"><span class="chip ${st.key}">${st.text}</span>
      <button class="icon-btn sm" data-copy="${esc(w.id)}" title="Copiar" aria-label="Copiar entrenamiento">⧉</button></div>
    <div class="wcard-title">${esc(w.title || 'Entrenamiento')}</div>
    <ul class="wcard-items">${shown}${items.length > 6 ? `<li class="muted">+${items.length - 6} más</li>` : ''}</ul>
    ${w.client_comment ? `<div class="wcard-comment">💬 ${esc(w.client_comment)}</div>` : ''}
  </div>`;
}

// =====================================================================
//  EDITOR DE ENTRENAMIENTO
// =====================================================================
export function openEditor(ctx, workout) {
  const draft = JSON.parse(JSON.stringify(workout));
  draft.items = draft.items || [];
  const isNew = !draft.id;
  const lib = libraryMap(ctx.cache.exercises || []);
  let dirty = false;

  const m = openModal(`<div class="modal-head"><h2>${isNew ? 'Nuevo entrenamiento' : 'Editar entrenamiento'}</h2>
      <button class="icon-btn" data-x aria-label="Cerrar">✕</button></div>
    <div class="modal-body editor" id="ed"></div>
    <div class="modal-foot">
      ${!isNew ? '<button class="btn ghost danger-text" id="del">Eliminar</button><button class="btn ghost" id="cp">Copiar</button>' : ''}
      <span class="spacer"></span>
      <button class="btn ghost" data-x>Cancelar</button>
      <button class="btn primary" id="save">Guardar</button>
    </div>
    <datalist id="lib-names">${[...lib.values()].map((e) => `<option value="${esc(e.name)}">`).join('')}</datalist>`, { wide: true, backdrop: false });

  const ed = m.el.querySelector('#ed');
  const closeAsk = async () => { if (!dirty || await confirmDialog('¿Salir sin guardar los cambios?', 'Salir sin guardar')) m.close(); };
  m.el.querySelectorAll('[data-x]').forEach((b) => b.addEventListener('click', closeAsk));

  const field = (k, label, val, ph = '') => `<label class="f-${k}"><span>${label}</span><input data-k="${k}" value="${esc(val || '')}" placeholder="${esc(ph)}"></label>`;

  function render() {
    const labels = computeLabels(draft.items);
    const res = draft.results || {};
    ed.innerHTML = `
      ${draft.completed_at || draft.client_comment ? `<div class="result-banner">
        ${draft.completed_at ? `<b>✓ Completado</b> ${esc(fmtDateTime(draft.completed_at))}` : '<b>Aún sin terminar</b>'}
        ${draft.client_comment ? `<p>💬 “${esc(draft.client_comment)}”</p>` : ''}</div>` : ''}
      <div class="ed-top">
        <label><span>Fecha</span><input type="date" id="w-date" value="${esc(draft.date)}"></label>
        <label class="grow"><span>Título (lo ve el cliente)</span><input id="w-title" value="${esc(draft.title || '')}" placeholder="Ej: Pierna y glúteo"></label>
      </div>
      <label class="block"><span>Calentamiento</span><textarea id="w-warmup" rows="3" placeholder="Ej: 5 min bicicleta suave, movilidad de cadera…">${esc(draft.warmup || '')}</textarea></label>
      <div class="items">
        ${draft.items.map((it, i) => itemHTML(it, i, labels[i], res[it.id])).join('')}
        ${!draft.items.length ? '<p class="muted center">Agrega el primer ejercicio 👇</p>' : ''}
      </div>
      <div class="row gap center">
        <button class="btn" id="add-ex">+ Ejercicio</button>
        <button class="btn ghost" id="add-circ">+ Circuito (AMRAP, EMOM…)</button>
      </div>
      <label class="block"><span>Vuelta a la calma</span><textarea id="w-cool" rows="2" placeholder="Ej: estiramientos 5 min">${esc(draft.cooldown || '')}</textarea></label>`;
    wire();
  }

  function itemHTML(it, i, label, result) {
    const last = i === draft.items.length - 1;
    const head = `<div class="item-head"><span class="lbl big">${label}</span>
      ${it.kind === 'circuit'
        ? `<input class="grow name" data-k="name" value="${esc(it.name || '')}" placeholder="Formato: Ej. AMRAP 12 min / 3 rondas">`
        : `<input class="grow name" data-k="name" list="lib-names" value="${esc(it.name || '')}" placeholder="Nombre del ejercicio" autocomplete="off">`}
      <span class="item-tools">
        <button class="icon-btn sm" data-up title="Subir" ${i === 0 ? 'disabled' : ''}>↑</button>
        <button class="icon-btn sm" data-down title="Bajar" ${last ? 'disabled' : ''}>↓</button>
        <button class="icon-btn sm" data-rm title="Quitar">✕</button></span></div>`;
    const body = it.kind === 'circuit'
      ? `<label class="block"><span>Descripción del circuito</span><textarea data-k="notes" rows="4" placeholder="10 swings&#10;10 flexiones&#10;20 s plancha">${esc(it.notes || '')}</textarea></label>
         <label class="block"><span>Video (opcional)</span><input data-k="video_url" value="${esc(it.video_url || '')}" placeholder="Enlace de YouTube"></label>`
      : `<div class="presc">
          ${field('sets', 'Series', it.sets, '3')}${field('reps', 'Reps', it.reps, '10')}${field('load', 'Peso', it.load, '20 kg')}
          ${field('tempo', 'Tempo', it.tempo, '3010')}${field('rest', 'Descanso', it.rest, '90 s')}</div>
        <div class="video-row"><label class="grow"><span>Video de YouTube</span><input data-k="video_url" value="${esc(it.video_url || '')}" placeholder="Pega el enlace de YouTube"></label>
          ${it.name ? `<a class="btn sm ghost" target="_blank" rel="noopener" href="${esc(youtubeSearchUrl(it.name))}">Buscar en YouTube</a>` : ''}</div>
        <div class="video-prev">${videoHTML(it.video_url, 'Vista previa')}</div>
        <label class="block"><span>Indicaciones (las ve tal cual)</span><textarea data-k="notes" rows="2" placeholder="Ej: baja lento, espalda recta">${esc(it.notes || '')}</textarea></label>`;
    const resHTML = result && result.text ? `<div class="client-result"><b>Resultado del cliente:</b> ${esc(result.text)}</div>` : '';
    const link = !last ? `<button class="link-btn ${it.linked ? 'on' : ''}" data-link="${i}">${it.linked ? '🔗 En superserie con el siguiente · quitar' : '🔗 Unir en superserie con el siguiente'}</button>` : '';
    return `<div class="item ${it.kind} ${it.linked ? 'linked' : ''} ${i > 0 && draft.items[i - 1].linked ? 'linked-prev' : ''}" data-i="${i}">${head}${body}${resHTML}</div>${link}`;
  }

  function wire() {
    const on = (sel, ev, fn) => { const el = ed.querySelector(sel); if (el) el.addEventListener(ev, fn); };
    on('#w-date', 'change', (e) => { draft.date = e.target.value; dirty = true; });
    on('#w-title', 'input', (e) => { draft.title = e.target.value; dirty = true; });
    on('#w-warmup', 'input', (e) => { draft.warmup = e.target.value; dirty = true; });
    on('#w-cool', 'input', (e) => { draft.cooldown = e.target.value; dirty = true; });
    on('#add-ex', 'click', () => { draft.items.push({ id: uid(), kind: 'exercise', name: '', video_url: '', sets: '', reps: '', load: '', tempo: '', rest: '', notes: '', linked: false }); dirty = true; render(); focusLast(); });
    on('#add-circ', 'click', () => { draft.items.push({ id: uid(), kind: 'circuit', name: '', notes: '', video_url: '', linked: false }); dirty = true; render(); focusLast(); });

    ed.querySelectorAll('.item').forEach((el) => {
      const i = Number(el.dataset.i);
      const it = draft.items[i];
      el.querySelectorAll('[data-k]').forEach((inp) => {
        inp.addEventListener('input', () => { it[inp.dataset.k] = inp.value; dirty = true; });
      });
      const name = el.querySelector('input.name');
      name.addEventListener('change', () => {
        const hit = lib.get(norm(name.value));
        if (hit && it.kind === 'exercise') {
          it.name = hit.name;
          if (!it.video_url && hit.video_url) it.video_url = hit.video_url;
          if (!it.notes && hit.notes) it.notes = hit.notes;
        }
        render();
        const nx = ed.querySelector(`.item[data-i="${i}"] [data-k="sets"]`); if (nx) nx.focus();
      });
      const vid = el.querySelector('[data-k="video_url"]');
      if (vid && it.kind === 'exercise') vid.addEventListener('change', () => {
        const prev = el.querySelector('.video-prev'); prev.innerHTML = videoHTML(it.video_url, 'Vista previa'); wireVideos(prev);
      });
      el.querySelector('[data-up]').addEventListener('click', () => { swap(i, i - 1); });
      el.querySelector('[data-down]').addEventListener('click', () => { swap(i, i + 1); });
      el.querySelector('[data-rm]').addEventListener('click', () => {
        if (i > 0 && !it.linked) draft.items[i - 1].linked = false;
        draft.items.splice(i, 1); dirty = true; render();
      });
    });
    ed.querySelectorAll('[data-link]').forEach((b) => b.addEventListener('click', () => {
      const it = draft.items[Number(b.dataset.link)]; it.linked = !it.linked; dirty = true; render();
    }));
    wireVideos(ed);
  }
  function swap(a, b) {
    if (b < 0 || b >= draft.items.length) return;
    [draft.items[a], draft.items[b]] = [draft.items[b], draft.items[a]];
    draft.items[draft.items.length - 1].linked = false;
    dirty = true; render();
  }
  function focusLast() { const all = ed.querySelectorAll('input.name'); if (all.length) all[all.length - 1].focus(); }

  render();
  setTimeout(() => { const t = ed.querySelector('#w-title'); if (isNew && t) t.focus(); }, 50);

  m.el.querySelector('#save').addEventListener('click', async () => {
    if (!draft.date) { toast('Pon una fecha', 'err'); return; }
    draft.items = draft.items.filter((it) => (it.name || '').trim() || (it.notes || '').trim());
    if (draft.items.length) draft.items[draft.items.length - 1].linked = false;
    const btn = m.el.querySelector('#save'); btn.disabled = true; btn.textContent = 'Guardando…';
    try {
      // Ejercicios nuevos con video se guardan solos en tu biblioteca.
      for (const it of draft.items) {
        if (it.kind === 'exercise' && it.name.trim() && it.video_url && !lib.get(norm(it.name))) {
          try { const ex = await ctx.store.saveExercise({ name: it.name.trim(), video_url: it.video_url, notes: '' }); lib.set(norm(ex.name), ex); } catch { /* ya existe */ }
        }
      }
      await ctx.store.saveWorkout(draft);
      dirty = false; m.close(); toast('Entrenamiento guardado'); ctx.cache.exercises = null; ctx.rerender();
    } catch (err) { btn.disabled = false; btn.textContent = 'Guardar'; toast(err.message, 'err'); }
  });
  const del = m.el.querySelector('#del');
  if (del) del.addEventListener('click', async () => {
    if (!await confirmDialog('¿Eliminar este entrenamiento? No se puede deshacer.', 'Eliminar')) return;
    try { await ctx.store.deleteWorkout(draft.id); m.close(); toast('Eliminado'); ctx.rerender(); } catch (err) { toast(err.message, 'err'); }
  });
  const cp = m.el.querySelector('#cp');
  if (cp) cp.addEventListener('click', () => {
    clip.set({ type: 'workout', label: draft.title || 'Entrenamiento', data: cleanCopy(draft) });
    m.close(); toast('Copiado. Toca 📋 en el día donde lo quieras.'); ctx.rerender();
  });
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
        <span class="vid-dot ${e.video_url ? 'yes' : 'no'}" title="${e.video_url ? 'Tiene video' : 'Sin video'}">${e.video_url ? '▶' : '–'}</span>
        <span class="grow lib-name">${esc(e.name)}</span>
        ${!e.video_url ? `<a class="btn sm ghost" target="_blank" rel="noopener" href="${esc(youtubeSearchUrl(e.name))}">Buscar en YouTube</a>` : ''}
        <button class="btn sm" data-edit="${esc(e.id)}">Editar</button></div>`).join('') || '<p class="muted">No hay resultados.</p>');
    listEl.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => exerciseDialog(ctx, exercises.find((x) => x.id === b.dataset.edit))));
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
    try { await ctx.store.saveExercise({ ...ex, name: f.name.value.trim(), video_url: f.video_url.value.trim(), notes: f.notes.value }); m.close(); toast('Guardado'); ctx.rerender(); }
    catch (err) { toast(err.message, 'err'); }
  });
  const del = m.el.querySelector('#del');
  if (del) del.addEventListener('click', async () => {
    if (!await confirmDialog(`¿Eliminar "${ex.name}" de la biblioteca? Los entrenamientos ya creados no cambian.`, 'Eliminar')) return;
    try { await ctx.store.deleteExercise(ex.id); m.close(); toast('Eliminado'); ctx.rerender(); } catch (err) { toast(err.message, 'err'); }
  });
}

// =====================================================================
//  ACTIVIDAD (lo que hicieron tus clientes)
// =====================================================================
export async function renderActivity(ctx, view) {
  view.innerHTML = `<div class="page"><h1>Actividad</h1><div id="act"><p class="muted">Cargando…</p></div></div>`;
  const t = today();
  const [clients, done, recent, exercises] = await Promise.all([
    ctx.store.listClients(), ctx.store.recentCompleted(40), ctx.store.workoutsBetween(addDays(t, -7), addDays(t, -1)), ctx.store.listExercises(),
  ]);
  ctx.cache.clients = clients; ctx.cache.exercises = exercises;
  const name = (id) => { const c = clients.find((x) => x.id === id); return c ? (c.full_name || c.email) : 'Cliente'; };
  const missed = recent.filter((w) => !w.completed_at);
  const card = (w, kind) => `<button class="act-card ${kind}" data-id="${esc(w.id)}">
      <div class="act-top"><b>${esc(name(w.client_id))}</b><span class="muted">${kind === 'done' ? esc(fmtDateTime(w.completed_at)) : esc(fmtShort(w.date))}</span></div>
      <div>${esc(w.title || 'Entrenamiento')} · <span class="muted">${esc(fmtShort(w.date))}</span></div>
      ${w.client_comment ? `<div class="act-comment">💬 ${esc(w.client_comment)}</div>` : ''}</button>`;
  const el = view.querySelector('#act');
  el.innerHTML = `<h2 class="sec">Completados recientemente</h2>
    ${done.length ? done.map((w) => card(w, 'done')).join('') : '<p class="muted">Aún no hay entrenamientos completados.</p>'}
    <h2 class="sec">Sin registrar (últimos 7 días)</h2>
    ${missed.length ? missed.map((w) => card(w, 'missed')).join('') : '<p class="muted">Nada pendiente. 👌</p>'}`;
  const all = [...done, ...missed];
  el.querySelectorAll('.act-card').forEach((b) => b.addEventListener('click', () => openEditor(ctx, all.find((w) => w.id === b.dataset.id))));
}
