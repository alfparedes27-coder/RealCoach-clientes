// Enlaces de invitado (lado del ENTRENADOR): crear, compartir y desactivar.
import { inSpanish } from './i18n.js';
import { esc, today, addDays, fmtShort, fmtLong, fmtDateTime, norm, toast, openModal, confirmDialog } from './util.js';

const linkUrl = (token) => `${location.href.split('#')[0]}#/invitado/${token}`;
const first = (name) => (name || '').trim().split(/\s+/)[0] || '';

export function linkState(l) {
  if (l.revoked_at) return { key: 'off', text: 'Desactivado' };
  if (today() > l.end_date) return { key: 'old', text: 'Vencido' };
  return { key: 'on', text: 'Activo' };
}

// El mensaje va para el cliente: siempre en español, aunque la app esté en inglés.
export function guestMessage(name, l) { return inSpanish(() => guestMessageEs(name, l)); }
function guestMessageEs(name, l) {
  const range = l.start_date === l.end_date ? `del ${fmtShort(l.start_date)}` : `del ${fmtShort(l.start_date)} al ${fmtShort(l.end_date)}`;
  return `Hola ${first(name)} 👋 Aquí tienes tus entrenamientos ${range}:\n\n${linkUrl(l.token)}\n\nÁbrelo y listo, no necesitas usuario ni contraseña. Ahí puedes ver los videos y anotar lo que hiciste. El enlace funciona hasta el ${fmtLong(l.end_date)}.`;
}

function shareHTML(client, l) {
  const msg = guestMessage(client.full_name, l);
  const subject = inSpanish(() => `Tus entrenamientos ${l.start_date === l.end_date ? 'del ' + fmtShort(l.start_date) : 'del ' + fmtShort(l.start_date) + ' al ' + fmtShort(l.end_date)}`);
  const mail = `mailto:${encodeURIComponent(client.email || '')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(msg)}`;
  return `<pre class="share-msg">${esc(msg)}</pre>
    <div class="row gap wrap">
      <a class="btn whatsapp" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(msg)}">Enviar por WhatsApp</a>
      <a class="btn" href="${esc(mail)}">Enviar por correo</a>
      <button class="btn" type="button" data-copy-msg>Copiar mensaje</button>
      <button class="btn ghost" type="button" data-copy-link>Copiar solo el enlace</button>
    </div>
    <p class="muted small">"Enviar por correo" abre tu app de correo con el mensaje listo${client.email ? ` para ${esc(client.email)}` : ''}.</p>`;
}
function wireShareBox(root, client, l) {
  const copy = async (txt, ok) => { try { await navigator.clipboard.writeText(txt); toast(ok); } catch { toast('No se pudo copiar; selecciónalo a mano', 'err'); } };
  root.querySelector('[data-copy-msg]').addEventListener('click', () => copy(guestMessage(client.full_name, l), 'Mensaje copiado'));
  root.querySelector('[data-copy-link]').addEventListener('click', () => copy(linkUrl(l.token), 'Enlace copiado'));
}

// Rango de fechas con atajos (fin de semana, 1 semana, 2 semanas, fiestas).
function rangeFields(start, end) {
  return `<div class="row gap wrap guest-quick">
      <button type="button" class="btn sm ghost" data-q="finde">Este fin de semana</button>
      <button type="button" class="btn sm ghost" data-q="7">1 semana</button>
      <button type="button" class="btn sm ghost" data-q="14">2 semanas</button>
      <button type="button" class="btn sm ghost" data-q="fiestas">Fiestas (hasta 4 ene)</button></div>
    <div class="row gap"><label>Desde<input type="date" name="start" required value="${start}"></label>
      <label>Hasta (incluido)<input type="date" name="end" required value="${end}"></label></div>`;
}
function wireRange(form) {
  form.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => {
    const t = today(); const q = b.dataset.q;
    let s = t; let e;
    if (q === 'finde') { const wd = (new Date().getDay() + 6) % 7; s = wd >= 4 ? t : addDays(t, 4 - wd); e = addDays(t, 6 - wd); } // viernes a domingo
    else if (q === 'fiestas') { const y = new Date().getMonth() === 0 ? new Date().getFullYear() - 1 : new Date().getFullYear(); e = `${y + 1}-01-04`; }
    else e = addDays(t, Number(q) - 1);
    form.elements.start.value = s; form.elements.end.value = e;
  }));
}
function checkRange(fd) {
  if (!fd.start || !fd.end) throw new Error('Pon las dos fechas.');
  if (fd.end < fd.start) throw new Error('La fecha final no puede ser antes de la inicial.');
  if (fd.end < today()) throw new Error('La fecha final ya pasó.');
  const days = Math.round((new Date(fd.end) - new Date(fd.start)) / 86400000);
  if (days > 92) throw new Error('Un enlace puede durar hasta 3 meses.');
}

