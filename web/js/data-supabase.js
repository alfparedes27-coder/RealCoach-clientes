// Conexión real con Supabase (se usa cuando config.js tiene la URL y la clave).
const LIB = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

const COLS = ['client_id', 'date', 'position', 'title', 'warmup', 'cooldown', 'items', 'kind', 'notes', 'draft'];
const PHOTOS = 'client-photos';
const PCOLS = ['name', 'description', 'tags', 'weeks', 'sync_enabled'];
const PWCOLS = ['program_id', 'day', 'position', 'kind', 'title', 'notes', 'warmup', 'cooldown', 'items'];

function friendly(error) {
  const m = (error && (error.message || error.error_description)) || String(error);
  if (/Invalid login credentials/i.test(m)) return 'Correo o contraseña incorrectos.';
  if (/Email not confirmed/i.test(m)) return 'Este correo aún no está confirmado. En Supabase desactiva "Confirm email".';
  if (/rate limit/i.test(m)) return 'Demasiados intentos. Espera unos minutos.';
  if (/not authorized|sending confirmation/i.test(m)) return 'Supabase intentó enviar un correo de confirmación. Desactiva "Confirm email" en Authentication → Sign In / Providers → Email.';
  if (/already registered|already been registered/i.test(m)) return 'Ya existe un usuario con ese correo.';
  if (/Password should be/i.test(m)) return 'La contraseña debe tener al menos 6 caracteres.';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'Sin conexión a internet. Revisa tu señal e intenta de nuevo.';
  if (/different from the old password/i.test(m)) return 'La nueva contraseña debe ser distinta de la anterior.';
  if (/only request this after|security purposes/i.test(m)) return 'Ya pediste un enlace hace muy poco. Espera un minuto y vuelve a intentar.';
  if (/Auth session missing|session.*(expired|not found)/i.test(m)) return 'El enlace ya no es válido. Pide uno nuevo desde "¿Olvidaste tu contraseña?".';
  if (/Error sending recovery email|sending.*email/i.test(m)) return 'Supabase no pudo enviar el correo. Intenta más tarde o revisa la configuración de correo en Supabase.';
  return m;
}
const check = ({ data, error }) => { if (error) throw new Error(friendly(error)); return data; };
const guestSchema = (e) => (/guest_links|schema cache|does not exist/i.test(e.message)
  ? new Error('Falta actualizar la base de datos: en Supabase → SQL Editor ejecuta la parte "VERSIÓN 9" de schema.sql.') : e);

