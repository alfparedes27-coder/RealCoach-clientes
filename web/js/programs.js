// PROGRAMAS reutilizables — copia de "Programs" de TrueCoach:
// lista (días, nombre, etiquetas, activos, Asignar a cliente, ⋯),
// y cada programa con la misma parrilla del calendario (Semana N / Día N).
import { esc, today, addDays, fmtShort, norm, toast, openModal, confirmDialog, icon } from './util.js';
import { renderCalendar } from './calendar.js';

const daysOf = (p) => Math.max(0, ...(p.program_workouts || []).map((w) => w.day));
const activeOf = (p, t = today()) => (p.program_assignments || []).filter((a) => a.end_date >= t);
const nextMonday = () => { const t = today(); const dow = (new Date(t + 'T12:00:00').getDay() + 6) % 7; return addDays(t, 7 - dow); };
const initials = (name) => (name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join('');

// =====================================================================
//  LISTA DE PROGRAMAS
// =====================================================================
export async function renderPrograms(ctx, view, params) {
  const state = { q: params.get('q') || '', tag: params.get('tag') || '', sort: params.get('sort') || 'name' };
  view.innerHTML = `<div class="page programs">
    <div class="page-head"><h1>Programas</h1>
      <div class="row gap"><button class="btn primary" id="new-prog">+ Crear programa</button>
        <button class="btn ghost" id="tags-btn">Etiquetas</button></div></div>
    <div class="prog-search"><input id="prog-q" type="search" placeholder="Buscar" value="${esc(state.q)}">
      <select id="prog-tag" aria-label="Filtrar por etiqueta"><option value="">Todas las etiquetas</option></select></div>
    <div id="prog-list"><p class="muted">Cargando…</p></div></div>`;

  let programs = await ctx.store.listPrograms();
  const tagSel = view.querySelector('#prog-tag');
  const allTags = () => [...new Set(programs.flatMap((p) => p.tags || []))].sort((a, b) => a.localeCompare(b));
  const fillTags = () => {
    tagSel.innerHTML = '<option value="">Todas las etiquetas</option>' + allTags().map((g) => `<option ${g === state.tag ? 'selected' : ''}>${esc(g)}</option>`).join('');
  };

  function draw() {
    const list = view.querySelector('#prog-list');
    let rows = programs.filter((p) => (!state.q || norm(p.name + ' ' + (p.description || '')).includes(norm(state.q)))
      && (!state.tag || (p.tags || []).includes(state.tag)));
    const dir = state.sort.startsWith('-') ? -1 : 1;
    const key = state.sort.replace('-', '');
    rows.sort((a, b) => dir * (key === 'days' ? daysOf(a) - daysOf(b) : key === 'active' ? activeOf(a).length - activeOf(b).length
      : a.name.localeCompare(b.name, 'es', { numeric: true })));
    const arrow = (k) => (key === k ? (dir > 0 ? ' ▲' : ' ▼') : '');
    if (!programs.length) {
      list.innerHTML = `<div class="empty"><p>Todavía no tienes programas.</p><p>Toca <b>+ Crear programa</b>, o pasa tus fases de TrueCoach desde <a href="#/importar">Importar</a>.</p></div>`;
      return;
    }
    list.innerHTML = `<div class="prog-table">
      <div class="prog-row prog-th"><button data-sort="days">Días${arrow('days')}</button><button data-sort="name">Nombre${arrow('name')}</button>
        <button data-sort="active">Activo${arrow('active')}</button><span></span></div>
      ${rows.map((p) => {
        const act = activeOf(p).length;
        return `<div class="prog-row" data-id="${esc(p.id)}">
          <span class="prog-days" title="${daysOf(p)} días">${icon('cal', 22)}<b>${daysOf(p)}</b></span>
          <div class="prog-main"><a class="prog-name" href="#/programa/${esc(p.id)}">${esc(p.name)}</a>
            ${p.description ? `<div class="prog-desc">${esc(p.description)}</div>` : ''}
            <div class="prog-tags">${(p.tags || []).map((g) => `<span class="tag">${esc(g)}<button data-untag="${esc(g)}" title="Quitar etiqueta">✕</button></span>`).join('')}
              <button class="linkish small" data-addtag>⊕ Añadir etiqueta</button></div></div>
          <span class="prog-active">${act ? `${act} cliente${act === 1 ? '' : 's'}` : '<span class="muted">0 clientes</span>'}</span>
          <span class="prog-actions"><button class="btn sm" data-assign>➤ Asignar a cliente</button>
            <span class="menu-wrap"><button class="icon-btn sm" data-more aria-label="Más opciones">⋯</button>
              <div class="pop-menu" hidden><button data-edit>Editar programa</button><button data-dup>Duplicar programa</button><button data-del class="danger">Eliminar programa</button></div></span></span>
        </div>`;
      }).join('')}</div>`;
    wire(list);
  }

  function wire(list) {
    list.querySelectorAll('[data-sort]').forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.sort; state.sort = state.sort === k ? '-' + k : k; draw();
    }));
    list.querySelectorAll('.prog-row[data-id]').forEach((row) => {
      const p = programs.find((x) => x.id === row.dataset.id);
      row.querySelector('[data-assign]').addEventListener('click', () => assignDialog(ctx, p, refresh));
      const pop = row.querySelector('.pop-menu');
      row.querySelector('[data-more]').addEventListener('click', (e) => {
        e.stopPropagation(); const was = pop.hidden; closeMenus(); pop.hidden = !was;
      });
      row.querySelector('[data-edit]').addEventListener('click', () => { location.hash = `#/programa/${p.id}`; });
      row.querySelector('[data-dup]').addEventListener('click', async () => {
        try { const c = await ctx.store.duplicateProgram(p.id, `${p.name} (copia)`); toast('Programa duplicado'); location.hash = `#/programa/${c.id}`; }
        catch (err) { toast(err.message, 'err'); }
      });
      row.querySelector('[data-del]').addEventListener('click', async () => {
        if (!await confirmDialog(`¿Eliminar el programa "${p.name}"? Lo que ya asignaste a tus clientes se queda en sus calendarios.`, 'Eliminar')) return;
        try { await ctx.store.deleteProgram(p.id); programs = programs.filter((x) => x.id !== p.id); toast('Programa eliminado'); fillTags(); draw(); }
        catch (err) { toast(err.message, 'err'); }
      });
      row.querySelectorAll('[data-untag]').forEach((b) => b.addEventListener('click', async () => {
        await setTags(p, (p.tags || []).filter((g) => g !== b.dataset.untag));
      }));
      row.querySelector('[data-addtag]').addEventListener('click', (e) => tagPicker(e.currentTarget, p));
    });
  }

  async function setTags(p, tags) {
    try { const s = await ctx.store.saveProgram({ id: p.id, tags }); p.tags = s.tags; fillTags(); draw(); }
    catch (err) { toast(err.message, 'err'); }
  }
  function tagPicker(anchor, p) {
    const box = document.createElement('span');
    box.className = 'tag-input';
    box.innerHTML = `<input list="tag-opts" placeholder="Etiqueta" maxlength="40"><datalist id="tag-opts">${allTags().filter((g) => !(p.tags || []).includes(g)).map((g) => `<option value="${esc(g)}">`).join('')}</datalist>`;
    anchor.replaceWith(box);
    const inp = box.querySelector('input'); inp.focus();
    const done = async () => { const v = inp.value.trim(); if (v && !(p.tags || []).includes(v)) await setTags(p, [...(p.tags || []), v]); else draw(); };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } if (e.key === 'Escape') { inp.value = ''; inp.blur(); } });
    inp.addEventListener('blur', done, { once: true });
  }
  async function refresh() { programs = await ctx.store.listPrograms(); fillTags(); draw(); }

  const closeMenus = () => view.querySelectorAll('.pop-menu').forEach((m) => { m.hidden = true; });
  view.addEventListener('click', (e) => { if (!e.target.closest('.menu-wrap')) closeMenus(); });
  view.querySelector('#prog-q').addEventListener('input', (e) => { state.q = e.target.value; draw(); });
  tagSel.addEventListener('change', () => { state.tag = tagSel.value; draw(); });
  view.querySelector('#new-prog').addEventListener('click', () => programInfoDialog(ctx, null, (p) => { location.hash = `#/programa/${p.id}`; }));
  view.querySelector('#tags-btn').addEventListener('click', () => manageTagsDialog(ctx, programs, refresh));
  fillTags(); draw();
}

