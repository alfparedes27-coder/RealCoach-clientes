// Utilidades compartidas: fechas, videos, etiquetas A1/A2, escape de HTML.
import { getLang } from './i18n.js';
import { resultText } from './weights.js';

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const uid = () =>
  (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36));

export const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const initials = (name) => (name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join('');

// Nombre de la pestaña del navegador: primero lo que la distingue ("Selene Lopez | Real Coach").
export const setTitle = (t = '') => { document.title = t ? `${t} | Real Coach` : 'Real Coach'; };

// ---------- Fechas (siempre como texto AAAA-MM-DD, en hora local) ----------
const pad = (n) => String(n).padStart(2, '0');
export const toDateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const today = () => toDateStr(new Date());
export const addDays = (s, n) => { const d = parseDate(s); d.setDate(d.getDate() + n); return toDateStr(d); };
export const startOfWeek = (s) => { const d = parseDate(s); const wd = (d.getDay() + 6) % 7; d.setDate(d.getDate() - wd); return toDateStr(d); };
export const daysBetween = (a, b) => Math.round((parseDate(b) - parseDate(a)) / 86400000);

const DIAS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const DIAS_L = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MESES_L = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_L = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_L = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const en = () => getLang() === 'en';

export const fmtShort = (s) => { const d = parseDate(s); return en() ? `${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}` : `${DIAS[d.getDay()]} ${d.getDate()} ${MESES[d.getMonth()]}`; };
export const fmtLong = (s) => { const d = parseDate(s); return en() ? `${DAYS_L[d.getDay()]}, ${MONTHS_L[d.getMonth()]} ${d.getDate()}` : `${DIAS_L[d.getDay()]} ${d.getDate()} de ${MESES_L[d.getMonth()]}`; };
export const fmtRelative = (s) => {
  const diff = daysBetween(today(), s);
  if (diff === 0) return en() ? 'Today' : 'Hoy';
  if (diff === 1) return en() ? 'Tomorrow' : 'Mañana';
  if (diff === -1) return en() ? 'Yesterday' : 'Ayer';
  return fmtShort(s);
};
export const fmtDateTime = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${fmtShort(toDateStr(d))}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const dayNum = (s) => parseDate(s).getDate();
export const dayName = (s) => (en() ? DAYS : DIAS)[parseDate(s).getDay()];
export const monthName = (s) => (en() ? MONTHS_L : MESES_L)[parseDate(s).getMonth()];

// ---------- Videos (YouTube y Vimeo) ----------
export function youtubeId(url) {
  if (!url) return null;
  const m = String(url).match(/(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/|v\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}
export function vimeoId(url) {
  const m = String(url || '').match(/vimeo\.com\/(?:video\/)?(\d+)/);
  return m ? m[1] : null;
}
export function videoInfo(url) {
  const yt = youtubeId(url);
  if (yt) return { embed: `https://www.youtube-nocookie.com/embed/${yt}?rel=0&playsinline=1&autoplay=1`, thumb: `https://i.ytimg.com/vi/${yt}/hqdefault.jpg` };
  const vm = vimeoId(url);
  if (vm) return { embed: `https://player.vimeo.com/video/${vm}?autoplay=1`, thumb: null };
  return null;
}
export const youtubeSearchUrl = (name) =>
  `https://www.youtube.com/results?search_query=${encodeURIComponent(name + ' técnica ejercicio')}`;

// Bloque de video que se reproduce al tocarlo (no carga YouTube hasta entonces).
export function videoHTML(url, label = 'Ver video') {
  const v = videoInfo(url);
  if (!v) return '';
  const bg = v.thumb ? `style="background-image:url('${esc(v.thumb)}')"` : '';
  return `<button type="button" class="video" data-embed="${esc(v.embed)}" ${bg} aria-label="${esc(label)}">
    <span class="play">▶</span><span class="video-label">${esc(label)}</span></button>`;
}
export function wireVideos(root) {
  root.querySelectorAll('button.video[data-embed]').forEach((b) => {
    b.addEventListener('click', () => {
      const f = document.createElement('div');
      f.className = 'video-frame';
      f.innerHTML = `<iframe src="${esc(b.dataset.embed)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>`;
      b.replaceWith(f);
    });
  });
}

// ---------- Etiquetas A, B, C… y superseries A1, A2 ----------
// item.linked = true significa "va en superserie con el siguiente".
export function computeLabels(items) {
  const labels = [];
  let letter = 0, i = 0;
  while (i < items.length) {
    let j = i;
    while (j < items.length - 1 && items[j].linked) j++;
    const L = letter < 26 ? String.fromCharCode(65 + letter) : 'Z' + (letter - 25);
    if (j === i) labels[i] = L;
    else for (let k = i; k <= j; k++) labels[k] = L + (k - i + 1);
    letter++;
    i = j + 1;
  }
  return labels;
}

// "3 × 10 · 20 kg · Tempo 3010 · Descanso 90 s"
export function prescription(it) {
  const parts = [];
  if (it.sets && it.reps) parts.push(`${it.sets} × ${it.reps}`);
  else if (it.sets) parts.push(`${it.sets} series`);
  else if (it.reps) parts.push(it.reps);
  if (it.load) parts.push(it.load);
  if (it.tempo) parts.push(`Tempo ${it.tempo}`);
  if (it.rest) parts.push(`Descanso ${it.rest}`);
  return parts.join(' · ');
}

// Búsqueda por palabras: en cualquier orden y sin importar guiones, barras ni espacios ("pull up" = "Pull-up" = "pullup").
// Devuelve null si no hay nada que buscar; si no, una función que da 0 (empieza así), 1 (contiene la frase), 2 (tiene las palabras) o -1.
const flat = (s) => norm(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export function matcher(text) {
  const q = flat(text); if (!q) return null;
  const words = q.split(' '), tight = q.replace(/ /g, '');
  return (name) => {
    const k = flat(name);
    if (k.startsWith(q)) return 0;
    if (k.includes(q) || k.replace(/ /g, '').includes(tight)) return 1;
    return words.every((w) => k.includes(w)) ? 2 : -1;
  };
}

export const norm = (s) => String(s || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

// Prescripción en texto libre ("4 sets x 10 reps / pausa abajo").
// Los entrenamientos antiguos tenían campos separados: se convierten a texto.
export function itemRx(it) {
  if (it.rx !== null && it.rx !== undefined) return it.rx;
  if (it.kind === 'circuit') return it.notes || '';
  const lines = [];
  const p = prescription(it);
  if (p) lines.push(p);
  if (it.notes) lines.push(it.notes);
  return lines.join('\n');
}

export const MISS_REASONS = ['Viaje', 'Enfermedad', 'Trabajo', 'Lesión o dolor', 'Sin motivo'];

// Desde esta fecha la app registra si el cliente abrió cada entrenamiento. De antes no se sabe.
export const TRACK_FROM = '2026-12-28';
export const opened = (w) => !!(w.activity && w.activity.opened);

// Estado de un entrenamiento para mostrar etiquetas de color.
export function workoutStatus(w) {
  if (w.kind === 'rest') return { key: 'rest', text: 'Descanso' };
  if (w.completed_at) return { key: 'done', text: w.completed_auto ? 'Hecho (detectado)' : 'Hecho' };
  if (w.missed_at) return { key: 'missed', text: 'Faltó' };
  const d = daysBetween(today(), w.date);
  if (d < 0) {
    if (opened(w)) return { key: 'opened', text: 'Abierto, sin terminar' };
    return { key: 'unlogged', text: w.date >= TRACK_FROM && !w.draft ? 'Nunca lo abrió' : 'Sin registrar' };
  }
  if (d === 0) return { key: 'today', text: 'Hoy' };
  return { key: 'pending', text: 'Pendiente' };
}

// % de entrenamientos hechos en los últimos n días (null si no había nada programado).
export function doneRate(workouts, n, t = today()) {
  const from = addDays(t, -n);
  const p = workouts.filter((w) => w.kind !== 'rest' && w.date < t && w.date >= from);
  return p.length ? Math.round((p.filter((w) => w.completed_at).length / p.length) * 100) : null;
}
export const rateHTML = (r, none = '') => (r === null ? `<b class="${none}">—</b>` : `<b class="${r >= 70 ? 'good' : r >= 40 ? 'mid' : 'bad'}">${r}%</b>`);

// Achica una foto en el navegador antes de subirla (máx. 1600 px, JPEG).
export function compressImage(file, max = 1600, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('No se pudo procesar la foto'))), 'image/jpeg', quality);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Ese archivo no es una foto válida')); };
    img.src = url;
  });
}

