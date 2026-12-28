// Real Coach — arranque, inicio de sesión y navegación.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config.js';
import { esc, toast, themeBtn, dropOldListeners, setTitle } from './util.js';
import { ls, ss } from './ls.js';
import { initI18n, getLang, setLang, hasLangChoice, tr } from './i18n.js';

// Cada parte de la app se descarga solo cuando hace falta: un cliente no baja lo del
// entrenador ni el modo demo. Si el archivo ya no existe porque se acaba de publicar
// una versión nueva, la página se recarga una vez para tomarla.
async function load(part) {
  try {
    const m = await part();
    ss.del('rc-reload');
    return m;
  } catch (err) {
    const again = ss.get('rc-reload');
    ss.set('rc-reload', '1');
    if (!navigator.onLine || again || !ss.get('rc-reload')) { console.error(err); throw new Error('Sin conexión a internet. Revisa tu señal e intenta de nuevo.'); }
    location.reload();
    return new Promise(() => {});
  }
}
const parts = {
  coach: () => import('./coach.js'),
  programs: () => import('./programs.js'),
  importer: () => import('./importer.js'),
  client: () => import('./client.js'),
  guest: () => import('./guest.js'),
  supabase: () => import('./data-supabase.js'),
  demo: () => import('./data-demo.js'),
};
const online = SUPABASE_URL && SUPABASE_ANON_KEY;

// Botón de idioma: muestra el idioma al que cambias.
const langBtn = () => `<button class="lang-btn" data-lang title="${getLang() === 'en' ? 'Cambiar a español' : 'Switch to English'}">${getLang() === 'en' ? 'ES' : 'EN'}</button>`;
// Idioma y tema funcionan igual en todas las pantallas.
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-lang]')) setLang(getLang() === 'en' ? 'es' : 'en');
  const th = e.target.closest('#theme');
  if (th) {
    const dark = document.body.classList.toggle('dark');
    ls.set('rc-theme', dark ? 'dark' : 'light');
    th.textContent = dark ? '☀' : '☾';
  }
});

const app = document.getElementById('app');
// El enlace del correo "recuperar contraseña" vuelve aquí con #…type=recovery,
// o con #error=… si ya venció. Se lee antes de que Supabase limpie la dirección.
const startHash = location.hash;
const startParams = new URLSearchParams(startHash.replace(/^#\/?/, ''));
const ctx = {
  store: null, profile: null, cache: {}, rerender: () => route(),
  recovering: startParams.get('type') === 'recovery',
  linkError: startParams.get('error_code') === 'otp_expired'
    ? 'El enlace ya venció o ya se usó. Pide uno nuevo aquí abajo.'
    : (startParams.get('error_description') || '').replace(/\+/g, ' '),
};
const goHome = () => { if (location.hash && location.hash !== '#/') location.hash = '#/'; else route(); };

function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, qs] = h.split('?');
  return { parts: path.split('/').filter(Boolean), params: new URLSearchParams(qs || '') };
}

function shell() {
  const isCoach = ctx.profile.role === 'coach';
  const cur = parseHash().parts[0] || '';
  const link = (href, label, key) => `<a href="${href}" class="${cur === key ? 'on' : ''}">${label}</a>`;
  app.innerHTML = `
    ${ctx.store.mode === 'demo' ? `<div class="demo-banner">Modo demo: los datos son de ejemplo y se guardan solo en este dispositivo.
      <button class="linkish" id="demo-reset">Reiniciar demo</button></div>` : ''}
    <header class="topbar ${isCoach ? '' : 'client-bar'}">
      <a class="brand" href="#/"><span class="logo">RC</span><span>Real Coach</span></a>
      <nav>${isCoach
        ? link('#/', 'Clientes', '') + link('#/biblioteca', 'Biblioteca', 'biblioteca') + link('#/programas', 'Programas', cur === 'programa' ? 'programa' : 'programas') + link('#/actividad', 'Actividad', 'actividad')
        : ''}</nav>
      ${langBtn()}
      ${themeBtn()}
      <button class="linkish out" id="logout">Salir</button>
    </header>
    <main id="view"></main>`;
  dropOldListeners();
  app.querySelector('#logout').addEventListener('click', async () => {
    await ctx.store.signOut(); ctx.profile = null; ctx.cache = {}; goHome();
  });
  const dr = app.querySelector('#demo-reset');
  if (dr) dr.addEventListener('click', () => { ctx.store.resetDemo(); ctx.cache = {}; toast('Demo reiniciada'); route(); });
  return app.querySelector('#view');
}

