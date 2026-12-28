// CALENDARIO tipo TrueCoach: parrilla de 7 columnas con desplazamiento continuo,
// tira superior de cada día (⊕ · nota · número), burbuja de acciones al pasar
// el cursor por un día vacío, casillas para seleccionar y barra de acciones,
// edición dentro de la celda y atajos de teclado.
// La misma parrilla se usa para un programa (P = { program }): ahí el
// "día N" se dibuja como una fecha ficticia que empieza un lunes (2001-01-01).
import {
  esc, uid, today, toDateStr, addDays, startOfWeek, daysBetween, fmtShort, fmtDateTime, dayNum, monthName,
  cap, computeLabels, itemRx, videoInfo, norm, matcher, workoutStatus, MISS_REASONS,
  toast, openModal, modalHead, confirmDialog, openVideoModal, icon, autoGrow, listenWhile,
} from './util.js';
import { resultText, asksWeights, parseSets, dumbbells } from './weights.js';
import { ls } from './ls.js';
import { tr } from './i18n.js';
import { exerciseDialog } from './exercise-dialog.js';

const CLIP_KEY = 'realcoach-clipboard';
const PREF_KEY = 'realcoach-cal-prefs';
const DAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const PROG_BASE = '2001-01-01';
const NOTE_COLORS = { red: 'Rojo', orange: 'Naranja', yellow: 'Amarillo', green: 'Verde', blue: 'Azul', purple: 'Morado' };

// ---------- Portapapeles (copiar / cortar / pegar, también entre clientes) ----------
const clip = {
  get() { try { return JSON.parse(ls.get(CLIP_KEY)); } catch { return null; } },
  set(v) { ls.set(CLIP_KEY, JSON.stringify(v)); },
  clear() { ls.del(CLIP_KEY); },
};
const PREFS = { size: '', truncate: false, results: true, comments: true };
const loadPrefs = () => { try { return { ...PREFS, ...JSON.parse(ls.get(PREF_KEY)) }; } catch { return { ...PREFS }; } };
const savePrefs = (p) => ls.set(PREF_KEY, JSON.stringify(p));

function normItem(it) {
  return { id: it.id || uid(), kind: it.kind || 'exercise', name: it.name || '', video_url: it.video_url || '', rx: itemRx(it), linked: !!it.linked,
    ...(typeof it.weights === 'boolean' && { weights: it.weights }),
    ...([0, 1, 2].includes(it.db) && { db: it.db }),
    ...(it.kind === 'circuit' && { videos: it.videos || [] }) };
}
const cleanCopy = (w) => ({
  kind: w.kind || 'workout', title: w.title || '', notes: w.notes || '', warmup: w.warmup || '', cooldown: w.cooldown || '',
  items: (w.items || []).map((it) => ({ ...normItem(it), id: uid() })),
});
// Ventana de una nota privada: la usan el marcador del calendario y el panel "Notas".
// Con `date` la fecha es fija; sin ella, se elige.
export function noteDialog(ctx, clientId, { note, date, title, sub, onSaved, onDeleted }) {
  const m = openModal(`${modalHead(title, sub)}
    <form class="modal-body form" id="f">
      ${date ? '' : `<label>Fecha<input type="date" name="due" required value="${esc(note ? note.due : today())}"></label>
      <label>Nota`}<textarea name="body" rows="4" required${date ? ' placeholder="Ej: Ph20 · inicio de fase"' : ''}>${esc(note ? note.body : '')}</textarea>${date ? '' : '</label>'}
      <div class="note-colors">${Object.entries(NOTE_COLORS).map(([k, v]) => `<label class="nc c-${k}" title="${v}"><input type="radio" name="color" value="${k}" ${(note ? note.color : 'green') === k ? 'checked' : ''}><span></span></label>`).join('')}</div>
      <div class="modal-foot">${note && onDeleted ? '<button type="button" class="btn ghost danger" data-del>Eliminar</button><span class="spacer"></span>' : ''}
        <button type="button" class="btn ghost" data-close>Cancelar</button><button class="btn primary">Guardar</button></div></form>`);
  const f = m.el.querySelector('#f');
  if (date) f.body.focus();
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const saved = await ctx.store.saveNote({ ...(note ? { id: note.id } : {}), client_id: clientId, due: date || f.due.value, body: f.body.value.trim(), color: f.color.value });
      m.close(); onSaved(saved);
    } catch (err) { toast(err.message, 'err'); }
  });
  const del = m.el.querySelector('[data-del]');
  if (del) del.addEventListener('click', async () => {
    try { await ctx.store.deleteNote(note.id); m.close(); onDeleted(note); } catch (err) { toast(err.message, 'err'); }
  });
}
export const firstName = (c) => ((c && (c.full_name || c.email)) || 'Cliente').split(' ')[0];

