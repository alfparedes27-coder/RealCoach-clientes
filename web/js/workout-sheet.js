// Lo que ve quien entrena, sea cliente con cuenta o invitado con enlace:
// la tarjeta de cada día y la hoja del entrenamiento (videos, "lo que hiciste", terminar).
import {
  esc, cap, fmtRelative, fmtLong, fmtShort, computeLabels, itemRx, videoHTML, wireVideos,
  exerciseHistory, workoutStatus, toast, today, MISS_REASONS, openModal, modalHead, openVideoModal, icon,
} from './util.js';
import { ls } from './ls.js';
import { weightsHTML, wireWeights, otherUnitLine } from './weights.js';

// Avisa a la base qué vio quien entrena: ejercicios que tuvo en pantalla y videos que abrió.
// Con eso la base decide si el entrenamiento se da por hecho (VERSIÓN 12 de schema.sql).
// Va por detrás: si falla no molesta, y lo pendiente se manda en el siguiente aviso.
function tracker(w, track) {
  // Si el entrenador abre el enlace de un cliente para revisarlo, no cuenta.
  if (!track || w.kind === 'rest' || ls.get('rc-role') === 'coach') return { watch() {}, stop() {}, soon() {} };
  const seen = new Set(), videos = new Set();
  let timer = null, view = null;
  const send = async () => {
    clearTimeout(timer); timer = null;
    const s = [...seen], v = [...videos];
    try { Object.assign(w, await track(s, v, today())); s.forEach((x) => seen.delete(x)); v.forEach((x) => videos.delete(x)); }
    catch { /* se reintenta con la próxima actividad */ }
  };
  const soon = () => { if (!timer) timer = setTimeout(send, 3000); };
  const onVis = () => { if (document.visibilityState === 'visible') soon(); else if (timer) send(); };
  document.addEventListener('visibilitychange', onVis);
  send();
  return {
    soon,
    watch(root) {
      if (view) view.disconnect();
      const wait = new Map();
      // "Visto" = al menos 1,5 segundos en pantalla; pasar de largo no cuenta.
      view = new IntersectionObserver((list) => list.forEach((e) => {
        const id = e.target.dataset.it;
        const on = e.isIntersecting && (e.intersectionRatio >= 0.5 || e.intersectionRect.height >= window.innerHeight * 0.4);
        if (!on) { clearTimeout(wait.get(id)); wait.delete(id); } else if (!wait.has(id)) wait.set(id, setTimeout(() => { seen.add(id); soon(); }, 1500));
      }), { threshold: [0, 0.25, 0.5, 0.75, 1] });
      root.querySelectorAll('.ccard[data-it]').forEach((c) => {
        view.observe(c);
        c.addEventListener('click', (e) => {
          const b = e.target.closest('.video[data-embed], [data-vurl]'); if (!b) return;
          seen.add(c.dataset.it); videos.add(`${c.dataset.it}:${b.dataset.k || 0}`); soon();
        }, true);
      });
    },
    stop() { if (view) view.disconnect(); if (timer) send(); document.removeEventListener('visibilitychange', onVis); },
  };
}

export function bigCard(w, href) {
  const top = (chip = '') => `<div class="big-card-top"><span class="big-date">${esc(cap(fmtRelative(w.date)))}</span>${chip}</div>`;
  if (w.kind === 'rest') {
    return `<div class="big-card st-rest">${top()}
      <div class="big-title">${esc(w.title || 'Descanso')} 😌</div>${w.notes ? `<div class="muted pre">${esc(w.notes)}</div>` : ''}</div>`;
  }
  const st = workoutStatus(w);
  const n = (w.items || []).length;
  return `<a class="big-card st-${st.key}" href="${href}">
    ${top(st.key === 'today' ? '' : `<span class="chip ${st.key}">${st.text}</span>`)}
    <div class="big-title">${esc(w.title || 'Entrenamiento')}</div>
    <div class="muted">${n} ${n === 1 ? 'ejercicio' : 'ejercicios'}</div></a>`;
}