// El entrenador ve la app en inglés si nunca eligió idioma; los clientes, en español.
async function route() {
  if (ctx.recovering) return renderNewPassword();
  if (!ctx.profile) return renderLogin();
  const isCoach = ctx.profile.role === 'coach';
  if (isCoach && !hasLangChoice() && setLang('en')) return;
  ls.set('rc-role', isCoach ? 'coach' : 'client'); // index.html lo usa para ir bajando esa parte desde el inicio
  const view = shell();
  const { parts: [page, id, section], params } = parseHash();
  // Con un cliente o un programa abierto, cada pantalla pone su nombre al cargarlo.
  setTitle(!isCoach || id ? '' : tr({ biblioteca: 'Biblioteca', programas: 'Programas', actividad: 'Actividad', importar: 'Importar' }[page] || 'Clientes'));
  try {
    if (isCoach) {
      if (page === 'programas') await (await load(parts.programs)).renderPrograms(ctx, view, params);
      else if (page === 'programa' && id) await (await load(parts.programs)).renderProgram(ctx, view, id, params);
      else if (page === 'importar') await (await load(parts.importer)).renderImporter(ctx, view);
      else {
        const m = await load(parts.coach);
        if (page === 'cliente' && id) await m.renderClientArea(ctx, view, id, section || '', params);
        else if (page === 'biblioteca') await m.renderLibrary(ctx, view);
        else if (page === 'actividad') await m.renderActivity(ctx, view);
        else await m.renderClients(ctx, view, params);
      }
    } else {
      const m = await load(parts.client);
      if (page === 'entreno' && id) await m.renderClientWorkout(ctx, view, id);
      else if (page === 'historial') await m.renderClientHistory(ctx, view);
      else if (page === 'fotos') await m.renderClientPhotos(ctx, view);
      else await m.renderClientHome(ctx, view);
    }
  } catch (err) {
    console.error(err);
    view.innerHTML = errorBox('Algo salió mal', err);
  }
}

const errorBox = (title, err) => `<div class="page"><div class="error-box"><h2>${title}</h2><p>${esc(err.message)}</p>
  <button class="btn" onclick="location.reload()">Reintentar</button></div></div>`;

function renderLogin(errorMsg = '', email = '') {
  setTitle();
  const demo = ctx.store.mode === 'demo';
  app.innerHTML = `<div class="login">
    <div class="login-card">
      <div class="login-lang">${langBtn()}</div>
      <div class="login-brand"><span class="logo big">RC</span><h1>Real Coach</h1><p class="muted">Tus entrenamientos, siempre a mano</p></div>
      ${demo ? `<div class="demo-pick"><p><b>Modo demo.</b> Elige cómo quieres probar la app:</p>
          <button class="btn block big primary" data-demo="entrenador@demo">Entrar como entrenador</button>
          <button class="btn block big" data-demo="maria@demo">Entrar como cliente (María)</button>
          <p class="muted small">Cuando conectes Supabase, aquí aparecerá el inicio de sesión con correo y contraseña.</p></div>`
        : `<form id="login" class="form">
          <label>Correo<input name="email" type="email" required autocomplete="username" inputmode="email" value="${esc(email)}"></label>
          <label>Contraseña<div class="pw"><input name="password" type="password" required autocomplete="current-password">
            <button type="button" class="linkish" id="showpw">Ver</button></div></label>
          ${errorMsg ? `<p class="err-text">${esc(errorMsg)}</p>` : ''}
          <button class="btn block big primary">Entrar</button>
          <p class="center"><button type="button" class="linkish" id="forgot">¿Olvidaste tu contraseña?</button></p>
        </form>`}
    </div></div>`;
  app.querySelectorAll('[data-demo]').forEach((b) => b.addEventListener('click', async () => {
    ctx.profile = await ctx.store.signIn(b.dataset.demo); ctx.cache = {}; goHome();
  }));
  const f = app.querySelector('#login');
  if (f) {
    app.querySelector('#showpw').addEventListener('click', (e) => {
      const i = f.password; i.type = i.type === 'password' ? 'text' : 'password'; e.target.textContent = i.type === 'password' ? 'Ver' : 'Ocultar';
    });
    app.querySelector('#forgot').addEventListener('click', () => renderForgot(f.email.value));
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = f.querySelector('.btn.primary'); btn.disabled = true; btn.textContent = 'Entrando…';
      try { ctx.profile = await ctx.store.signIn(f.email.value, f.password.value); ctx.cache = {}; goHome(); }
      catch (err) { renderLogin(err.message, f.email.value); }
    });
  }
}

