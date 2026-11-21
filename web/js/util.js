// Utilidades compartidas: fechas, videos, etiquetas A1/A2, escape de HTML.

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const uid = () =>
  (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36));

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

export const fmtShort = (s) => { const d = parseDate(s); return `${DIAS[d.getDay()]} ${d.getDate()} ${MESES[d.getMonth()]}`; };
export const fmtLong = (s) => { const d = parseDate(s); return `${DIAS_L[d.getDay()]} ${d.getDate()} de ${MESES_L[d.getMonth()]}`; };
export const fmtRelative = (s) => {
  const diff = daysBetween(today(), s);
  if (diff === 0) return 'Hoy';
  if (diff === 1) return 'Mañana';
  if (diff === -1) return 'Ayer';
  return fmtShort(s);
};
export const fmtDateTime = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${fmtShort(toDateStr(d))}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
export const dayNum = (s) => parseDate(s).getDate();
export const dayName = (s) => DIAS[parseDate(s).getDay()];
export const monthName = (s) => MESES_L[parseDate(s).getMonth()];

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

export const norm = (s) => String(s || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

// Estado de un entrenamiento para mostrar etiquetas de color.
export function workoutStatus(w) {
  if (w.completed_at) return { key: 'done', text: 'Completado' };
  const d = daysBetween(today(), w.date);
  if (d < 0) return { key: 'missed', text: 'No registrado' };
  if (d === 0) return { key: 'today', text: 'Hoy' };
  return { key: 'pending', text: 'Pendiente' };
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
        if (r && r.text && r.text.trim()) out.push({ date: w.date, text: r.text, presc: prescription(it) });
      }
    }
    if (out.length >= limit) break;
  }
  return out;
}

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

export function openModal(html, { wide = false, onClose, backdrop = true } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-wrap';
  wrap.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">${html}</div>`;
  document.body.appendChild(wrap);
  document.body.classList.add('no-scroll');
  const close = () => { wrap.remove(); if (!document.querySelector('.modal-wrap')) document.body.classList.remove('no-scroll'); onClose && onClose(); };
  wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) wrap.dataset.down = '1'; });
  wrap.addEventListener('mouseup', (e) => { if (backdrop && e.target === wrap && wrap.dataset.down) close(); wrap.dataset.down = ''; });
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

export const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
