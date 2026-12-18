// Vistas del ENTRENADOR: clientes, área del cliente (calendario, comentarios,
// cumplimiento, fotos), biblioteca y actividad.
import {
  esc, uid, today, addDays, startOfWeek, daysBetween, fmtShort, fmtLong, fmtDateTime, dayNum, dayName, monthName,
  computeLabels, itemRx, parseSets, videoHTML, wireVideos, youtubeSearchUrl, norm, workoutStatus, MISS_REASONS,
  toast, openModal, confirmDialog, openVideoModal, icon, autoGrow, compressImage,
} from './util.js';

import { renderCalendar, threadHTML, wireThreads, firstName, NOTE_COLORS } from './calendar.js';
import { newGuestDialog, guestLinksDialog, quickShareDialog } from './guest-links.js';

// =====================================================================
//  LISTA DE CLIENTES
// =====================================================================
export async function renderClients(ctx, view, params = new URLSearchParams()) {
  const state = { tab: params.get('tab') === 'archivados' ? 'arch' : 'act', q: '', sort: 'name' };
  view.innerHTML = `<div class="page clients-page"><div class="page-head"><h1>Clientes</h1>
    <div class="row gap"><button class="btn primary" id="add-client">+ Agregar cliente</button><button class="btn" id="add-guest" title="Enlace sin usuario, por unos días">+ Invitado temporal</button><a class="btn ghost" href="#/importar">Importar desde TrueCoach</a></div></div>
    <div class="ctabs"><button data-ct="act">Activos <span class="cnt" id="n-act">·</span></button><button data-ct="arch">Archivados <span class="cnt" id="n-arch">·</span></button></div>
    <input class="search" id="cq" type="search" placeholder="Buscar clientes" autocomplete="off">
    <div id="client-list"><p class="muted">Cargando…</p></div></div>`;
  view.querySelector('#add-client').addEventListener('click', () => addClientDialog(ctx));
  view.querySelector('#add-guest').addEventListener('click', () => newGuestDialog(ctx));

  const t = today();
  const [clients, ws, activeLinks] = await Promise.all([ctx.store.listClients(), ctx.store.workoutsBetween(addDays(t, -90), addDays(t, 60)),
    ctx.store.listActiveGuestLinks ? ctx.store.listActiveGuestLinks().catch(() => []) : []]);
  ctx.cache.clients = clients;
  const linkOf = new Map(); // enlace de invitado activo más reciente de cada cliente
  for (const l of activeLinks) if (!linkOf.has(l.client_id)) linkOf.set(l.client_id, l);
  const byClient = new Map();
  for (const w of ws) { if (!byClient.has(w.client_id)) byClient.set(w.client_id, []); byClient.get(w.client_id).push(w); }
  const info = (c) => {
    const mine = (byClient.get(c.id) || []).filter((w) => w.kind !== 'rest');
    const rate = (n) => { const p = mine.filter((w) => w.date < t && w.date >= addDays(t, -n)); return p.length ? Math.round((p.filter((w) => w.completed_at).length / p.length) * 100) : null; };
    const next = mine.filter((w) => w.date >= t && !w.completed_at).sort((a, b) => (a.date < b.date ? -1 : 1))[0];
    return { r: [rate(7), rate(30), rate(90)], next: next ? next.date : null };
  };
  const dueChip = (d) => (!d ? '<span class="due-chip none">Sin programación</span>' : d === t ? '<span class="due-chip">Hoy</span>'
    : d === addDays(t, 1) ? '<span class="due-chip">Mañana</span>' : `<span class="due-chip later">${esc(fmtShort(d))}</span>`);
  const pct = (v) => `<b class="${v == null ? 'na' : v >= 70 ? 'good' : v >= 40 ? 'mid' : 'bad'}">${v == null ? '—' : v + '%'}</b>`;

  function draw() {
    const act = clients.filter((c) => c.active !== false); const arch = clients.filter((c) => c.active === false);
    view.querySelector('#n-act').textContent = act.length; view.querySelector('#n-arch').textContent = arch.length;
    view.querySelectorAll('[data-ct]').forEach((b) => b.classList.toggle('on', b.dataset.ct === state.tab));
    const q = norm(state.q);
    let rows = (state.tab === 'act' ? act : arch).filter((c) => !q || norm(c.full_name || c.email || '').includes(q)).map((c) => ({ c, ...info(c) }));
    const dir = state.sort.startsWith('-') ? -1 : 1; const key = state.sort.replace('-', '');
    rows.sort((a, b) => dir * (key === 'due' ? ((a.next || '9999') < (b.next || '9999') ? -1 : 1) : key === 'rate' ? ((a.r[1] ?? -1) - (b.r[1] ?? -1))
      : (a.c.full_name || '').localeCompare(b.c.full_name || '')));
    const arrow = (k) => (key === k ? (dir > 0 ? ' ▲' : ' ▼') : '');
    const list = view.querySelector('#client-list');
    if (!clients.length) { list.innerHTML = `<div class="empty"><p>Todavía no tienes clientes.</p><p>Toca <b>+ Agregar cliente</b> para crear su acceso.</p></div>`; return; }
    list.innerHTML = `<div class="ctable">
      <div class="crow cth"><button data-sort="name">Nombre${arrow('name')}</button><button data-sort="due">Próximo${arrow('due')}</button>
        <button data-sort="rate" title="Cumplimiento a 7, 30 y 90 días">Cumplimiento${arrow('rate')}<small>7 · 30 · 90 días</small></button><span>Acceso</span><span></span></div>
      ${rows.map(({ c, r, next }) => `<div class="crow" data-id="${esc(c.id)}">
        <a class="cname" href="#/cliente/${esc(c.id)}"><span class="avatar sm">${esc((c.full_name || c.email || '?').split(/\s+/).slice(0, 2).map((x) => x[0]).join('').toUpperCase())}</span>${esc(c.full_name || c.email)}</a>
        <span>${state.tab === 'act' ? dueChip(next) : '<span class="muted small">Archivado</span>'}</span>
        <span class="rates3">${r.map(pct).join('')}</span>
        <span class="acc-cell">${c.has_access === false ? (c.source === 'guest' ? '<span class="chip">Invitado</span>' : '<span class="chip">Sin acceso</span>') : '<span class="chip ok">Con acceso</span>'}${linkOf.has(c.id) ? `<button class="btn sm send-link" data-send title="Enviar o copiar su enlace de invitado (activo hasta el ${esc(fmtShort(linkOf.get(c.id).end_date))})">${icon('link', 14)} Enviar enlace</button>` : ''}</span>
        <span class="menu-wrap"><button class="icon-btn sm" data-more aria-label="Más opciones">⋯</button>
          <div class="pop-menu" hidden>${c.has_access === false ? '<button data-access>Dar acceso a la app</button>' : ''}<button data-guest>Enlace de invitado</button><button data-edit>Editar datos</button><button data-arch>${c.active === false ? 'Reactivar' : 'Archivar'}</button></div></span>
      </div>`).join('') || '<p class="muted pad">Sin resultados.</p>'}</div>`;
    list.querySelectorAll('[data-sort]').forEach((b) => b.addEventListener('click', () => { const k = b.dataset.sort; state.sort = state.sort === k ? '-' + k : k; draw(); }));
    list.querySelectorAll('.crow[data-id]').forEach((row) => {
      const c = clients.find((x) => x.id === row.dataset.id);
      const pop = row.querySelector('.pop-menu');
      row.querySelector('[data-more]').addEventListener('click', (e) => { e.stopPropagation(); const was = pop.hidden; view.querySelectorAll('.pop-menu').forEach((m) => { m.hidden = true; }); pop.hidden = !was; });
      row.querySelector('[data-edit]').addEventListener('click', () => editClientDialog(ctx, c));
      const acc = row.querySelector('[data-access]');
      if (acc) acc.addEventListener('click', () => giveAccessDialog(ctx, c));
      row.querySelector('[data-guest]').addEventListener('click', () => guestLinksDialog(ctx, c));
      const send = row.querySelector('[data-send]');
      if (send) send.addEventListener('click', () => quickShareDialog(ctx, c, linkOf.get(c.id)));
      row.querySelector('[data-arch]').addEventListener('click', async () => {
        try { const u = await ctx.store.updateProfile(c.id, { active: c.active === false }); Object.assign(c, u); toast(u.active ? 'Cliente reactivado' : 'Cliente archivado'); draw(); }
        catch (err) { toast(err.message, 'err'); }
      });
    });
  }
  view.querySelectorAll('[data-ct]').forEach((b) => b.addEventListener('click', () => { state.tab = b.dataset.ct; draw(); }));
  view.querySelector('#cq').addEventListener('input', (e) => { state.q = e.target.value; draw(); });
  view.addEventListener('click', (e) => { if (!e.target.closest('.menu-wrap')) view.querySelectorAll('.pop-menu').forEach((m) => { m.hidden = true; }); });
  draw();
}