const loginBrand = `<div class="login-brand"><span class="logo big">RC</span><h1>Real Coach</h1></div>`;

// Paso 1: pedir el enlace al correo.
function renderForgot(email = '', errorMsg = '') {
  app.innerHTML = `<div class="login"><div class="login-card">${loginBrand}
    <form id="forgot-form" class="form">
      <h2>Recuperar contraseña</h2>
      <p class="muted">Escribe el correo con el que entras. Te llega un enlace para crear una contraseña nueva.</p>
      <label>Correo<input name="email" type="email" required autocomplete="username" inputmode="email" value="${esc(email)}"></label>
      ${errorMsg ? `<p class="err-text">${esc(errorMsg)}</p>` : ''}
      <button class="btn block big primary">Enviarme el enlace</button>
      <p class="center"><button type="button" class="linkish" id="back">Volver a iniciar sesión</button></p>
    </form></div></div>`;
  const f = app.querySelector('#forgot-form');
  app.querySelector('#back').addEventListener('click', () => renderLogin('', f.email.value));
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = f.querySelector('.btn.primary'); btn.disabled = true; btn.textContent = 'Enviando…';
    try { await ctx.store.requestPasswordReset(f.email.value); renderForgotSent(f.email.value.trim()); }
    catch (err) { renderForgot(f.email.value, err.message); }
  });
}

function renderForgotSent(email) {
  app.innerHTML = `<div class="login"><div class="login-card">${loginBrand}
    <div class="form">
      <h2>Revisa tu correo</h2>
      <p>Si <b>${esc(email)}</b> tiene cuenta en Real Coach, te acaba de llegar un correo con el enlace
        para crear tu contraseña nueva. Ábrelo en este mismo teléfono o computadora.</p>
      <p class="muted small">Si no lo ves en unos minutos, revisa Spam o Promociones.
        ${ctx.store.mode === 'demo' ? '<br><b>Modo demo:</b> no se envía ningún correo.' : 'Si sigue sin llegar, escríbele a tu entrenador.'}</p>
      <button class="btn block big" id="back">Volver a iniciar sesión</button>
    </div></div></div>`;
  app.querySelector('#back').addEventListener('click', () => renderLogin('', email));
}

