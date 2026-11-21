// Modo demo: guarda todo en este dispositivo (localStorage) con datos de ejemplo.
// Se usa automáticamente mientras config.js no tenga los datos de Supabase.
import { uid, today, addDays } from './util.js';

const KEY = 'realcoach-demo-v2';
const SESSION = 'realcoach-demo-session';

function seed() {
  const coach = { id: 'coach-demo', email: 'entrenador@demo', full_name: 'Entrenador (demo)', role: 'coach', active: true };
  const maria = { id: 'c-maria', email: 'maria@demo', full_name: 'María López', role: 'client', active: true };
  const jorge = { id: 'c-jorge', email: 'jorge@demo', full_name: 'Jorge Andrade', role: 'client', active: true };
  const rosa = { id: 'c-rosa', email: 'rosa@demo', full_name: 'Rosa Vera', role: 'client', active: true };
  const names = ['Sentadilla goblet', 'Flexiones de pecho', 'Peso muerto rumano', 'Remo con mancuerna', 'Press militar',
    'Zancadas caminando', 'Hip thrust', 'Plancha frontal', 'Dead bug', 'Swing con kettlebell', 'Jalón al pecho',
    'Elevaciones laterales', 'Curl de bíceps', 'Puente de glúteo', 'Bicicleta estática'];
  const videos = { 'Sentadilla goblet': 'https://www.youtube.com/watch?v=XzQ_qk0axb4', 'Flexiones de pecho': 'https://www.youtube.com/watch?v=6ESbV8JEbBc' };
  const exercises = names.map((n) => ({ id: uid(), name: n, video_url: videos[n] || '', notes: '' }));
  const V = (n) => videos[n] || '';
  const ex = (name, sets, reps, extra = {}) => ({ id: uid(), kind: 'exercise', name, video_url: V(name), sets, reps, load: '', tempo: '', rest: '', notes: '', linked: false, ...extra });

  const lower = () => [
    ex('Sentadilla goblet', '3', '10', { load: '16 kg', tempo: '3010', rest: '90 s', notes: 'Baja controlado, pecho arriba.' }),
    ex('Peso muerto rumano', '3', '10', { load: '2 × 12 kg', rest: '60 s', linked: true }),
    ex('Puente de glúteo', '3', '15', { rest: '60 s' }),
    { id: uid(), kind: 'circuit', name: 'Final: 3 rondas', notes: '10 swings con kettlebell\n20 s plancha frontal\nDescanso 60 s entre rondas', video_url: '', linked: false },
  ];
  const upper = () => [
    ex('Flexiones de pecho', '3', '8-12', { rest: '60 s', notes: 'Si cuesta, apoya las manos en un banco.' }),
    ex('Remo con mancuerna', '3', '10 c/lado', { load: '12 kg', linked: true }),
    ex('Press militar', '3', '10', { load: '2 × 8 kg' }),
    ex('Dead bug', '2', '10 c/lado', { tempo: 'lento' }),
  ];
  const w = (client, date, title, items, extra = {}) => ({
    id: uid(), client_id: client, date, position: 0, title, warmup: '5 min bicicleta suave\n10 sentadillas sin peso\n10 círculos de brazos',
    cooldown: 'Estiramientos 5 min', items, results: {}, client_comment: '', completed_at: null, ...extra,
  });

  const workouts = [];
  for (const c of [maria, jorge, rosa]) {
    const t = today();
    const pastL = w(c.id, addDays(t, -7), 'Pierna y glúteo', lower());
    pastL.results = { [pastL.items[0].id]: { text: '10, 10, 9 con 14 kg' }, [pastL.items[1].id]: { text: '3×10 con 10 kg' } };
    pastL.completed_at = new Date(Date.now() - 7 * 86400000).toISOString();
    pastL.client_comment = 'Me costó la última serie de sentadilla.';
    workouts.push(pastL);
    const pastU = w(c.id, addDays(t, -5), 'Tren superior', upper());
    if (c.id !== 'c-jorge') { pastU.completed_at = new Date(Date.now() - 5 * 86400000).toISOString(); pastU.client_comment = c.id === 'c-maria' ? 'Todo bien 💪' : ''; }
    workouts.push(pastU);
    workouts.push(w(c.id, addDays(t, -2), 'Cuerpo completo', [...lower().slice(0, 2), ...upper().slice(0, 2)], c.id === 'c-rosa' ? {} : { completed_at: new Date(Date.now() - 2 * 86400000).toISOString() }));
    workouts.push(w(c.id, t, 'Pierna y glúteo', lower()));
    workouts.push(w(c.id, addDays(t, 2), 'Tren superior', upper()));
    workouts.push(w(c.id, addDays(t, 4), 'Cuerpo completo', [...lower().slice(0, 2), ...upper().slice(0, 2)]));
  }
  return { profiles: [coach, maria, jorge, rosa], exercises, workouts };
}