// Mensaje con los datos de acceso, listo para copiar o enviar por WhatsApp.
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
    if (twin && !confirm(`Ya tienes a ${twin.full_name} importado sin acceso a la app.\n\nSi es la misma persona, cancela y usa "Dar acceso" en su ficha para que conserve su historial y sus notas.\n\n¿Crear un cliente nuevo de todas formas?`)) return;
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

// Cliente importado (sin acceso): crea su cuenta y conserva todo lo suyo.
function giveAccessDialog(ctx, client) {
  const pw = 'Real' + Math.floor(1000 + Math.random() * 9000);
  const m = openModal(`<div class="modal-head"><h2>Dar acceso a la app</h2><button class="icon-btn" data-close aria-label="Cerrar">✕</button></div>
    <form class="modal-body form" id="f">
      <p>${esc(client.full_name || '')} conservará sus entrenamientos, comentarios, fotos, notas privadas y programas asignados.</p>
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
      m.el.querySelector('#f').outerHTML = `<div class="modal-body"><p class="ok-text">✓ Listo, ${esc(name)} ya tiene acceso y conserva todo lo suyo.</p>${shareBox(msg)}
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
const TABS = [
  { key: 'comentarios', label: 'Comentarios', ic: 'msg', w: 420 },
  { key: 'cumplimiento', label: 'Cumplimiento', ic: 'chart', w: 600 },
  { key: 'notas', label: 'Notas', ic: 'note', w: 400 },
  { key: 'fotos', label: 'Equipo y fotos', ic: 'cam', w: 460 },
  { key: 'biblioteca', label: 'Biblioteca', ic: 'book', w: 520 },
];
const RAIL_KEY = 'realcoach-rail-open';
const initialsOf = (name) => (name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join('');

export async function renderClientArea(ctx, view, clientId, section, params) {
  view.innerHTML = `<div class="page wide"><p class="muted">Cargando…</p></div>`;
  const clients = ctx.cache.clients || await ctx.store.listClients();
  ctx.cache.clients = clients;
  const client = clients.find((c) => c.id === clientId);
  if (!client) { view.innerHTML = `<div class="page"><p>No encontré a este cliente.</p><a class="btn" href="#/">Volver</a></div>`; return; }
  const base = `#/cliente/${esc(clientId)}`;
  let tab = TABS.some((s) => s.key === (params.get('tab') || section)) ? (params.get('tab') || section) : '';
  let open = (() => { try { return localStorage.getItem(RAIL_KEY) === '1'; } catch { return false; } })();

  view.innerHTML = `<div class="client-area ${open ? 'rail-open' : ''}">
    <nav class="crail" aria-label="Menú del cliente">
      <div class="crail-head">
        <button class="crail-av" id="rail-av" title="${esc(client.full_name || '')}">${esc(initialsOf(client.full_name || client.email))}</button>
        <div class="crail-info">
          <div class="crail-name">${esc(client.full_name || client.email)}</div>
          <div id="rail-due"></div>
          <div class="crail-stats" id="rail-stats"><span class="muted small">…</span></div>
        </div>
      </div>
      <button class="crail-tab" id="rail-clients" title="Cambiar de cliente">${icon('users', 19)}<span>Clientes</span></button>
      <button class="crail-tab send" id="rail-send" title="Enviar enlace por WhatsApp" hidden>${icon('link', 19)}<span>Enviar enlace</span></button>
      <div class="crail-sep"></div>
      ${TABS.map((s) => `<button class="crail-tab ${s.key === tab ? 'on' : ''}" data-tab="${s.key}" title="${s.label}">${icon(s.ic, 19)}<span>${s.label}</span></button>`).join('')}
      <span class="grow"></span>
      ${client.has_access === false ? `<button class="crail-tab" id="give-access" title="Dar acceso a la app">${icon('users', 19)}<span>Dar acceso a la app</span></button>` : ''}
      <button class="crail-tab" id="guest-link" title="Enlace de invitado (sin usuario)">${icon('link', 19)}<span>Enlace de invitado</span></button>
      <button class="crail-tab" id="edit-client" title="Ajustes del cliente">${icon('gear', 19)}<span>Ajustes</span></button>
      <button class="crail-toggle" id="rail-toggle" title="${open ? 'Ocultar' : 'Mostrar'} etiquetas">${open ? '‹' : '›'}</button>
      <div class="rail-pop" id="rail-pop" hidden>
        <input class="rail-search" placeholder="Buscar cliente…" autocomplete="off">
        <div class="rail-list">${clients.filter((c) => c.active !== false).map((c) => `<a href="#/cliente/${esc(c.id)}" class="${c.id === clientId ? 'on' : ''}" data-n="${esc(norm(c.full_name || c.email))}">${esc(c.full_name || c.email)}</a>`).join('')}
          <a href="#/" class="muted">Ver todos los clientes</a></div>
      </div>
    </nav>
    <aside class="cpanel" id="cpanel" hidden></aside>
    <div class="client-main"><div id="cal"></div></div>
  </div>`;
  const area = view.querySelector('.client-area');
  const panel = view.querySelector('#cpanel');

  // Cabecera de la barra (como TrueCoach): próximo entreno, hechos y cumplimiento 7/30/90 días.
  (async () => {
    try {
      const t = today();
      const [ws, done] = await Promise.all([ctx.store.listWorkouts(clientId, addDays(t, -90), addDays(t, 120)), ctx.store.countCompleted ? ctx.store.countCompleted(clientId) : Promise.resolve(null)]);
      const next = ws.find((w) => w.date >= t && w.kind !== 'rest' && !w.completed_at);
      const rate = (n) => { const p = ws.filter((w) => w.kind !== 'rest' && w.date < t && w.date >= addDays(t, -n)); return p.length ? Math.round((p.filter((w) => w.completed_at).length / p.length) * 100) : null; };
      const due = !next ? '<span class="due none">Sin programación</span>' : next.date === t ? '<span class="due">Hoy</span>'
        : next.date === addDays(t, 1) ? '<span class="due">Mañana</span>' : `<span class="due later">${esc(fmtShort(next.date))}</span>`;
      view.querySelector('#rail-due').innerHTML = due;
      view.querySelector('#rail-stats').innerHTML = `${done != null ? `<div>${icon('check', 14)} ${done.toLocaleString('es')} entrenamientos hechos</div>` : ''}
        <div class="rates" title="Cumplimiento: 7 · 30 · 90 días">${icon('chart', 14)} ${[7, 30, 90].map((n) => { const r = rate(n); return `<b class="${r == null ? '' : r >= 70 ? 'good' : r >= 40 ? 'mid' : 'bad'}">${r == null ? '—' : r + '%'}</b>`; }).join(' ')}</div>
        ${client.has_access === false ? '<div class="chip">Sin acceso a la app</div>' : ''}`;
    } catch { /* la cabecera es informativa */ }
  })();

  const setTab = async (key) => {
    tab = key;
    view.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === key));
    const q = new URLSearchParams(params); if (key) q.set('tab', key); else q.delete('tab');
    const qs = q.toString();
    history.replaceState(null, '', `${base}${qs ? '?' + qs : ''}`);
    if (!key) { panel.hidden = true; panel.innerHTML = ''; area.classList.remove('has-panel'); return; }
    const def = TABS.find((s) => s.key === key);
    area.classList.add('has-panel'); area.style.setProperty('--panel-w', def.w + 'px');
    panel.hidden = false;
    panel.innerHTML = `<div class="cpanel-head"><h2>${def.label}</h2><button class="icon-btn" data-pclose aria-label="Cerrar">✕</button></div><div class="cpanel-body" id="pbody"><p class="muted">Cargando…</p></div>`;
    panel.querySelector('[data-pclose]').addEventListener('click', () => setTab(''));
    const el = panel.querySelector('#pbody');
    try {
      if (key === 'comentarios') await renderCommentsSection(ctx, el, client);
      else if (key === 'cumplimiento') await renderCompliance(ctx, el, client, params);
      else if (key === 'fotos') await renderPhotos(ctx, el, client);
      else if (key === 'notas') await renderNotesPanel(ctx, el, client);
      else if (key === 'biblioteca') await renderLibrary(ctx, el);
    } catch (err) { el.innerHTML = `<p class="err-text">${esc(err.message)}</p>`; }
  };
  view.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => setTab(tab === b.dataset.tab ? '' : b.dataset.tab)));
  const toggle = () => {
    open = !open; area.classList.toggle('rail-open', open);
    try { localStorage.setItem(RAIL_KEY, open ? '1' : '0'); } catch { /* */ }
    const tb = view.querySelector('#rail-toggle'); tb.textContent = open ? '‹' : '›'; tb.title = `${open ? 'Ocultar' : 'Mostrar'} etiquetas`;
  };
  view.querySelector('#rail-toggle').addEventListener('click', toggle);
  view.querySelector('#rail-av').addEventListener('click', toggle);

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
  view.querySelector('#guest-link').addEventListener('click', () => guestLinksDialog(ctx, client));
  // Si tiene un enlace de invitado activo, botón fijo para reenviarlo en cualquier momento.
  if (ctx.store.listActiveGuestLinks) ctx.store.listActiveGuestLinks().then((ls) => {
    const l = ls.find((x) => x.client_id === client.id); const b = view.querySelector('#rail-send');
    if (!l || !b) return;
    b.title = `Enviar o copiar su enlace (activo hasta el ${fmtShort(l.end_date)})`; b.hidden = false;
    b.addEventListener('click', () => quickShareDialog(ctx, client, l));
  }).catch(() => {});
  const ga = view.querySelector('#give-access');
  if (ga) ga.addEventListener('click', () => giveAccessDialog(ctx, client));

  // Atajos de la barra lateral (como TrueCoach: n = notas, m = cumplimiento, c = comentarios)
  const onKey = (e) => {
    if (!document.body.contains(area)) { document.removeEventListener('keydown', onKey); return; }
    if (e.ctrlKey || e.metaKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName || '') || document.querySelector('.modal-wrap')) return;
    const k = { n: 'notas', m: 'cumplimiento', c: 'comentarios' }[e.key];
    if (k) { e.preventDefault(); setTab(tab === k ? '' : k); }
  };
  document.addEventListener('keydown', onKey);

  if (tab) setTab(tab);
  await renderCalendar(ctx, view.querySelector('#cal'), client, params);
}

