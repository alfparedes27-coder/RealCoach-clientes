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
| `web/` | La app (HTML, CSS y JavaScript, sin compilación) |
| `web/config.js` | Aquí van la URL y la clave pública de Supabase |
| `supabase/schema.sql` | Crea la base de datos y las reglas de seguridad |
| `.github/workflows/deploy.yml` | Publica `web/` en GitHub Pages en cada cambio |

Mientras `config.js` esté vacío, la app funciona en **modo demo** (datos de ejemplo guardados solo en el
dispositivo).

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

## Conector de Claude (opcional)

`supabase/functions/realcoach-claude` es un conector MCP para que Claude cree
entrenamientos **en borrador** y clientes invitados cuando se los dictas, sin
pedirte permiso cada vez. No puede borrar, editar ni publicar: las reglas están
en la VERSIÓN 10 de `supabase/schema.sql`.

1. Supabase → Edge Functions → Secrets: agrega `REALCOACH_MCP_KEY` con una
   clave larga al azar (mínimo 32 letras y números).
2. Claude → Personalizar → Conectores → Agregar conector personalizado:
   dirección `https://<tu-proyecto>.supabase.co/functions/v1/realcoach-claude/mcp`,
   sin inicio de sesión, y en Encabezados `x-api-key` con esa clave. Si tu
   Claude no muestra Encabezados, usa la dirección
   `.../functions/v1/realcoach-claude/k/<TU_CLAVE>/mcp`.
3. En el conector, pon las 5 herramientas en "Permitir siempre".
4. Para cortarlo: borra el secreto o quita el conector.