// ---------- Crear / editar nombre y descripción ----------
function programInfoDialog(ctx, program, onSaved) {
  const isNew = !program;
  const m = openModal(`<div class="modal-head"><h2>${isNew ? 'Crear programa' : 'Editar programa'}</h2><button class="icon-btn" data-close aria-label="Cerrar">✕</button></div>
    <form class="modal-body form" id="f">
      <label>Nombre del programa<input name="name" required maxlength="200" value="${esc(program ? program.name : '')}"></label>
      <label>Descripción <span class="muted">(opcional)</span><textarea name="description" rows="3" placeholder="Escribe una descripción">${esc(program ? program.description || '' : '')}</textarea></label>
      <div class="modal-foot">${isNew ? '' : '<button type="button" class="btn danger ghost" data-delete>Eliminar</button><span class="spacer"></span>'}
        <button type="button" class="btn ghost" data-close>Cancelar</button><button class="btn primary">${isNew ? 'Crear programa' : 'Guardar'}</button></div>
    </form>`);
  m.el.querySelector('#f').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));
    try {
      const p = await ctx.store.saveProgram({ ...(program ? { id: program.id } : { weeks: 1, tags: [] }), name: fd.name.trim(), description: fd.description.trim() || null });
      m.close(); onSaved(p);
    } catch (err) { toast(err.message, 'err'); }
  });
  const del = m.el.querySelector('[data-delete]');
  if (del) del.addEventListener('click', async () => {
    if (!await confirmDialog(`¿Eliminar el programa "${program.name}"? Lo que ya asignaste a tus clientes se queda en sus calendarios.`, 'Eliminar')) return;
    try { await ctx.store.deleteProgram(program.id); m.close(); toast('Programa eliminado'); location.hash = '#/programas'; }
    catch (err) { toast(err.message, 'err'); }
  });
}

