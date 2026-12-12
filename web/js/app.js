// Real Coach — arranque, inicio de sesión y navegación.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config.js';
import { esc, toast } from './util.js';
import { createDemoStore } from './data-demo.js';
import { renderClients, renderClientArea, renderLibrary, renderActivity } from './coach.js';
import { renderImporter } from './importer.js';
import { renderPrograms, renderProgram } from './programs.js';
import { renderClientHome, renderClientHistory, renderClientWorkout, renderClientPhotos } from './client.js';

const app = document.getElementById('app');
const ctx = { store: null, profile: null, cache: {}, rerender: () => route() };
const goHome = () => { if (location.hash && location.hash !== '#/') location.hash = '#/'; else route(); };

function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, qs] = h.split('?');
  return { parts: path.split('/').filter(Boolean), params: new URLSearchParams(qs || '') };
}

function shell() {
  const isCoach = ctx.profile.role === 'coach';
  const { parts } = parseHash();
  const cur = parts[0] || '';
  const link = (href, label, key) => `<a href="${href}" class="${cur === key ? 'on' : ''}">${label}</a>`;
  app.innerHTML = `
    ${ctx.store.mode === 'demo' ? `<div class="demo-banner">Modo demo: los datos son de ejemplo y se guardan solo en este dispositivo.
      <button class="linkish" id="demo-reset">Reiniciar demo</button></div>` : ''}
    <header class="topbar ${isCoach ? '' : 'client-bar'}">
      <a class="brand" href="#/"><span class="logo">RC</span><span>Real Coach</span></a>
      <nav>${isCoach
        ? link('#/', 'Clientes', '') + link('#/biblioteca', 'Biblioteca', 'biblioteca') + link('#/programas', 'Programas', cur === 'programa' ? 'programa' : 'programas') + link('#/actividad', 'Actividad', 'actividad')
        : ''}</nav>
      <button class="theme-btn" id="theme" title="Cambiar entre modo oscuro y claro">${document.body.classList.contains('dark') ? '☀' : '☾'}</button>
      <button class="linkish out" id="logout">Salir</button>
    </header>
    <main id="view"></main>`;
  app.querySelector('#logout').addEventListener('click', async () => {
    await ctx.store.signOut(); ctx.profile = null; ctx.cache = {}; goHome();
  });
  app.querySelector('#theme').addEventListener('click', (e) => {
    const dark = document.body.classList.toggle('dark');
    try { localStorage.setItem('rc-theme', dark ? 'dark' : 'light'); } catch { /* */ }
    e.currentTarget.textContent = dark ? '☀' : '☾';
  });
  const dr = app.querySelector('#demo-reset');
  if (dr) dr.addEventListener('click', () => { ctx.store.resetDemo(); ctx.cache = {}; toast('Demo reiniciada'); route(); });
  return app.querySelector('#view');
}

async function route() {
  if (!ctx.profile) return renderLogin();
  const view = shell();
  const { parts, params } = parseHash();
  try {
    if (ctx.profile.role === 'coach') {
      if (parts[0] === 'cliente' && parts[1]) await renderClientArea(ctx, view, parts[1], parts[2] || '', params);
      else if (parts[0] === 'biblioteca') await renderLibrary(ctx, view);
      else if (parts[0] === 'programas') await renderPrograms(ctx, view, params);
      else if (parts[0] === 'programa' && parts[1]) await renderProgram(ctx, view, parts[1], params);
      else if (parts[0] === 'actividad') await renderActivity(ctx, view);
      else if (parts[0] === 'importar') await renderImporter(ctx, view);
      else await renderClients(ctx, view, params);
    } else {
      if (parts[0] === 'entreno' && parts[1]) await renderClientWorkout(ctx, view, parts[1]);
      else if (parts[0] === 'historial') await renderClientHistory(ctx, view);
      else if (parts[0] === 'fotos') await renderClientPhotos(ctx, view);
      else await renderClientHome(ctx, view);
    }
  } catch (err) {
    console.error(err);
    view.innerHTML = `<div class="page"><div class="error-box"><h2>Algo salió mal</h2><p>${esc(err.message)}</p>
      <button class="btn" onclick="location.reload()">Reintentar</button></div></div>`;
  }
}

function renderLogin(errorMsg = '') {
  const demo = ctx.store.mode === 'demo';
  app.innerHTML = `<div class="login">
    <div class="login-card">
      <div class="login-brand"><span class="logo big">RC</span><h1>Real Coach</h1><p class="muted">Tus entrenamientos, siempre a mano</p></div>
      ${demo ? `<div class="demo-pick"><p><b>Modo demo.</b> Elige cómo quieres probar la app:</p>
          <button class="btn block big primary" data-demo="entrenador@demo">Entrar como entrenador</button>
          <button class="btn block big" data-demo="maria@demo">Entrar como cliente (María)</button>
          <p class="muted small">Cuando conectes Supabase, aquí aparecerá el inicio de sesión con correo y contraseña.</p></div>`
        : `<form id="login" class="form">
          <label>Correo<input name="email" type="email" required autocomplete="username" inputmode="email"></label>
          <label>Contraseña<div class="pw"><input name="password" type="password" required autocomplete="current-password">
            <button type="button" class="linkish" id="showpw">Ver</button></div></label>
          ${errorMsg ? `<p class="err-text">${esc(errorMsg)}</p>` : ''}
          <button class="btn block big primary">Entrar</button>
          <p class="muted small center">¿Olvidaste tu contraseña? Escríbele a tu entrenador.</p>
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
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = f.querySelector('.btn.primary'); btn.disabled = true; btn.textContent = 'Entrando…';
      try { ctx.profile = await ctx.store.signIn(f.email.value, f.password.value); ctx.cache = {}; goHome(); }
      catch (err) { renderLogin(err.message); }
    });
  }
}

async function boot() {
  app.innerHTML = '<div class="splash"><span class="logo big">RC</span></div>';
  try {
    if (SUPABASE_URL && SUPABASE_ANON_KEY) {
      const { createSupabaseStore } = await import('./data-supabase.js');
      ctx.store = await createSupabaseStore(SUPABASE_URL, SUPABASE_ANON_KEY);
    } else {
      ctx.store = createDemoStore();
    }
    ctx.profile = await ctx.store.getProfile();
  } catch (err) {
    console.error(err);
    if (!ctx.store) {
      app.innerHTML = `<div class="page"><div class="error-box"><h2>No se pudo conectar</h2><p>${esc(err.message)}</p>
        <button class="btn" onclick="location.reload()">Reintentar</button></div></div>`;
      return;
    }
    ctx.profile = null;
    return renderLogin(err.message);
  }
  route();
}

window.addEventListener('hashchange', () => { if (ctx.store) route(); });
boot();
