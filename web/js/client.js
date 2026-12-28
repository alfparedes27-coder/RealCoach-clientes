// Vistas del CLIENTE (pensadas para el celular, letra grande, pocos botones).
import { esc, today, addDays, fmtLong, fmtDateTime, toast, autoGrow, icon } from './util.js';
import { bigCard, workoutSheet } from './workout-sheet.js';
import { renderPhotos } from './photos.js';
import { unitScreen } from './weights.js';

const card = (w) => bigCard(w, `#/entreno/${esc(w.id)}`);
const LOADING = '<div class="page client"><p class="muted">Cargando…</p></div>';
const HOME = '<a class="back big" href="#/">← Inicio</a>';
// Puede adelantar o recuperar: ve los próximos 7 días y los de los últimos 7 que no registró.
const AHEAD = 7, BEHIND = 7;

// Pantalla de kilos o libras. Sale sola la primera vez y desde "Cambiar" en el inicio.
function askUnit(ctx, view, then) {
  view.innerHTML = unitScreen((ctx.profile.full_name || '').split(' ')[0], ctx.profile.unit);
  view.querySelectorAll('[data-setunit]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    try { await ctx.store.setUnit(b.dataset.setunit); ctx.profile.unit = b.dataset.setunit; await then(); window.scrollTo(0, 0); }
    catch (err) { b.disabled = false; toast(err.message, 'err'); }
  }));
}

export async function renderClientHome(ctx, view) {
  if (!ctx.profile.unit) return askUnit(ctx, view, () => renderClientHome(ctx, view));
  view.innerHTML = LOADING;
  const t = today();
  const mine = await ctx.store.listWorkouts(ctx.profile.id, addDays(t, -BEHIND), addDays(t, AHEAD));
  const todays = mine.filter((w) => w.date === t);
  const next = mine.filter((w) => w.date > t);
  const pending = mine.filter((w) => w.kind !== 'rest' && w.date < t && !w.completed_at && !w.missed_at);
  const first = (ctx.profile.full_name || '').split(' ')[0];

  view.innerHTML = `<div class="page client">
    <h1 class="hello">Hola${first ? ', ' + esc(first) : ''} 👋</h1>
    <p class="muted today-line">Hoy es ${esc(fmtLong(t))}</p>
    <h2 class="sec">Hoy</h2>
    ${todays.length ? todays.map(card).join('') : '<div class="rest-day">Hoy no tienes entrenamiento. ¡Descansa! 😌</div>'}
    ${pending.length ? `<h2 class="sec">Te faltó registrar</h2>${pending.map(card).join('')}` : ''}
    <h2 class="sec">Próximos días</h2>
    ${next.length ? next.map(card).join('') : '<p class="muted">Tu entrenador aún no ha programado los próximos días.</p>'}
    <a class="btn block ghost big" href="#/historial">Ver entrenamientos anteriores</a>
    <a class="btn block ghost big" href="#/fotos">${icon('cam', 20)} Tu equipo: fotos y lista</a>
    <p class="muted center">${ctx.profile.unit === 'kg' ? 'Anotas tus pesos en kilos.' : 'Anotas tus pesos en libras.'} <button class="linkish" id="unit">Cambiar</button></p>
  </div>`;
  view.querySelector('#unit').addEventListener('click', () => { askUnit(ctx, view, () => renderClientHome(ctx, view)); window.scrollTo(0, 0); });
}

// Todo el historial, del más reciente al más antiguo. Baja de a poco mientras se desplaza.
export async function renderClientHistory(ctx, view) {
  const PAGE = 40;
  view.innerHTML = LOADING;
  const t = today();
  const fetchPage = (from) => ctx.store.listPast(ctx.profile.id, t, from, PAGE);
  let rows = await fetchPage(0);
  view.innerHTML = `<div class="page client">${HOME}<h1>Entrenamientos anteriores</h1>
    ${rows.length ? rows.map(card).join('') : '<p class="muted">Todavía no hay entrenamientos anteriores.</p>'}</div>`;
  if (rows.length < PAGE) return;
  const page = view.querySelector('.page');
  const end = document.createElement('div'); page.append(end);
  let n = rows.length;
  const more = new IntersectionObserver(async ([e]) => {
    if (!e.isIntersecting) return;
    more.unobserve(end);
    try {
      rows = await fetchPage(n); n += rows.length;
      end.insertAdjacentHTML('beforebegin', rows.map(card).join(''));
      if (rows.length === PAGE) more.observe(end); else end.remove();
    } catch (err) { toast(err.message, 'err'); setTimeout(() => more.observe(end), 3000); }
  }, { rootMargin: '1200px' });
  more.observe(end);
}