// ---------- Etiquetas: renombrar o borrar en todos los programas ----------
function manageTagsDialog(ctx, programs, onDone) {
  const tags = [...new Set(programs.flatMap((p) => p.tags || []))].sort((a, b) => a.localeCompare(b));
  const m = openModal(`<div class="modal-head"><h2>Etiquetas</h2><button class="icon-btn" data-close aria-label="Cerrar">✕</button></div>
    <div class="modal-body">${tags.length ? `<div class="tag-admin">${tags.map((g) => `<div class="row gap" data-tag="${esc(g)}">
        <input value="${esc(g)}" maxlength="40"><span class="muted small">${programs.filter((p) => (p.tags || []).includes(g)).length} programas</span>
        <button class="btn sm" data-ren>Renombrar</button><button class="btn sm ghost danger" data-rm>Borrar</button></div>`).join('')}</div>`
      : '<p class="muted">Aún no tienes etiquetas. Agrégalas desde la lista con "⊕ Añadir etiqueta".</p>'}</div>
    <div class="modal-foot"><button class="btn primary" data-close>Listo</button></div>`, { onClose: onDone });
  m.el.querySelectorAll('[data-tag]').forEach((row) => {
    const g = row.dataset.tag;
    const apply = async (to) => {
      try {
        for (const p of programs.filter((x) => (x.tags || []).includes(g))) {
          const next = [...new Set((p.tags || []).map((x) => (x === g ? to : x)).filter(Boolean))];
          await ctx.store.saveProgram({ id: p.id, tags: next }); p.tags = next;
        }
        toast(to ? 'Etiqueta renombrada' : 'Etiqueta borrada'); m.close();
      } catch (err) { toast(err.message, 'err'); }
    };
    row.querySelector('[data-ren]').addEventListener('click', () => { const v = row.querySelector('input').value.trim(); if (v && v !== g) apply(v); });
    row.querySelector('[data-rm]').addEventListener('click', async () => { if (await confirmDialog(`¿Borrar la etiqueta "${g}" de todos los programas?`, 'Borrar')) apply(null); });
  });
}

