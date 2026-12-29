// Equipo y fotos del gimnasio: las sube el cliente desde su app o el entrenador desde la ficha.
import { esc, fmtDateTime, toast, openModal, modalHead, confirmDialog, icon, compressImage } from './util.js';

// El equipo se guarda como texto, una cosa por línea, para que el cliente, el entrenador y Claude lean lo mismo.
// "NO TIENE: " delante = el gimnasio no lo tiene.
const NO = /^no tiene:\s*/i;
export const parseEquip = (body) => String(body || '').split('\n').map((l) => l.replace(/^\s*[-•*]\s*/, '').trim()).filter(Boolean)
  .map((l) => ({ has: !NO.test(l), text: l.replace(NO, '') }));
export const equipText = (items) => items.map((i) => ({ ...i, text: i.text.replace(/\s+/g, ' ').trim() })).filter((i) => i.text)
  .map((i) => (i.has ? '' : 'NO TIENE: ') + i.text).join('\n');

export async function renderPhotos(ctx, root, client, { isClient = false } = {}) {
  const [photos, first] = await Promise.all([ctx.store.listPhotos(client.id), ctx.store.getEquipment(client.id)]);
  let eq = first;
  const draw = () => {
    // Lo escrito y todavía sin guardar no se pierde al subir una foto.
    const old = root.querySelector('#eqf'), adding = root.querySelector('#eqa')?.t.value || '';
    if (old) eq = isClient ? { ...eq, body: old.body.value } : { ...eq, detected: old.detected.value };
    root.innerHTML = `<div class="photos">
      ${isClient ? '' : `<section class="eq-list" id="eql"><h3>Equipo que tiene</h3>
        <form class="eq-add" id="eqa">
          <textarea name="t" rows="2" maxlength="2000" aria-label="Equipo nuevo" placeholder="Ej: mancuernas de 5 a 50 lb. Una cosa por línea"></textarea>
          <div class="eq-btns"><button class="btn primary" value="1">+ Lo tiene</button><button class="btn ghost" value="0">No lo tiene</button></div>
        </form>
        <div class="eq-rows"></div></section>`}
      <form class="equip" id="eqf">
        ${isClient ? `<label class="block">¿Con qué equipo entrenas?
          <textarea name="body" rows="4" maxlength="6000" placeholder="Ej: mancuernas de 5 a 40 lbs, barra con 60 kg en discos, TRX, bandas, banco inclinable">${esc(eq.body)}</textarea></label>`
        : `<label class="block">Lista reconocida en las fotos${eq.detected_at ? ` <small class="muted">${esc(fmtDateTime(eq.detected_at))}</small>` : ''}
          <textarea name="detected" rows="${eq.detected ? 10 : 3}" maxlength="6000" placeholder="Pídele a Claude: “reconoce el equipo de ${esc((client.full_name || '').split(' ')[0])}”. La lista aparece aquí y la puedes corregir.">${esc(eq.detected)}</textarea></label>`}
        <button class="btn primary">${isClient ? 'Guardar equipo' : 'Guardar lista de las fotos'}</button>
      </form>
      <div class="photo-up">
        <label class="btn primary">${icon('cam', 18)} Subir fotos<input type="file" accept="image/*" multiple hidden id="pf"></label>
        <input id="pcap" placeholder="${isClient ? 'Ej: máquina nueva del gimnasio' : 'Descripción (opcional), ej: gimnasio nuevo, máquina Smith'}">
      </div>
      <p class="muted small">${isClient ? 'Sube fotos de tus discos, mancuernas, barras y máquinas. Tómalas de cerca, que se lea el número y si dice kg o lb, y que se vea si hay un par o uno solo.' : 'Fotos del equipo y del gimnasio de tu cliente. Las puede subir él desde su app o tú desde aquí.'}</p>
      ${photos.length ? `<div class="photo-grid">${photos.map((p) => `<figure class="photo" data-id="${esc(p.id)}">
          ${p.url ? `<img src="${esc(p.url)}" alt="${esc(p.caption || 'Foto')}" loading="lazy">` : '<div class="photo-missing">Sin vista previa</div>'}
          <figcaption><span class="pre">${esc(p.caption || '')}</span><small class="muted">${esc(fmtDateTime(p.created_at))}</small></figcaption>
        </figure>`).join('')}</div>` : '<div class="empty"><p>Todavía no hay fotos.</p></div>'}
    </div>`;
    const form = root.querySelector('#eqf');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = form.querySelector('button'); btn.disabled = true;
      try {
        const body = isClient ? form.body.value : (await ctx.store.getEquipment(client.id)).body;
        eq = await ctx.store.saveEquipment(client.id, body, isClient ? null : form.detected.value); toast('Guardado');
      }
      catch (err) { toast(err.message, 'err'); }
      btn.disabled = false;
    });
    if (!isClient) { wireEquip(); root.querySelector('#eqa').t.value = adding; }
    root.querySelector('#pf').addEventListener('change', async (e) => {
      const files = [...e.target.files]; if (!files.length) return;
      const cap = root.querySelector('#pcap').value.trim();
      toast(`Subiendo ${files.length} foto${files.length > 1 ? 's' : ''}…`);
      for (const f of files) {
        try { await ctx.store.uploadPhoto(client.id, await compressImage(f), cap); } catch (err) { toast(err.message, 'err'); }
      }
      try { photos.splice(0, photos.length, ...await ctx.store.listPhotos(client.id)); toast('Listo'); draw(); } catch (err) { toast(err.message, 'err'); }
    });
    root.querySelectorAll('.photo').forEach((fig) => fig.addEventListener('click', () => {
      const p = photos.find((x) => x.id === fig.dataset.id);
      const m = openModal(`${modalHead(esc(fmtDateTime(p.created_at)))}
        <div class="modal-body">${p.url ? `<img class="photo-big" src="${esc(p.url)}" alt="">` : ''}
          <label class="block">Descripción<textarea id="cap" rows="2">${esc(p.caption || '')}</textarea></label></div>
        <div class="modal-foot"><button class="btn ghost danger-text" id="del">Eliminar</button><span class="spacer"></span>
          <button class="btn ghost" data-close>Cerrar</button><button class="btn primary" id="sv">Guardar</button></div>`, { wide: true });
      m.el.querySelector('#sv').addEventListener('click', async () => {
        try { const u = await ctx.store.updatePhoto(p.id, m.el.querySelector('#cap').value.trim()); p.caption = u.caption; m.close(); draw(); } catch (err) { toast(err.message, 'err'); }
      });
      m.el.querySelector('#del').addEventListener('click', async () => {
        if (!await confirmDialog('¿Eliminar esta foto?', 'Eliminar')) return;
        try { await ctx.store.deletePhoto(p); photos.splice(photos.indexOf(p), 1); m.close(); draw(); } catch (err) { toast(err.message, 'err'); }
      });
    }));
  };
  // Lista del entrenador: cada cambio se guarda solo, uno tras otro.
  let queue = Promise.resolve();
  function wireEquip() {
    const box = root.querySelector('#eql'), rows = box.querySelector('.eq-rows'), add = box.querySelector('#eqa');
    let busy = 0;
    const paint = () => {
      const items = parseEquip(eq.body);
      // Si está corrigiendo otra línea mientras se guarda, no pierde lo que lleva escrito.
      const on = rows.contains(document.activeElement) && document.activeElement.matches('input') ? document.activeElement : null;
      const typing = on && { t: on.closest('.eq-row').dataset.t, v: on.value, at: on.selectionStart };
      rows.innerHTML = items.length ? items.map((it) => `<div class="eq-row ${it.has ? '' : 'no'}" data-t="${esc(it.text)}">
          <button type="button" class="eq-has" aria-pressed="${it.has}" title="${it.has ? 'Lo tiene. Toca para marcar que no' : 'No lo tiene. Toca para marcar que sí'}">${it.has ? '✓' : '✕'}</button>
          <input value="${esc(it.text)}" aria-label="Equipo" maxlength="300">
          <button type="button" class="eq-del" title="Quitar de la lista" aria-label="Quitar de la lista">${icon('trash', 16)}</button></div>`).join('')
        : '<p class="muted small">Todavía no hay equipo en la lista.</p>';
      const back = typing && [...rows.querySelectorAll('.eq-row')].find((r) => r.dataset.t === typing.t)?.querySelector('input');
      if (back) { back.focus(); back.value = typing.v; back.setSelectionRange(typing.at, typing.at); }
    };
    // Parte siempre de lo último guardado: el cliente pudo escribir desde su app mientras tanto.
    const change = (fn) => {
      busy++;
      const job = queue.then(async () => {
        const last = await ctx.store.getEquipment(client.id);
        const items = parseEquip(last.body); fn(items);
        const text = equipText(items);
        if (text.length > 6000) throw new Error('La lista es muy larga. Quita o junta algunas cosas.');
        const saved = await ctx.store.saveEquipment(client.id, text, null);
        eq = { ...eq, body: saved.body };
        return true;
      }).catch((err) => { toast(err.message, 'err'); return false; });
      queue = job.finally(() => { busy--; if (!busy && box.isConnected) paint(); });
      return job;
    };
    const at = (el) => { const r = el.closest('.eq-row'), t = r.dataset.t, has = !r.classList.contains('no'); return (items) => items.findIndex((i) => i.text === t && i.has === has); };
    add.addEventListener('submit', async (e) => {
      e.preventDefault();
      const has = e.submitter?.value !== '0';
      const lines = parseEquip(add.t.value).map((i) => ({ text: i.text, has: has && i.has }));
      if (!lines.length) { add.t.focus(); return; }
      const typed = add.t.value; add.t.value = '';
      const ok = await change((items) => { for (const l of lines) { const same = items.find((i) => i.text.toLowerCase() === l.text.toLowerCase()); if (same) same.has = l.has; else items.push(l); } });
      if (!ok && !add.t.value) add.t.value = typed;
      add.t.focus();
    });
    add.t.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); add.requestSubmit(add.querySelector('[value="1"]')); } });
    rows.addEventListener('click', (e) => {
      const b = e.target.closest('.eq-has, .eq-del'); if (!b) return;
      const find = at(b), del = b.classList.contains('eq-del');
      change((items) => { const n = find(items); if (n < 0) return; if (del) items.splice(n, 1); else items[n].has = !items[n].has; });
    });
    rows.addEventListener('change', (e) => {
      if (!e.target.matches('input')) return;
      const find = at(e.target), v = e.target.value.trim();
      change((items) => { const n = find(items); if (n < 0) return; if (v) items[n].text = v; });
    });
    rows.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input')) e.target.blur(); });
    paint();
  }
  draw();
}