export async function renderClientPhotos(ctx, view) {
  view.innerHTML = `<div class="page client">${HOME}<h1>Tu equipo</h1><div id="ph"><p class="muted">Cargando…</p></div></div>`;
  await renderPhotos(ctx, view.querySelector('#ph'), ctx.profile, { isClient: true });
}

function threadHTML(list, itemId) {
  return `<div class="thread" data-item="${esc(itemId || '')}">
    ${list.map((c) => `<div class="cmt ${c.author_role === 'client' ? 'me' : ''}">
      <span class="cmt-who">${c.author_role === 'client' ? 'Tú' : 'Tu entrenador'}</span>
      <span class="cmt-body pre">${esc(c.body)}</span><span class="cmt-time">${esc(fmtDateTime(c.created_at))}</span></div>`).join('')}
    <div class="cmt-new"><textarea rows="1" placeholder="${itemId ? 'Escribe un comentario sobre este ejercicio…' : '¿Cómo te sentiste? ¿Alguna molestia?'}"></textarea>
      <button class="btn" data-send>Enviar</button></div></div>`;
}

export async function renderClientWorkout(ctx, view, id) {
  if (!ctx.profile.unit) return askUnit(ctx, view, () => renderClientWorkout(ctx, view, id));
  view.innerHTML = LOADING;
  const [w, comments, history] = await Promise.all([
    ctx.store.getWorkout(id), ctx.store.listComments(id), ctx.store.listLogged(ctx.profile.id),
  ]);
  if (!w) { view.innerHTML = `<div class="page client"><p>No encontré este entrenamiento.</p><a class="btn big" href="#/">Volver</a></div>`; return; }
  const open = new Set(comments.map((c) => c.item_id).filter(Boolean)); // ejercicios con el hilo abierto

  workoutSheet(view, {
    w, history, unit: ctx.profile.unit, back: HOME,
    log: (results, comment, completed) => ctx.store.logWorkout(w.id, results, comment, completed),
    miss: (reason) => ctx.store.setStatus(w.id, 'missed', reason),
    clear: () => ctx.store.setStatus(w.id, 'clear'),
    track: (seen, videos, day) => ctx.store.trackWorkout(w.id, seen, videos, day),
    itemFoot: (it) => (open.has(it.id) ? threadHTML(comments.filter((c) => c.item_id === it.id), it.id)
      : `<button class="linkish cmt-open" data-open="${esc(it.id)}">💬 Comentar este ejercicio</button>`),
    comments: (comment) => `<section class="cblock"><h2>Comentarios para tu entrenador</h2>
        ${comment ? `<p class="pre muted">“${esc(comment)}”</p>` : ''}
        ${threadHTML(comments.filter((c) => !c.item_id), null)}</section>`,
    wire({ draw, flush }) {
      view.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => {
        flush(); open.add(b.dataset.open); draw();
        const ta = view.querySelector(`.thread[data-item="${b.dataset.open}"] textarea`); if (ta) ta.focus();
      }));
      view.querySelectorAll('.thread').forEach((th) => {
        const ta = th.querySelector('textarea'); const btn = th.querySelector('[data-send]');
        ta.addEventListener('input', () => autoGrow(ta));
        btn.addEventListener('click', async () => {
          const body = ta.value.trim(); if (!body) return;
          btn.disabled = true;
          try { comments.push(await ctx.store.addComment({ workout_id: w.id, item_id: th.dataset.item || null, body })); flush(); draw(); toast('Comentario enviado'); }
          catch (err) { btn.disabled = false; toast(err.message, 'err'); }
        });
      });
    },
  });
}