// ---------- Asignar a cliente(s) ----------
async function assignDialog(ctx, program, onDone) {
  const clients = ctx.cache.clients || await ctx.store.listClients();
  ctx.cache.clients = clients;
  const maxDay = Math.max(1, daysOf(program) || (program.weeks || 1) * 7);
  const selected = new Set();
  const m = openModal(`<div class="modal-head"><div><h2>Asignar programa</h2><div class="muted small">${esc(program.name)}</div></div>
      <button class="icon-btn" data-close aria-label="Cerrar">✕</button></div>
    <div class="modal-body assign">
      <div class="assign-left"><input id="as-q" type="search" placeholder="Buscar clientes…"><div id="as-list" class="as-list"></div></div>
      <div class="assign-right form">
        <label>Clientes elegidos<div id="as-sel" class="as-sel muted small">Ningún cliente elegido</div></label>
        <label>Fecha de inicio<input id="as-date" type="date" value="${nextMonday()}"></label>
        <label>Empezar en<select id="as-day">${Array.from({ length: maxDay }, (_, i) => `<option value="${i + 1}">Día ${i + 1}</option>`).join('')}</select></label>
        <p class="muted small" id="as-note"></p>
      </div>
    </div>
    <div class="modal-foot"><button class="btn ghost" data-close>Cancelar</button><button class="btn primary" id="as-go" disabled>Asignar programa</button></div>`, { wide: true });
  const el = m.el;
  const q = el.querySelector('#as-q');
  const drawList = () => {
    const f = norm(q.value);
    const group = (title, arr) => (arr.length ? `<div class="as-group">${title}</div>` + arr.map((c) => `<button class="as-client ${selected.has(c.id) ? 'on' : ''}" data-c="${esc(c.id)}">
      <span class="avatar sm">${esc(initials(c.full_name))}</span><span class="grow">${esc(c.full_name || c.email)}</span><span class="as-plus">${selected.has(c.id) ? '✓' : '⊕'}</span></button>`).join('') : '');
    const vis = clients.filter((c) => !f || norm(c.full_name || c.email || '').includes(f));
    el.querySelector('#as-list').innerHTML = group('CLIENTES ACTIVOS', vis.filter((c) => c.active !== false)) + group('ARCHIVADOS', vis.filter((c) => c.active === false))
      || '<p class="muted small">Sin resultados</p>';
    el.querySelectorAll('[data-c]').forEach((b) => b.addEventListener('click', () => { const id = b.dataset.c; if (selected.has(id)) selected.delete(id); else selected.add(id); drawList(); drawSel(); }));
  };
  const drawSel = () => {
    const box = el.querySelector('#as-sel');
    box.innerHTML = selected.size ? [...selected].map((id) => `<span class="tag">${esc((clients.find((c) => c.id === id) || {}).full_name || '')}</span>`).join(' ') : 'Ningún cliente elegido';
    box.classList.toggle('muted', !selected.size);
    el.querySelector('#as-go').disabled = !selected.size;
    note();
  };
  const note = () => {
    const d = el.querySelector('#as-date').value; const sd = Number(el.querySelector('#as-day').value);
    el.querySelector('#as-note').textContent = d ? `El día ${sd} cae el ${fmtShort(d)}; el programa termina el ${fmtShort(addDays(d, maxDay - sd))}.` : '';
  };
  q.addEventListener('input', drawList);
  el.querySelector('#as-date').addEventListener('change', note);
  el.querySelector('#as-day').addEventListener('change', note);
  el.querySelector('#as-go').addEventListener('click', async (e) => {
    const date = el.querySelector('#as-date').value; const sd = Number(el.querySelector('#as-day').value);
    if (!date) { toast('Elige la fecha de inicio', 'err'); return; }
    e.target.disabled = true; e.target.textContent = 'Asignando…';
    try {
      for (const id of selected) await ctx.store.assignProgram(program.id, id, date, sd);
      toast(`Programa asignado a ${selected.size} cliente${selected.size === 1 ? '' : 's'}`); m.close(); if (onDone) onDone();
    } catch (err) { e.target.disabled = false; e.target.textContent = 'Asignar programa'; toast(err.message, 'err'); }
  });
  drawList(); drawSel();
}

// ---------- Gestionar asignaciones ----------
async function assignmentsDialog(ctx, program, onDone) {
  const list = await ctx.store.listAssignments(program.id);
  const t = today();
  const m = openModal(`<div class="modal-head"><h2>Asignaciones</h2><button class="icon-btn" data-close aria-label="Cerrar">✕</button></div>
    <div class="modal-body">${list.length ? `<div class="as-rows">${list.map((a) => `<div class="as-row" data-a="${esc(a.id)}">
        <span class="avatar sm">${esc(initials(a.profiles && a.profiles.full_name))}</span>
        <div class="grow"><a href="#/cliente/${esc(a.client_id)}?d=${a.start_date}"><b>${esc((a.profiles && a.profiles.full_name) || 'Cliente')}</b></a>
          <div class="muted small">Desde el día ${a.start_day} · ${fmtShort(a.start_date)} → ${fmtShort(a.end_date)} ${a.end_date >= t ? '<span class="chip">Activo</span>' : '<span class="chip">Terminado</span>'}</div></div>
        ${a.end_date >= t ? '<button class="btn sm ghost danger" data-un>Quitar</button>' : ''}</div>`).join('')}</div>`
      : '<p class="muted">Este programa no está asignado a nadie.</p>'}
      <p class="muted small">"Quitar" borra del calendario del cliente los entrenamientos de este programa que aún no pasan y no están registrados. Lo ya hecho se queda.</p></div>
    <div class="modal-foot"><button class="btn primary" data-close>Listo</button></div>`, { onClose: onDone });
  m.el.querySelectorAll('[data-un]').forEach((b) => b.addEventListener('click', async () => {
    if (!await confirmDialog('¿Quitar este programa del calendario del cliente? Se borran los entrenamientos futuros sin registrar.', 'Quitar')) return;
    try { const n = await ctx.store.unassignProgram(b.closest('[data-a]').dataset.a); toast(`Quitado (${n} entrenamientos borrados)`); m.close(); }
    catch (err) { toast(err.message, 'err'); }
  }));
}

