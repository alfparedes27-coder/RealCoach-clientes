// Vistas del CLIENTE (pensadas para el celular, letra grande, pocos botones).
import {
  esc, today, addDays, fmtRelative, fmtLong, fmtShort, computeLabels, prescription, videoHTML, wireVideos,
  exerciseHistory, workoutStatus, toast,
} from './util.js';

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

async function loadMine(ctx) {
  ctx.cache.mine = await ctx.store.listWorkouts(ctx.profile.id);
  return ctx.cache.mine;
}

function bigCard(w) {
  const st = workoutStatus(w);
  const n = (w.items || []).length;
  return `<a class="big-card st-${st.key}" href="#/entreno/${esc(w.id)}">
    <div class="big-card-top"><span class="big-date">${esc(fmtRelative(w.date))}</span>${st.key === 'today' ? '' : `<span class="chip ${st.key}">${st.text}</span>`}</div>
    <div class="big-title">${esc(w.title || 'Entrenamiento')}</div>
    <div class="muted">${n} ${n === 1 ? 'ejercicio' : 'ejercicios'}</div></a>`;
}

export async function renderClientHome(ctx, view) {
  view.innerHTML = `<div class="page client"><p class="muted">Cargando…</p></div>`;
  const mine = await loadMine(ctx);
  const t = today();
  const todays = mine.filter((w) => w.date === t);
  const next = mine.filter((w) => w.date > t && w.date <= addDays(t, 7));
  const pending = mine.filter((w) => w.date < t && w.date >= addDays(t, -3) && !w.completed_at);
  const first = (ctx.profile.full_name || '').split(' ')[0];

  view.innerHTML = `<div class="page client">
    <h1 class="hello">Hola${first ? ', ' + esc(first) : ''} 👋</h1>
    <p class="muted today-line">Hoy es ${esc(fmtLong(t))}</p>
    <h2 class="sec">Hoy</h2>
    ${todays.length ? todays.map(bigCard).join('') : '<div class="rest-day">Hoy no tienes entrenamiento. ¡Descansa! 😌</div>'}
    ${pending.length ? `<h2 class="sec">Te faltó registrar</h2>${pending.map(bigCard).join('')}` : ''}
    <h2 class="sec">Próximos días</h2>
    ${next.length ? next.map(bigCard).join('') : '<p class="muted">Tu entrenador aún no ha programado los próximos días.</p>'}
    <a class="btn block ghost big" href="#/historial">Ver entrenamientos anteriores</a>
  </div>`;
}

export async function renderClientHistory(ctx, view) {
  view.innerHTML = `<div class="page client"><p class="muted">Cargando…</p></div>`;
  const mine = await loadMine(ctx);
  const t = today();
  const past = mine.filter((w) => w.date < t).sort((a, b) => (a.date < b.date ? 1 : -1));
  view.innerHTML = `<div class="page client"><a class="back big" href="#/">← Inicio</a><h1>Entrenamientos anteriores</h1>
    ${past.length ? past.map(bigCard).join('') : '<p class="muted">Todavía no hay entrenamientos anteriores.</p>'}</div>`;
}