// ---------- Hilos de comentarios ----------
export function threadHTML(list, client, workoutId, itemId, { compact = false } = {}) {
  const msgs = list.map((c) => `<div class="cmt ${c.author_role === 'coach' ? 'me' : ''}">
      <span class="cmt-who">${c.author_role === 'coach' ? 'Tú' : esc(firstName(client))}</span>
      <span class="cmt-body pre">${esc(c.body)}</span>
      <span class="cmt-time">${esc(fmtDateTime(c.created_at))}</span></div>`).join('');
  return `<div class="thread ${compact ? 'compact' : ''}" data-w="${esc(workoutId)}" data-item="${esc(itemId || '')}">
    ${msgs}
    <div class="cmt-new"><textarea rows="1" placeholder="${itemId ? 'Comentario sobre este ejercicio…' : 'Comentario sobre el entrenamiento…'}"></textarea>
      <button class="btn sm" data-send>Enviar</button></div></div>`;
}
export function wireThreads(root, ctx, onAdded) {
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

const SHORTCUTS = [
  ['Calendario', [['Nuevo / editar entrenamiento', 'Enter'], ['Elegir día activo', 'clic en el número del día'], ['Seleccionar semana', 'Ctrl + A'],
    ['Seleccionar entrenamiento', 'casilla'], ['Seleccionar varios seguidos', 'Shift + clic'], ['Mover lo seleccionado', 'arrastrar'], ['Quitar selección', 'Ctrl + D'], ['Nuevo entrenamiento', 'Ctrl + N'], ['Día de descanso', 'Ctrl + R'],
    ['Cortar', 'Ctrl + X'], ['Copiar', 'Ctrl + C'], ['Pegar en el día activo', 'Ctrl + V'], ['Nota del día', 'Ctrl + B']]],
  ['Entrenamiento', [['Guardar', 'Ctrl + Enter'], ['Cerrar', 'Esc'], ['Nuevo ejercicio', 'Shift + Enter'], ['Nuevo circuito', 'Ctrl + Shift + Enter'], ['Superset', 'Ctrl + Shift + K']]],
];

// =====================================================================
export async function renderCalendar(ctx, root, client, params, P = null) {
  const isProg = !!P;
  const clientId = client ? client.id : null;
  const toD = (day) => addDays(PROG_BASE, day - 1);
  const toDay = (date) => daysBetween(PROG_BASE, date) + 1;
  const t = isProg ? '1900-01-01' : today();
  const pf = loadPrefs();

  // Rango cargado (en el cliente se amplía al desplazarse, como TrueCoach).
  const anchor = params.get('d') || t;
  let start = isProg ? PROG_BASE : addDays(startOfWeek(anchor), -21);
  let nWeeks = isProg ? 1 : 9;
  const load = (from, to) => Promise.all([ctx.store.listWorkouts(clientId, from, to), ctx.store.listCommentsBetween(clientId, from, to)]);
  // La biblioteca solo hace falta al editar: el calendario aparece sin esperarla.
  const lib = new Map(); // nombre sin tildes ni mayúsculas → ejercicio
  let exercises = [];
  let libReady = false;
  const library = (ctx.cache.exercises ? Promise.resolve(ctx.cache.exercises) : ctx.store.listExercises()).then((list) => {
    ctx.cache.exercises = exercises = list;
    for (const e of list) lib.set(norm(e.name), e);
    libReady = true;
  });
  library.catch((err) => toast(err.message, 'err'));
  const isNewName = (name) => libReady && !!name.trim() && !lib.has(norm(name));

  const [[workouts, firstComments], firstNotes] = await Promise.all([
    isProg ? ctx.store.listProgramWorkouts(P.program.id).then((l) => [l.map((w) => ({ ...w, date: toD(w.day) })), []])
      : load(start, addDays(start, nWeeks * 7 - 1)),
    isProg ? [] : ctx.store.listNotes(clientId).catch(() => []),
  ]);
  let comments = firstComments;
  let notes = firstNotes;
  if (isProg) nWeeks = Math.max(P.program.weeks || 1, ...workouts.map((w) => Math.ceil(w.day / 7)));
  const statusOf = (w) => (isProg ? (w.kind === 'rest' ? { key: 'rest', text: 'Descanso' } : { key: 'pending', text: '' }) : workoutStatus(w));

  let editing = null;      // { draft, dirty, isNew, openThreads }
  let bubbleDate = null;   // día con la burbuja ⊕ abierta (días con entrenamientos)
  let activeDate = isProg ? null : t;
  const sel = new Set();
  let loadingMore = false;

  // ---------- Guardar / borrar ----------
  const fromProg = (o) => ({ ...o, date: toD(o.day) });
  const S = isProg ? {
    async save(w) {
      const { date, ...r } = w;
      const out = await ctx.store.saveProgramWorkout({ ...r, program_id: P.program.id, day: toDay(date) });
      if (P.program.sync_enabled && w.id) await ctx.store.syncProgramWorkout(out);
      return fromProg(out);
    },
    async saveMany(list) {
      return (await ctx.store.saveProgramWorkouts(list.map(({ date, ...r }) => ({ ...r, program_id: P.program.id, day: toDay(date) })))).map(fromProg);
    },
    async move(list) {
      return (await ctx.store.moveProgramWorkouts(list.map(({ date, ...r }) => ({ ...r, program_id: P.program.id, day: toDay(date) })))).map(fromProg);
    },
    async del(id) {
      if (P.program.sync_enabled) await ctx.store.syncProgramWorkout({ id }, true);
      await ctx.store.deleteProgramWorkout(id);
    },
  } : {
    save: (w) => ctx.store.saveWorkout(w),
    saveMany: (l) => ctx.store.saveWorkouts(l),
    move: (l) => ctx.store.moveWorkouts(l.map((w) => ({ ...w, client_id: clientId }))),
    del: (id) => ctx.store.deleteWorkout(id),
  };

  const byDate = () => {
    const m = {};
    for (const w of workouts) (m[w.date] = m[w.date] || []).push(w);
    for (const k in m) m[k].sort((a, b) => (a.position || 0) - (b.position || 0));
    return m;
  };
  const commentsFor = (wid, itemId) => comments.filter((c) => c.workout_id === wid && (itemId === undefined || (c.item_id || null) === (itemId || null)));
  const noteOn = (date) => notes.find((n) => n.due === date);
  const draftsIn = (ws) => { const we = addDays(ws, 6); return workouts.filter((w) => w.draft && w.date >= ws && w.date <= we); };
  const end = () => addDays(start, nWeeks * 7 - 1);

  // ---------- Estructura fija: barra superior + zona con desplazamiento ----------
  root.innerHTML = `${isProg ? '' : `
    <div class="cal-nav">
      <span class="today-wrap"><button class="btn sm cal-today" data-today>Hoy</button><button class="btn sm cal-caret" data-jump title="Ir a una fecha">▾</button>
        <input type="date" class="jump-input" tabindex="-1" aria-hidden="true"></span>
      <button class="icon-btn sm" data-nav="-1" aria-label="Mes anterior">${icon('left', 18)}</button>
      <button class="icon-btn sm" data-nav="1" aria-label="Mes siguiente">${icon('right', 18)}</button>
      <h2 class="cal-month" id="cal-month"></h2>
      <span class="spacer"></span>
      <button class="icon-btn sm" data-size title="Tamaño del texto">${icon('font', 18)}</button>
      <button class="icon-btn sm" data-keys title="Atajos de teclado">${icon('keyboard', 18)}</button>
      <span class="menu-wrap"><button class="icon-btn sm" data-settings title="Ajustes del calendario">${icon('sliders', 18)}</button>
        <div class="pop-menu settings-pop" hidden>
          <div class="pop-title">Ajustes del calendario</div>
          <label><input type="checkbox" data-pref="truncate" ${pf.truncate ? 'checked' : ''}> Resumir texto</label>
          <label><input type="checkbox" data-pref="results" ${pf.results ? 'checked' : ''}> Mostrar resultados</label>
          <label><input type="checkbox" data-pref="comments" ${pf.comments ? 'checked' : ''}> Mostrar comentarios</label>
        </div></span>
    </div>`}
    <div class="calx ${isProg ? 'prog' : ''} size-${pf.size || 'n'} ${pf.truncate && !isProg ? 'truncate' : ''}">
      <div class="calx-inner">
        ${isProg ? '' : '<button class="load-more" data-more="-1">Cargar semanas anteriores</button>'}
        <div class="cal-dayheads">${DAYS.map((d) => `<span>${isProg ? '' : d.toUpperCase()}</span>`).join('')}</div>
        ${isProg ? '<button class="btn add-week" data-addweek>+ Añadir semana</button>' : '<button class="load-more" data-more="1">Cargar semanas siguientes</button>'}
      </div>
    </div>
    <div class="sel-bar" hidden></div>`;
  const scroller = root.querySelector('.calx');
  const inner = root.querySelector('.calx-inner');
  const selBar = root.querySelector('.sel-bar');
  // En computadora se desplaza la parrilla; en el teléfono (días en lista) y en programas, la página entera.
  const phone = matchMedia('(max-width: 600px)');
  const scrollEl = () => (isProg || phone.matches ? document.scrollingElement : scroller);
  const barHeight = () => document.querySelector('.topbar').offsetHeight;
  // Zona donde se ve el calendario, sin lo que queda fijo arriba.
  const view = () => {
    if (scrollEl() === scroller) { const r = scroller.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; }
    const nav = root.querySelector('.cal-nav');
    return { top: barHeight() + (nav && phone.matches ? nav.offsetHeight : 0), bottom: window.innerHeight };
  };

  // ---------- Tarjeta en modo lectura ----------
  function groups(items) {
    const out = []; let cur = null;
    items.forEach((it, i) => {
      if (!cur || !items[i - 1] || !items[i - 1].linked) { cur = []; out.push(cur); }
      cur.push({ it, i });
    });
    return out;
  }
  function viewCard(w) {
    const st = statusOf(w);
    const ncom = commentsFor(w.id).length;
    const isSel = sel.has(w.id);
    const head = (title) => `<div class="tc-head">
        <input type="checkbox" class="tc-check" data-sel="${esc(w.id)}" ${isSel ? 'checked' : ''} aria-label="Seleccionar">
        <span class="tc-title">${esc(title)}</span>
        <button class="tc-ico copy" data-copy="${esc(w.id)}" title="Copiar">${icon('copy', 14)}</button>
        <span class="tc-ico drag" title="Arrastrar para mover (Ctrl = copiar)">${icon('move', 15)}</span></div>`;
    if (w.kind === 'rest') {
      return `<div class="tc-card rest ${w.draft ? 'draft' : ''} ${isSel ? 'selected' : ''}" data-id="${esc(w.id)}" draggable="true" tabindex="0">
        ${head(w.title || 'Descanso')}<div class="tc-intro pre">${esc(w.notes || 'Rest day')}</div>
        ${w.draft ? '<div class="tc-foot"><span class="chip draft">Borrador</span></div>' : ''}</div>`;
    }
    const items = w.items || [];
    const labels = computeLabels(items);
    const past = w.date < t;
    const mark = w.completed_at ? 'ok' : (w.missed_at || past) ? 'no' : '';
    const blocks = groups(items).map((g) => `<div class="tc-group ${g.length > 1 ? 'linked' : ''}">${g.map(({ it: raw, i }) => {
      const it = normItem(raw);
      const res = (w.results || {})[it.id];
      const did = resultText(res, { both: true });
      const m = did ? 'ok' : mark;
      return `<div class="tc-ex">
        <span class="tc-mark">${m === 'ok' ? `<i class="ok">${icon('check', 11)}</i>` : m === 'no' ? `<i class="no">${icon('x', 11)}</i>` : ''}</span>
        <div class="tc-ex-body"><div class="tc-ex-name">${labels[i]}) ${esc(it.name || (it.kind === 'circuit' ? 'Circuito' : 'Ejercicio'))}</div>
          ${it.rx ? `<div class="tc-rx pre">${esc(it.rx)}</div>` : ''}
          ${pf.results && did ? `<div class="tc-result pre">${esc(did)}</div>` : ''}</div></div>`;
    }).join('')}</div>`).join('');
    return `<div class="tc-card st-${st.key} ${w.draft ? 'draft' : ''} ${isSel ? 'selected' : ''}" data-id="${esc(w.id)}" draggable="true" tabindex="0">
      ${head(w.title || 'Entrenamiento')}
      ${w.notes ? `<div class="tc-intro pre">${esc(w.notes)}</div>` : ''}
      ${w.warmup ? `<div class="tc-warm pre">${esc(w.warmup)}</div>` : ''}
      ${blocks}
      ${w.cooldown ? `<div class="tc-cool pre">${esc(w.cooldown)}</div>` : ''}
      ${pf.comments && w.client_comment ? `<div class="tc-ccomment"><b>${esc(firstName(client))}</b><div class="pre">${esc(w.client_comment)}</div></div>` : ''}
      ${(st.key === 'missed' || st.key === 'opened' || w.completed_auto || ncom || w.draft) ? `<div class="tc-foot">
        ${w.draft ? '<span class="chip draft">Borrador</span>' : ''}
        ${st.key === 'missed' ? `<span class="chip missed">Faltó${w.missed_reason ? ' · ' + esc(w.missed_reason) : ''}</span>` : ''}
        ${w.completed_auto && st.key === 'done' ? '<span class="chip done" title="Lo abrió y lo siguió, pero no tocó Terminé">Detectado</span>' : ''}
        ${st.key === 'opened' ? `<span class="chip opened">${st.text}</span>` : ''}
        ${ncom ? `<span class="tc-ncom">${icon('msg', 13)} ${ncom}</span>` : ''}</div>` : ''}
    </div>`;
  }

  // ---------- Tarjeta en modo edición (dentro de la celda) ----------
  function editCard() {
    const d = editing.draft;
    const isRest = d.kind === 'rest';
    const labels = computeLabels(d.items);
    const saved = !editing.isNew;
    const st = statusOf(d);
    const ico = (attr, title, name, size, cls = '') => `<button type="button" class="ed-ico ${cls}" ${attr} title="${title}">${icon(name, size)}</button>`;
    // Comentarios: se abren con su ícono; si ya hay, se ven abiertos.
    const canTalk = saved && !isProg;
    const talk = (id) => canTalk && (commentsFor(d.id, id).length > 0 || editing.openThreads.has(id));
    const talkIcon = (id) => (canTalk && !talk(id) ? ico(`data-cmt="${esc(id || '')}"`, 'Comentar', 'msg', 15) : '');
    const status = saved && !isRest && d.date <= t ? `<div class="ed-status">
        <button class="seg ${st.key === 'done' ? 'on ok' : ''}" data-st="done">✓ Hecho</button>
        <button class="seg ${st.key === 'missed' ? 'on no' : ''}" data-st="missed">✕ Faltó</button>
        <button class="seg ${['unlogged', 'today', 'opened'].includes(st.key) ? 'on' : ''}" data-st="clear">Sin registrar</button>
        ${st.key === 'missed' ? `<select class="ed-reason" aria-label="Motivo"><option value="">Motivo…</option>${MISS_REASONS.map((r) => `<option ${d.missed_reason === r ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select>` : ''}
      </div>` : '';
    const items = d.items.map((it, i) => {
      const last = i === d.items.length - 1;
      const res = (d.results || {})[it.id];
      const circuit = it.kind === 'circuit';
      const first = !(i && d.items[i - 1].linked);
      const group = it.linked || !first ? `linked ${first ? 'first' : ''} ${it.linked ? '' : 'last'}` : '';
      return `<div class="ed-item ${group}" data-i="${i}">
          <div class="ed-acts">
            <span class="ed-ico ed-grab" draggable="true" title="Arrastrar para ordenar">${icon('move', 17)}</span>
            <button type="button" class="ed-ico only-phone" data-up title="Subir" ${i === 0 ? 'disabled' : ''}>↑</button>
            <button type="button" class="ed-ico only-phone" data-down title="Bajar" ${last ? 'disabled' : ''}>↓</button>
            ${ico('data-rm', 'Quitar', 'trash', 14)}${talkIcon(it.id)}
          </div>
          <div class="ed-line">
            <span class="ed-lbl">${labels[i]})</span>
            <span class="ac-wrap"><input class="ed-name" value="${esc(it.name)}" placeholder="${circuit ? 'Nombre del circuito' : 'Ejercicio (obligatorio)'}" autocomplete="off"></span>
            ${circuit ? '' : it.video_url ? ico('data-vid', 'Ver video', 'video', 18, 'on') : ico('data-vid', 'Agregar video', 'videoplus', 18)}
          </div>
          <div class="ed-line top">
            <textarea class="ed-rx" rows="1" placeholder="${circuit ? 'Ejercicios del circuito, rondas, tiempo…' : 'Series, reps, tempo, descanso, etc.'}">${esc(it.rx)}</textarea>
            ${circuit ? '' : ico('data-weights', asksWeights(it) ? 'El cliente anota pesos en este ejercicio. Toca para no pedirlos' : 'No se piden pesos. Toca para que el cliente los anote', 'weight', 18, asksWeights(it) ? 'on' : 'dim')}
            ${circuit || isProg ? '' : ico('data-past', 'Ver veces anteriores', 'history', 18)}
          </div>
          ${asksWeights(it) ? `<label class="ed-db">El cliente anota <select data-db>${[[0, 'el peso total'], [2, 'el peso por mancuerna (usa 2)'], [1, 'el peso de una mancuerna (usa 1)']].map(([v, text]) => `<option value="${v}" ${dumbbells(it) === v ? 'selected' : ''}>${text}</option>`).join('')}</select></label>` : ''}
          ${circuit ? `<div class="ed-links">
            <div class="ed-line"><span class="ac-wrap"><input class="ed-link" placeholder="Enlazar videos de demostración" autocomplete="off"></span>${ico('data-linkvid', 'Agregar video', 'videoplus', 18)}</div>
            ${it.videos.length ? `<div class="ed-tags">${it.videos.map((v, k) => `<span class="ed-tag"><button type="button" data-see="${k}" title="Ver video">${icon('video', 13)} ${esc(v.name)}</button><button type="button" data-unlink="${k}" title="Quitar">${icon('x', 12)}</button></span>`).join('')}</div>` : ''}</div>` : ''}
          ${resultText(res) ? `<div class="client-result pre"><b>${esc(firstName(client))} hizo:</b> ${esc(resultText(res, { both: true }))}</div>` : ''}
          ${talk(it.id) ? threadHTML(commentsFor(d.id, it.id), client, d.id, it.id, { compact: true }) : ''}
          ${last ? '' : `<button type="button" class="ed-ss ${it.linked ? 'on' : ''}" data-link="${i}">${it.linked ? '−' : '+'} <span>Superset</span></button>`}
        </div>`;
    }).join('');
    return `<div class="tc-card editing ${isRest ? 'rest' : ''} ${editing.full ? 'full' : ''}" data-edit>
      <div class="ed-bar"><b class="ed-day">${isProg ? `Día ${toDay(d.date)}` : esc(cap(fmtShort(d.date)))}</b>
        ${ico('data-full', editing.full ? 'Reducir' : 'Ampliar', editing.full ? 'x' : 'expand', 16)}
        ${isProg ? '' : ico('data-daynote', 'Nota del día', 'note', 16)}
        ${saved ? `<span class="ed-ico ed-move" draggable="true" title="Arrastrar para mover (Ctrl = copiar)">${icon('move', 17)}</span>` : ''}</div>
      ${status}
      <div class="ed-head"><input type="checkbox" class="tc-check" ${saved ? `data-sel="${esc(d.id)}" ${sel.has(d.id) ? 'checked' : ''}` : 'disabled'} aria-label="Seleccionar">
        <input class="ed-title" value="${esc(d.title || '')}" placeholder="${isRest ? 'Descanso' : 'Nombre (opcional)'}"></div>
      ${isRest || d.notes ? `<textarea class="ed-intro" rows="2" placeholder="${isRest ? 'Instrucciones (opcional)' : 'Introducción'}">${esc(d.notes || '')}</textarea>` : ''}
      ${isRest ? '' : `<textarea class="ed-warm" rows="2" placeholder="Agregar calentamiento">${esc(d.warmup || '')}</textarea>
        <div class="ed-items">${items}</div>
        <div class="ed-add"><button type="button" data-add="exercise">+ <span>Ejercicio</span></button><button type="button" data-add="circuit">+ <span>Circuito</span></button></div>
        <textarea class="ed-cool" rows="2" placeholder="Agregar vuelta a la calma">${esc(d.cooldown || '')}</textarea>`}
      ${d.client_comment ? `<div class="ed-talk"><div class="client-result"><b>${esc(firstName(client))}:</b> ${esc(d.client_comment)}</div></div>` : ''}
      ${!isRest && talk(null) ? `<div class="ed-talk">${threadHTML(commentsFor(d.id, null), client, d.id, null)}</div>` : ''}
      <div class="ed-foot">
        <button class="btn primary" data-save ${saved && !editing.dirty ? 'disabled' : ''}>Guardar</button>
        <button class="btn ghost" data-cancel>Cancelar</button>
        ${isProg ? '' : `<label class="ed-draft" title="Un borrador solo lo ves tú. ${esc(firstName(client))} lo verá cuando lo publiques."><input type="checkbox" data-draftchk ${d.draft ? 'checked' : ''}> Borrador</label>`}
        <span class="spacer"></span>
        ${isRest ? '' : talkIcon(null)}
        ${saved ? ico('data-del', 'Eliminar', 'trash', 16) : ''}
      </div>
    </div>`;
  }

  // ---------- Burbuja de acciones de un día ----------
  function bubbleHTML(date, c) {
    return `<div class="day-bubble ${bubbleDate === date ? 'open' : ''}" data-bubble-for="${date}">
      <button data-new="workout" title="Nuevo entrenamiento">${icon('plus', 18)}<span>Entreno</span></button>
      <button data-new="rest" title="Día de descanso">${icon('battery', 18)}<span>Descanso</span></button>
      <button data-new="paste" title="${c ? 'Pegar: ' + esc(c.label) : 'Nada copiado'}" ${c ? '' : 'disabled'}>${icon('paste', 18)}<span>Pegar</span></button>
      ${isProg ? '' : `<button data-new="program" title="Asignar un programa desde este día">${icon('calplus', 18)}<span>Programa</span></button>`}
    </div>`;
  }

  // ---------- Dibujo de la parrilla ----------
  // Cada semana es una sección. draw() arma el HTML de todas, pero solo cambia en
  // pantalla las que quedaron distintas: editar un día no vuelve a dibujar el resto.
  const weeks = new Map(); // lunes de la semana → { el, html }
  const lastBtn = inner.lastElementChild;
  // Si algo se marcó directo en pantalla (casilla, día activo), esa semana se redibuja la próxima vez.
  const touched = (el) => { const wk = weeks.get(el.closest('.cal-week').dataset.ws); if (wk) wk.html = ''; };

  function dayHTML(date, i, list, clipboard) {
    const isNewHere = editing && editing.isNew && editing.draft.date === date;
    const empty = !list.length && !isNewHere;
    const cards = list.map((w) => (editing && !editing.isNew && editing.draft.id === w.id ? editCard() : viewCard(w))).join('') + (isNewHere ? editCard() : '');
    const n = noteOn(date);
    const d = dayNum(date);
    const num = isProg ? `Día ${toDay(date)}` : `${d === 1 ? cap(monthName(date).slice(0, 3)) + ' ' : ''}<span class="dn">${d}</span>`;
    return `<div class="cal-day ${date === t ? 'is-today' : ''} ${date < t ? 'is-past' : ''} ${empty ? 'is-empty' : ''} ${date === activeDate ? 'is-active' : ''}" data-date="${date}">
      <div class="day-top">
        ${isProg ? '' : `<span class="dname">${DAYS[i]}</span>`}
        <button class="day-ico add" data-bubble="${date}" title="Agregar">${icon('plus', 15)}</button>
        ${isProg ? '' : `<button class="day-ico note ${n ? 'has c-' + esc(n.color || 'green') : ''}" data-note="${date}" title="${n ? esc(n.body) : 'Agregar nota'}">${icon('bookmark', 14)}</button>`}
        <button class="day-num" data-activeday="${date}" title="Elegir este día">${num}</button>
      </div>
      ${empty || bubbleDate === date ? bubbleHTML(date, clipboard) : ''}
      <div class="cal-cards">${cards}</div>
    </div>`;
  }
  function weekHTML(ws, wk, map, clipboard) {
    const nd = isProg ? 0 : draftsIn(ws).length;
    return `${isProg ? `<div class="prog-week-lbl">Semana ${wk + 1}</div>` : ''}${nd ? `<div class="week-drafts"><span class="chip draft">Borrador</span>
        <span>${nd === 1 ? '1 entrenamiento sin publicar' : `${nd} entrenamientos sin publicar`}. ${esc(firstName(client))} todavía no ${nd === 1 ? 'lo' : 'los'} ve.</span>
        <span class="spacer"></span><button class="btn sm primary" data-publish="${ws}">Publicar semana</button></div>` : ''}
      <div class="cal-row">${DAYS.map((_, i) => { const date = addDays(ws, i); return dayHTML(date, i, map[date] || [], clipboard); }).join('')}</div>`;
  }
  function draw() {
    // Al abrir o cerrar el editor cambian los anchos y con ellos el alto de las semanas de arriba:
    // la semana en la que estás trabajando se queda en el mismo lugar de la pantalla.
    const hold = weeks.size ? weeks.get(holdWeek()) : null;
    const y = hold && hold.el.getBoundingClientRect().top;
    // La columna del día que se edita se ensancha en todas las semanas.
    const ei = editing ? daysBetween(startOfWeek(editing.draft.date), editing.draft.date) : -1;
    inner.style.setProperty('--cols', DAYS.map((_, i) => (i === ei ? 'minmax(300px, 2fr)' : 'minmax(0, 1fr)')).join(' '));
    const map = byDate(); const clipboard = clip.get();
    const keep = new Set();
    for (let wk = 0; wk < nWeeks; wk++) {
      const ws = addDays(start, wk * 7); keep.add(ws);
      const html = weekHTML(ws, wk, map, clipboard);
      let rec = weeks.get(ws);
      if (!rec) {
        rec = { el: document.createElement('section'), html: '' };
        rec.el.className = 'cal-week'; rec.el.dataset.ws = ws;
        const after = [...weeks.keys()].filter((k) => k > ws).sort()[0];
        inner.insertBefore(rec.el, after ? weeks.get(after).el : lastBtn);
        weeks.set(ws, rec);
      }
      if (rec.html !== html) { rec.el.innerHTML = html; rec.html = html; }
    }
    for (const [ws, rec] of weeks) if (!keep.has(ws)) { rec.el.remove(); weeks.delete(ws); }
    const moved = hold && hold.el.isConnected ? hold.el.getBoundingClientRect().top - y : 0;
    if (Math.abs(moved) > .5) scrollEl().scrollTop += moved; // si no se movió no se toca: cortaría un desplazamiento suave en curso
    drawSelBar();
    const card = inner.querySelector('.tc-card.editing');
    if (card && card !== wired) wireEditor(card);
    wired = card;
    updateTitle();
  }
  let wired = null; // la tarjeta en edición que ya tiene sus eventos

  function drawSelBar() {
    if (!sel.size) { selBar.hidden = true; selBar.innerHTML = ''; return; }
    selBar.hidden = false;
    selBar.innerHTML = `<button class="sel-x" data-sclear title="Quitar selección">${icon('minus', 16)}</button>
      <span class="sel-n">${sel.size}</span><span class="sel-lbl">${sel.size === 1 ? 'ENTRENAMIENTO SELECCIONADO' : 'ENTRENAMIENTOS SELECCIONADOS'}<button class="linkish small" data-sclear>Quitar selección</button></span>
      <span class="spacer"></span>
      ${isProg ? '' : `<button class="sel-act" data-sact="assign" title="Asignar a otros clientes">${icon('users', 18)}</button>`}
      <button class="sel-act" data-sact="copy" title="Copiar (Ctrl + C)">${icon('copy', 18)}</button>
      <button class="sel-act" data-sact="cut" title="Cortar (Ctrl + X)">${icon('scissors', 18)}</button>
      ${isProg ? '' : `<button class="sel-act" data-sact="program" title="Guardar como programa">${icon('folder', 18)}</button>`}
      <button class="sel-act" data-sact="print" title="Imprimir">${icon('print', 18)}</button>
      <button class="sel-act danger" data-sact="delete" title="Eliminar">${icon('trash', 18)}</button>`;
  }

  const visibleWeek = () => {
    const top = view().top + 40;
    for (const sec of inner.querySelectorAll('.cal-week')) if (sec.getBoundingClientRect().bottom > top) return sec.dataset.ws;
    return start;
  };
  // La semana del día elegido si se ve en pantalla; si no, la primera que se ve.
  const holdWeek = () => {
    const rec = activeDate && weeks.get(startOfWeek(activeDate));
    if (rec) { const r = rec.el.getBoundingClientRect(); const s = view(); if (r.bottom > s.top + 40 && r.top < s.bottom) return rec.el.dataset.ws; }
    return visibleWeek();
  };
  const monthEl = root.querySelector('#cal-month');
  // El mes de una semana es el de su jueves. Si llegaste con las flechas, es el mes que pediste:
  // el 1 de enero de 2027 cae viernes y, sin esto, la flecha se quedaba en diciembre para siempre.
  let wanted = null;
  const shownMonth = () => { const ws = visibleWeek(); return wanted && startOfWeek(wanted) === ws ? wanted : addDays(ws, 3); };
  function updateTitle() {
    if (!monthEl) return;
    const day = shownMonth();
    const text = `${cap(monthName(day))} ${day.slice(0, 4)}`;
    if (monthEl.textContent !== text) monthEl.textContent = text;
  }

  // Devuelve false si hace falta cargar esa zona (reloadAround).
  function scrollToDate(date, smooth = false) {
    const ws = startOfWeek(date);
    if (!weeks.has(ws)) return false;
    const cell = inner.querySelector(`.cal-day[data-date="${date}"]`);
    const to = phone.matches ? cell : weeks.get(ws).el; // en el teléfono los días van uno debajo de otro
    const y = to.getBoundingClientRect().top - view().top + scrollEl().scrollTop - inner.querySelector('.cal-dayheads').offsetHeight;
    if (smooth && y > scrollEl().scrollHeight - scrollEl().clientHeight) return false; // está tan al final que no llegaría arriba
    scrollEl().scrollTo({ top: Math.max(0, y), behavior: smooth ? 'smooth' : 'auto' });
    if (cell) { const r = cell.getBoundingClientRect(); const sr = scroller.getBoundingClientRect(); if (r.left < sr.left || r.right > sr.right) scroller.scrollLeft += r.left - sr.left - 20; }
    return true;
  }

  // Si mientras llega una respuesta se pidió otra zona del calendario, la respuesta vieja se descarta.
  let asked = 0;
  async function reloadAround(date) {
    const mine = ++asked;
    const from = addDays(startOfWeek(date), -21);
    let list, com;
    try { [list, com] = await load(from, addDays(from, 62)); } catch (err) { toast(err.message, 'err'); return; }
    if (mine !== asked) return;
    start = from; nWeeks = 9;
    workouts.splice(0, workouts.length, ...list); comments = com;
    draw(); scrollToDate(date); updateTitle();
  }
  async function loadMore(dir) {
    if (isProg || loadingMore) return;
    loadingMore = true; const mine = asked;
    try {
      const from = dir < 0 ? addDays(start, -28) : addDays(end(), 1);
      const [list, com] = await load(from, addDays(from, 27));
      if (mine === asked) {
        if (dir < 0) start = from;
        nWeeks += 4; workouts.push(...list); comments.push(...com);
        draw();
      }
    } catch (err) { toast(err.message, 'err'); }
    loadingMore = false;
  }

  // ---------- Edición ----------
  const startEdit = (w) => {
    const draft = JSON.parse(JSON.stringify(w));
    draft.items = (draft.items || []).map(normItem);
    if (!w.id && !isProg && draft.draft === undefined) draft.draft = draftsIn(startOfWeek(draft.date)).length > 0;
    editing = { draft, dirty: false, isNew: !w.id, openThreads: new Set() };
    bubbleDate = null; activeDate = draft.date; draw();
    const card = root.querySelector('.tc-card.editing');
    if (card) {
      const first = card.querySelector('.ed-title');
      if (first && editing.isNew) first.focus();
      const r = card.getBoundingClientRect(); const v = view(); const sr = scroller.getBoundingClientRect();
      if (r.top < v.top + 40 || r.top > v.bottom - 80) scrollEl().scrollTop += r.top - v.top - 60;
      if (r.left < sr.left || r.right > sr.right) scroller.scrollLeft += r.left - sr.left - 20;
    }
  };
  const cancelEdit = async () => {
    if (editing && editing.dirty && !await confirmDialog('¿Salir sin guardar los cambios?', 'Salir sin guardar')) return;
    editing = null; draw();
  };
  const newOn = async (date, kind) => {
    if (editing && editing.dirty && !await confirmDialog('Tienes cambios sin guardar en otro entrenamiento. ¿Descartarlos?', 'Descartar')) return;
    const rest = kind === 'rest';
    startEdit({ client_id: clientId, date, position: (byDate()[date] || []).length, kind: rest ? 'rest' : 'workout', title: rest ? 'Rest day' : '', notes: '', warmup: '', cooldown: '', items: [] });
  };

  // ---------- Copiar / cortar / pegar / acciones de selección ----------
  const selected = () => workouts.filter((w) => sel.has(w.id)).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.position || 0) - (b.position || 0)));
  function copySel(cut = false) {
    const list = selected(); if (!list.length) return;
    const base = list[0].date;
    clip.set({ type: 'multi', label: list.length === 1 ? (list[0].title || 'Entrenamiento') : `${list.length} entrenamientos`,
      data: list.map((w) => ({ offset: daysBetween(base, w.date), position: w.position || 0, ...cleanCopy(w) })),
      cut: cut ? { ids: list.map((w) => w.id), owner: isProg ? 'p:' + P.program.id : 'c:' + clientId } : null });
    toast(cut ? 'Cortado: elige un día y pega (Ctrl + V o la burbuja)' : 'Copiado: elige un día y pega (Ctrl + V o la burbuja)');
    sel.clear(); draw();
  }
  // Cambia de día sin tocar lo demás: resultados, comentarios y programa siguen con cada entrenamiento.
  async function moveTo(list) { // [{ id, date }] en el orden en que deben quedar
    if (isProg && list.some((w) => w.date < start || w.date > end())) throw new Error('Una parte queda fuera del programa. Añade una semana o elige otro día.');
    const ids = new Set(list.map((w) => w.id));
    const m = byDate(); const next = {};
    const place = (date) => {
      if (!(date in next)) next[date] = date < start || date > end() ? 50 : Math.max(-1, ...(m[date] || []).filter((w) => !ids.has(w.id)).map((w) => w.position || 0)) + 1;
      return next[date]++;
    };
    const saved = await S.move(list.map(({ id, date }) => ({ id, date, position: place(date) })));
    for (let i = workouts.length - 1; i >= 0; i--) if (ids.has(workouts[i].id)) workouts.splice(i, 1);
    workouts.push(...saved.filter((w) => w.date >= start && w.date <= end()));
    const open = editing && saved.find((w) => w.id === editing.draft.id);
    if (open) Object.assign(editing.draft, { date: open.date, position: open.position });
    if (saved.length > 1) toast(`${saved.length} entrenamientos movidos`);
  }
  async function pasteOn(date) {
    const cp = clip.get(); if (!cp || !cp.data || !cp.data.length) { toast('No hay nada copiado', 'err'); return; }
    try {
      if (cp.cut && cp.cut.owner === (isProg ? 'p:' + P.program.id : 'c:' + clientId)) {
        await moveTo(cp.cut.ids.map((id, i) => ({ id, date: addDays(date, cp.data[i].offset || 0) })));
        clip.clear(); bubbleDate = null; draw(); return;
      }
      const m = byDate();
      const rows = cp.data.map(({ offset, ...w }) => { const d = addDays(date, offset || 0); return { ...w, client_id: clientId, date: d, position: (m[d] || []).length + (w.position || 0) }; });
      const saved = await S.saveMany(rows);
      workouts.push(...saved.filter((w) => w.date >= start && w.date <= end()));
      if (cp.cut) {
        // Cortado en otro cliente o programa: se borra allá también.
        for (const id of cp.cut.ids) { try { if (cp.cut.owner.startsWith('p:')) await ctx.store.deleteProgramWorkout(id); else await ctx.store.deleteWorkout(id); } catch { /* ya no existe */ } }
        clip.clear();
      }
      bubbleDate = null; toast(`Pegado (${saved.length})`); draw();
    } catch (err) { toast(err.message, 'err'); }
  }
  async function selAction(a) {
    const list = selected(); if (!list.length) return;
    if (a === 'copy') return copySel(false);
    if (a === 'cut') return copySel(true);
    if (a === 'delete') {
      if (!await confirmDialog(`¿Eliminar ${list.length === 1 ? 'este entrenamiento' : `estos ${list.length} entrenamientos`}? No se puede deshacer.`, 'Eliminar')) return;
      try { for (const w of list) { await S.del(w.id); workouts.splice(workouts.findIndex((x) => x.id === w.id), 1); } sel.clear(); toast('Eliminado'); draw(); }
      catch (err) { toast(err.message, 'err'); }
      return;
    }
    if (a === 'print') {
      document.body.classList.add('print-sel');
      root.querySelectorAll('.tc-card.selected').forEach((c) => c.classList.add('print-me'));
      setTimeout(() => { window.print(); document.body.classList.remove('print-sel'); root.querySelectorAll('.print-me').forEach((c) => c.classList.remove('print-me')); }, 50);
      return;
    }
    if (a === 'assign') return assignToClients(list);
    if (a === 'program') return saveAsProgram(list);
  }
  async function assignToClients(list) {
    const clients = (ctx.cache.clients || await ctx.store.listClients()).filter((c) => c.id !== clientId && c.active !== false);
    const m = openModal(`${modalHead('Asignar a otros clientes')}
      <div class="modal-body"><p class="muted small">Se copian ${list.length} entrenamiento(s) en las mismas fechas.</p>
        <div class="as-list">${clients.map((c) => `<label class="as-client"><input type="checkbox" value="${esc(c.id)}"> ${esc(c.full_name || c.email)}</label>`).join('') || '<p class="muted small">No hay otros clientes activos.</p>'}</div></div>
      <div class="modal-foot"><button class="btn ghost" data-close>Cancelar</button><button class="btn primary" data-go>Asignar</button></div>`);
    m.el.querySelector('[data-go]').addEventListener('click', async () => {
      const ids = [...m.el.querySelectorAll('input:checked')].map((i) => i.value);
      if (!ids.length) { toast('Elige al menos un cliente', 'err'); return; }
      try {
        for (const cid of ids) await ctx.store.saveWorkouts(list.map((w) => ({ ...cleanCopy(w), client_id: cid, date: w.date, position: 50 + (w.position || 0) })));
        toast(`Asignado a ${ids.length} cliente(s)`); m.close(); sel.clear(); draw();
      } catch (err) { toast(err.message, 'err'); }
    });
  }
  async function saveAsProgram(list) {
    const base = startOfWeek(list[0].date);
    const m = openModal(`${modalHead('Guardar como programa')}
      <form class="modal-body form" id="f"><label>Nombre del programa<input name="name" required maxlength="200" placeholder="Ej: Fase 25"></label>
        <p class="muted small">${list.length} entrenamiento(s). El lunes de la primera semana será el Día 1.</p>
        <div class="modal-foot"><button type="button" class="btn ghost" data-close>Cancelar</button><button class="btn primary">Guardar programa</button></div></form>`);
    m.el.querySelector('#f').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const days = list.map((w) => daysBetween(base, w.date) + 1);
        const p = await ctx.store.saveProgram({ name: e.target.name.value.trim(), tags: [], weeks: Math.max(1, Math.ceil(Math.max(...days) / 7)) });
        await ctx.store.saveProgramWorkouts(list.map((w, i) => ({ ...cleanCopy(w), program_id: p.id, day: days[i], position: w.position || 0 })));
        m.close(); sel.clear(); draw();
        if (await confirmDialog('Programa guardado. ¿Quieres abrirlo ahora?', 'Abrir programa', false)) location.hash = `#/programa/${p.id}`;
      } catch (err) { toast(err.message, 'err'); }
    });
  }
  async function programDialog(date) {
    const progs = await ctx.store.listPrograms();
    const m = openModal(`${modalHead('Asignar programa', `Desde el ${fmtShort(date)}`)}
      <div class="modal-body form"><input id="pq" type="search" placeholder="Buscar programa…">
        <div class="as-list" id="pl"></div>
        <label>Empezar en<select id="pday"><option value="1">Día 1</option></select></label></div>
      <div class="modal-foot"><button class="btn ghost" data-close>Cancelar</button><button class="btn primary" id="pgo" disabled>Asignar programa</button></div>`, { wide: true });
    let chosen = null;
    const days = (p) => Math.max(1, ...(p.program_workouts || []).map((w) => w.day));
    const drawList = () => {
      const q = norm(m.el.querySelector('#pq').value);
      m.el.querySelector('#pl').innerHTML = progs.filter((p) => !q || norm(p.name).includes(q)).map((p) => `<button class="as-client ${chosen && chosen.id === p.id ? 'on' : ''}" data-p="${esc(p.id)}">
        <span class="grow">${esc(p.name)}</span><span class="muted small">${days(p)} días</span></button>`).join('') || '<p class="muted small">Sin programas</p>';
      m.el.querySelectorAll('[data-p]').forEach((b) => b.addEventListener('click', () => {
        chosen = progs.find((p) => p.id === b.dataset.p);
        m.el.querySelector('#pday').innerHTML = Array.from({ length: days(chosen) }, (_, i) => `<option value="${i + 1}">Día ${i + 1}</option>`).join('');
        m.el.querySelector('#pgo').disabled = false; drawList();
      }));
    };
    m.el.querySelector('#pq').addEventListener('input', drawList);
    m.el.querySelector('#pgo').addEventListener('click', async (e) => {
      e.target.disabled = true;
      try { await ctx.store.assignProgram(chosen.id, clientId, date, Number(m.el.querySelector('#pday').value)); toast('Programa asignado'); m.close(); await reloadAround(date); }
      catch (err) { e.target.disabled = false; toast(err.message, 'err'); }
    });
    drawList();
  }

  // ---------- Notas del día (marcador) ----------
  const notesChanged = () => window.dispatchEvent(new CustomEvent('rc-notes', { detail: { clientId, notes, from: 'cal' } }));
  const onNotes = (e) => {
    if (e.detail.clientId === clientId && e.detail.from !== 'cal') { notes = e.detail.notes; draw(); }
  };
  if (!isProg) listenWhile(root, window, 'rc-notes', onNotes);
  function openNote(date) {
    const set = (list) => { notes = list; draw(); notesChanged(); };
    noteDialog(ctx, clientId, {
      note: noteOn(date), date, title: `Nota del ${fmtShort(date)}`, sub: 'Solo la ves tú',
      onSaved: (n) => set(notes.filter((x) => x.id !== n.id).concat(n)),
      onDeleted: (n) => set(notes.filter((x) => x.id !== n.id)),
    });
  }

  // ---------- Eventos ----------
  // Un solo escucha por tipo de evento para toda la parrilla (no uno por cada día y tarjeta).
  inner.addEventListener('click', async (e) => {
    const hit = (css) => e.target.closest(css);
    let b = hit('[data-more]');
    if (b) { loadMore(Number(b.dataset.more)); return; }
    b = hit('[data-publish]');
    if (b) { publishWeek(b.dataset.publish, b); return; }
    if (hit('[data-addweek]')) {
      try { await ctx.store.saveProgram({ id: P.program.id, weeks: nWeeks + 1 }); nWeeks++; P.program.weeks = nWeeks; draw(); }
      catch (err) { toast(err.message, 'err'); }
      return;
    }
    b = hit('[data-bubble]');
    if (b) { bubbleDate = bubbleDate === b.dataset.bubble ? null : b.dataset.bubble; draw(); return; }
    b = hit('[data-note]');
    if (b) { openNote(b.dataset.note); return; }
    b = hit('[data-activeday]');
    if (b) {
      activeDate = b.dataset.activeday;
      inner.querySelectorAll('.cal-day.is-active').forEach((d) => { d.classList.remove('is-active'); touched(d); });
      b.closest('.cal-day').classList.add('is-active'); touched(b);
      return;
    }
    b = hit('.day-bubble [data-new]');
    if (b) {
      const { date } = b.closest('.cal-day').dataset; activeDate = date;
      const k = b.dataset.new;
      if (k === 'paste') pasteOn(date);
      else if (k === 'program') programDialog(date);
      else newOn(date, k);
      return;
    }
    const card = hit('.tc-card:not(.editing)');
    if (!card) return;
    shift = e.shiftKey;
    b = hit('[data-copy]');
    if (b) { sel.clear(); sel.add(b.dataset.copy); copySel(false); return; }
    if (hit('.tc-check, .drag')) return;
    if (shift) { markCard(card.dataset.id, true); return; }
    if (editing && editing.dirty && !await confirmDialog('Tienes cambios sin guardar. ¿Descartarlos?', 'Descartar')) return;
    const at = [...card.querySelectorAll('.tc-ex')].indexOf(hit('.tc-ex'));
    startEdit(workouts.find((x) => x.id === card.dataset.id));
    if (at >= 0 && !phone.matches) focusRx(at);
  });
  inner.addEventListener('change', (e) => {
    const c = e.target.closest('.tc-check'); if (!c) return;
    markCard(c.dataset.sel, c.checked);
  });
  // Con Shift se marca (o desmarca) todo lo que hay entre la última casilla que tocaste y esta.
  let shift = false; let lastMark = null;
  function markCard(id, on) {
    const boxes = [...inner.querySelectorAll('.tc-check')];
    const at = (x) => boxes.findIndex((b) => b.dataset.sel === x);
    const to = at(id); const from = shift && sel.size && at(lastMark) >= 0 ? at(lastMark) : to;
    for (const b of boxes.slice(Math.min(from, to), Math.max(from, to) + 1)) {
      if (on) sel.add(b.dataset.sel); else sel.delete(b.dataset.sel);
      b.checked = on; b.closest('.tc-card').classList.toggle('selected', on); touched(b);
    }
    lastMark = id; shift = false; drawSelBar();
  }
  inner.addEventListener('mousedown', (e) => { if (e.shiftKey && e.target.closest('.tc-card:not(.editing)')) e.preventDefault(); }); // que Shift no pinte el texto
  selBar.addEventListener('click', (e) => {
    if (e.target.closest('[data-sclear]')) { sel.clear(); draw(); return; }
    const b = e.target.closest('[data-sact]'); if (b) selAction(b.dataset.sact);
  });

  // Arrastrar y soltar (Ctrl/Alt = copiar). Si arrastras uno de los seleccionados, van todos
  // y cada uno conserva la distancia en días con los demás, hacia adelante o hacia atrás.
  let dragged = [];
  const collapse = (card, on) => { // mientras se arrastran varios se ven solo sus títulos, sin que se corra la pantalla
    const y = card.getBoundingClientRect().top;
    inner.classList.toggle('moving', on); card.classList.toggle('lead', on);
    if (card.isConnected) scrollEl().scrollTop += card.getBoundingClientRect().top - y;
  };
  const endDrag = () => { const lead = inner.querySelector('.tc-card.lead'); if (lead) collapse(lead, false); dragged = []; };
  const dayOf = (e) => e.target.closest && e.target.closest('.cal-day');
  inner.addEventListener('dragstart', (e) => {
    const card = e.target.closest && e.target.closest('.tc-card[draggable], .ed-move'); if (!card) return;
    const id = card.dataset.id || editing.draft.id;
    e.dataTransfer.setData('text/plain', id); e.dataTransfer.effectAllowed = 'copyMove';
    dragged = sel.has(id) ? selected() : workouts.filter((w) => w.id === id);
    if (dragged.length < 2 || !card.dataset.id) return;
    card.dataset.many = tr(`${dragged.length} entrenamientos`);
    const ghost = document.createElement('div'); ghost.className = 'drag-ghost';
    ghost.innerHTML = `<b>${esc(card.querySelector('.tc-title').textContent)}</b>${esc(card.dataset.many)}`;
    document.body.append(ghost); e.dataTransfer.setDragImage(ghost, 20, 16);
    setTimeout(() => { ghost.remove(); if (dragged.length) collapse(card, true); }, 0); // Chrome cancela el arrastre si se cambia la tarjeta al empezar
  });
  inner.addEventListener('dragend', endDrag);
  inner.addEventListener('dragover', (e) => { const day = dayOf(e); if (day && dragged.length) { e.preventDefault(); day.classList.add('drop'); } });
  inner.addEventListener('dragleave', (e) => { const day = dayOf(e); if (day) day.classList.remove('drop'); });
  inner.addEventListener('drop', async (e) => {
    const day = dayOf(e); if (!day) return;
    e.preventDefault(); day.classList.remove('drop');
    const w = workouts.find((x) => x.id === e.dataTransfer.getData('text/plain'));
    const list = dragged; endDrag();
    if (!w || !list.length) return;
    const by = daysBetween(w.date, day.dataset.date);
    const copy = e.ctrlKey || e.altKey || e.metaKey;
    if (!by && !copy) return;
    try {
      if (copy) {
        const m = byDate();
        const rows = list.map((x) => { const d = addDays(x.date, by); return { ...cleanCopy(x), client_id: clientId, date: d, position: (m[d] || []).length + (x.position || 0) }; });
        workouts.push(...(await S.saveMany(rows)).filter((x) => x.date >= start && x.date <= end()));
      } else await moveTo(list.map((x) => ({ id: x.id, date: addDays(x.date, by) })));
      sel.clear(); draw();
    } catch (err) { toast(err.message, 'err'); }
  });

  function wireEditor(card) {
    const d = editing.draft;
    const saveBtn = card.querySelector('[data-save]');
    const dirty = () => { editing.dirty = true; saveBtn.disabled = false; };
    const change = () => { editing.dirty = true; draw(); };
    const on = (css, fn) => card.querySelectorAll(css).forEach((b) => b.addEventListener('click', () => fn(b)));
    autoGrow(...card.querySelectorAll('textarea'));
    for (const [css, key] of [['.ed-title', 'title'], ['.ed-intro', 'notes'], ['.ed-warm', 'warmup'], ['.ed-cool', 'cooldown']]) {
      const el = card.querySelector(css);
      if (el) el.addEventListener('input', () => { d[key] = el.value; dirty(); if (el.tagName === 'TEXTAREA') autoGrow(el); });
    }

    card.querySelectorAll('.ed-item').forEach((el) => {
      const i = Number(el.dataset.i);
      const it = d.items[i];
      const act = (css, fn) => { const b = el.querySelector(css); if (b) b.addEventListener('click', fn); };
      const name = el.querySelector('.ed-name');
      const rx = el.querySelector('.ed-rx');
      name.addEventListener('input', () => { it.name = name.value; dirty(); });
      rx.addEventListener('input', () => { it.rx = rx.value; dirty(); autoGrow(rx); });
      act('[data-up]', () => reorder(i, i - 1));
      act('[data-down]', () => reorder(i, i + 2));
      act('[data-rm]', () => {
        if (i > 0 && !it.linked) d.items[i - 1].linked = false;
        d.items.splice(i, 1); change();
      });
      act('[data-link]', () => { it.linked = !it.linked; change(); });
      act('[data-past]', () => pastDialog(it.name.trim()));
      if (it.kind === 'circuit') {
        const link = el.querySelector('.ed-link');
        const add = (v) => {
          if (!it.videos.some((x) => x.url === v.url)) it.videos.push(v);
          change(); root.querySelector(`.tc-card.editing .ed-item[data-i="${i}"] .ed-link`).focus();
        };
        const create = (text) => exerciseDialog(ctx, { name: videoInfo(text) ? '' : text, video_url: videoInfo(text) ? text : '', notes: '' }, {
          focus: text && !videoInfo(text) ? 'video' : undefined, onSaved: (ex) => { addToLib(ex); if (ex.video_url) add({ name: ex.name, url: ex.video_url }); },
        });
        const pick = (ex) => {
          if (ex.video_url) add({ name: ex.name, url: ex.video_url });
          else exerciseDialog(ctx, ex, { focus: 'video', onSaved: (s) => { addToLib(s); if (s.video_url) add({ name: s.name, url: s.video_url }); } });
        };
        wireAutocomplete(link, pick, create);
        act('[data-linkvid]', () => { const hit = lib.get(norm(link.value)); if (hit) pick(hit); else create(link.value.trim()); });
        el.querySelectorAll('[data-see]').forEach((b) => b.addEventListener('click', () => { const v = it.videos[b.dataset.see]; openVideoModal(v.url, v.name); }));
        el.querySelectorAll('[data-unlink]').forEach((b) => b.addEventListener('click', () => { it.videos.splice(b.dataset.unlink, 1); change(); }));
        return;
      }
      name.addEventListener('change', () => { const hit = lib.get(norm(name.value)); if (hit) useExercise(i, hit); });
      wireAutocomplete(name, (ex) => useExercise(i, ex), (text) => newExercise(i, text));
      act('[data-weights]', () => {
        if (!parseSets(it).n) { toast('Escribe primero los sets, por ejemplo: 4 sets x 10 reps', 'err'); return; }
        it.weights = !asksWeights(it); change();
      });
      const db = el.querySelector('[data-db]');
      if (db) db.addEventListener('change', () => { it.db = Number(db.value); change(); });
      // Cámara: con video lo abre; sin video (+) lo agrega a la biblioteca y al ejercicio.
      act('[data-vid]', () => {
        if (it.video_url) { openVideoModal(it.video_url, it.name); return; }
        const hit = lib.get(norm(it.name));
        if (hit) exerciseDialog(ctx, hit, { focus: 'video', onSaved: (saved) => { addToLib(saved); useExercise(i, saved, { keepRx: true }); } });
        else newExercise(i, it.name.trim());
      });
    });
    on('[data-add]', (b) => addItem(b.dataset.add));
    wireSorting(card.querySelector('.ed-items'));

    const setStatus = async (status, reason) => {
      try {
        const w = await ctx.store.setStatus(d.id, status, reason);
        Object.assign(workouts.find((x) => x.id === d.id), w);
        d.completed_at = w.completed_at; d.missed_at = w.missed_at; d.missed_reason = w.missed_reason;
        d.completed_auto = w.completed_auto; d.activity = w.activity; draw();
      } catch (err) { toast(err.message, 'err'); }
    };
    on('[data-st]', (b) => setStatus(b.dataset.st, b.dataset.st === 'missed' ? (d.missed_reason || null) : null));
    const reason = card.querySelector('.ed-reason');
    if (reason) reason.addEventListener('change', () => setStatus('missed', reason.value || null));

    on('[data-cmt]', (b) => {
      editing.openThreads.add(b.dataset.cmt || null); draw();
      const ta = root.querySelector(`.tc-card.editing .thread[data-item="${b.dataset.cmt}"] textarea`); if (ta) ta.focus();
    });
    wireThreads(card, ctx, (c) => { comments.push(c); draw(); });

    on('[data-full]', () => { editing.full = !editing.full; draw(); });
    on('[data-daynote]', () => openNote(d.date));
    on('[data-cancel]', cancelEdit);
    on('[data-save]', save);
    const dchk = card.querySelector('[data-draftchk]');
    if (dchk) dchk.addEventListener('change', () => { d.draft = dchk.checked; dirty(); });
    on('[data-del]', async () => {
      if (!await confirmDialog('¿Eliminar este entrenamiento? No se puede deshacer.', 'Eliminar')) return;
      try {
        await S.del(d.id);
        workouts.splice(workouts.findIndex((x) => x.id === d.id), 1);
        sel.delete(d.id); editing = null; toast('Eliminado'); draw();
      } catch (err) { toast(err.message, 'err'); }
    });
    card.addEventListener('keydown', (e) => {
      const ctrl = e.ctrlKey || e.metaKey;
      const stop = () => { e.preventDefault(); e.stopPropagation(); };
      if (e.key === 'Escape') { stop(); if (editing.full) { editing.full = false; draw(); } else cancelEdit(); }
      else if ((e.key === 'Enter' && ctrl && !e.shiftKey) || (e.key === 's' && ctrl)) { stop(); save(); }
      else if (e.key === 'Enter' && e.shiftKey) { stop(); addItem(ctrl ? 'circuit' : 'exercise'); }
      else if (e.key.toLowerCase() === 'k' && e.shiftKey && ctrl) {
        stop();
        const el = e.target.closest('.ed-item'); const i = el ? Number(el.dataset.i) : -1;
        if (i >= 0 && i < d.items.length - 1) { d.items[i].linked = !d.items[i].linked; change(); }
      }
    });
  }

  // Ordenar ejercicios arrastrando la cruz de cada uno.
  function reorder(from, to) {
    const { items } = editing.draft;
    if (to < 0 || to > items.length || to === from || to === from + 1) return;
    const [it] = items.splice(from, 1);
    if (from > 0 && !it.linked) items[from - 1].linked = false; // era el último de su superset
    const at = to > from ? to - 1 : to;
    it.linked = at > 0 && at < items.length && items[at - 1].linked; // si cae en medio de un superset, se une
    items.splice(at, 0, it);
    items[items.length - 1].linked = false;
    editing.dirty = true; draw();
  }
  function wireSorting(list) {
    if (!list) return;
    let from = -1; let to = -1;
    const clean = () => list.querySelectorAll('.drop-up, .drop-down').forEach((x) => x.classList.remove('drop-up', 'drop-down'));
    list.addEventListener('dragstart', (e) => {
      if (!e.target.closest('.ed-grab')) return;
      const el = e.target.closest('.ed-item'); from = Number(el.dataset.i);
      e.stopPropagation(); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', '');
      e.dataTransfer.setDragImage(el, 8, 18);
    });
    list.addEventListener('dragover', (e) => {
      const el = e.target.closest('.ed-item'); if (from < 0) return;
      e.preventDefault(); e.stopPropagation(); if (!el) return;
      const r = el.getBoundingClientRect(); const below = e.clientY > r.top + r.height / 2;
      clean(); el.classList.add(below ? 'drop-down' : 'drop-up'); to = Number(el.dataset.i) + (below ? 1 : 0);
    });
    list.addEventListener('drop', (e) => { if (from < 0) return; e.preventDefault(); e.stopPropagation(); clean(); if (to >= 0) reorder(from, to); from = -1; });
    list.addEventListener('dragend', () => { clean(); from = -1; });
  }

  // "Veces anteriores": qué se programó y qué anotó en los entrenamientos pasados con ese ejercicio.
  async function pastDialog(name) {
    if (!name) { toast('Escribe primero el nombre del ejercicio', 'err'); return; }
    const m = openModal(`${modalHead('Entrenamientos anteriores', esc(name))}<div class="modal-body past"><p class="muted">Buscando…</p></div>`, { wide: true });
    const body = m.el.querySelector('.past');
    try {
      const list = await ctx.store.listWithExercise(clientId, name, editing ? editing.draft.date : today());
      body.innerHTML = list.map((w) => {
        const labels = computeLabels(w.items);
        const st = workoutStatus(w);
        return `<section class="past-w"><h3>${esc(w.title || 'Entrenamiento')} <span class="muted">· ${esc(cap(fmtShort(w.date)))} ${w.date.slice(0, 4)}</span> <span class="chip ${st.key}">${st.text}</span></h3>
          ${w.items.map((it, i) => { const res = (w.results || {})[it.id]; return it.name !== name ? '' : `<div class="past-it"><span class="past-l">${labels[i]}</span><div class="grow"><b>${esc(it.name)}</b>
            <div class="pre small own-text">${esc(itemRx(it))}</div><div class="past-r">${resultText(res) ? `<span class="pre own-text">${esc(resultText(res, { both: true }))}</span>` : '<i>Sin resultados anotados</i>'}</div></div></div>`; }).join('')}
          <button class="linkish small" data-go="${esc(w.id)}" data-d="${w.date}">Ver entrenamiento</button></section>`;
      }).join('') || '<p class="muted">No hay entrenamientos anteriores con este ejercicio.</p>';
      body.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', async () => {
        m.close(); await cancelEdit();
        if (!editing) location.hash = `#/cliente/${clientId}?d=${b.dataset.d}&w=${b.dataset.go}`;
      }));
    } catch (err) { m.close(); toast(err.message, 'err'); }
  }
  function addItem(kind) {
    editing.draft.items.push({ id: uid(), kind, name: '', video_url: '', rx: '', linked: false, ...(kind === 'circuit' && { videos: [] }) }); editing.dirty = true; draw();
    const all = root.querySelectorAll('.tc-card.editing .ed-name'); if (all.length) all[all.length - 1].focus();
  }
  // ---------- Ejercicios de la biblioteca en el editor ----------
  function addToLib(saved) {
    const k = exercises.findIndex((x) => x.id === saved.id);
    if (k >= 0) exercises[k] = saved; else exercises.push(saved);
    for (const [key, v] of lib) if (v.id === saved.id) lib.delete(key);
    lib.set(norm(saved.name), saved); ctx.cache.exercises = exercises;
  }
  function useExercise(i, ex, { keepRx = false } = {}) {
    const it = editing.draft.items[i]; if (!it) return;
    it.name = ex.name; it.video_url = ex.video_url || '';
    if (!keepRx && !it.rx && ex.notes) it.rx = ex.notes;
    editing.dirty = true; draw(); focusRx(i);
  }
  function newExercise(i, name) {
    const it = editing.draft.items[i];
    exerciseDialog(ctx, { name, video_url: (it && it.video_url) || '', notes: '' }, {
      focus: name ? 'video' : undefined,
      onSaved: (saved) => { addToLib(saved); useExercise(i, saved); },
    });
  }
  // Lista de sugerencias como TrueCoach: ejercicios que coinciden + "Agregar a la biblioteca".
  // Sugerencias de la biblioteca al escribir: onPick(ejercicio) o, si no existe, onNew(texto).
  function wireAutocomplete(input, onPick, onNew) {
    let box = null, opts = [], active = -1;
    const close = () => { if (box) box.remove(); box = null; opts = []; active = -1; };
    const open = () => {
      const q = input.value.trim(); const nq = norm(q);
      close();
      if (!nq || !libReady) return;
      const hit = matcher(q), found = [[], [], []]; // empiezan así · contienen la frase · tienen las palabras
      if (hit) for (const ex of lib.values()) { const at = hit(ex.name); if (at >= 0) found[at].push({ ex }); }
      opts = found.flatMap((l) => l.sort((a, b) => !a.ex.video_url - !b.ex.video_url)); // con video primero
      if (!lib.has(nq) && q.length >= 2) opts.push({ add: q });
      if (!opts.length) return;
      box = document.createElement('div'); box.className = 'ac-list';
      box.innerHTML = opts.map((o) => (o.ex
        ? `<button type="button" class="ac-opt"><span class="ac-v ${o.ex.video_url ? 'yes' : ''}">${o.ex.video_url ? '▶' : '–'}</span>${esc(o.ex.name)}</button>`
        : `<button type="button" class="ac-opt ac-new"><span class="ac-v">+</span>Agregar "${esc(o.add)}" a la biblioteca</button>`)).join('');
      input.parentElement.appendChild(box);
      box.addEventListener('mousedown', (e) => { // mousedown: antes de que el cuadro pierda el foco
        e.preventDefault();
        const b = e.target.closest('.ac-opt'); if (b) choose([...box.children].indexOf(b));
      });
    };
    const choose = (k) => {
      const o = opts[k]; close(); if (!o) return;
      if (o.ex) onPick(o.ex); else onNew(o.add);
    };
    input.addEventListener('input', open);
    input.addEventListener('focus', () => { if (input.value.trim() && !lib.has(norm(input.value))) open(); });
    input.addEventListener('blur', () => setTimeout(close, 120));
    input.addEventListener('keydown', (e) => {
      if (!box) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); e.stopPropagation();
        active = active < 0 && e.key === 'ArrowUp' ? opts.length - 1 : (active + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length;
        [...box.children].forEach((b, k) => b.classList.toggle('on', k === active));
        box.children[active].scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter' && active >= 0 && !e.ctrlKey && !e.shiftKey) {
        e.preventDefault(); e.stopPropagation(); choose(active);
      } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    });
  }
  function focusRx(i) { const el = root.querySelector(`.tc-card.editing .ed-item[data-i="${i}"] .ed-rx`); if (el) { el.focus({ preventScroll: true }); el.setSelectionRange(el.value.length, el.value.length); } }
  // ---------- Publicar semana ----------
  async function publishWeek(ws, btn) {
    if (editing && editing.dirty) { toast('Guarda o cancela el entrenamiento que estás editando antes de publicar', 'err'); return; }
    const list = draftsIn(ws); if (!list.length) return;
    const we = addDays(ws, 6);
    const who = firstName(client);
    const msg = `¿Publicar ${list.length === 1 ? 'el entrenamiento' : `los ${list.length} entrenamientos`} del ${fmtShort(ws)} al ${fmtShort(we)}? ${who} ${list.length === 1 ? 'lo' : 'los'} verá en su app desde ahora.`;
    if (!await confirmDialog(msg, 'Publicar', false)) return;
    if (btn) { btn.disabled = true; btn.textContent = 'Publicando…'; }
    try {
      await ctx.store.publishWorkouts(clientId, ws, we);
      for (const w of list) w.draft = false;
      toast('Semana publicada'); draw();
    } catch (err) { if (btn) { btn.disabled = false; btn.textContent = 'Publicar semana'; } toast(err.message, 'err'); }
  }

  async function save() {
    // Sin las filas vacías. La edición en pantalla no se toca hasta que se haya guardado.
    const items = editing.draft.items.filter((it) => it.name.trim() || it.rx.trim() || (it.videos || []).length).map((it) => ({ ...it }));
    if (items.length) items[items.length - 1].linked = false;
    const d = { ...editing.draft, items };
    if (d.kind !== 'rest' && items.some((it) => it.kind === 'exercise' && !it.name.trim())) { toast('A un ejercicio le falta el nombre', 'err'); return; }
    const btn = root.querySelector('.tc-card.editing [data-save]'); btn.disabled = true; btn.textContent = 'Guardando…';
    try {
      // Un ejercicio nuevo con video se agrega solo a la biblioteca.
      const fresh = items.filter((it) => it.kind === 'exercise' && it.video_url);
      if (fresh.length) await library.catch(() => {});
      for (const it of fresh) if (isNewName(it.name)) {
        try { addToLib(await ctx.store.saveExercise({ name: it.name, video_url: it.video_url, notes: '' })); } catch { /* ya existe */ }
      }
      const w = await S.save(d);
      const i = workouts.findIndex((x) => x.id === w.id);
      if (i >= 0) workouts[i] = w; else workouts.push(w);
      editing = null; toast('Guardado'); draw();
    } catch (err) { btn.disabled = false; btn.textContent = 'Guardar'; toast(err.message, 'err'); }
  }

  // ---------- Barra superior ----------
  if (!isProg) {
    root.querySelector('[data-today]').addEventListener('click', () => { if (!scrollToDate(t, true)) reloadAround(t); });
    const ji = root.querySelector('.jump-input');
    root.querySelector('[data-jump]').addEventListener('click', () => { ji.value = activeDate || t; try { ji.showPicker(); } catch { ji.focus(); } });
    ji.addEventListener('change', () => { if (ji.value) { activeDate = ji.value; if (!scrollToDate(ji.value, true)) reloadAround(ji.value); } });
    root.querySelectorAll('[data-nav]').forEach((b) => b.addEventListener('click', () => {
      const [y, mo] = shownMonth().split('-').map(Number);
      const target = wanted = toDateStr(new Date(y, mo - 1 + Number(b.dataset.nav), 1));
      if (!scrollToDate(target, true)) reloadAround(target);
    }));
    root.querySelector('[data-size]').addEventListener('click', () => {
      const order = ['', 'l', 's']; pf.size = order[(order.indexOf(pf.size || '') + 1) % 3]; savePrefs(pf);
      scroller.classList.remove('size-n', 'size-l', 'size-s'); scroller.classList.add('size-' + (pf.size || 'n'));
      toast(pf.size === 'l' ? 'Texto grande' : pf.size === 's' ? 'Texto pequeño' : 'Texto normal');
    });
    root.querySelector('[data-keys]').addEventListener('click', () => openModal(`${modalHead('Atajos de teclado')}
      <div class="modal-body keys">${SHORTCUTS.map(([g, rows]) => `<h3>${g}</h3>${rows.map(([a, k]) => `<div class="key-row"><span>${a}</span><kbd>${k}</kbd></div>`).join('')}`).join('')}</div>`));
    const sp = root.querySelector('.settings-pop');
    root.querySelector('[data-settings]').addEventListener('click', (e) => { e.stopPropagation(); sp.hidden = !sp.hidden; });
    sp.querySelectorAll('[data-pref]').forEach((c) => c.addEventListener('change', () => {
      pf[c.dataset.pref] = c.checked; savePrefs(pf);
      scroller.classList.toggle('truncate', !!pf.truncate); draw();
    }));
    let ticking = false; let lastTop = 0;
    const onScroll = () => {
      if (ticking) return; ticking = true;
      requestAnimationFrame(() => {
        ticking = false; updateTitle();
        const s = scrollEl(); const up = s.scrollTop < lastTop; lastTop = s.scrollTop;
        // En el teléfono, lo anterior se carga con su botón: arriba también está el menú.
        if (up && s.scrollTop < 60 && s === scroller) loadMore(-1);
        else if (!up && s.scrollTop + s.clientHeight > s.scrollHeight - 80) loadMore(1);
      });
    };
    scroller.addEventListener('scroll', onScroll);
    listenWhile(root, window, 'scroll', onScroll);
  }

  // Cerrar burbuja / menú al tocar fuera
  root.addEventListener('click', (e) => {
    if (bubbleDate && !e.target.closest('.day-bubble') && !e.target.closest('[data-bubble]')) { bubbleDate = null; draw(); }
    const sp = root.querySelector('.settings-pop'); if (sp && !sp.hidden && !e.target.closest('.menu-wrap')) sp.hidden = true;
  });

  // Atajos de teclado del calendario
  const onKey = (e) => {
    if (document.querySelector('.modal-wrap')) return;
    const inField = /INPUT|TEXTAREA|SELECT/.test((e.target.tagName || '')) && !e.target.classList.contains('tc-check');
    if (inField) return;
    const mod = e.ctrlKey || e.metaKey;
    const day = activeDate;
    if (e.key === 'Escape') { if (bubbleDate) { bubbleDate = null; draw(); } else if (sel.size) { sel.clear(); draw(); } return; }
    if (e.key === 'Enter' && !mod) {
      const f = document.activeElement && document.activeElement.closest && document.activeElement.closest('.tc-card:not(.editing)');
      if (f) { e.preventDefault(); startEdit(workouts.find((x) => x.id === f.dataset.id)); }
      else if (day) { e.preventDefault(); newOn(day, 'workout'); }
      return;
    }
    if (e.key === ' ' && !mod) {
      const f = document.activeElement && document.activeElement.closest && document.activeElement.closest('.tc-card:not(.editing)');
      if (f) { e.preventDefault(); const id = f.dataset.id; if (sel.has(id)) sel.delete(id); else sel.add(id); draw(); const again = inner.querySelector(`.tc-card[data-id="${id}"]`); if (again) again.focus(); }
      return;
    }
    if (!mod) return;
    const k = e.key.toLowerCase();
    if (k === 'n' && day) { e.preventDefault(); newOn(day, 'workout'); }
    else if (k === 'r' && day) { e.preventDefault(); newOn(day, 'rest'); }
    else if (k === 'c' && sel.size) { e.preventDefault(); copySel(false); }
    else if (k === 'x' && sel.size) { e.preventDefault(); copySel(true); }
    else if (k === 'v' && day) { e.preventDefault(); pasteOn(day); }
    else if (k === 'd') { e.preventDefault(); sel.clear(); draw(); }
    else if (k === 'b' && day && !isProg) { e.preventDefault(); openNote(day); }
    else if (k === 'a' && day) {
      e.preventDefault(); const ws = startOfWeek(day);
      workouts.filter((w) => w.date >= ws && w.date <= addDays(ws, 6)).forEach((w) => sel.add(w.id)); draw();
    }
  };
  listenWhile(root, document, 'keydown', onKey);

  draw();
  if (!isProg) {
    // La zona visible ocupa el resto de la ventana.
    const fit = () => {
      root.style.setProperty('--bar-h', barHeight() + 'px');
      scroller.style.height = Math.max(320, window.innerHeight - scroller.getBoundingClientRect().top - 8) + 'px';
    };
    fit(); listenWhile(root, window, 'resize', fit);
    scrollToDate(anchor);
  }
  const openId = params.get('w');
  if (openId) { const w = workouts.find((x) => x.id === openId); if (w) startEdit(w); }
  return { days: () => workouts.map((w) => ({ day: toDay(w.date) })) }; // para saber cuánto dura el programa
}
