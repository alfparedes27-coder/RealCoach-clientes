// Ventana para crear o editar un ejercicio de la biblioteca, con el video de YouTube
// revisado al momento (vista previa y aviso si el enlace no sirve).
// La usan la Biblioteca (página y panel) y el editor de entrenamientos del calendario.
import { esc, videoHTML, videoInfo, wireVideos, youtubeSearchUrl, openModal, confirmDialog, toast } from './util.js';

function videoState(url) {
  const u = (url || '').trim();
  if (!u) return { cls: '', text: 'Pega aquí el enlace del video (en YouTube: Compartir → Copiar).' };
  if (videoInfo(u)) return { cls: 'ok', text: '✓ Video encontrado. Tócalo para verlo.' };
  return { cls: 'bad', text: 'Ese enlace no es de un video de YouTube. Copia la dirección del video desde YouTube (Compartir → Copiar).' };
}

// ex: ejercicio existente (con id) o nuevo ({ name, video_url, notes }).
// onSaved(saved): si se pasa, se llama con el ejercicio guardado en lugar de recargar la página.
// focus: 'video' para empezar en el campo del video.
export function exerciseDialog(ctx, ex, { onSaved, onDeleted, focus } = {}) {
  const m = openModal(`<div class="modal-head"><h2>${ex.id ? 'Editar ejercicio' : 'Nuevo ejercicio'}</h2><button class="icon-btn" data-close aria-label="Cerrar">✕</button></div>
    <form class="modal-body form ex-form" id="f">
      <label>Nombre<input name="name" required value="${esc(ex.name || '')}" autocomplete="off"></label>
      <label>Video de YouTube
        <div class="ex-vid-row"><input name="video_url" value="${esc(ex.video_url || '')}" placeholder="https://youtu.be/…" autocomplete="off">
          ${navigator.clipboard && navigator.clipboard.readText ? '<button type="button" class="btn sm" id="paste">Pegar</button>' : ''}</div></label>
      <p class="ex-vid-state small" id="vstate"></p>
      <div class="row gap"><a class="btn sm ghost" id="yt" target="_blank" rel="noopener" href="${esc(youtubeSearchUrl(ex.name || ''))}">Buscar en YouTube</a></div>
      <div id="prev" class="ex-prev"></div>
      <label>Indicaciones por defecto (opcional)<textarea name="notes" rows="3" placeholder="Series, reps o indicaciones que se ponen solas al usar este ejercicio">${esc(ex.notes || '')}</textarea></label>
      <div class="modal-foot">${ex.id ? '<button type="button" class="btn ghost danger-text" id="del">Eliminar</button>' : ''}<span class="spacer"></span>
        <button type="button" class="btn ghost" data-close>Cancelar</button><button class="btn primary" id="save">Guardar</button></div>
    </form>`);
  const f = m.el.querySelector('#f');
  const prev = m.el.querySelector('#prev');
  const vstate = m.el.querySelector('#vstate');
  let shown = null;
  const refresh = () => {
    const url = f.video_url.value.trim();
    const st = videoState(url);
    vstate.className = 'ex-vid-state small ' + st.cls; vstate.textContent = st.text;
    if (url !== shown) { shown = url; prev.innerHTML = videoInfo(url) ? videoHTML(url, 'Vista previa') : ''; wireVideos(prev); }
  };
  refresh();
  f.video_url.addEventListener('input', refresh);
  f.video_url.addEventListener('paste', () => setTimeout(refresh, 0));
  f.name.addEventListener('input', () => { m.el.querySelector('#yt').href = youtubeSearchUrl(f.name.value); });
  const paste = m.el.querySelector('#paste');
  if (paste) paste.addEventListener('click', async () => {
    try { f.video_url.value = (await navigator.clipboard.readText()).trim(); refresh(); }
    catch { toast('Tu navegador no dejó leer lo copiado. Pégalo con Ctrl+V o manteniendo presionado.', 'err'); f.video_url.focus(); }
  });
  (focus === 'video' || (ex.name && !ex.video_url) ? f.video_url : f.name).focus();

  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const url = f.video_url.value.trim();
    if (url && !videoInfo(url)) { toast('Revisa el enlace del video: no es de YouTube.', 'err'); f.video_url.focus(); return; }
    const btn = m.el.querySelector('#save'); btn.disabled = true;
    try {
      const saved = await ctx.store.saveExercise({ ...ex, name: f.name.value.trim(), video_url: url, notes: f.notes.value });
      ctx.cache.exercises = null; m.close(); toast('Guardado');
      if (onSaved) onSaved(saved); else ctx.rerender();
    } catch (err) { btn.disabled = false; toast(err.message, 'err'); }
  });
  const del = m.el.querySelector('#del');
  if (del) del.addEventListener('click', async () => {
    if (!await confirmDialog(`¿Eliminar "${ex.name}" de la biblioteca? Los entrenamientos ya creados no cambian.`, 'Eliminar')) return;
    try {
      await ctx.store.deleteExercise(ex.id); ctx.cache.exercises = null; m.close(); toast('Eliminado');
      if (onDeleted) onDeleted(ex); else ctx.rerender();
    } catch (err) { toast(err.message, 'err'); }
  });
  return m;
}
