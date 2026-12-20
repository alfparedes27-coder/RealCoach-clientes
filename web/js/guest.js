// Vista del INVITADO: se abre con un enlace temporal, sin usuario ni contraseña.
// Solo muestra los entrenamientos del enlace; todo lo valida la base de datos.
import { getLang } from './i18n.js';
import {
  esc, today, fmtRelative, fmtLong, fmtShort, computeLabels, itemRx, videoHTML, wireVideos,
  exerciseHistory, workoutStatus, toast, MISS_REASONS, openModal,
} from './util.js';
const langButton = () => `<button class="lang-btn" data-lang title="${getLang() === 'en' ? 'Cambiar a español' : 'Switch to English'}">${getLang() === 'en' ? 'Español' : 'English'}</button>`;

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export function guestToken() {
  const m = location.hash.match(/^#\/invitado\/([A-Za-z0-9_-]{24,})(?:\/w\/([0-9a-zA-Z-]+))?/);
  return m ? { token: m[1], workoutId: m[2] || null } : null;
}

const bar = () => `<header class="topbar client-bar"><span class="brand"><span class="logo">RC</span><span>Real Coach</span></span><nav></nav>
  <button class="theme-btn" id="theme" title="Cambiar entre modo oscuro y claro">${document.body.classList.contains('dark') ? '☀' : '☾'}</button></header>`;

function wireTheme(app) {
  app.querySelector('#theme').addEventListener('click', (e) => {
    const dark = document.body.classList.toggle('dark');
    try { localStorage.setItem('rc-theme', dark ? 'dark' : 'light'); } catch { /* */ }
    e.currentTarget.textContent = dark ? '☀' : '☾';
  });
}

function closed(app) {
  app.innerHTML = `${bar()}<main><div class="page client"><div class="error-box guest-closed">
    <h2>Este enlace ya no está activo</h2>
    <p>Venció o tu entrenador lo desactivó. Si todavía lo necesitas, pídele uno nuevo.</p></div></div></main>`;
  wireTheme(app);
}

function card(w, token) {
  const st = workoutStatus(w);
  if (w.kind === 'rest') {
    return `<div class="big-card st-rest"><div class="big-card-top"><span class="big-date">${esc(cap(fmtRelative(w.date)))}</span></div>
      <div class="big-title">${esc(w.title || 'Descanso')} 😌</div>${w.notes ? `<div class="muted pre">${esc(w.notes)}</div>` : ''}</div>`;
  }
  const n = (w.items || []).length;
  return `<a class="big-card st-${st.key}" href="#/invitado/${esc(token)}/w/${esc(w.id)}">
    <div class="big-card-top"><span class="big-date">${esc(cap(fmtRelative(w.date)))}</span>${st.key === 'today' ? '' : `<span class="chip ${st.key}">${st.text}</span>`}</div>
    <div class="big-title">${esc(w.title || 'Entrenamiento')}</div>
    <div class="muted">${n} ${n === 1 ? 'ejercicio' : 'ejercicios'}</div></a>`;
}

// Dibuja la vista del invitado. `store` = createGuestStore / createDemoGuestStore.
export async function renderGuest(app, store, token, workoutId, state) {
  if (!state.data) {
    app.innerHTML = '<div class="splash"><span class="logo big">RC</span></div>';
    state.data = await store.view();
  }
  const data = state.data;
  if (!data || !data.ok) return closed(app);
  const ws = data.workouts || [];
  if (workoutId) {
    const w = ws.find((x) => x.id === workoutId && x.kind !== 'rest');
    if (w) return renderGuestWorkout(app, store, token, data, w);
  }
  const t = today();
  const todays = ws.filter((w) => w.date === t);
  const next = ws.filter((w) => w.date > t);
  const past = ws.filter((w) => w.date < t).reverse();
  app.innerHTML = `${bar()}<main><div class="page client">
    <h1 class="hello">Hola${data.name ? ', ' + esc(data.name) : ''} 👋</h1>
    <p class="muted today-line">Tus entrenamientos del ${esc(fmtShort(data.start_date))} al ${esc(fmtShort(data.end_date))}.</p>
    ${!ws.length ? '<div class="rest-day">Tu entrenador todavía no ha puesto entrenamientos en estas fechas. Vuelve a abrir este enlace más tarde.</div>' : ''}
    ${todays.length ? `<h2 class="sec">Hoy</h2>${todays.map((w) => card(w, token)).join('')}` : ''}
    ${next.length ? `<h2 class="sec">${todays.length || past.length ? 'Próximos días' : 'Tus entrenamientos'}</h2>${next.map((w) => card(w, token)).join('')}` : ''}
    ${past.length ? `<h2 class="sec">Días anteriores</h2>${past.map((w) => card(w, token)).join('')}` : ''}
    <p class="muted small center guest-foot">Este enlace funciona hasta el ${esc(fmtLong(data.end_date))}. No lo compartas: es solo para ti.</p>
    <p class="center">${langButton()}</p>
  </div></main>`;
  wireTheme(app);
}

function renderGuestWorkout(app, store, token, data, w) {
  const results = JSON.parse(JSON.stringify(w.results || {}));
  let comment = w.client_comment || '';
  const items = w.items || [];
  const labels = computeLabels(items);
  const home = `#/invitado/${esc(token)}`;
  const block = (title, text) => (text && text.trim() ? `<section class="cblock"><h2>${title}</h2><p class="pre">${esc(text)}</p></section>` : '');

  const itemCard = (it, i) => {
    const hist = it.kind === 'exercise' ? exerciseHistory(data.workouts, it.name, w.id, 5) : [];
    const rx = itemRx(it);
    const grouped = it.linked || (i > 0 && items[i - 1].linked);
    return `<section class="ccard ${grouped ? 'grouped' : ''}">
      <div class="ccard-head"><span class="lbl big">${labels[i]}</span><h3>${esc(it.name || (it.kind === 'circuit' ? 'Circuito' : 'Ejercicio'))}</h3></div>
      ${grouped && it.linked ? '<div class="superset-note">Superserie: haz este y el siguiente seguidos</div>' : ''}
      ${rx ? `<div class="presc-big pre">${esc(rx)}</div>` : ''}
      ${videoHTML(it.video_url, 'Ver cómo se hace')}
      <label class="res-label">Lo que hiciste
        <textarea class="res" data-item="${esc(it.id)}" rows="2" placeholder="Ej: 10, 10, 8 con 12 kg">${esc((results[it.id] || {}).text || '')}</textarea></label>
      ${hist.length ? `<details class="hist"><summary>Ver lo que hiciste antes (${hist.length})</summary>
        <ul>${hist.map((h) => `<li><b>${esc(fmtShort(h.date))}:</b> ${esc(h.text)}</li>`).join('')}</ul></details>` : ''}
    </section>`;
  };

  const apply = (r) => { Object.assign(w, r); };
  let saving = Promise.resolve();
  const stateEl = () => app.querySelector('#save-state');
  const persist = (completed, redraw) => {
    const el = stateEl(); if (el) el.textContent = 'Guardando…';
    saving = saving.then(async () => {
      try {
        apply(await store.log(w.id, results, comment, completed));
        const el2 = stateEl(); if (el2) el2.textContent = 'Guardado ✓';
        if (redraw) { toast(completed ? '¡Excelente trabajo! 💪 Tu entrenador ya lo puede ver.' : 'Listo'); draw(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
      } catch (err) {
        const el2 = stateEl(); if (el2) el2.textContent = 'No se pudo guardar. Revisa tu internet.';
        toast(err.message, 'err');
      }
    });
    return saving;
  };
  let timer = null;
  const fire = () => { timer = null; persist(!!w.completed_at, false); };
  const autosave = () => { clearTimeout(timer); timer = setTimeout(fire, 1200); const el = stateEl(); if (el) el.textContent = 'Escribiendo…'; };
  const flush = () => { if (timer) { clearTimeout(timer); fire(); } };
  window.addEventListener('hashchange', flush, { once: true });
  window.addEventListener('pagehide', flush, { once: true });

  function draw() {
    const st = workoutStatus(w);
    const done = !!w.completed_at;
    app.innerHTML = `${bar()}<main><div class="page client workout">
      <a class="back big" href="${home}">← Volver</a>
      <p class="muted w-date">${esc(cap(fmtLong(w.date)))}</p>
      <h1>${esc(w.title || 'Entrenamiento')}</h1>
      ${done ? '<div class="done-banner">✓ Ya marcaste este entrenamiento como terminado</div>' : ''}
      ${st.key === 'missed' ? `<div class="missed-banner">Marcado como "no pude hacerlo"${w.missed_reason ? ': ' + esc(w.missed_reason) : ''}</div>` : ''}
      ${w.notes ? `<section class="cblock intro"><p class="pre">${esc(w.notes)}</p></section>` : ''}
      ${block('Calentamiento', w.warmup)}
      ${items.map(itemCard).join('')}
      ${block('Vuelta a la calma', w.cooldown)}
      <section class="cblock"><h2>Comentario para tu entrenador</h2>
        <textarea id="gcomment" rows="3" placeholder="¿Cómo te sentiste? ¿Alguna molestia?">${esc(comment)}</textarea></section>
      <div class="save-state" id="save-state" aria-live="polite"></div>
      <div class="finish">
        ${done
          ? '<button class="btn block big ghost" id="undo">Marcar como NO terminado</button>'
          : `<button class="btn block big primary" id="finish">✓ Terminé el entrenamiento</button>
             ${st.key !== 'missed' ? '<button class="btn block ghost" id="cant">No pude hacerlo</button>' : ''}`}
      </div>
    </div></main>`;
    wireTheme(app);
    wireVideos(app);
    app.querySelectorAll('textarea.res').forEach((ta) => ta.addEventListener('input', () => { results[ta.dataset.item] = { text: ta.value }; autosave(); }));
    app.querySelector('#gcomment').addEventListener('input', (e) => { comment = e.target.value; autosave(); });
    const fin = app.querySelector('#finish'); if (fin) fin.addEventListener('click', () => { clearTimeout(timer); timer = null; persist(true, true); });
    const undo = app.querySelector('#undo'); if (undo) undo.addEventListener('click', () => { clearTimeout(timer); timer = null; persist(false, true); });
    const cant = app.querySelector('#cant');
    if (cant) cant.addEventListener('click', () => {
      const m = openModal(`<div class="modal-head"><h2>¿Por qué no pudiste?</h2><button class="icon-btn" data-close aria-label="Cerrar">✕</button></div>
        <div class="modal-body reasons">${MISS_REASONS.map((r) => `<button class="btn block big" data-r="${esc(r)}">${esc(r)}</button>`).join('')}</div>`);
      m.el.querySelectorAll('[data-r]').forEach((b) => b.addEventListener('click', async () => {
        try { flush(); await saving; apply(await store.setStatus(w.id, 'missed', b.dataset.r)); m.close(); toast('Listo, tu entrenador ya lo sabe'); draw(); }
        catch (err) { toast(err.message, 'err'); }
      }));
    });
  }
  draw();
}
