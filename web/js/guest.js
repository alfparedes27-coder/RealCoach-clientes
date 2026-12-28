// Vista del INVITADO: se abre con un enlace temporal, sin usuario ni contraseña.
// Solo muestra los entrenamientos del enlace; todo lo valida la base de datos.
import { getLang } from './i18n.js';
import { esc, today, fmtLong, fmtShort, themeBtn, toast } from './util.js';
import { unitScreen } from './weights.js';
import { bigCard, workoutSheet } from './workout-sheet.js';

const langButton = () => `<button class="lang-btn" data-lang title="${getLang() === 'en' ? 'Cambiar a español' : 'Switch to English'}">${getLang() === 'en' ? 'Español' : 'English'}</button>`;
const frame = (html) => `<header class="topbar client-bar"><span class="brand"><span class="logo">RC</span><span>Real Coach</span></span><nav></nav>
  ${themeBtn()}</header><main>${html}</main>`;

// `store` = createGuestStore / createDemoGuestStore. `state` guarda lo leído mientras se navega dentro del enlace.
export async function renderGuest(app, store, token, workoutId, state) {
  if (!state.data) {
    app.innerHTML = '<div class="splash"><span class="logo big">RC</span></div>';
    state.data = await store.view();
  }
  const { data } = state;
  if (!data || !data.ok) {
    app.innerHTML = frame(`<div class="page client"><div class="error-box guest-closed">
      <h2>Este enlace ya no está activo</h2>
      <p>Venció o tu entrenador lo desactivó. Si todavía lo necesitas, pídele uno nuevo.</p></div></div>`);
    return;
  }
  if (!data.unit || state.askUnit) {
    app.innerHTML = frame(unitScreen(data.name, data.unit));
    app.querySelectorAll('[data-setunit]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      try { await store.setUnit(b.dataset.setunit); data.unit = b.dataset.setunit; state.askUnit = false; await renderGuest(app, store, token, workoutId, state); window.scrollTo(0, 0); }
      catch (err) { b.disabled = false; toast(err.message, 'err'); }
    }));
    return;
  }
  const home = `#/invitado/${esc(token)}`;
  const ws = data.workouts || [];
  const w = workoutId && ws.find((x) => x.id === workoutId && x.kind !== 'rest');
  if (w) {
    workoutSheet(app, {
      w, history: ws, frame, unit: data.unit, back: `<a class="back big" href="${home}">← Volver</a>`,
      log: (results, comment, completed) => store.log(w.id, results, comment, completed),
      miss: (reason) => store.setStatus(w.id, 'missed', reason),
      clear: () => store.setStatus(w.id, 'clear'),
      track: (seen, videos, day) => store.track(w.id, seen, videos, day),
      comments: (comment) => `<section class="cblock"><h2>Comentario para tu entrenador</h2>
        <textarea id="gcomment" rows="3" placeholder="¿Cómo te sentiste? ¿Alguna molestia?">${esc(comment)}</textarea></section>`,
      wire({ setComment }) { app.querySelector('#gcomment').addEventListener('input', (e) => setComment(e.target.value)); },
    });
    return;
  }
  const cards = (list) => list.map((x) => bigCard(x, `${home}/w/${esc(x.id)}`)).join('');
  const t = today();
  const todays = ws.filter((x) => x.date === t);
  const next = ws.filter((x) => x.date > t);
  const past = ws.filter((x) => x.date < t).reverse();
  app.innerHTML = frame(`<div class="page client">
    <h1 class="hello">Hola${data.name ? ', ' + esc(data.name) : ''} 👋</h1>
    <p class="muted today-line">Tus entrenamientos del ${esc(fmtShort(data.start_date))} al ${esc(fmtShort(data.end_date))}.</p>
    ${!ws.length ? '<div class="rest-day">Tu entrenador todavía no ha puesto entrenamientos en estas fechas. Vuelve a abrir este enlace más tarde.</div>' : ''}
    ${todays.length ? `<h2 class="sec">Hoy</h2>${cards(todays)}` : ''}
    ${next.length ? `<h2 class="sec">${todays.length || past.length ? 'Próximos días' : 'Tus entrenamientos'}</h2>${cards(next)}` : ''}
    ${past.length ? `<h2 class="sec">Días anteriores</h2>${cards(past)}` : ''}
    <p class="muted small center guest-foot">Este enlace funciona hasta el ${esc(fmtLong(data.end_date))}. No lo compartas: es solo para ti.</p>
    <p class="muted center">${data.unit === 'kg' ? 'Anotas tus pesos en kilos.' : 'Anotas tus pesos en libras.'} <button class="linkish" id="unit">Cambiar</button></p>
    <p class="center">${langButton()}</p>
  </div>`);
  app.querySelector('#unit').addEventListener('click', () => { state.askUnit = true; renderGuest(app, store, token, workoutId, state); window.scrollTo(0, 0); });
}