// Paso 2: al volver desde el enlace del correo, crear la contraseña nueva.
function renderNewPassword(errorMsg = '') {
  app.innerHTML = `<div class="login"><div class="login-card">${loginBrand}
    <form id="newpw" class="form">
      <h2>Crea tu nueva contraseña</h2>
      <label>Nueva contraseña<div class="pw"><input name="password" type="password" required minlength="6" autocomplete="new-password">
        <button type="button" class="linkish" id="showpw">Ver</button></div></label>
      <label>Repítela<input name="password2" type="password" required minlength="6" autocomplete="new-password"></label>
      <p class="muted small">Mínimo 6 caracteres.</p>
      ${errorMsg ? `<p class="err-text">${esc(errorMsg)}</p>` : ''}
      <button class="btn block big primary">Guardar contraseña</button>
      <p class="center"><button type="button" class="linkish" id="cancel">Cancelar</button></p>
    </form></div></div>`;
  const f = app.querySelector('#newpw');
  app.querySelector('#showpw').addEventListener('click', (e) => {
    const t = f.password.type === 'password' ? 'text' : 'password';
    f.password.type = t; f.password2.type = t; e.target.textContent = t === 'password' ? 'Ver' : 'Ocultar';
  });
  app.querySelector('#cancel').addEventListener('click', async () => {
    ctx.recovering = false; await ctx.store.signOut(); ctx.profile = null; ctx.cache = {}; renderLogin();
  });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (f.password.value.length < 6) return renderNewPassword('La contraseña debe tener al menos 6 caracteres.');
    if (f.password.value !== f.password2.value) return renderNewPassword('Las dos contraseñas no coinciden.');
    const btn = f.querySelector('.btn.primary'); btn.disabled = true; btn.textContent = 'Guardando…';
    try {
      ctx.profile = await ctx.store.updatePassword(f.password.value);
      ctx.recovering = false; ctx.cache = {};
      toast('Listo, ya tienes tu nueva contraseña');
      goHome();
    } catch (err) { renderNewPassword(err.message); }
  });
}

// Enlace de invitado (#/invitado/<token> o …/w/<entrenamiento>): se muestra sin iniciar sesión.
function guestToken() {
  const m = location.hash.match(/^#\/invitado\/([A-Za-z0-9_-]{24,})(?:\/w\/([0-9a-zA-Z-]+))?/);
  return m ? { token: m[1], workoutId: m[2] || null } : null;
}
const guest = { token: null, store: null, state: {} };
async function routeGuest(g) {
  try {
    const isNew = guest.token !== g.token;
    const [page, data] = await Promise.all([load(parts.guest), isNew ? load(online ? parts.supabase : parts.demo) : null]);
    if (isNew) {
      guest.token = g.token; guest.state = {};
      guest.store = online ? data.createGuestStore(SUPABASE_URL, SUPABASE_ANON_KEY, g.token) : data.createDemoGuestStore(g.token);
    }
    await page.renderGuest(app, guest.store, g.token, g.workoutId, guest.state);
  } catch (err) {
    console.error(err);
    guest.state = {};
    app.innerHTML = errorBox('No se pudo abrir', err);
  }
}

async function boot() {
  await initI18n().catch(console.error); // sin el diccionario, la app sigue en español
  const g = guestToken();
  if (g) return routeGuest(g);
  app.innerHTML = '<div class="splash"><span class="logo big">RC</span></div>';
  try {
    if (!ctx.store) {
      ctx.store = online ? (await load(parts.supabase)).createSupabaseStore(SUPABASE_URL, SUPABASE_ANON_KEY)
        : (await load(parts.demo)).createDemoStore();
      ctx.store.onRecovery(() => { ctx.recovering = true; route(); });
    }
    ctx.profile = await ctx.store.getProfile();
    // Quita de la dirección lo que trajo el enlace del correo (tokens o error).
    if (/access_token|error_description|type=recovery/.test(startHash)) history.replaceState(null, '', location.pathname + location.search);
    if (ctx.linkError && !ctx.recovering && !ctx.profile) return renderForgot('', ctx.linkError);
  } catch (err) {
    console.error(err);
    if (!ctx.store) { app.innerHTML = errorBox('No se pudo conectar', err); return; }
    ctx.profile = null;
    return renderLogin(err.message);
  }
  route();
}

window.addEventListener('hashchange', () => {
  const g = guestToken();
  if (g) return routeGuest(g);
  if (guest.token) { guest.token = null; return boot(); }
  if (ctx.store) route();
});
boot();
