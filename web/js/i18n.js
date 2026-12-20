// Idioma de la interfaz (English / Español).
// La app está escrita en español; en inglés se traduce lo que aparece en pantalla
// (textos, títulos, placeholders, avisos y confirmaciones) con el diccionario de i18n-en.js.
// Lo que escriben el entrenador o el cliente (nombres, entrenamientos, notas, comentarios)
// y los mensajes que se mandan al cliente (.share-msg) no se tocan.
import { EXACT, FRAGMENTS, PATTERNS } from './i18n-en.js';

const KEY = 'rc-lang';
let lang = (() => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } })();
let forced = null; // inSpanish() fuerza español mientras arma un mensaje para el cliente

export const getLang = () => forced || lang || 'es';
export const hasLangChoice = () => !!lang;
export function setLang(l, { reload = true } = {}) {
  try { localStorage.setItem(KEY, l); } catch { /* sin almacenamiento */ }
  lang = l;
  if (reload) location.reload();
}
// Ejecuta fn con fechas y textos en español (mensajes de WhatsApp/correo para el cliente).
export function inSpanish(fn) { const prev = forced; forced = 'es'; try { return fn(); } finally { forced = prev; } }

const SKIP = '.share-msg, [data-noi18n], textarea, script, style, [contenteditable="true"], '
  + '.cmt-body, .note-body, .tc-title, .tc-ex-name, .tc-rx, .tc-intro, .tc-warm, .tc-cool, .tc-result, .tc-ccomment, '
  + '.act-comment, .lib-name, .prog-name, .prog-desc, .big-title, .presc-big, .res, .cname, .crail-name, .dname, .rail-list, .tag, .ed-lbl';
const ATTRS = ['title', 'placeholder', 'aria-label', 'alt'];
const FRAG_LIST = Object.keys(FRAGMENTS).sort((a, b) => b.length - a.length);
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const FRAG_RE = FRAG_LIST.length ? new RegExp(FRAG_LIST.map(escRe).join('|'), 'g') : null;

// Traduce un texto (respeta los espacios de los extremos).
export function tr(s) {
  if (getLang() !== 'en' || !s) return s;
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
  let core = m[2];
  if (!core || !/[A-Za-zÁÉÍÓÚáéíóúÑñ¿¡]/.test(core)) return s;
  if (Object.prototype.hasOwnProperty.call(EXACT, core)) return m[1] + EXACT[core] + m[3];
  let out = core;
  for (const [re, rep] of PATTERNS) out = out.replace(re, rep);
  if (Object.prototype.hasOwnProperty.call(EXACT, out)) out = EXACT[out];
  else if (FRAG_RE) out = out.replace(FRAG_RE, (f) => FRAGMENTS[f]);
  return out === core ? s : m[1] + out + m[3];
}

function skipped(el) { return !!(el && el.closest && el.closest(SKIP)); }

function doText(node) {
  const p = node.parentElement;
  if (!p || skipped(p)) return;
  const v = node.nodeValue; const t = tr(v);
  if (t !== v) {
    // <option> sin value: el valor guardado debe seguir siendo el texto original en español.
    if (p.tagName === 'OPTION' && !p.hasAttribute('value')) p.setAttribute('value', v.trim());
    node.nodeValue = t;
  }
}
function doAttrs(el) {
  if (el.closest && el.closest('.share-msg, [data-noi18n]')) return;
  for (const a of ATTRS) {
    if (!el.hasAttribute(a)) continue;
    const v = el.getAttribute(a); const t = tr(v);
    if (t !== v) el.setAttribute(a, t);
  }
  if (el.tagName === 'INPUT' && (el.type === 'button' || el.type === 'submit') && el.value) { const t = tr(el.value); if (t !== el.value) el.value = t; }
}
export function translateTree(root) {
  if (getLang() !== 'en' || !root) return;
  if (root.nodeType === 3) { doText(root); return; }
  if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
  if (root.nodeType === 1) { if (skipped(root) && !root.matches('textarea')) return; doAttrs(root); }
  const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
  let n = w.nextNode();
  while (n) {
    if (n.nodeType === 3) doText(n); else doAttrs(n);
    n = w.nextNode();
  }
}

export function initI18n() {
  document.documentElement.lang = getLang();
  if (getLang() !== 'en') return;
  // Confirmaciones nativas
  const c = window.confirm.bind(window); window.confirm = (msg) => c(tr(String(msg)));
  const a = window.alert.bind(window); window.alert = (msg) => a(tr(String(msg)));
  const p = window.prompt.bind(window); window.prompt = (msg, def) => p(tr(String(msg)), def);
  translateTree(document.body);
  const mo = new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.type === 'childList') m.addedNodes.forEach(translateTree);
      else if (m.type === 'characterData') doText(m.target);
      else if (m.type === 'attributes') doAttrs(m.target);
    }
  });
  mo.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  const tt = document.title; document.title = tr(tt);
}