export async function renderClientWorkout(ctx, view, id) {
  view.innerHTML = `<div class="page client"><p class="muted">Cargando…</p></div>`;
  const mine = ctx.cache.mine || await loadMine(ctx);
  let w = await ctx.store.getWorkout(id);
  if (!w) { view.innerHTML = `<div class="page client"><p>No encontré este entrenamiento.</p><a class="btn big" href="#/">Volver</a></div>`; return; }
  const results = JSON.parse(JSON.stringify(w.results || {}));
  let comment = w.client_comment || '';
  const items = w.items || [];
  const labels = computeLabels(items);

  const block = (title, text) => text && text.trim() ? `<section class="cblock"><h2>${title}</h2><p class="pre">${esc(text)}</p></section>` : '';

  const itemCard = (it, i) => {
    const hist = it.kind === 'exercise' ? exerciseHistory(mine, it.name, w.id, 5) : [];
    const p = it.kind === 'exercise' ? prescription(it) : '';
    const grouped = it.linked || (i > 0 && items[i - 1].linked);
    return `<section class="ccard ${grouped ? 'grouped' : ''}" data-id="${esc(it.id)}">
      <div class="ccard-head"><span class="lbl big">${labels[i]}</span><h3>${esc(it.name || (it.kind === 'circuit' ? 'Circuito' : 'Ejercicio'))}</h3></div>
      ${grouped && it.linked ? '<div class="superset-note">Superserie: haz este y el siguiente seguidos</div>' : ''}
      ${p ? `<div class="presc-big">${esc(p)}</div>` : ''}
      ${it.notes ? `<p class="pre notes">${esc(it.notes)}</p>` : ''}
      ${videoHTML(it.video_url, 'Ver cómo se hace')}
      <label class="res-label">Lo que hiciste
        <textarea class="res" data-item="${esc(it.id)}" rows="2" placeholder="Ej: 10, 10, 8 con 12 kg">${esc((results[it.id] || {}).text || '')}</textarea></label>
      ${hist.length ? `<details class="hist"><summary>Ver lo que hiciste antes (${hist.length})</summary>
        <ul>${hist.map((h) => `<li><b>${esc(fmtShort(h.date))}:</b> ${esc(h.text)}</li>`).join('')}</ul></details>` : ''}
    </section>`;
  };

  const draw = () => {
    const done = !!w.completed_at;
    view.innerHTML = `<div class="page client workout">
      <a class="back big" href="#/">← Inicio</a>
      <p class="muted w-date">${esc(cap(fmtLong(w.date)))}</p>
      <h1>${esc(w.title || 'Entrenamiento')}</h1>
      ${done ? '<div class="done-banner">✓ Ya marcaste este entrenamiento como terminado</div>' : ''}
      ${block('Calentamiento', w.warmup)}
      ${items.map(itemCard).join('')}
      ${block('Vuelta a la calma', w.cooldown)}
      <section class="cblock"><h2>Comentario para tu entrenador</h2>
        <textarea id="comment" rows="3" placeholder="¿Cómo te sentiste? ¿Alguna molestia?">${esc(comment)}</textarea></section>
      <div class="save-state" id="save-state" aria-live="polite"></div>
      <div class="finish">
        ${done
          ? '<button class="btn block big ghost" id="undo">Marcar como NO terminado</button>'
          : '<button class="btn block big primary" id="finish">✓ Terminé el entrenamiento</button>'}
      </div>
    </div>`;
    wireVideos(view);
    view.querySelectorAll('textarea.res').forEach((ta) => ta.addEventListener('input', () => {
      results[ta.dataset.item] = { text: ta.value }; autosave();
    }));
    view.querySelector('#comment').addEventListener('input', (e) => { comment = e.target.value; autosave(); });
    const fin = view.querySelector('#finish');
    if (fin) fin.addEventListener('click', () => persist(true, true));
    const undo = view.querySelector('#undo');
    if (undo) undo.addEventListener('click', () => persist(false, true));
  };

  let saving = Promise.resolve();
  const stateEl = () => view.querySelector('#save-state');
  async function persist(completed, redraw) {
    const el = stateEl(); if (el) el.textContent = 'Guardando…';
    saving = saving.then(async () => {
      try {
        w = await ctx.store.logWorkout(w.id, results, comment, completed);
        const i = mine.findIndex((x) => x.id === w.id); if (i >= 0) mine[i] = w;
        const el2 = stateEl(); if (el2) el2.textContent = 'Guardado ✓';
        if (redraw) {
          toast(completed ? '¡Excelente trabajo! 💪 Tu entrenador ya lo puede ver.' : 'Listo');
          draw(); window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      } catch (err) {
        const el2 = stateEl(); if (el2) el2.textContent = 'No se pudo guardar. Revisa tu internet.';
        toast(err.message, 'err');
      }
    });
    return saving;
  }
  // Guardado automático mientras escribe (y al salir de la pantalla).
  let timer = null;
  const fire = () => { timer = null; persist(!!w.completed_at, false); };
  const autosave = () => { clearTimeout(timer); timer = setTimeout(fire, 1200); const el = stateEl(); if (el) el.textContent = 'Escribiendo…'; };
  const flush = () => { if (timer) { clearTimeout(timer); fire(); } };
  window.addEventListener('hashchange', flush, { once: true });
  window.addEventListener('pagehide', flush, { once: true });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
  draw();
}
