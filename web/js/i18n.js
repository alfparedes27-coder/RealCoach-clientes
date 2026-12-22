// Idioma de la interfaz (English / Español).
// La app está escrita en español; en inglés se traduce lo que aparece en pantalla
// (textos, títulos, placeholders y avisos) con el diccionario de i18n-en.js, que
// solo se descarga si la persona usa inglés.
// Lo que escriben el entrenador o el cliente (nombres, entrenamientos, notas, comentarios)
// y los mensajes que se mandan al cliente (.share-msg) no se tocan.
import { ls } from './ls.js';

const KEY = 'rc-lang';
const lang = ls.get(KEY) || '';
let forced = null; // inSpanish() fuerza español mientras arma un mensaje para el cliente
let dict = null; // { EXACT, PATTERNS, FRAGMENTS } cuando la app está en inglés
let fragRe = null;

export const getLang = () => forced || lang || 'es';
export const hasLangChoice = () => !!lang;
// Guarda el idioma y recarga. Si el navegador no deja guardar, no recarga (sería un ciclo sin fin).
export function setLang(l) {
  ls.set(KEY, l);
  if (ls.get(KEY) !== l) return false;
  location.reload();
  return true;
}
// Ejecuta fn con fechas y textos en español (mensajes de WhatsApp/correo para el cliente).
export function inSpanish(fn) { const prev = forced; forced = 'es'; try { return fn(); } finally { forced = prev; } }

// ---------- Traducción de un texto ----------
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const seen = new Map(); // textos ya traducidos: el calendario repite los mismos cientos de veces

function translate(core) {
  const { EXACT, PATTERNS, FRAGMENTS } = dict;
  if (has(EXACT, core)) return EXACT[core];
  let out = core;
  for (const [re, rep] of PATTERNS) out = out.replace(re, rep);
  return has(EXACT, out) ? EXACT[out] : out.replace(fragRe, (f) => FRAGMENTS[f]);
}
// Respeta los espacios de los extremos.
export function tr(s) {
  if (!dict || forced || !s) return s;
  const core = s.trim();
  if (!/[A-Za-zÁÉÍÓÚáéíóúÑñ¿¡]/.test(core)) return s;
  let out = seen.get(core);
  if (out === undefined) {
    if (seen.size > 4000) seen.clear();
    out = translate(core); seen.set(core, out);
  }
  return out === core ? s : s.replace(core, () => out);
}

// ---------- Traducción de lo que aparece en pantalla ----------
const ATTRS = ['title', 'placeholder', 'aria-label', 'alt'];
const NEVER = '.share-msg, script, style'; // ni el texto ni los títulos
// Contenido escrito por personas: el texto no se traduce, los títulos de sus botones sí.
const CONTENT = new Set(('cmt-body note-body tc-title tc-ex-name tc-rx tc-intro tc-warm tc-cool tc-result tc-ccomment '
  + 'act-comment lib-name prog-name prog-desc big-title presc-big res cname crail-name rail-list tag ed-lbl ed-tag vid-chips own-text').split(' '));
const isContent = (el) => { if (el.tagName === 'TEXTAREA') return true; for (const c of el.classList) if (CONTENT.has(c)) return true; return false; };

function doText(node) {
  const v = node.nodeValue; const t = tr(v);
  if (t === v) return;
  // <option> sin value: el valor guardado debe seguir siendo el texto original en español.
  const p = node.parentElement;
  if (p.tagName === 'OPTION' && !p.hasAttribute('value')) p.setAttribute('value', v.trim());
  node.nodeValue = t;
}
function doAttrs(el) {
  for (const a of ATTRS) {
    const v = el.getAttribute(a); if (!v) continue;
    const t = tr(v); if (t !== v) el.setAttribute(a, t);
  }
}
function walk(node, content) {
  if (node.nodeType === 3) { if (!content) doText(node); return; }
  if (node.nodeType !== 1 || node.matches(NEVER)) return;
  if (node.hasAttributes()) { doAttrs(node); content = content || isContent(node); }
  for (let c = node.firstChild; c; c = c.nextSibling) walk(c, content);
}
function translateNode(node) {
  const p = node.parentElement;
  if (!p || p.closest(NEVER)) return;
  let content = false;
  for (let e = p; e && !content; e = e.parentElement) content = isContent(e);
  walk(node, content);
}

export async function initI18n() {
  document.documentElement.lang = getLang();
  if (getLang() !== 'en') return;
  dict = await import('./i18n-en.js');
  const keys = Object.keys(dict.FRAGMENTS).sort((a, b) => b.length - a.length);
  fragRe = new RegExp(keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
  new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.type === 'childList') m.addedNodes.forEach(translateNode);
      else if (m.type === 'characterData') translateNode(m.target);
      else if (!m.target.closest(NEVER)) doAttrs(m.target);
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}
