// Lo que ve quien entrena, sea cliente con cuenta o invitado con enlace:
// la tarjeta de cada día y la hoja del entrenamiento (videos, "lo que hiciste", terminar).
import {
  esc, cap, fmtRelative, fmtLong, fmtShort, computeLabels, itemRx, videoHTML, wireVideos,
  exerciseHistory, workoutStatus, toast, MISS_REASONS, openModal, modalHead, openVideoModal, icon,
} from './util.js';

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
//   back       enlace "← …" de arriba, en HTML
//   itemFoot   (it) => HTML al pie de cada ejercicio
//   comments   () => HTML de la sección final de comentarios
//   wire       conecta los botones propios de quien la usa, después de cada dibujo
//   frame      envuelve la hoja (el invitado le pone su barra superior)
export function workoutSheet(root, { w, history, log, miss, back, itemFoot = () => '', comments, wire, frame = (html) => html }) {
  const results = JSON.parse(JSON.stringify(w.results || {}));
  const items = w.items || [];
  const labels = computeLabels(items);
  let comment = w.client_comment || '';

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
        if (completed === undefined) return;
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
    flush(); left = true;
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('pagehide', flush);
  }, { once: true });

  // ---------- Dibujo ----------
  const block = (title, text) => (text && text.trim() ? `<section class="cblock"><h2>${title}</h2><p class="pre">${esc(text)}</p></section>` : '');
  const itemCard = (it, i) => {
    const hist = it.kind === 'exercise' ? exerciseHistory(history, it.name, w.id) : [];
    const rx = itemRx(it);
    const grouped = it.linked || (i > 0 && items[i - 1].linked);
    return `<section class="ccard ${grouped ? 'grouped' : ''}">
      <div class="ccard-head"><span class="lbl big">${labels[i]}</span><h3>${esc(it.name || (it.kind === 'circuit' ? 'Circuito' : 'Ejercicio'))}</h3></div>
      ${it.linked ? '<div class="superset-note">Superserie: haz este y el siguiente seguidos</div>' : ''}
      ${rx ? `<div class="presc-big pre">${esc(rx)}</div>` : ''}
      ${videoHTML(it.video_url, 'Ver cómo se hace')}
      ${(it.videos || []).length ? `<div class="vid-chips">${it.videos.map((v) => `<button type="button" data-vurl="${esc(v.url)}">${icon('video', 14)} <span>${esc(v.name)}</span></button>`).join('')}</div>` : ''}
      <label class="res-label">Lo que hiciste
        <textarea class="res" data-item="${esc(it.id)}" rows="2" placeholder="Ej: 10, 10, 8 con 12 kg">${esc((results[it.id] || {}).text || '')}</textarea></label>
      ${hist.length ? `<details class="hist"><summary>Ver lo que hiciste antes (${hist.length})</summary>
        <ul>${hist.map((h) => `<li><b>${esc(fmtShort(h.date))}:</b> ${esc(h.text)}</li>`).join('')}</ul></details>` : ''}
      ${itemFoot(it)}
    </section>`;
  };

  function draw() {
    const missed = workoutStatus(w).key === 'missed';
    const done = !!w.completed_at;
    root.innerHTML = frame(`<div class="page client workout">
      ${back}
      <p class="muted w-date">${esc(cap(fmtLong(w.date)))}</p>
      <h1>${esc(w.title || 'Entrenamiento')}</h1>
      ${done ? '<div class="done-banner">✓ Ya marcaste este entrenamiento como terminado</div>' : ''}
      ${missed ? `<div class="missed-banner">Marcado como "no pude hacerlo"${w.missed_reason ? ': ' + esc(w.missed_reason) : ''}</div>` : ''}
      ${w.notes ? `<section class="cblock intro"><p class="pre">${esc(w.notes)}</p></section>` : ''}
      ${block('Calentamiento', w.warmup)}
      ${items.map(itemCard).join('')}
      ${block('Vuelta a la calma', w.cooldown)}
      ${comments(comment)}
      <div class="save-state" id="save-state" aria-live="polite"></div>
      <div class="finish">
        ${done
          ? '<button class="btn block big ghost" id="undo">Marcar como NO terminado</button>'
          : `<button class="btn block big primary" id="finish">✓ Terminé el entrenamiento</button>
             ${missed ? '' : '<button class="btn block ghost" id="cant">No pude hacerlo</button>'}`}
      </div>
    </div>`);
    wireVideos(root);
    root.querySelectorAll('[data-vurl]').forEach((b) => b.addEventListener('click', () => openVideoModal(b.dataset.vurl, b.textContent.trim())));
    root.querySelectorAll('textarea.res').forEach((ta) => ta.addEventListener('input', () => { results[ta.dataset.item] = { text: ta.value }; autosave(); }));
    const on = (id, fn) => { const b = root.querySelector(id); if (b) b.addEventListener('click', fn); };
    on('#finish', () => persist(true));
    on('#undo', () => persist(false));
    on('#cant', missDialog);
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