// =====================================================================
//  NOTAS PRIVADAS (como "Notes" de TrueCoach: solo las ves tú)
// =====================================================================
async function renderNotesPanel(ctx, root, client) {
  let notes = await ctx.store.listNotes(client.id);
  let q = '';
  const draw = () => {
    const list = notes.filter((n) => !q || norm(n.body).includes(norm(q))).sort((a, b) => (a.due < b.due ? 1 : -1));
    root.innerHTML = `<p class="muted small">ⓘ Solo las ves tú. La nota aparece como marcador en ese día del calendario.</p>
      <div class="row gap notes-top"><input type="search" id="nq" placeholder="Buscar notas" value="${esc(q)}"><button class="btn sm primary" id="nadd">Agregar nota</button></div>
      <div class="notes">${list.map((n) => `<div class="note-card" data-id="${esc(n.id)}">
        <div class="note-head"><span>${esc(fmtShort(n.due))}${n.due.slice(0, 4) !== today().slice(0, 4) ? ' ' + n.due.slice(0, 4) : ''}</span><span class="flag c-${esc(n.color || 'green')}">${icon('bookmark', 14)}</span><span class="spacer"></span>
          <button class="tc-ico" data-edit title="Editar">${icon('edit', 15)}</button><button class="tc-ico" data-del title="Eliminar">${icon('trash', 15)}</button></div>
        <div class="note-body pre">${esc(n.body)}</div></div>`).join('') || '<p class="muted">Sin notas.</p>'}</div>`;
    root.querySelector('#nq').addEventListener('input', (e) => { q = e.target.value; const pos = e.target.selectionStart; draw(); const i = root.querySelector('#nq'); i.focus(); i.setSelectionRange(pos, pos); });
    root.querySelector('#nadd').addEventListener('click', () => edit(null));
    root.querySelectorAll('.note-card').forEach((c) => {
      const n = notes.find((x) => x.id === c.dataset.id);
      c.querySelector('[data-edit]').addEventListener('click', () => edit(n));
      c.querySelector('[data-del]').addEventListener('click', async () => {
        if (!await confirmDialog('¿Eliminar esta nota?', 'Eliminar')) return;
        try { await ctx.store.deleteNote(n.id); notes = notes.filter((x) => x.id !== n.id); changed(); } catch (err) { toast(err.message, 'err'); }
      });
    });
  };
  const changed = () => { draw(); window.dispatchEvent(new CustomEvent('rc-notes', { detail: { clientId: client.id, notes, from: 'panel' } })); };
  const edit = (n) => {
    const m = openModal(`<div class="modal-head"><h2>${n ? 'Editar nota' : 'Nueva nota'}</h2><button class="icon-btn" data-close aria-label="Cerrar">✕</button></div>
      <form class="modal-body form" id="f"><label>Fecha<input type="date" name="due" required value="${esc(n ? n.due : today())}"></label>
        <label>Nota<textarea name="body" rows="4" required>${esc(n ? n.body : '')}</textarea></label>
        <div class="note-colors">${Object.entries(NOTE_COLORS).map(([k, v]) => `<label class="nc c-${k}" title="${v}"><input type="radio" name="color" value="${k}" ${(n ? n.color : 'green') === k ? 'checked' : ''}><span></span></label>`).join('')}</div>
        <div class="modal-foot"><button type="button" class="btn ghost" data-close>Cancelar</button><button class="btn primary">Guardar</button></div></form>`);
    m.el.querySelector('#f').addEventListener('submit', async (e) => {
      e.preventDefault(); const f = e.target;
      try {
        const s = await ctx.store.saveNote({ ...(n ? { id: n.id } : {}), client_id: client.id, due: f.due.value, body: f.body.value.trim(), color: f.color.value });
        notes = notes.filter((x) => x.id !== s.id).concat(s); m.close(); changed();
      } catch (err) { toast(err.message, 'err'); }
    });
  };
  const onExt = (e) => {
    if (!document.body.contains(root)) { window.removeEventListener('rc-notes', onExt); return; }
    if (e.detail.clientId === client.id && e.detail.from !== 'panel') { notes = e.detail.notes; draw(); }
  };
  window.addEventListener('rc-notes', onExt);
  draw();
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