export function createDemoStore() {
  let db;
  try { db = JSON.parse(localStorage.getItem(KEY)); } catch { db = null; }
  if (!db || !db.profiles) { db = seed(); }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* sin almacenamiento */ } };
  save();
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const sortW = (a, b) => (a.date === b.date ? (a.position || 0) - (b.position || 0) : a.date < b.date ? -1 : 1);

  return {
    mode: 'demo',
    async getProfile() {
      let id; try { id = localStorage.getItem(SESSION); } catch { id = null; }
      const p = db.profiles.find((x) => x.id === id);
      return p ? clone(p) : null;
    },
    async signIn(email) {
      const p = db.profiles.find((x) => x.email === email) || db.profiles[0];
      try { localStorage.setItem(SESSION, p.id); } catch { /* */ }
      return clone(p);
    },
    async signOut() { try { localStorage.removeItem(SESSION); } catch { /* */ } },
    demoUsers() { return clone(db.profiles); },
    resetDemo() { db = seed(); save(); },

    async listClients() { return clone(db.profiles.filter((p) => p.role === 'client')).sort((a, b) => (a.full_name || '').localeCompare(b.full_name || '')); },
    async updateProfile(id, patch) { const p = db.profiles.find((x) => x.id === id); Object.assign(p, patch); save(); return clone(p); },
    async addClient({ full_name, email }) {
      if (db.profiles.some((p) => p.email.toLowerCase() === email.toLowerCase())) throw new Error('Ya existe un cliente con ese correo.');
      const p = { id: uid(), email, full_name, role: 'client', active: true };
      db.profiles.push(p); save(); return clone(p);
    },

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
      return clone(db.workouts.filter((w) => w.client_id === clientId && (!from || w.date >= from) && (!to || w.date <= to))).sort(sortW);
    },
    async getWorkout(id) { const w = db.workouts.find((x) => x.id === id); return w ? clone(w) : null; },
    async saveWorkout(w) {
      const row = { ...w, updated_at: new Date().toISOString() };
      if (row.id && db.workouts.some((x) => x.id === row.id)) { Object.assign(db.workouts.find((x) => x.id === row.id), row); }
      else { row.id = uid(); row.results = row.results || {}; row.completed_at = null; row.client_comment = ''; db.workouts.push(row); }
      save(); return clone(row);
    },
    async saveWorkouts(list) { const out = []; for (const w of list) out.push(await this.saveWorkout(w)); return out; },
    async deleteWorkout(id) { db.workouts = db.workouts.filter((x) => x.id !== id); save(); },
    async logWorkout(id, results, comment, completed) {
      const w = db.workouts.find((x) => x.id === id);
      w.results = results; w.client_comment = comment;
      w.completed_at = completed ? (w.completed_at || new Date().toISOString()) : null;
      save(); return clone(w);
    },
    async recentCompleted(limit = 40) {
      return clone(db.workouts.filter((w) => w.completed_at)).sort((a, b) => (a.completed_at < b.completed_at ? 1 : -1)).slice(0, limit);
    },
    async workoutsBetween(from, to) { return clone(db.workouts.filter((w) => w.date >= from && w.date <= to)).sort(sortW); },
  };
}
