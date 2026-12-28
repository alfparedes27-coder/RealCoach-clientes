// Modo demo: guarda todo en este dispositivo (localStorage) con datos de ejemplo.
// Se usa automáticamente mientras config.js no tenga los datos de Supabase.
import { uid, today, addDays } from './util.js';
import { ls } from './ls.js';

const KEY = 'realcoach-demo-v3';
const SESSION = 'realcoach-demo-session';

function seed() {
  const coach = { id: 'coach-demo', email: 'entrenador@demo', full_name: 'Entrenador (demo)', role: 'coach', active: true };
  const maria = { id: 'c-maria', email: 'maria@demo', full_name: 'María López', role: 'client', active: true };
  const jorge = { id: 'c-jorge', email: 'jorge@demo', full_name: 'Jorge Andrade', role: 'client', active: true };
  const rosa = { id: 'c-rosa', email: 'rosa@demo', full_name: 'Rosa Vera', role: 'client', active: true };
  const videos = {
    'DB Front Squat': 'https://www.youtube.com/watch?v=sM83jsV68tg',
    'Sentadilla goblet': 'https://www.youtube.com/watch?v=XzQ_qk0axb4',
    'Flexiones de pecho': 'https://www.youtube.com/watch?v=6ESbV8JEbBc',
    'Romanian Deadlift': 'https://www.youtube.com/watch?v=LURGDIX3adY',
  };
  const names = ['DB Front Squat', 'BB Bench Press', 'DB Walking Lunge', 'DB Incline Press', 'Chin Up Weighted', 'BB Bicep Curl',
    'DB 1Arm Row', 'DB Hammer Curl', 'Romanian Deadlift', 'Sentadilla goblet', 'Flexiones de pecho', 'Plancha frontal',
    'Crunch Roll ups', 'Side Crunches', 'Band Pull apart', 'SB Lat Stretch'];
  const exercises = names.map((n) => ({ id: uid(), name: n, video_url: videos[n] || '', notes: '' }));
  const ex = (name, rx, extra = {}) => ({ id: uid(), kind: 'exercise', name, video_url: videos[name] || '', rx, linked: false, ...extra });
  const circ = (name, rx) => ({ id: uid(), kind: 'circuit', name, video_url: '', rx, linked: false });

  const quads = () => [
    ex('DB Front Squat', '4 sets x 10 reps\npausa de medio segundo abajo en cada rep', { linked: true }),
    ex('BB Bench Press', '3 sets\n12 reps\n10 reps\n8 reps\npeso ascendente en cada set'),
    ex('DB Walking Lunge', '4 sets x 10 reps / pierna', { linked: true }),
    ex('DB Incline Press', '4 sets x 10 reps'),
    ex('Crunch Roll ups', '3 sets x 20 reps', { linked: true }),
    ex('Side Crunches', '3 sets x 20 reps / lado'),
  ];
  const back = () => [
    ex('Chin Up Weighted', '4 sets\n8 reps sin peso\n8 @10lbs\n6 reps @20lbs\n3 reps @45lbs', { linked: true }),
    ex('BB Bicep Curl', '4 sets x 10 reps'),
    ex('DB 1Arm Row', '4 sets x 12 reps / lado', { linked: true }),
    ex('DB Hammer Curl', '4 sets x 10 reps'),
  ];
  const mobility = () => [
    ex('Band Pull apart', '2 sets x 10 reps', { linked: true }),
    ex('SB Lat Stretch', '2 sets x 30 seg cada lado x 2 veces'),
  ];
  const metcon = () => [
    circ('Circuito A', '10 DB Lateral Lunges To OH Press / lado\n10 Plate Diagonal Chops / lado\n5 Reverse Burpees\nPoner un timer en 20 min y hacer la mayor cantidad de rounds posibles'),
  ];
  const w = (client, date, title, items, extra = {}) => ({
    id: uid(), client_id: client, date, position: 0, kind: 'workout', title, notes: '', warmup: '', cooldown: '',
    items, results: {}, client_comment: '', completed_at: null, missed_at: null, missed_reason: null, ...extra,
  });
  const ago = (d) => new Date(Date.now() - d * 86400000).toISOString();

  const workouts = [];
  const comments = [];
  const t = today();
  for (const c of [maria, jorge, rosa]) {
    // 6 semanas de historial con algo de todo, para que el cumplimiento tenga datos.
    for (let wk = 6; wk >= 1; wk--) {
      const base = addDays(t, -wk * 7);
      const a = w(c.id, base, 'Quads / Chest Day', quads());
      const b = w(c.id, addDays(base, 2), 'Back / Biceps', back());
      const d = w(c.id, addDays(base, 4), 'Functional Deload', metcon());
      const r = (wk + c.id.length) % 4;
      a.completed_at = ago(wk * 7);
      if (r === 0) { b.missed_at = ago(wk * 7 - 2); b.missed_reason = 'Trabajo'; } else b.completed_at = ago(wk * 7 - 2);
      if (r === 1) { d.missed_at = ago(wk * 7 - 4); d.missed_reason = 'Viaje'; } else if (r !== 2) d.completed_at = ago(wk * 7 - 4);
      workouts.push(a, b, d, w(c.id, addDays(base, 6), 'Rest day', [], { kind: 'rest', notes: '' }));
    }
    const thisWeek = addDays(t, -((new Date().getDay() + 6) % 7));
    const m1 = w(c.id, thisWeek, 'Mobility / Stretch 1', mobility(), {
      notes: 'En esta segunda semana vamos a agregar un set a todos los ejercicios A1 y A2.',
    });
    if (thisWeek < t) m1.completed_at = ago(1);
    workouts.push(m1);
    const q = w(c.id, t, 'Quads / Chest Day', quads());
    workouts.push(q);
    workouts.push(w(c.id, addDays(t, 1), 'Back / Biceps', back()));
    workouts.push(w(c.id, addDays(t, 2), 'Mobility / Stretch 2', mobility()));
    workouts.push(w(c.id, addDays(t, 3), 'Functional Deload', metcon()));
    workouts.push(w(c.id, addDays(t, 5), 'Rest day', [], { kind: 'rest' }));
    const last = workouts.filter((x) => x.client_id === c.id && x.completed_at && x.kind === 'workout').slice(-1)[0];
    if (last) {
      last.results = { [last.items[0].id]: { text: '10, 10, 9 con 14 kg' } };
      comments.push({ id: uid(), workout_id: last.id, item_id: last.items[0].id, author_id: c.id, author_role: 'client', body: 'La última serie me costó bastante.', created_at: ago(2) });
      comments.push({ id: uid(), workout_id: last.id, item_id: null, author_id: c.id, author_role: 'client', body: 'En mi gimnasio no había banco inclinado, lo hice plano.', created_at: ago(2) });
      comments.push({ id: uid(), workout_id: last.id, item_id: null, author_id: 'coach-demo', author_role: 'coach', body: 'Perfecto, la próxima semana lo cambiamos.', created_at: ago(1) });
    }
  }
  // Un programa de ejemplo de 2 semanas.
  const prog = { id: uid(), name: 'Fase 1 (ejemplo)', description: 'Fuerza general, 3 días por semana', tags: ['Fuerza'], weeks: 2, sync_enabled: false };
  const pw = (day, title, items, extra = {}) => ({ id: uid(), program_id: prog.id, day, position: 0, kind: 'workout', title, notes: '', warmup: '', cooldown: '', items, ...extra });
  const pworkouts = [];
  for (const wk of [0, 7]) {
    pworkouts.push(pw(wk + 1, 'Quads / Chest Day', quads()), pw(wk + 3, 'Back / Biceps', back()), pw(wk + 5, 'Functional', metcon()),
      pw(wk + 7, 'Rest day', [], { kind: 'rest' }));
  }
  return { profiles: [coach, maria, jorge, rosa], exercises, workouts, comments, photos: [], programs: [prog], pworkouts, assignments: [], notes: [{ id: uid(), client_id: maria.id, due: addDays(t, -((new Date().getDay() + 6) % 7)), body: 'Fase 2 · semana 1', color: 'green' }] };
}