function doneStep(m, ctx, client, l, isNew) {
  m.el.querySelector('.modal-body').outerHTML = `<div class="modal-body">
    <p class="ok-text">✓ Enlace listo para ${esc(client.full_name)}</p>
    <p class="muted">Ve solo sus entrenamientos del ${esc(fmtShort(l.start_date))} al ${esc(fmtShort(l.end_date))} y deja de funcionar al terminar el ${esc(fmtLong(l.end_date))}.
      Lo que programes en esas fechas aparece solo, aunque ya hayas enviado el enlace (los borradores, cuando los publiques).</p>
    ${shareHTML(client, l)}
    <div class="modal-foot"><button class="btn ghost" data-close>Cerrar</button>
      <a class="btn primary" href="#/cliente/${esc(client.id)}?d=${esc(l.start_date)}" data-prog>${isNew ? 'Programar sus entrenamientos' : 'Ir a su calendario'}</a></div></div>`;
  wireShareBox(m.el, client, l);
  m.el.querySelector('[data-close]').addEventListener('click', () => m.close());
  m.el.querySelector('[data-prog]').addEventListener('click', () => { ctx.cache.clients = null; m.close(); });
}

// Reenviar el enlace activo en un clic (desde la lista de clientes o su ficha).
export function quickShareDialog(ctx, client, l) {
  const m = openModal(`<div class="modal-head"><h2>Enviar enlace · ${esc(first(client.full_name))}</h2><button class="icon-btn" data-close aria-label="Cerrar">✕</button></div>
    <div class="modal-body">
      <p class="muted">Enlace activo del ${esc(fmtShort(l.start_date))} al ${esc(fmtShort(l.end_date))}. ${l.opened_count ? `Lo ha abierto ${l.opened_count} ${l.opened_count === 1 ? 'vez' : 'veces'}.` : 'Aún no lo abre.'}
        Es siempre el mismo enlace: lo que programes en esas fechas le aparece solo.</p>
      ${shareHTML(client, l)}
      <div class="modal-foot"><button class="btn ghost" data-manage>Cambiar fechas o desactivar</button><button class="btn primary" data-close>Listo</button></div></div>`);
  wireShareBox(m.el, client, l);
  m.el.querySelector('[data-manage]').addEventListener('click', () => { m.close(); guestLinksDialog(ctx, client); });
}

// "+ Invitado temporal" desde la lista de clientes.
export function newGuestDialog(ctx) {
  const t = today();
  const clients = (ctx.cache.clients || []).filter((c) => c.active !== false);
  const m = openModal(`<div class="modal-head"><h2>Invitado temporal</h2><button class="icon-btn" data-close aria-label="Cerrar">✕</button></div>
    <form class="modal-body form" id="f">
      <p class="muted">Para quien no tiene usuario: le mandas un enlace y ve sus entrenamientos de esas fechas, sin registrarse.</p>
      <label>Nombre<input name="full_name" required list="guest-names" placeholder="Ej: Andrea Mora" autocomplete="off"></label>
      <datalist id="guest-names">${clients.map((c) => `<option value="${esc(c.full_name || '')}">`).join('')}</datalist>
      <p class="muted small" id="match"></p>
      <label>Correo (opcional, para enviárselo por correo)<input name="email" type="email" placeholder="cliente@correo.com" autocomplete="off"></label>
      ${rangeFields(t, addDays(t, 6))}
      <div class="modal-foot"><button type="button" class="btn ghost" data-close>Cancelar</button><button class="btn primary">Crear enlace</button></div>
    </form>`);
  const f = m.el.querySelector('#f');
  wireRange(f);
  const findClient = () => clients.find((c) => norm(c.full_name) === norm(f.elements.full_name.value));
  f.elements.full_name.addEventListener('input', () => {
    const c = findClient();
    m.el.querySelector('#match').textContent = c ? 'Ya está en tus clientes: el enlace usará su calendario de siempre.' : '';
  });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(f));
    const btn = f.querySelector('.btn.primary');
    try {
      checkRange(fd);
      btn.disabled = true; btn.textContent = 'Creando…';
      let client = findClient();
      if (!client) client = await ctx.store.createGuestClient({ full_name: fd.full_name.trim(), email: fd.email.trim() || null });
      else if (fd.email.trim() && !client.email) client = await ctx.store.updateProfile(client.id, { email: fd.email.trim() });
      const l = await ctx.store.createGuestLink(client.id, fd.start, fd.end);
      ctx.cache.clients = null;
      doneStep(m, ctx, { ...client, email: client.email || fd.email.trim() || null }, l, true);
    } catch (err) {
      btn.disabled = false; btn.textContent = 'Crear enlace';
      toast(err.message, 'err');
    }
  });
}