// =====================================================================
//  UN PROGRAMA (misma parrilla del calendario: Semana N · Día N)
// =====================================================================
export async function renderProgram(ctx, view, id, params) {
  const program = await ctx.store.getProgram(id);
  if (!program) { view.innerHTML = '<div class="page"><p>Ese programa no existe.</p><a href="#/programas">← Programas</a></div>'; return; }
  const trunc = (() => { try { return localStorage.getItem('rc-truncate') === '1'; } catch { return false; } })();
  view.innerHTML = `<div class="page wide program-page">
    <a class="back" href="#/programas">← Volver a Programas</a>
    <div class="prog-top">
      <div class="prog-assign-box"><div class="lbl">Asignaciones activas (<span id="n-act">…</span>)</div><div id="act-av" class="av-row"></div>
        <button class="btn sm ghost" id="manage">Gestionar asignaciones</button></div>
      <div class="prog-assign-box"><div class="lbl">Terminados recientemente (<span id="n-done">…</span>)</div><div id="done-av" class="av-row"></div></div>
      <label class="sync" title="Si está activo, cuando cambias un entrenamiento aquí también cambia en los clientes que tienen este programa (solo lo que aún no hicieron).">
        <input type="checkbox" id="sync" ${program.sync_enabled ? 'checked' : ''}><span>Sincronizar cambios del programa</span></label>
      <button class="btn primary" id="assign">➤ Asignar a cliente</button>
    </div>
    <section class="prog-card">
      <div class="prog-card-head"><h1 id="p-name">${esc(program.name)}</h1><button class="btn sm ghost" id="edit-info">✎ Editar info</button></div>
      ${program.description ? `<p class="muted">${esc(program.description)}</p>` : ''}
      <div class="prog-sub"><h3>Entrenamientos</h3><label class="switch"><span>Resumir</span><input type="checkbox" id="trunc" ${trunc ? 'checked' : ''}></label></div>
      <div id="prog-grid" class="${trunc ? 'truncate' : ''}"></div>
    </section></div>`;

  const loadAssign = async () => {
    const list = await ctx.store.listAssignments(id);
    const t = today(); const since = addDays(t, -30);
    const act = list.filter((a) => a.end_date >= t);
    const done = list.filter((a) => a.end_date < t && a.end_date >= since);
    const av = (arr) => arr.map((a) => `<a class="avatar sm" href="#/cliente/${esc(a.client_id)}" title="${esc(a.profiles && a.profiles.full_name)}">${esc(initials(a.profiles && a.profiles.full_name))}</a>`).join('');
    view.querySelector('#n-act').textContent = act.length; view.querySelector('#act-av').innerHTML = av(act);
    view.querySelector('#n-done').textContent = done.length; view.querySelector('#done-av').innerHTML = av(done);
  };
  view.querySelector('#manage').addEventListener('click', () => assignmentsDialog(ctx, program, loadAssign));
  view.querySelector('#edit-info').addEventListener('click', () => programInfoDialog(ctx, program, () => ctx.rerender()));
  view.querySelector('#sync').addEventListener('change', async (e) => {
    try { const s = await ctx.store.saveProgram({ id, sync_enabled: e.target.checked }); program.sync_enabled = s.sync_enabled; toast(s.sync_enabled ? 'Sincronización activada' : 'Sincronización desactivada'); }
    catch (err) { e.target.checked = !e.target.checked; toast(err.message, 'err'); }
  });
  view.querySelector('#trunc').addEventListener('change', (e) => {
    view.querySelector('#prog-grid').classList.toggle('truncate', e.target.checked);
    try { localStorage.setItem('rc-truncate', e.target.checked ? '1' : '0'); } catch { /* */ }
  });
  loadAssign();
  // Para "Empezar en Día N" del diálogo: cuántos días tiene el programa.
  const refreshDays = async () => { program.program_workouts = (await ctx.store.listProgramWorkouts(id)).map((w) => ({ day: w.day })); };
  await refreshDays();
  view.querySelector('#assign').addEventListener('click', () => assignDialog(ctx, program, loadAssign));
  await renderCalendar(ctx, view.querySelector('#prog-grid'), null, params, { program, onChange: refreshDays });
}