// Misma regla que record_activity (VERSIÓN 12 de schema.sql).
function recordActivity(w, seen, videos, day) {
  const now = new Date().toISOString();
  w.activity = w.activity || {};
  const days = w.activity.days = w.activity.days || {};
  const cur = days[day] = days[day] || { a: now, s: [], v: [] };
  const n = w.items.length, total = w.items.reduce((a, it) => a + (it.video_url ? 1 : 0) + (it.videos || []).length, 0), need = Math.ceil(n / 2);
  cur.z = now; cur.s = [...new Set([...cur.s, ...seen])]; cur.v = [...new Set([...cur.v, ...videos])];
  w.activity.opened = w.activity.opened || now; w.activity.last = now;
  const logged = Object.values(w.results || {}).filter((x) => (x.text || '').trim() || (x.sets || []).some((y) => y.w)).length;
  const ok = (n > 0 && logged >= need) || cur.s.length >= need && ((new Date(now) - new Date(cur.a)) / 60000 >= 10
    || (total > 0 && day >= w.date && cur.v.length >= Math.min(total, Math.max(2, need))));
  if (ok && !w.completed_at && !w.missed_at && !w.activity.off) { w.completed_at = now; w.completed_auto = true; }
  return { activity: w.activity, completed_at: w.completed_at, completed_auto: !!w.completed_auto };
}
const clearAuto = (w, status) => { if (status === 'clear' && w.completed_auto) w.activity = { ...w.activity, off: true }; w.completed_auto = false; };