// Dibuja la hoja de un entrenamiento dentro de root y guarda sola lo que se anota.
//   w          entrenamiento (se actualiza aquí mismo con lo que responde la base)
//   history    entrenamientos anteriores, para "Ver lo que hiciste antes"
//   log        (results, comment, completed) => campos guardados
//   miss       (motivo) => campos guardados
//   clear      () => campos guardados, sin estado
//   track      (vistos, videos, día) => campos guardados; registra la actividad
//   unit       'kg' | 'lb': en qué anota sus pesos
//   back       enlace "← …" de arriba, en HTML
//   itemFoot   (it) => HTML al pie de cada ejercicio
//   comments   () => HTML de la sección final de comentarios
//   wire       conecta los botones propios de quien la usa, después de cada dibujo
//   frame      envuelve la hoja (el invitado le pone su barra superior)
export function workoutSheet(root, { w, history, log, miss, clear, track, unit, back, itemFoot = () => '', comments, wire, frame = (html) => html }) {
  const results = JSON.parse(JSON.stringify(w.results || {}));
  const items = w.items || [];
  const labels = computeLabels(items);
  let comment = w.client_comment || '';

  const activity = tracker(w, track);

  // ---------- Guardado: solo mientras escribe, y al salir de la pantalla ----------
  let saving = Promise.resolve();
  let timer = null;
  let left = false; // ya se fue a otra pantalla: se guarda, pero no se vuelve a dibujar
  const setState = (text) => { const el = root.querySelector('#save-state'); if (el) el.textContent = text; };
  // completed: true / false al tocar un botón; sin valor = dejarlo como esté.
  const persist = (completed) => {
    clearTimeout(timer); timer = null;
    setState('Guardando…');
    saving = saving.then(async () => {
      try {
        Object.assign(w, await log(results, comment, completed ?? !!w.completed_at));
        setState('Guardado ✓');
        if (completed === undefined) { if (!left) activity.soon(); return; }
        toast(completed ? '¡Excelente trabajo! 💪 Tu entrenador ya lo puede ver.' : 'Listo');
        if (left) return;
        draw(); window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch (err) {
        setState('No se pudo guardar. Revisa tu internet.');
        toast(err.message, 'err');
      }
    });
  };
  const autosave = () => { clearTimeout(timer); timer = setTimeout(persist, 1200); setState('Escribiendo…'); };
  const flush = () => { if (timer) persist(); };
  const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', flush);
  window.addEventListener('hashchange', () => {
    flush(); left = true; activity.stop();
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('pagehide', flush);
  }, { once: true });

  // ---------- Dibujo ----------
  const block = (title, text) => (text && text.trim() ? `<section class="cblock"><h2>${title}</h2><p class="pre">${esc(text)}</p></section>` : '');
  const itemCard = (it, i) => {
    const hist = it.kind === 'exercise' ? exerciseHistory(history, it.name, w.id) : [];
    const rx = itemRx(it);
    const conv = otherUnitLine(rx, unit);
    const sets = weightsHTML(it, results[it.id], unit);
    const grouped = it.linked || (i > 0 && items[i - 1].linked);
    return `<section class="ccard ${grouped ? 'grouped' : ''}" data-it="${esc(it.id)}">
      <div class="ccard-head"><span class="lbl big">${labels[i]}</span><h3>${esc(it.name || (it.kind === 'circuit' ? 'Circuito' : 'Ejercicio'))}</h3></div>
      ${it.linked ? '<div class="superset-note">Superserie: haz este y el siguiente seguidos</div>' : ''}
      ${rx ? `<div class="presc-big pre">${esc(rx)}</div>` : ''}
      ${conv ? `<div class="muted small own-text">${esc(conv)}</div>` : ''}
      ${videoHTML(it.video_url, 'Ver cómo se hace')}
      ${(it.videos || []).length ? `<div class="vid-chips">${it.videos.map((v, k) => `<button type="button" data-k="${k + 1}" data-vurl="${esc(v.url)}">${icon('video', 14)} <span>${esc(v.name)}</span></button>`).join('')}</div>` : ''}
      ${sets}
      <label class="res-label">${sets ? 'Notas (opcional)' : 'Lo que hiciste'}
        <textarea class="res" data-item="${esc(it.id)}" rows="2" placeholder="${sets ? 'Ej: la última serie me costó' : 'Ej: 10, 10, 8 con 12 kg'}">${esc((results[it.id] || {}).text || '')}</textarea></label>
      ${hist.length ? `<details class="hist"><summary>Ver lo que hiciste antes (${hist.length})</summary>
        <ul>${hist.map((h) => `<li><b>${esc(fmtShort(h.date))}:</b> ${esc(h.text)}</li>`).join('')}</ul></details>` : ''}
      ${itemFoot(it)}
    </section>`;
  };

  function draw() {
    const missed = workoutStatus(w).key === 'missed';
    const done = !!w.completed_at;
    const auto = done && !!w.completed_auto; // lo detectó la app; todavía puede confirmarlo
    root.innerHTML = frame(`<div class="page client workout">
      ${back}
      <p class="muted w-date">${esc(cap(fmtLong(w.date)))}</p>
      <h1>${esc(w.title || 'Entrenamiento')}</h1>
      ${auto ? '<div class="done-banner">✓ Lo registramos como hecho porque lo abriste y lo seguiste</div>'
        : done ? '<div class="done-banner">✓ Ya marcaste este entrenamiento como terminado</div>' : ''}
      ${missed ? `<div class="missed-banner">Marcado como "no pude hacerlo"${w.missed_reason ? ': ' + esc(w.missed_reason) : ''}</div>` : ''}
      ${w.notes ? `<section class="cblock intro"><p class="pre">${esc(w.notes)}</p></section>` : ''}
      ${block('Calentamiento', w.warmup)}
      ${items.map(itemCard).join('')}
      ${block('Vuelta a la calma', w.cooldown)}
      ${comments(comment)}
      <div class="save-state" id="save-state" aria-live="polite"></div>
      <div class="finish">
        ${auto
          ? `<button class="btn block big primary" id="finish">✓ Sí, lo terminé</button>
             <button class="btn block ghost" id="unauto">No lo hice</button>`
          : done ? '<button class="btn block big ghost" id="undo">Marcar como NO terminado</button>'
          : `<button class="btn block big primary" id="finish">✓ Terminé el entrenamiento</button>
             ${missed ? '' : '<button class="btn block ghost" id="cant">No pude hacerlo</button>'}`}
      </div>
      ${track ? '<p class="muted small center">Tu entrenador puede ver qué entrenamientos abriste.</p>' : ''}
    </div>`);
    wireVideos(root);
    activity.watch(root);
    root.querySelectorAll('[data-vurl]').forEach((b) => b.addEventListener('click', () => openVideoModal(b.dataset.vurl, b.textContent.trim())));
    root.querySelectorAll('textarea.res').forEach((ta) => ta.addEventListener('input', () => { results[ta.dataset.item] = { ...results[ta.dataset.item], text: ta.value }; autosave(); }));
    wireWeights(root, { items, unit, get: (id) => results[id], set: (id, patch) => { results[id] = { ...results[id], ...patch }; autosave(); } });
    const on = (id, fn) => { const b = root.querySelector(id); if (b) b.addEventListener('click', fn); };
    on('#finish', () => persist(true));
    on('#undo', () => persist(false));
    on('#cant', missDialog);
    on('#unauto', async () => {
      try { flush(); await saving; Object.assign(w, await clear()); toast('Listo'); draw(); window.scrollTo({ top: 0 }); } catch (err) { toast(err.message, 'err'); }
    });
    wire({ draw, flush, setComment(text) { comment = text; autosave(); } });
  }
  function missDialog() {
    const m = openModal(`${modalHead('¿Por qué no pudiste?')}
      <div class="modal-body reasons">${MISS_REASONS.map((r) => `<button class="btn block big" data-r="${esc(r)}">${esc(r)}</button>`).join('')}</div>`);
    m.el.querySelectorAll('[data-r]').forEach((b) => b.addEventListener('click', async () => {
      try { flush(); await saving; Object.assign(w, await miss(b.dataset.r)); m.close(); toast('Listo, tu entrenador ya lo sabe'); draw(); }
      catch (err) { toast(err.message, 'err'); }
    }));
  }
  draw();
}
