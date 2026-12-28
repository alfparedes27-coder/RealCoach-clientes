// Pesos por set: cuándo se piden, cuántas cajitas salen y cómo se leen después.
// Se guardan en results[ejercicio] = { text, unit: 'kg' | 'lb', sets: [{ w: '50', r: '10' }, …] }.
// El número y la unidad quedan como los escribió quien entrena: nunca se convierten al guardar.
import { esc, itemRx } from './util.js';

export const UNITS = { kg: 'kg', lb: 'lb' };
const STEP = { kg: 2.5, lb: 5 };
const num = (s) => { const n = parseFloat(String(s ?? '').replace(',', '.')); return Number.isFinite(n) && n >= 0 ? n : null; };
const nice = (n) => String(Math.round(n * 100) / 100);
const toOther = (n, unit) => (unit === 'kg' ? Math.round(n * 2.20462) : Math.round((n / 2.20462) * 2) / 2);

// "4 sets x 10 reps", "8reps x 3 sets", "3 sets\n12 reps\n10 reps\n8 reps", "3 sets variables\n1) 10 reps…"
export function parseSets(it) {
  const rx = itemRx(it);
  const m = rx.match(/(\d+)\s*(?:sets?|series)\b/i);
  const n = Math.min(12, m ? Number(m[1]) : 0);
  if (!n) return { n: 0, reps: [] };
  const lines = rx.split('\n').map((l) => l.match(/^\s*(?:\d+\)\s*)?(\d+)\s*reps?\b(?!\s*(?:en reserva|mas|más|menos))/i)).filter(Boolean).map((x) => x[1]);
  if (lines.length >= n && n > 1) return { n, reps: lines.slice(0, n) };
  const one = rx.match(/(?:sets?|series)\s*x\s*(\d+)\s*reps?\b/i) || rx.match(/(\d+)\s*reps?\b[^\n]*?x\s*\d+\s*(?:sets?|series)/i);
  return { n, reps: Array(n).fill(one ? one[1] : '') };
}

const LOADED = /\b(db|bb|kb|lm|ez|dumbbells?|barbell|kettlebell|landmine|cable|machine|goblet|weighted|plate|nautilus|smith)\b/i;
const LIFT = /\b(squat|deadlift|rdl|bench|press|arnold|hip thrust|glute drive|row|curls?|leg extension|tricep|lateral raises?|pulldowns?|pec deck|hack|split squat|swing lunges|hip abduction|calf raises?)\b/i;
const FREE = /mobility|stretch|\bbw\b|bodyweight|\bsb\b|\btrx\b|\bbp\b|\bband(ed)?\b|bands?\b|deadbug|bird dog|plank|push.?ups?|inverted|assisted|nordic|jump|\bwall\b|hops|crunch|twist|knee drive|stair|eliptical|elliptical|rowing|bear|clams|side.?lying/i;
const CARDIO = /stair|eliptical|elliptical|rowing|treadmill|mobility|stretch|inverted|assisted/i;

// ¿Se piden pesos? Manda lo que eligió el entrenador (it.weights); si no eligió, se deduce del nombre.
export function asksWeights(it) {
  if (it.kind === 'circuit' || !parseSets(it).n) return false;
  if (typeof it.weights === 'boolean') return it.weights;
  if (/warm.?up/i.test(itemRx(it))) return false;
  const n = it.name || '';
  return LOADED.test(n) ? !CARDIO.test(n) : LIFT.test(n) && !FREE.test(n);
}
// ¿El entrenador ya puso el peso? "@30lbs", "mancuernas de 12lbs" sí; "sube 5lbs" o "incrementos de 2.5lbs" no.
export const hasLoad = (it) => /@\s*\d|(?<!incrementos |discos? )\b(?:de|con)\s+\d+(?:[.,]\d+)?\s*(?:kg|lbs?)\b(?!\s*(?:mas|más))/i.test(itemRx(it));

export const filled = (res) => ((res && res.sets) || []).filter((s) => s && (num(s.w) !== null || num(s.r) !== null));

// Texto de lo anotado: "50 kg × 10 · 50 kg × 9". both agrega la otra unidad (para el entrenador).
export function resultText(res, { both = false } = {}) {
  if (!res) return '';
  const u = UNITS[res.unit] || '';
  const sets = filled(res).map((s) => {
    const w = num(s.w), r = num(s.r);
    const other = u === 'kg' ? 'lb' : 'kg';
    const load = w === null ? '' : `${nice(w)} ${u}${both && u && w > 0 ? ` (${toOther(w, u)} ${other})` : ''}`;
    return load && r !== null ? `${load} × ${r}` : load || `${r} reps`;
  }).join(' · ');
  return [sets, (res.text || '').trim()].filter(Boolean).join('\n');
}

// Si el entrenador escribió en la otra unidad: "30 lb ≈ 13.5 kg".
export function otherUnitLine(rx, unit) {
  if (!unit) return '';
  const from = unit === 'kg' ? 'lb' : 'kg';
  const re = from === 'lb' ? /(\d+(?:[.,]\d+)?)\s*lbs?\b/gi : /(\d+(?:[.,]\d+)?)\s*kgs?\b/gi;
  const seen = [...new Set([...rx.matchAll(re)].map((m) => num(m[1])))].filter(Boolean);
  return seen.map((n) => `${nice(n)} ${from} ≈ ${toOther(n, from)} ${unit}`).join(' · ');
}