export function createDemoStore() {
  let db = JSON.parse(ls.get(KEY) || 'null');
  if (!db || !db.profiles) db = seed();
  for (const k of ['comments', 'photos', 'notes', 'programs', 'pworkouts', 'assignments', 'guestLinks']) db[k] = db[k] || [];
  const save = () => ls.set(KEY, JSON.stringify(db));
  save();
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const sortW = (a, b) => (a.date === b.date ? (a.position || 0) - (b.position || 0) : a.date < b.date ? -1 : 1);
  let me = null;
  // Como en la base real: un borrador solo lo ve el entrenador.
  const visible = (w) => !w.draft || (me && me.role === 'coach');

  return {
    mode: 'demo',
    async getProfile() {
      const id = ls.get(SESSION);
      me = db.profiles.find((x) => x.id === id) || null;
      return me && clone(me);
    },
    async signIn(email) {
      me = db.profiles.find((x) => x.email === email) || db.profiles[0];
      ls.set(SESSION, me.id);
      return clone(me);
    },
    async signOut() { me = null; ls.del(SESSION); },
    onRecovery() { /* en demo no llegan correos */ },
    async requestPasswordReset() { /* en demo no se envía nada */ },
    async updatePassword() { return me ? clone(me) : null; },
    resetDemo() { db = seed(); save(); },

    async listClients() { return clone(db.profiles.filter((p) => p.role === 'client')).sort((a, b) => (a.full_name || '').localeCompare(b.full_name || '')); },
    async updateProfile(id, patch) { const p = db.profiles.find((x) => x.id === id); Object.assign(p, patch); save(); return clone(p); },
    async addClient({ full_name, email }) {
      if (db.profiles.some((p) => (p.email || '').toLowerCase() === email.toLowerCase())) throw new Error('Ya existe un cliente con ese correo.');
      const p = { id: uid(), email, full_name, role: 'client', active: true };
      db.profiles.push(p); save(); return clone(p);
    },

    // ---------- Enlaces de invitado ----------
    async createGuestClient({ full_name, email = null }) {
      const p = { id: uid(), email: email || null, full_name, role: 'client', active: true, has_access: false, source: 'guest' };
      db.profiles.push(p); save(); return clone(p);
    },
    async listGuestLinks(clientId) { return clone(db.guestLinks.filter((l) => l.client_id === clientId)).sort((a, b) => (a.created_at < b.created_at ? 1 : -1)); },
    async createGuestLink(clientId, start_date, end_date) {
      if (end_date < start_date) throw new Error('La fecha final no puede ser antes de la inicial.');
      const bytes = new Uint8Array(24); crypto.getRandomValues(bytes);
      const token = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_');
      const l = { id: uid(), client_id: clientId, token, start_date, end_date, revoked_at: null, opened_count: 0, last_opened_at: null, created_at: new Date().toISOString() };
      db.guestLinks.push(l); save(); return clone(l);
    },
    async listActiveGuestLinks() { return clone(db.guestLinks.filter((l) => !l.revoked_at && l.end_date >= today())).sort((a, b) => (a.created_at < b.created_at ? 1 : -1)); },
    async updateGuestLink(id, patch) { const l = db.guestLinks.find((x) => x.id === id); Object.assign(l, patch); save(); return clone(l); },
    async revokeGuestLink(id) { return this.updateGuestLink(id, { revoked_at: new Date().toISOString() }); },

    async listExercises() { return clone(db.exercises).sort((a, b) => a.name.localeCompare(b.name)); },
    async saveExercise(ex) {
      const dup = db.exercises.find((x) => x.name.toLowerCase() === ex.name.toLowerCase() && x.id !== ex.id);
      if (dup) throw new Error('Ya tienes un ejercicio con ese nombre.');
      if (ex.id) { Object.assign(db.exercises.find((x) => x.id === ex.id), ex); }
      else { ex = { ...ex, id: uid() }; db.exercises.push(ex); }
      save(); return clone(ex);
    },
    async deleteExercise(id) { db.exercises = db.exercises.filter((x) => x.id !== id); save(); },

    async listWorkouts(clientId, from, to) {
      return clone(db.workouts.filter((w) => visible(w) && w.client_id === clientId && (!from || w.date >= from) && (!to || w.date <= to))).sort(sortW);
    },
    async listPast(clientId, before, from, count) {
      return clone(db.workouts.filter((w) => visible(w) && w.client_id === clientId && w.date < before && w.kind !== 'rest')
        .sort(sortW).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).slice(from, from + count));
    },
    async listLogged(clientId) { return clone(db.workouts.filter((w) => visible(w) && w.client_id === clientId && Object.keys(w.results || {}).length)); },
    async getWorkout(id) { const w = db.workouts.find((x) => x.id === id && visible(x)); return w ? clone(w) : null; },
    async saveWorkout(w) {
      const row = { ...w, updated_at: new Date().toISOString() };
      for (const k of ['activity', 'completed_auto', 'completed_at', 'missed_at', 'missed_reason', 'results', 'client_comment']) delete row[k]; // eso solo lo cambia quien entrena
      const cur = row.id && db.workouts.find((x) => x.id === row.id);
      if (cur) { Object.assign(cur, row); save(); return clone(cur); }
      const nw = { kind: 'workout', notes: '', draft: false, ...row, id: uid(), results: {}, completed_at: null, missed_at: null, missed_reason: null, client_comment: '' };
      db.workouts.push(nw); save(); return clone(nw);
    },
    async saveWorkouts(list) { const out = []; for (const w of list) out.push(await this.saveWorkout(w)); return out; },
    async listWithExercise(clientId, name, before) {
      return clone(db.workouts.filter((w) => w.client_id === clientId && w.date < before && (w.items || []).some((it) => it.name === name)).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 20));
    },
    async moveWorkouts(list) { return this.saveWorkouts(list); },
    async deleteWorkout(id) { db.workouts = db.workouts.filter((x) => x.id !== id); db.comments = db.comments.filter((c) => c.workout_id !== id); save(); },
    async logWorkout(id, results, comment, completed) {
      const w = db.workouts.find((x) => x.id === id);
      w.results = results; w.client_comment = comment;
      w.completed_at = completed ? (w.completed_at || new Date().toISOString()) : w.completed_auto ? w.completed_at : null;
      if (completed) w.completed_auto = false;
      if (completed) { w.missed_at = null; w.missed_reason = null; }
      save(); return clone(w);
    },
    async setStatus(id, status, reason = null) {
      const w = db.workouts.find((x) => x.id === id);
      const now = new Date().toISOString();
      clearAuto(w, status);
      w.completed_at = status === 'done' ? (w.completed_at || now) : null;
      w.missed_at = status === 'missed' ? (w.missed_at || now) : null;
      w.missed_reason = status === 'missed' ? (reason || null) : null;
      save(); return clone(w);
    },
    async publishWorkouts(clientId, from, to) {
      if (!me || me.role !== 'coach') throw new Error('Solo el entrenador puede publicar.');
      let n = 0;
      for (const w of db.workouts) if (w.client_id === clientId && w.draft && w.date >= from && w.date <= to) { w.draft = false; n++; }
      save(); return n;
    },
    async recentCompleted(limit = 40) {
      return clone(db.workouts.filter((w) => visible(w) && w.completed_at)).sort((a, b) => (a.completed_at < b.completed_at ? 1 : -1)).slice(0, limit);
    },
    async workoutsBetween(from, to) { return clone(db.workouts.filter((w) => visible(w) && w.date >= from && w.date <= to)).sort(sortW); },

    async listComments(id) { return clone(db.comments.filter((c) => c.workout_id === id)).sort((a, b) => (a.created_at < b.created_at ? -1 : 1)); },
    async listCommentsBetween(clientId, from, to) {
      const ids = new Set(db.workouts.filter((w) => w.client_id === clientId && w.date >= from && w.date <= to).map((w) => w.id));
      return clone(db.comments.filter((c) => ids.has(c.workout_id))).sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
    },
    async listClientComments(clientId) {
      const ws = new Map(db.workouts.filter((w) => w.client_id === clientId).map((w) => [w.id, w]));
      return clone(db.comments.filter((c) => ws.has(c.workout_id)).map((c) => {
        const w = ws.get(c.workout_id); return { ...c, workouts: { client_id: w.client_id, date: w.date, title: w.title, items: w.items } };
      })).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    },
    async addComment({ workout_id, item_id = null, body }) {
      const c = { id: uid(), workout_id, item_id, author_id: me.id, author_role: me.role, body: body.trim(), created_at: new Date().toISOString() };
      db.comments.push(c); save(); return clone(c);
    },

    async trackWorkout(id, seen, videos, day) { const w = db.workouts.find((x) => x.id === id); const o = recordActivity(w, seen, videos, day); save(); return clone(o); },
    async setUnit(unit) { const p = db.profiles.find((x) => x.id === me.id); p.unit = unit; me.unit = unit; save(); },
    async getEquipment(clientId) { return clone((db.equipment || {})[clientId] || { client_id: clientId, body: '', detected: '' }); },
    async saveEquipment(clientId, body, detected = null) {
      db.equipment = db.equipment || {};
      const e = db.equipment[clientId] = { client_id: clientId, detected: '', ...db.equipment[clientId], body: body.trim(), updated_at: new Date().toISOString() };
      if (detected !== null && me.role === 'coach' && detected.trim() !== e.detected) { e.detected = detected.trim(); e.detected_at = e.updated_at; }
      save(); return clone(e);
    },
    async listPhotos(clientId) { return clone(db.photos.filter((p) => p.client_id === clientId)).sort((a, b) => (a.created_at < b.created_at ? 1 : -1)); },
    async uploadPhoto(clientId, blob, caption) {
      const url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
      const p = { id: uid(), client_id: clientId, path: 'demo', url, caption: caption || '', uploaded_by: me.id, created_at: new Date().toISOString() };
      db.photos.push(p); save(); return clone(p);
    },
    async updatePhoto(id, caption) { const p = db.photos.find((x) => x.id === id); p.caption = caption; save(); return clone(p); },
    async giveAccess(clientId, { full_name, email }) {
      if (db.profiles.some((p) => p.id !== clientId && (p.email || '').toLowerCase() === email.toLowerCase())) throw new Error('Ya existe un cliente con ese correo.');
      const p = db.profiles.find((x) => x.id === clientId);
      if (!p || p.has_access !== false) throw new Error('Este cliente no existe o ya tiene acceso a la app.');
      Object.assign(p, { email, full_name: p.full_name || full_name, has_access: true, active: true });
      save(); return clone(p);
    },
    async createOfflineClient({ full_name, active = true, source = 'truecoach' }) {
      const p = { id: uid(), email: '', full_name, role: 'client', active, has_access: false, source };
      db.profiles.push(p); save(); return clone(p);
    },
    async importExercises(rows) {
      let added = 0, updated = 0;
      for (const r of rows) {
        const cur = db.exercises.find((x) => x.name.toLowerCase() === r.name.trim().toLowerCase());
        if (!cur) { db.exercises.push({ id: uid(), name: r.name.trim(), video_url: r.video_url || '', notes: '', muscles: r.muscles || [] }); added++; }
        else if (!cur.video_url && r.video_url) { cur.video_url = r.video_url; updated++; }
      }
      save(); return { added, updated };
    },
    async importWorkouts(rows, onProgress) {
      const refs = new Set(db.workouts.map((w) => w.source_ref).filter(Boolean));
      for (const r of rows) if (!refs.has(r.source_ref)) db.workouts.push({ id: uid(), results: {}, client_comment: '', ...r });
      save();
      if (onProgress) onProgress(rows.length, rows.length);
      return rows.length;
    },
    async deletePhoto(photo) { db.photos = db.photos.filter((x) => x.id !== photo.id); save(); },

    // ---------- Notas privadas ----------
    async listNotes(clientId) { return clone(db.notes.filter((n) => n.client_id === clientId)); },
    async saveNote(n) {
      const cur = n.id && db.notes.find((x) => x.id === n.id);
      if (cur) { Object.assign(cur, n); save(); return clone(cur); }
      const nn = { color: 'green', ...n, id: uid(), created_at: new Date().toISOString() }; db.notes.push(nn); save(); return clone(nn);
    },
    async deleteNote(id) { db.notes = db.notes.filter((x) => x.id !== id); save(); },
    async countCompleted(clientId) { return db.workouts.filter((w) => w.client_id === clientId && w.completed_at).length; },

    // ---------- Programas ----------
    async listPrograms() {
      return clone(db.programs.map((p) => ({ ...p,
        program_workouts: db.pworkouts.filter((w) => w.program_id === p.id).map((w) => ({ day: w.day })),
        program_assignments: db.assignments.filter((a) => a.program_id === p.id) }))).sort((a, b) => a.name.localeCompare(b.name));
    },
    async getProgram(id) { const p = db.programs.find((x) => x.id === id); return p ? clone(p) : null; },
    async saveProgram(p) {
      const cur = p.id && db.programs.find((x) => x.id === p.id);
      if (cur) { Object.assign(cur, p); save(); return clone(cur); }
      const np = { tags: [], weeks: 1, sync_enabled: false, description: '', ...p, id: uid(), created_at: new Date().toISOString() };
      db.programs.push(np); save(); return clone(np);
    },
    async deleteProgram(id) {
      db.programs = db.programs.filter((x) => x.id !== id); db.pworkouts = db.pworkouts.filter((w) => w.program_id !== id);
      db.assignments = db.assignments.filter((a) => a.program_id !== id); save();
    },
    async duplicateProgram(id, name) {
      const p = db.programs.find((x) => x.id === id);
      const copy = await this.saveProgram({ name, description: p.description, tags: [...(p.tags || [])], weeks: p.weeks });
      for (const w of db.pworkouts.filter((x) => x.program_id === id)) db.pworkouts.push({ ...clone(w), id: uid(), program_id: copy.id });
      save(); return copy;
    },
    async listProgramWorkouts(programId) {
      return clone(db.pworkouts.filter((w) => w.program_id === programId)).sort((a, b) => (a.day - b.day) || ((a.position || 0) - (b.position || 0)));
    },
    async saveProgramWorkout(w) {
      const cur = w.id && db.pworkouts.find((x) => x.id === w.id);
      if (cur) { Object.assign(cur, w); save(); return clone(cur); }
      const nw = { kind: 'workout', notes: '', items: [], ...w, id: uid() }; db.pworkouts.push(nw); save(); return clone(nw);
    },
    async saveProgramWorkouts(list) { const out = []; for (const w of list) out.push(await this.saveProgramWorkout(w)); return out; },
    async moveProgramWorkouts(list) { return this.saveProgramWorkouts(list); },
    async deleteProgramWorkout(id) { db.pworkouts = db.pworkouts.filter((x) => x.id !== id); save(); },
    async syncProgramWorkout(pw, deleted = false) {
      const t = today();
      const hit = (w) => w.program_workout_id === pw.id && w.date >= t && !w.completed_at && !w.missed_at;
      if (deleted) db.workouts = db.workouts.filter((w) => !hit(w));
      else for (const w of db.workouts.filter(hit)) Object.assign(w, { title: pw.title, notes: pw.notes, warmup: pw.warmup, cooldown: pw.cooldown, items: clone(pw.items), kind: pw.kind });
      save();
    },
    async listAssignments(programId) {
      return clone(db.assignments.filter((a) => a.program_id === programId).map((a) => ({ ...a, profiles: { full_name: (db.profiles.find((p) => p.id === a.client_id) || {}).full_name } })));
    },
    async assignProgram(programId, clientId, startDate, startDay = 1) {
      const ws = db.pworkouts.filter((w) => w.program_id === programId && w.day >= startDay);
      const last = Math.max(startDay, ...ws.map((w) => w.day));
      const a = { id: uid(), program_id: programId, client_id: clientId, start_date: startDate, start_day: startDay, end_date: addDays(startDate, last - startDay), created_at: new Date().toISOString() };
      db.assignments.push(a);
      for (const w of ws) {
        db.workouts.push({ id: uid(), client_id: clientId, date: addDays(startDate, w.day - startDay), position: 100 + (w.position || 0), kind: w.kind, title: w.title, notes: w.notes,
          warmup: w.warmup, cooldown: w.cooldown, items: clone(w.items), results: {}, client_comment: '', completed_at: null, missed_at: null, missed_reason: null,
          program_id: programId, assignment_id: a.id, program_workout_id: w.id });
      }
      save(); return a.id;
    },
    async unassignProgram(id) {
      const t = today(); const before = db.workouts.length;
      db.workouts = db.workouts.filter((w) => !(w.assignment_id === id && w.date >= t && !w.completed_at && !w.missed_at));
      db.assignments = db.assignments.filter((a) => a.id !== id); save(); return before - db.workouts.length;
    },
    async importPrograms(list, onProgress) {
      let n = 0;
      for (const p of list) {
        if (!db.programs.some((x) => x.source_ref === p.source_ref)) {
          const np = await this.saveProgram({ name: p.name, description: p.description, tags: p.tags, weeks: p.weeks, source_ref: p.source_ref });
          for (const w of p.workouts) db.pworkouts.push({ ...w, id: uid(), program_id: np.id });
        }
        n++; if (onProgress) onProgress(n, list.length);
      }
      save();
      return n;
    },
  };
}