// Historial del cliente para un ejercicio (por nombre), más reciente primero.
export function exerciseHistory(workouts, name, beforeWorkoutId, limit = 5) {
  const n = norm(name);
  if (!n) return [];
  const out = [];
  const sorted = [...workouts].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  for (const w of sorted) {
    if (w.id === beforeWorkoutId) continue;
    for (const it of w.items || []) {
      if (norm(it.name) === n) {
        const r = (w.results || {})[it.id];
        const text = resultText(r);
        if (text) out.push({ date: w.date, text, presc: itemRx(it) });
      }
    }
    if (out.length >= limit) break;
  }
  return out;
}

export const themeBtn = () => `<button class="theme-btn" id="theme" title="Cambiar entre modo oscuro y claro">${document.body.classList.contains('dark') ? '☀' : '☾'}</button>`;

// ---------- Avisos y ventanas ----------
export function toast(msg, kind = 'ok') {
  let box = document.getElementById('toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
  const t = document.createElement('div');
  t.className = `toast ${kind}`;
  t.textContent = msg;
  box.appendChild(t);
  setTimeout(() => t.classList.add('out'), 2600);
  setTimeout(() => t.remove(), 3100);
}

export async function copyText(txt, ok) {
  try { await navigator.clipboard.writeText(txt); toast(ok); }
  catch { toast('No se pudo copiar; selecciónalo a mano', 'err'); }
}

// Encabezado de una ventana: título, línea gris opcional y ✕.
export const modalHead = (title, sub = '') => `<div class="modal-head">${sub ? `<div><h2>${title}</h2><div class="muted small">${sub}</div></div>` : `<h2>${title}</h2>`}<button class="icon-btn" data-close aria-label="Cerrar">✕</button></div>`;

// Escucha algo general (teclado, tamaño de la ventana…) solo mientras esa parte de la pantalla exista.
// Sin esto, cada calendario que abres se queda guardado en memoria al salir.
const listeners = new Set();
export function dropOldListeners() {
  for (const l of listeners) if (!l.root.isConnected) { l.target.removeEventListener(l.type, l.run); listeners.delete(l); }
}
export function listenWhile(root, target, type, fn) {
  dropOldListeners();
  const run = (e) => { if (root.isConnected) fn(e); };
  target.addEventListener(type, run); listeners.add({ root, target, type, run });
}

export function openModal(html, { wide = false, onClose } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-wrap';
  wrap.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" tabindex="-1">${html}</div>`;
  document.body.appendChild(wrap);
  wrap.firstChild.focus({ preventScroll: true }); // el teclado pasa a la ventana: Esc la cierra a ella y no lo de atrás
  document.body.classList.add('no-scroll');
  const close = () => {
    window.removeEventListener('hashchange', close);
    wrap.remove();
    if (!document.querySelector('.modal-wrap')) document.body.classList.remove('no-scroll');
    if (onClose) onClose();
  };
  window.addEventListener('hashchange', close); // al ir a otra pantalla (enlace o botón Atrás) no queda abierta encima
  let down = false; // solo cierra si el clic empieza y termina fuera de la ventana
  wrap.addEventListener('mousedown', (e) => { down = e.target === wrap; });
  wrap.addEventListener('mouseup', (e) => { if (down && e.target === wrap) close(); down = false; });
  wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.stopPropagation(); close(); } });
  wrap.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
  return { el: wrap.querySelector('.modal'), close };
}