// Enlaces de un cliente (desde su ficha o el menú ⋯ de la lista).
export async function guestLinksDialog(ctx, client) {
  const t = today();
  const m = openModal(`<div class="modal-head"><h2>Enlace de invitado · ${esc(first(client.full_name))}</h2><button class="icon-btn" data-close aria-label="Cerrar">✕</button></div>
    <div class="modal-body"><p class="muted">Cargando…</p></div>`, { wide: true });
  let links;
  try { links = await ctx.store.listGuestLinks(client.id); }
  catch (err) { m.el.querySelector('.modal-body').innerHTML = `<p class="err-text">${esc(err.message)}</p>`; return; }

  const draw = () => {
    const body = m.el.querySelector('.modal-body');
    const order = { on: 0, old: 1, off: 2 };
    const sorted = [...links].sort((a, b) => order[linkState(a).key] - order[linkState(b).key]);
    const hasActive = sorted.some((x) => linkState(x).key === 'on');
    const newForm = `<form class="form guest-new" id="nf">${hasActive ? '' : '<h3>Nuevo enlace</h3>'}${rangeFields(t, addDays(t, 6))}
        <button class="btn primary">Crear enlace</button></form>`;
    body.innerHTML = `
      ${sorted.length ? sorted.map((l) => { const st = linkState(l); return `<div class="guest-link ${st.key}" data-id="${esc(l.id)}">
        <div class="gl-top"><span class="chip ${st.key === 'on' ? 'ok' : ''}">${st.text}</span>
          <b>${esc(fmtShort(l.start_date))} → ${esc(fmtShort(l.end_date))}</b>
          <span class="muted small">${l.opened_count ? `Abierto ${l.opened_count} ${l.opened_count === 1 ? 'vez' : 'veces'}, la última ${esc(fmtDateTime(l.last_opened_at))}` : 'Aún no lo abre'}</span></div>
        ${st.key === 'on' ? `<div class="gl-share"></div><div class="row gap wrap"><button class="btn sm ghost" data-off>Desactivar</button></div>` : ''}
      </div>`; }).join('') : '<p class="muted">Todavía no tiene enlaces.</p>'}
      ${hasActive ? `<details class="guest-more"><summary>Crear otro enlace con otras fechas</summary>${newForm}</details>` : newForm}`;
    const nf = body.querySelector('#nf');
    wireRange(nf);
    nf.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(nf));
      try {
        checkRange(fd);
        const active = links.filter((x) => linkState(x).key === 'on');
        const l = await ctx.store.createGuestLink(client.id, fd.start, fd.end);
        links.unshift(l);
        doneStep(m, ctx, client, l, false);
        if (active.length) toast(`Ojo: ${client.full_name ? first(client.full_name) : 'este cliente'} tiene ${active.length === 1 ? 'otro enlace activo' : active.length + ' enlaces activos más'}. Desactívalo si ya no lo usa.`);
      } catch (err) { toast(err.message, 'err'); }
    });
    body.querySelectorAll('.guest-link[data-id]').forEach((row) => {
      const l = links.find((x) => x.id === row.dataset.id);
      const box = row.querySelector('.gl-share');
      if (box) { box.innerHTML = shareHTML(client, l); wireShareBox(box, client, l); }
      const off = row.querySelector('[data-off]');
      if (off) off.addEventListener('click', async () => {
        if (!(await confirmDialog('¿Desactivar este enlace? Quien lo tenga ya no podrá ver los entrenamientos. Los entrenamientos y lo que anotó no se borran.', 'Desactivar'))) return;
        try { Object.assign(l, await ctx.store.revokeGuestLink(l.id)); toast('Enlace desactivado'); draw(); }
        catch (err) { toast(err.message, 'err'); }
      });
    });
  };
  draw();
}