// Vista del invitado en modo demo (mismas reglas que las funciones de Supabase).
export function createDemoGuestStore(token) {
  const load = () => JSON.parse(ls.get(KEY) || '{}');
  const active = (db) => (db.guestLinks || []).find((l) => l.token === token && !l.revoked_at && today() <= l.end_date);
  const find = (db, id) => { const l = active(db); if (!l) throw new Error('Este enlace ya no está activo.');
    const w = (db.workouts || []).find((x) => x.id === id && x.client_id === l.client_id && x.kind !== 'rest' && !x.draft && x.date >= l.start_date && x.date <= l.end_date);
    if (!w) throw new Error('No autorizado'); return w; };
  const out = (w) => ({ id: w.id, results: w.results, client_comment: w.client_comment, completed_at: w.completed_at, completed_auto: !!w.completed_auto, missed_at: w.missed_at, missed_reason: w.missed_reason });
  const write = (db) => ls.set(KEY, JSON.stringify(db));
  return {
    mode: 'demo',
    async view() {
      const db = load(); const l = active(db);
      if (!l) return { ok: false };
      l.opened_count = (l.opened_count || 0) + 1; l.last_opened_at = new Date().toISOString(); write(db);
      const c = db.profiles.find((p) => p.id === l.client_id) || {};
      const ws = db.workouts.filter((w) => w.client_id === l.client_id && !w.draft && w.date >= l.start_date && w.date <= l.end_date)
        .sort((a, b) => (a.date === b.date ? (a.position || 0) - (b.position || 0) : a.date < b.date ? -1 : 1))
        .map(({ id, date, position, kind, title, notes, warmup, cooldown, items, results, client_comment, completed_at, completed_auto, activity, missed_at, missed_reason }) =>
          ({ id, date, position, kind, title, notes, warmup, cooldown, items, results, client_comment, completed_at, completed_auto, activity, missed_at, missed_reason }));
      return { ok: true, name: (c.full_name || '').trim().split(' ')[0], unit: c.unit || null, start_date: l.start_date, end_date: l.end_date, workouts: JSON.parse(JSON.stringify(ws)) };
    },
    async log(id, results, comment, completed) {
      const db = load(); const w = find(db, id);
      Object.assign(w, { results: results || {}, client_comment: (comment || '').trim() || null,
        completed_at: completed ? (w.completed_at || new Date().toISOString()) : w.completed_auto ? w.completed_at : null,
        completed_auto: !!w.completed_auto && !completed,
        missed_at: completed ? null : w.missed_at, missed_reason: completed ? null : w.missed_reason });
      write(db); return out(w);
    },
    async setStatus(id, status, reason = null) {
      const db = load(); const w = find(db, id);
      clearAuto(w, status);
      Object.assign(w, { completed_at: status === 'done' ? (w.completed_at || new Date().toISOString()) : null,
        missed_at: status === 'missed' ? (w.missed_at || new Date().toISOString()) : null, missed_reason: status === 'missed' ? reason : null });
      write(db); return out(w);
    },
    async setUnit(unit) { const db = load(); db.profiles.find((p) => p.id === active(db).client_id).unit = unit; write(db); },
    async track(id, seen, videos, day) { const db = load(); const o = recordActivity(find(db, id), seen, videos, day); write(db); return o; },
  };
}
