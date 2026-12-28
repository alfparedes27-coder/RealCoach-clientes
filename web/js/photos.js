// Equipo y fotos del gimnasio: las sube el cliente desde su app o el entrenador desde la ficha.
import { esc, fmtDateTime, toast, openModal, modalHead, confirmDialog, icon, compressImage } from './util.js';

export async function renderPhotos(ctx, root, client, { isClient = false } = {}) {
  const [photos, first] = await Promise.all([ctx.store.listPhotos(client.id), ctx.store.getEquipment(client.id)]);
  let eq = first;
  const draw = () => {
    // Lo escrito y todavía sin guardar no se pierde al subir una foto.
    const old = root.querySelector('#eqf');
    if (old) eq = { ...eq, body: old.body.value, detected: isClient ? eq.detected : old.detected.value };
    root.innerHTML = `<div class="photos">
      <form class="equip" id="eqf">
        <label class="block">${isClient ? '¿Con qué equipo entrenas?' : 'Equipo (texto)'}
          <textarea name="body" rows="4" maxlength="6000" placeholder="Ej: mancuernas de 5 a 40 lbs, barra con 60 kg en discos, TRX, bandas, banco inclinable">${esc(eq.body)}</textarea></label>
        ${isClient ? '' : `<label class="block">Lista reconocida en las fotos${eq.detected_at ? ` <small class="muted">${esc(fmtDateTime(eq.detected_at))}</small>` : ''}
          <textarea name="detected" rows="4" maxlength="6000" placeholder="Pídele a Claude: “reconoce el equipo de ${esc((client.full_name || '').split(' ')[0])}”. La lista aparece aquí y la puedes corregir.">${esc(eq.detected)}</textarea></label>`}
        <button class="btn primary">Guardar equipo</button>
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
      try { eq = await ctx.store.saveEquipment(client.id, form.body.value, isClient ? null : form.detected.value); toast('Guardado'); }
      catch (err) { toast(err.message, 'err'); }
      btn.disabled = false;
    });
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
  draw();
}
