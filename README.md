# Real Coach

App propia para programar entrenamientos a clientes a distancia (reemplazo de TrueCoach).

- **Entrenador (tú):** lista de clientes, calendario-parrilla por semanas, editor de entrenamientos
  (ejercicios A, B, C con superseries A1/A2, circuitos AMRAP/EMOM, series, reps, peso, tempo, descanso,
  indicaciones), video de YouTube por ejercicio, copiar/pegar entrenamientos y semanas entre clientes,
  biblioteca de ejercicios y actividad de tus clientes.
- **Cliente:** ve su entrenamiento de hoy y los próximos, toca para ver el video, anota lo que hizo
  (se guarda solo), ve lo que hizo antes en ese ejercicio y marca "Terminé".

Costo: $0 (GitHub Pages + plan gratuito de Supabase).

## Estructura

| Carpeta | Qué es |
|---|---|
| `web/` | La app (HTML, CSS y JavaScript). Aquí se hacen los cambios |
| `build.mjs` | Junta y comprime `web/` en `dist/`, que es lo que se publica |
| `web/config.js` | Aquí van la URL y la clave pública de Supabase |
| `supabase/schema.sql` | Crea la base de datos y las reglas de seguridad |
| `.github/workflows/deploy.yml` | Arma la app y la publica en GitHub Pages en cada cambio a `main` |

Mientras `config.js` esté vacío, la app funciona en **modo demo** (datos de ejemplo guardados solo en el
dispositivo).

**Armado:** GitHub lo hace solo en cada publicación. Para verlo en tu computadora: `npm ci && npm run build` y abre
`dist/` con un servidor local (`npx serve dist`). Cada parte (entrenador, cliente, invitado, inglés) queda en su
propio archivo, así cada persona descarga solo lo que usa.

## Puesta en marcha (una sola vez)

1. **Publicación:** GitHub → este repositorio → Settings → Pages → Source: **GitHub Actions**.
   Luego en la pestaña Actions, abre "Publicar Real Coach" → **Re-run jobs** (o espera al próximo cambio).
   El enlace de la app aparece en Settings → Pages.
2. **Supabase:** crea un proyecto en supabase.com.
3. **Tu usuario primero:** Authentication → Users → **Add user** → Create new user, con tu correo y una
   contraseña, marcando **Auto Confirm User**. *El primer usuario queda como entrenador.*
4. **Base de datos:** SQL Editor → New query → pega todo `supabase/schema.sql` → **Run**.
5. **Correos de confirmación:** Authentication → Sign In / Providers → Email → desactiva
   **Confirm email** (así puedes crear clientes desde la app sin que Supabase envíe correos).
6. **Claves:** Project Settings → API (o "Data API" / "API Keys") → copia la **Project URL** y la clave
   **anon public** (o **Publishable key**) en `web/config.js`. Nunca uses la clave `service_role` / secret.

## Agregar clientes

En la app: **Clientes → + Agregar cliente** (nombre, correo, contraseña). Te arma un mensaje listo para
enviar por WhatsApp con el enlace y los datos de acceso. El cliente entra una vez y queda conectado; en
el celular puede usar "Agregar a pantalla de inicio" para tenerla como app.

**Clientes importados de TrueCoach:** entran "sin acceso a la app". Para que el cliente entre, abre su ficha
y toca **Dar acceso a la app** (no uses "+ Agregar cliente", que crearía otro cliente sin su historial).
Antes de usarlo la primera vez, ejecuta en Supabase → SQL Editor la parte **VERSIÓN 6** de `supabase/schema.sql`
(o el archivo completo: se puede ejecutar de nuevo sin perder datos).

**Invitado temporal (sin usuario):** para clientes que no tienen cuenta y se van unos días (un fin de semana,
las fiestas). En **Clientes → + Invitado temporal** pones su nombre (o eliges uno que ya tengas), las fechas y
listo: te da un enlace para enviar por WhatsApp o por correo. Programas sus entrenamientos en su calendario de
siempre y aparecen solos en el enlace, aunque ya lo hayas enviado. Quien abre el enlace ve solo los
entrenamientos de esas fechas (sin notas privadas ni nada de otros clientes), puede anotar lo que hizo y marcar
"Terminé". El enlace deja de funcionar al terminar el último día (hora de Ecuador) y lo puedes desactivar antes
desde la ficha del cliente → **Enlace de invitado**. Antes de usarlo la primera vez, ejecuta en Supabase la parte
**VERSIÓN 9** de `supabase/schema.sql`.

Cambiar la contraseña de un cliente: Supabase → Authentication → Users → el usuario → Reset password / Update.

## Pesos con mancuernas

En los ejercicios con mancuernas el cliente escribe el peso de **una sola**: la cajita dice "por mancuerna" y al
lado le suma el total. También puede tocar si usó 1 o 2. La app lo deduce del nombre (DB, Dumbbell) y de tus
indicaciones; si se equivoca, al editar el entrenamiento cambia **El cliente anota…** debajo del ejercicio.
Los registros anteriores al 28 de diciembre de 2026 no dicen si eran por mancuerna o en total, y así se quedan.

## Idioma (English / Español)

Botón **EN/ES** arriba a la derecha (y en la pantalla de inicio de sesión y en el enlace de invitado).
Cada persona elige en su teléfono o computadora. El entrenador entra en inglés si nunca eligió; los clientes,
en español. Lo que escribes tú o tu cliente (entrenamientos, notas, comentarios) no se traduce, y los
mensajes de WhatsApp/correo para el cliente salen siempre en español. Textos nuevos en inglés: `web/js/i18n-en.js`.

## Recuperar contraseña

En la pantalla de inicio: **¿Olvidaste tu contraseña?** → escribe tu correo → **Enviarme el enlace**. Llega un
correo de Supabase; al abrir el enlace, la app pide la contraseña nueva dos veces y entras.

Para que el enlace vuelva a la app (una sola vez):

1. Supabase → Authentication → **URL Configuration**.
2. **Site URL:** la dirección de la app (la que aparece en GitHub → Settings → Pages), por ejemplo
   `https://TU-USUARIO.github.io/realcoach-clientes/`.
3. **Redirect URLs → Add URL:** la misma dirección.

Si no se configura, el enlace del correo lleva a `localhost` y no abre la app.

Límites del correo incluido en Supabase (sin SMTP propio): solo envía a los correos que son miembros de tu
equipo en Supabase (tu propio correo sí funciona) y unos pocos correos por hora. Para que tus clientes
también puedan recuperar su contraseña, configura un SMTP propio en Authentication → Emails → SMTP Settings.

## Seguridad

Cada cliente solo puede ver sus propios entrenamientos y solo puede escribir sus resultados y
comentarios; no puede cambiar lo que programaste. El entrenador ve y edita todo.

## Respaldo

Supabase → Database → Backups, o desde SQL Editor exporta las tablas `workouts`, `exercises` y
`profiles` a CSV.
