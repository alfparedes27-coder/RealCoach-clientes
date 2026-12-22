// Memoria del navegador (preferencias de este dispositivo). Si está bloqueada, la app sigue sin ella.
const safe = (area) => ({
  get(k) { try { return window[area].getItem(k); } catch { return null; } },
  set(k, v) { try { window[area].setItem(k, v); } catch { /* sin almacenamiento */ } },
  del(k) { try { window[area].removeItem(k); } catch { /* */ } },
});
export const ls = safe('localStorage');
export const ss = safe('sessionStorage'); // solo mientras la pestaña está abierta