export async function createSupabaseStore(url, key) {
  const { createClient } = await import(LIB);
  const sb = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'realcoach-auth' } });
  // Al volver desde el enlace del correo, Supabase avisa con PASSWORD_RECOVERY.
  const recoveryListeners = [];
  sb.auth.onAuthStateChange((event) => {
    if (event === 'PASSWORD_RECOVERY') recoveryListeners.forEach((fn) => fn());
  });

  return {
    mode: 'supabase',
    onRecovery(fn) { recoveryListeners.push(fn); },
    // Manda el correo con el enlace para crear una contraseña nueva.
    // El enlace vuelve a esta misma página (sin la parte después de #).
    async requestPasswordReset(email) {
      const redirectTo = location.origin + location.pathname;
      check(await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo }));
    },
    // Guarda la contraseña nueva (solo funciona con la sesión que abre el enlace del correo).
    async updatePassword(password) {
      check(await sb.auth.updateUser({ password }));
      return this.getProfile();
    },
    async getProfile() {
      const { data: { session } } = await sb.auth.getSession();
      if (!session) return null;
      const { data, error } = await sb.from('profiles').select('*').eq('id', session.user.id).maybeSingle();
      if (error) throw new Error(friendly(error));
      if (!data) throw new Error('Tu usuario existe, pero no tiene perfil. ¿Ya ejecutaste el archivo schema.sql en Supabase?');
      return data;
    },
    async signIn(email, password) {
      check(await sb.auth.signInWithPassword({ email: email.trim(), password }));
      return this.getProfile();
    },
    async signOut() { await sb.auth.signOut(); },

    async listClients() {
      return check(await sb.from('profiles').select('*').eq('role', 'client').order('full_name'));
    },
    async updateProfile(id, patch) {
      return check(await sb.from('profiles').update(patch).eq('id', id).select().single());
    },
    // Crea la cuenta del cliente sin cerrar tu sesión (usa una conexión aparte).
    async addClient({ full_name, email, password }) {
      const tmp = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, storageKey: 'realcoach-signup' } });
      const data = check(await tmp.auth.signUp({ email: email.trim(), password, options: { data: { full_name } } }));
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) throw new Error('Ya existe un usuario con ese correo.');
      if (!data.session) throw new Error('La cuenta quedó pendiente de confirmar por correo. En Supabase desactiva "Confirm email" (Authentication → Sign In / Providers → Email) y confirma este usuario en Authentication → Users.');
      await tmp.auth.signOut();
      // El perfil lo crea la base de datos; le ponemos el nombre por si acaso.
      const id = data.user.id;
      await sb.from('profiles').update({ full_name }).eq('id', id);
      return { id, email, full_name, role: 'client', active: true };
    },
    // Da acceso a un cliente importado (sin acceso): crea su cuenta y le pasa
    // todo su historial en un solo paso. Si un intento anterior ya creó la
    // cuenta con este correo y contraseña, la reutiliza.
    async giveAccess(clientId, { full_name, email, password }) {
      const tmp = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, storageKey: 'realcoach-signup' } });
      let accountId;
      const up = await tmp.auth.signUp({ email: email.trim(), password, options: { data: { full_name } } });
      const exists = (up.error && /already registered|already been registered/i.test(up.error.message || ''))
        || (!up.error && up.data.user && Array.isArray(up.data.user.identities) && up.data.user.identities.length === 0);
      if (exists) {
        const si = await tmp.auth.signInWithPassword({ email: email.trim(), password });
        if (si.error) throw new Error('Ya existe un usuario con ese correo y la contraseña no coincide. Usa otro correo, o la misma contraseña del intento anterior.');
        accountId = si.data.user.id;
      } else {
        const data = check(up);
        if (!data.session) throw new Error('La cuenta quedó pendiente de confirmar por correo. En Supabase desactiva "Confirm email" (Authentication → Sign In / Providers → Email) y confirma este usuario en Authentication → Users.');
        accountId = data.user.id;
      }
      await tmp.auth.signOut();
      try {
        return check(await sb.rpc('give_client_access', { p_offline: clientId, p_account: accountId }));
      } catch (e) {
        if (/give_client_access|function .* does not exist|schema cache/i.test(e.message)) {
          throw new Error('Falta actualizar la base de datos: en Supabase → SQL Editor ejecuta la parte "VERSIÓN 6" de schema.sql y vuelve a intentar con el mismo correo y contraseña.');
        }
        throw e;
      }
    },

    async listExercises() { return check(await sb.from('exercises').select('*').order('name')); },
    async saveExercise(ex) {
      const row = { name: ex.name.trim(), video_url: ex.video_url || null, notes: ex.notes || null };
      try {
        if (ex.id) return check(await sb.from('exercises').update(row).eq('id', ex.id).select().single());
        return check(await sb.from('exercises').insert(row).select().single());
      } catch (e) {
        if (/duplicate key|unique/i.test(e.message)) throw new Error('Ya tienes un ejercicio con ese nombre.');
        throw e;
      }
    },
    async deleteExercise(id) { check(await sb.from('exercises').delete().eq('id', id)); },

    async listWorkouts(clientId, from, to) {
      let q = sb.from('workouts').select('*').eq('client_id', clientId);
      if (from) q = q.gte('date', from);
      if (to) q = q.lte('date', to);
      return check(await q.order('date').order('position'));
    },
    async getWorkout(id) { return check(await sb.from('workouts').select('*').eq('id', id).maybeSingle()); },
    async saveWorkout(w) {
      const row = {};
      for (const c of COLS) if (c in w) row[c] = w[c];
      row.updated_at = new Date().toISOString();
      if (w.id) return check(await sb.from('workouts').update(row).eq('id', w.id).select().single());
      return check(await sb.from('workouts').insert(row).select().single());
    },
    async saveWorkouts(list) {
      const rows = list.map((w) => { const r = {}; for (const c of COLS) if (c in w) r[c] = w[c]; return r; });
      return check(await sb.from('workouts').insert(rows).select());
    },
    async deleteWorkout(id) { check(await sb.from('workouts').delete().eq('id', id)); },
    async logWorkout(id, results, comment, completed) {
      return check(await sb.rpc('log_workout', { p_workout_id: id, p_results: results, p_comment: comment, p_completed: completed }));
    },
    async recentCompleted(limit = 40) {
      return check(await sb.from('workouts').select('*').not('completed_at', 'is', null).order('completed_at', { ascending: false }).limit(limit));
    },
    async workoutsBetween(from, to) {
      return check(await sb.from('workouts').select('*').gte('date', from).lte('date', to).order('date'));
    },
    // "Publicar semana": los borradores del cliente entre dos fechas pasan a publicados.
    async publishWorkouts(clientId, from, to) {
      return check(await sb.rpc('publish_workouts', { p_client: clientId, p_from: from, p_to: to }));
    },
    // Hecho / faltó (con motivo) / sin registrar.
    async setStatus(id, status, reason = null) {
      return check(await sb.rpc('set_workout_status', { p_workout_id: id, p_status: status, p_reason: reason }));
    },

    // ---------- Comentarios ----------
    async listComments(workoutIds) {
      if (!workoutIds.length) return [];
      return check(await sb.from('comments').select('*').in('workout_id', workoutIds).order('created_at'));
    },
    async listClientComments(clientId, limit = 300) {
      return check(await sb.from('comments').select('*, workouts!inner(client_id, date, title, items)')
        .eq('workouts.client_id', clientId).order('created_at', { ascending: false }).limit(limit));
    },
    async addComment({ workout_id, item_id = null, body }) {
      return check(await sb.from('comments').insert({ workout_id, item_id, body: body.trim() }).select().single());
    },
    async deleteComment(id) { check(await sb.from('comments').delete().eq('id', id)); },

    // ---------- Fotos del equipo ----------
    async listPhotos(clientId) {
      const rows = check(await sb.from('client_photos').select('*').eq('client_id', clientId).order('created_at', { ascending: false }));
      if (!rows.length) return rows;
      const { data } = await sb.storage.from(PHOTOS).createSignedUrls(rows.map((r) => r.path), 3600);
      const urls = new Map((data || []).map((d) => [d.path, d.signedUrl]));
      return rows.map((r) => ({ ...r, url: urls.get(r.path) || null }));
    },
    async uploadPhoto(clientId, blob, caption) {
      const path = `${clientId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
      const up = await sb.storage.from(PHOTOS).upload(path, blob, { contentType: 'image/jpeg', upsert: false });
      if (up.error) throw new Error(friendly(up.error));
      try {
        return check(await sb.from('client_photos').insert({ client_id: clientId, path, caption: caption || null }).select().single());
      } catch (e) { await sb.storage.from(PHOTOS).remove([path]); throw e; }
    },
    async updatePhoto(id, caption) { return check(await sb.from('client_photos').update({ caption }).eq('id', id).select().single()); },
    // ---------- Importación (TrueCoach) ----------
    async createOfflineClient({ full_name, active = true, source = 'truecoach' }) {
      return check(await sb.from('profiles').insert({ full_name, role: 'client', has_access: false, active, source }).select().single());
    },
    async importExercises(rows) {
      const existing = check(await sb.from('exercises').select('id, name, video_url, muscles'));
      const byName = new Map(existing.map((e) => [e.name.trim().toLowerCase(), e]));
      const fresh = [];
      let updated = 0;
      for (const r of rows) {
        const k = r.name.trim().toLowerCase();
        const cur = byName.get(k);
        if (!cur) { fresh.push({ name: r.name.trim(), video_url: r.video_url || null, muscles: r.muscles || [] }); byName.set(k, r); continue; }
        if ((!cur.video_url && r.video_url) || (!(cur.muscles || []).length && (r.muscles || []).length)) {
          check(await sb.from('exercises').update({ video_url: cur.video_url || r.video_url, muscles: (cur.muscles || []).length ? cur.muscles : r.muscles }).eq('id', cur.id));
          updated++;
        }
      }
      for (let i = 0; i < fresh.length; i += 300) check(await sb.from('exercises').insert(fresh.slice(i, i + 300)));
      return { added: fresh.length, updated };
    },
    async importWorkouts(rows, onProgress) {
      let done = 0;
      for (let i = 0; i < rows.length; i += 250) {
        check(await sb.from('workouts').upsert(rows.slice(i, i + 250), { onConflict: 'source_ref', ignoreDuplicates: true }));
        done = Math.min(rows.length, i + 250); if (onProgress) onProgress(done, rows.length);
      }
      return done;
    },
    async deletePhoto(photo) {
      check(await sb.from('client_photos').delete().eq('id', photo.id));
      await sb.storage.from(PHOTOS).remove([photo.path]);
    },

    // ---------- Notas privadas ----------
    async listNotes(clientId) { return check(await sb.from('client_notes').select('*').eq('client_id', clientId).order('due', { ascending: false })); },
    async saveNote(n) {
      const row = { client_id: n.client_id, due: n.due, body: n.body, color: n.color || 'green', updated_at: new Date().toISOString() };
      if (n.id) return check(await sb.from('client_notes').update(row).eq('id', n.id).select().single());
      return check(await sb.from('client_notes').insert(row).select().single());
    },
    async deleteNote(id) { check(await sb.from('client_notes').delete().eq('id', id)); },
    async importNotes(rows) {
      for (let i = 0; i < rows.length; i += 200) check(await sb.from('client_notes').upsert(rows.slice(i, i + 200), { onConflict: 'source_ref', ignoreDuplicates: true }));
      return rows.length;
    },
    async countCompleted(clientId) {
      const { count, error } = await sb.from('workouts').select('id', { count: 'exact', head: true }).eq('client_id', clientId).not('completed_at', 'is', null);
      if (error) throw new Error(friendly(error));
      return count;
    },

    // ---------- Enlaces de invitado (sin usuario) ----------
    async createGuestClient({ full_name, email = null }) {
      return check(await sb.from('profiles').insert({ full_name, email: email || null, role: 'client', has_access: false, active: true, source: 'guest' }).select().single());
    },
    async listGuestLinks(clientId) {
      try {
        return check(await sb.from('guest_links').select('*').eq('client_id', clientId).order('created_at', { ascending: false }));
      } catch (e) { throw guestSchema(e); }
    },
    async createGuestLink(clientId, start_date, end_date) {
      try {
        return check(await sb.from('guest_links').insert({ client_id: clientId, start_date, end_date }).select().single());
      } catch (e) { throw guestSchema(e); }
    },
    async listActiveGuestLinks() {
      try {
        return check(await sb.from('guest_links').select('*').is('revoked_at', null).gte('end_date', new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10)).order('created_at', { ascending: false }));
      } catch (e) { throw guestSchema(e); }
    },
    async updateGuestLink(id, patch) { return check(await sb.from('guest_links').update(patch).eq('id', id).select().single()); },
    async revokeGuestLink(id) { return this.updateGuestLink(id, { revoked_at: new Date().toISOString() }); },

    // ---------- Programas ----------
    async listPrograms() {
      return check(await sb.from('programs')
        .select('*, program_workouts(day), program_assignments(id, client_id, start_date, end_date)')
        .order('name'));
    },
    async getProgram(id) { return check(await sb.from('programs').select('*').eq('id', id).maybeSingle()); },
    async saveProgram(p) {
      const row = {};
      for (const c of PCOLS) if (c in p) row[c] = p[c];
      row.updated_at = new Date().toISOString();
      if (p.id) return check(await sb.from('programs').update(row).eq('id', p.id).select().single());
      return check(await sb.from('programs').insert(row).select().single());
    },
    async deleteProgram(id) { check(await sb.from('programs').delete().eq('id', id)); },
    async duplicateProgram(id, name) {
      const p = await this.getProgram(id);
      const copy = await this.saveProgram({ name, description: p.description, tags: p.tags, weeks: p.weeks });
      const ws = await this.listProgramWorkouts(id);
      if (ws.length) await this.saveProgramWorkouts(ws.map(({ id: _i, program_id: _p, created_at: _c, updated_at: _u, ...w }) => ({ ...w, program_id: copy.id })));
      return copy;
    },
    async listProgramWorkouts(programId) {
      return check(await sb.from('program_workouts').select('*').eq('program_id', programId).order('day').order('position'));
    },
    async saveProgramWorkout(w) {
      const row = {};
      for (const c of PWCOLS) if (c in w) row[c] = w[c];
      row.updated_at = new Date().toISOString();
      if (w.id) return check(await sb.from('program_workouts').update(row).eq('id', w.id).select().single());
      return check(await sb.from('program_workouts').insert(row).select().single());
    },
    async saveProgramWorkouts(list) {
      const rows = list.map((w) => { const r = {}; for (const c of PWCOLS) if (c in w) r[c] = w[c]; return r; });
      const out = [];
      for (let i = 0; i < rows.length; i += 200) out.push(...check(await sb.from('program_workouts').insert(rows.slice(i, i + 200)).select()));
      return out;
    },
    async deleteProgramWorkout(id) { check(await sb.from('program_workouts').delete().eq('id', id)); },
    // "Sincronizar cambios": aplica la plantilla a lo que el cliente aún no hizo.
    async syncProgramWorkout(pw, deleted = false) {
      const today = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
      let q = sb.from('workouts');
      q = deleted ? q.delete() : q.update({ title: pw.title, notes: pw.notes, warmup: pw.warmup, cooldown: pw.cooldown, items: pw.items, kind: pw.kind, updated_at: new Date().toISOString() });
      check(await q.eq('program_workout_id', pw.id).gte('date', today).is('completed_at', null).is('missed_at', null));
    },
    async listAssignments(programId) {
      return check(await sb.from('program_assignments').select('*, profiles(full_name)').eq('program_id', programId).order('start_date', { ascending: false }));
    },
    async assignProgram(programId, clientId, startDate, startDay = 1) {
      return check(await sb.rpc('assign_program', { p_program: programId, p_client: clientId, p_start: startDate, p_start_day: startDay }));
    },
    async unassignProgram(assignmentId) { return check(await sb.rpc('unassign_program', { p_assignment: assignmentId })); },
    async importPrograms(list, onProgress) {
      let n = 0;
      for (const p of list) {
        const ex = check(await sb.from('programs').select('id').eq('source_ref', p.source_ref).maybeSingle());
        if (ex) { n++; if (onProgress) onProgress(n, list.length); continue; }
        const row = check(await sb.from('programs').insert({ name: p.name, description: p.description || null, tags: p.tags || [], weeks: p.weeks || 1, source_ref: p.source_ref }).select().single());
        if (p.workouts.length) await this.saveProgramWorkouts(p.workouts.map((w) => ({ ...w, program_id: row.id })));
        n++; if (onProgress) onProgress(n, list.length);
      }
      return n;
    },
  };
}

// Vista del invitado: no inicia sesión; todo pasa por funciones que validan el enlace.
export async function createGuestStore(url, key, token) {
  const { createClient } = await import(LIB);
  const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, storageKey: 'realcoach-guest' } });
  return {
    mode: 'supabase',
    async view() { return check(await sb.rpc('guest_view', { p_token: token })); },
    async log(id, results, comment, completed) {
      return check(await sb.rpc('guest_log', { p_token: token, p_workout_id: id, p_results: results, p_comment: comment, p_completed: completed }));
    },
    async setStatus(id, status, reason = null) {
      return check(await sb.rpc('guest_set_status', { p_token: token, p_workout_id: id, p_status: status, p_reason: reason }));
    },
  };
}