export function confirmDialog(msg, okText = 'Sí, continuar', danger = true) {
  return new Promise((resolve) => {
    const m = openModal(`<div class="modal-body"><p class="confirm-msg">${esc(msg)}</p></div>
      <div class="modal-foot"><button class="btn ghost" data-close>Cancelar</button>
      <button class="btn ${danger ? 'danger' : 'primary'}" data-ok>${esc(okText)}</button></div>`, { onClose: () => resolve(false) });
    m.el.querySelector('[data-ok]').addEventListener('click', () => { resolve(true); m.close(); });
  });
}

// Video en una ventana (para no ocupar espacio en el calendario).
export function openVideoModal(url, title = '') {
  const v = videoInfo(url);
  if (!v) { window.open(url, '_blank', 'noopener'); return; }
  openModal(`${modalHead(esc(title || 'Video'))}
    <div class="modal-body"><div class="video-frame"><iframe src="${esc(v.embed)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>
    <a class="small" href="${esc(url)}" target="_blank" rel="noopener">Abrir en YouTube</a></div>`, { wide: true });
}

// Íconos de línea (sin dependencias externas).
const ICONS = {
  users: '<path d="M16 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1"/><circle cx="9" cy="7" r="4"/><path d="M22 19v-1a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  cal: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  msg: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  chart: '<path d="M3 3v18h18"/><path d="M7 16V11M12 16V7M17 16v-3"/>',
  cam: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  weight: '<path d="M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11"/>',
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
  plus: '<circle cx="12" cy="12" r="10"/><path d="M12 8v8M8 12h8"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
  move: '<path d="M12 2v20M2 12h20M12 2l-3 3M12 2l3 3M12 22l-3-3M12 22l3-3M2 12l3-3M2 12l3 3M22 12l-3-3M22 12l-3 3"/>',
  bookmark: '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
  battery: '<rect x="2" y="7" width="17" height="10" rx="2"/><path d="M22 11v2M6 10v4M10 10v4"/>',
  paste: '<path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/>',
  calplus: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M12 14v5M9.5 16.5h5"/>',
  scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4L8.12 15.88M14.47 14.48L20 20M8.12 8.12L12 12"/>',
  folder: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/><path d="M12 11v6M9 14h6"/>',
  print: '<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
  keyboard: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
  font: '<path d="M4 20l6-16h1l6 16M7 14h7"/>',
  sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
  left: '<path d="M15 18l-6-6 6-6"/>',
  right: '<path d="M9 18l6-6-6-6"/>',
  note: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  check: '<path d="M20 6L9 17l-5-5"/>',
  video: '<path fill="currentColor" d="M22 7.5l-6 3.6v1.8l6 3.6z"/><rect fill="currentColor" x="2" y="6" width="13" height="12" rx="2"/>',
  videoplus: '<path fill="currentColor" d="M22 7.5l-6 3.6v1.8l6 3.6z"/><path fill="currentColor" fill-rule="evenodd" stroke="none" d="M4 5h9a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H4a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3zm3.7 3.5v2.7H5v1.6h2.7v2.7h1.6v-2.7H12v-1.6H9.3V8.5z"/>',
  history: '<path d="M3 3v5h5"/><path d="M3.3 13A9 9 0 1 0 5.6 5.6L3 8"/><path d="M12 7v5l3.5 2"/>',
  expand: '<path d="M14 3h7v7M10 21H3v-7M21 3l-7 7M3 21l7-7"/>',
  x: '<path d="M18 6L6 18M6 6l12 12"/>',
  minus: '<path d="M5 12h14"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
};
export const icon = (k, size = 18) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k] || ''}</svg>`;

// Altura automática de los cuadros de texto (como una celda que crece).
export function autoGrow(...tas) {
  for (const ta of tas) ta.style.height = 'auto';
  const h = tas.map((ta) => ta.scrollHeight + 2); // se mide todo junto para que el navegador calcule una sola vez
  tas.forEach((ta, i) => { ta.style.height = h[i] + 'px'; });
}

// Menús "⋯": abre el de una fila y cierra los demás.
export function wireMenus(view) {
  const closeAll = () => view.querySelectorAll('.pop-menu').forEach((m) => { m.hidden = true; });
  view.addEventListener('click', (e) => {
    const b = e.target.closest('[data-more]');
    if (b) { const pop = b.parentElement.querySelector('.pop-menu'); const was = pop.hidden; closeAll(); pop.hidden = !was; }
    else if (!e.target.closest('.menu-wrap')) closeAll();
  });
}