const whatToWeigh = (name) => (/\b(db|dumbbells?|kb|kettlebell|goblet)\b/i.test(name) ? 'Anota el peso de una sola mancuerna o pesa.'
  : /\b(bb|barbell|squat|deadlift|bench|military|ez)\b/i.test(name) || /^rdl$/i.test(name.trim()) ? 'Anota el peso total: la barra más todos los discos.' : 'Anota el peso que marca la máquina o el total que usaste.');

export function weightsHTML(it, res, unit) {
  const { n, reps } = parseSets(it);
  if (!n || it.kind === 'circuit') return '';
  const ask = asksWeights(it);
  if (!ask && !filled(res).length) return ''; // no se piden, salvo que ya haya algo anotado
  const u = (res && UNITS[res.unit]) || unit || 'kg';
  const sets = (res && res.sets) || [];
  const rows = Array.from({ length: Math.max(n, sets.length) }, (_, k) => {
    const s = sets[k] || {};
    return `<div class="wt-row" data-k="${k}"><b>Set ${k + 1}</b>
      <span class="wt-w"><button type="button" data-step="-1" aria-label="Bajar peso">−</button>
        <input data-f="w" inputmode="decimal" autocomplete="off" maxlength="6" value="${esc(s.w ?? '')}" aria-label="Peso del set ${k + 1}">
        <button type="button" data-step="1" aria-label="Subir peso">+</button></span>
      <input data-f="r" inputmode="numeric" autocomplete="off" maxlength="3" value="${esc(s.r ?? '')}" placeholder="${esc(reps[k] || '')}" aria-label="Reps del set ${k + 1}"></div>`;
  }).join('');
  const open = (ask && !hasLoad(it)) || filled(res).length;
  return `<details class="wt" data-wt="${esc(it.id)}" ${open ? 'open' : ''}><summary>${ask && !hasLoad(it) ? 'Elige tu peso y anótalo en cada set' : 'Anotar pesos por set'}</summary>
    <div class="wt-top"><span class="muted small">${whatToWeigh(it.name || '')}</span>
      <span class="wt-unit" role="group" aria-label="Unidad de peso">${Object.keys(UNITS).map((k) => `<button type="button" data-unit="${k}" class="${k === u ? 'on' : ''}" aria-pressed="${k === u}">${k}</button>`).join('')}</span></div>
    <div class="wt-row wt-head"><span></span><span>Peso</span><span>Reps</span></div>${rows}
    <button type="button" class="linkish wt-same" hidden>Usar el peso del set 1 en todos</button></details>`;
}

// get(id) / set(id, cambios): leen y guardan results[id].
export function wireWeights(root, { items, unit, get, set }) {
  root.querySelectorAll('.wt').forEach((box) => {
    const id = box.dataset.wt, it = items.find((x) => x.id === id), plan = parseSets(it).reps;
    let u = UNITS[(get(id) || {}).unit] || unit || 'kg';
    const rows = [...box.querySelectorAll('.wt-row[data-k]')];
    const W = (r) => r.querySelector('[data-f=w]'), R = (r) => r.querySelector('[data-f=r]');
    const same = box.querySelector('.wt-same');
    const refresh = () => { same.hidden = rows.length < 2 || num(W(rows[0]).value) === null || rows.slice(1).every((r) => W(r).value !== ''); };
    const save = () => {
      refresh();
      set(id, { unit: u, sets: rows.map((r) => ({ w: num(W(r).value) === null ? '' : nice(num(W(r).value)), r: num(R(r).value) === null ? '' : nice(num(R(r).value)) })) });
    };
    // Al poner el peso se asume que hizo las reps programadas; si sacó menos, las corrige.
    const fillReps = (r) => { const k = Number(r.dataset.k); if (num(W(r).value) !== null && R(r).value === '' && plan[k]) R(r).value = plan[k]; };
    rows.forEach((r, k) => {
      W(r).addEventListener('input', save);
      W(r).addEventListener('change', () => { fillReps(r); save(); });
      R(r).addEventListener('input', save);
      r.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => {
        const now = num(W(r).value), prev = k ? num(W(rows[k - 1]).value) : null;
        // El primer toque en un set vacío trae el peso del set anterior.
        W(r).value = nice(now === null && prev !== null ? prev : Math.max(0, (now || 0) + STEP[u] * Number(b.dataset.step)));
        fillReps(r); save();
      }));
    });
    box.querySelectorAll('[data-unit]').forEach((b) => b.addEventListener('click', () => {
      u = b.dataset.unit;
      box.querySelectorAll('[data-unit]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); });
      if (filled({ sets: rows.map((r) => ({ w: W(r).value, r: R(r).value })) }).length) save();
    }));
    same.addEventListener('click', () => { rows.slice(1).forEach((r) => { if (W(r).value === '') { W(r).value = W(rows[0]).value; fillReps(r); } }); save(); });
    refresh();
  });
}

// Primera vez que entra: tiene que elegir en qué anota sus pesos.
export function unitScreen(name, current) {
  return `<div class="page client unit-ask"><h1>${name ? `Hola, ${esc(name)} 👋` : 'Antes de empezar'}</h1>
    <h2>¿En qué vas a anotar tus pesos?</h2>
    <p class="muted">Elige lo que marca el equipo de tu gimnasio. Lo puedes cambiar después, y también en cada ejercicio.</p>
    <button class="btn block big ${current === 'kg' ? 'primary' : ''}" data-setunit="kg">Kilos (kg)</button>
    <button class="btn block big ${current === 'lb' ? 'primary' : ''}" data-setunit="lb">Libras (lb)</button></div>`;
}
