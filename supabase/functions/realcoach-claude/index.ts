// Conector de Claude para Real Coach (servidor MCP en una Edge Function).
//
// Deja que Claude arme rutinas que tú le dictas SIN pedirte permiso cada vez,
// pero solo puede hacer cinco cosas: ver clientes, buscar ejercicios, ver una
// semana, crear entrenamientos EN BORRADOR y crear invitados. No puede borrar,
// editar ni publicar. Las reglas están en la base (VERSIÓN 10 de schema.sql):
// esta función entra con el rol realcoach_claude, que solo puede ejecutar las
// funciones claude_* y no puede tocar ninguna tabla.
//
// Clave: el secreto REALCOACH_MCP_KEY (mínimo 32 caracteres) en
// Supabase > Edge Functions > Secrets. Claude la manda en el encabezado
// x-api-key (o Authorization: Bearer ...) o, si tu Claude no permite
// encabezados, dentro de la dirección: .../realcoach-claude/k/TU_CLAVE
// Sin esa clave la función no hace nada.

import { McpServer } from 'npm:@modelcontextprotocol/sdk@1.25.3/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from 'npm:@modelcontextprotocol/sdk@1.25.3/server/webStandardStreamableHttp.js'
import { z } from 'npm:zod@4.1.13'
import postgres from 'npm:postgres@3.4.5'

const APP_URL = (Deno.env.get('REALCOACH_APP_URL') || 'https://alfparedes27-coder.github.io/RealCoach-clientes/').replace(/#.*$/, '')
const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { prepare: false, max: 2, idle_timeout: 20, connect_timeout: 10 })

// ---------- clave ----------
async function digest(s: string) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))
}
async function sameKey(a: string, b: string) {
  const [x, y] = await Promise.all([digest(a), digest(b)])
  let diff = 0
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i]
  return diff === 0
}
function keyFrom(req: Request, url: URL) {
  const h = req.headers.get('x-api-key')
  if (h) return h.trim()
  const auth = req.headers.get('authorization') || ''
  const m = auth.match(/^Bearer\s+(.+)$/i)
  if (m) return m[1].trim()
  const parts = url.pathname.split('/')
  const i = parts.indexOf('k')
  if (i >= 0 && parts[i + 1]) return decodeURIComponent(parts[i + 1])
  return ''
}

// ---------- base ----------
// Cada llamada corre en su propia transacción con el rol limitado.
async function call<T>(fn: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> {
  return await sql.begin(async (tx) => {
    await tx`set local role realcoach_claude`
    return await fn(tx)
  }) as T
}
const ok = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data, null, 1) }] })
const fail = (msg: string) => ({ isError: true, content: [{ type: 'text' as const, text: msg }] })
function dbError(e: unknown) {
  // Los mensajes en español vienen de las reglas de la base (raise exception).
  const err = e as { code?: string; message?: string }
  if (err && err.code === 'P0001' && err.message) return fail(err.message)
  if (err && err.code === '22P02') return fail('Algún dato no tiene el formato correcto (fecha AAAA-MM-DD o id de cliente).')
  console.error(e)
  return fail('No se pudo completar el pedido. No se guardó nada.')
}

const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha AAAA-MM-DD')
const id = z.string().uuid()

function buildServer() {
  const server = new McpServer({ name: 'real-coach', version: '1.0.0' })

  server.registerTool('ver_clientes', {
    title: 'Ver clientes de Real Coach',
    description: 'Lista los clientes de Real Coach (id, nombre, si está activo, si es invitado y hasta cuándo tiene enlace). Úsala para obtener el cliente_id antes de crear borradores.',
    inputSchema: {},
    annotations: { readOnlyHint: true },
  }, async () => {
    try { return ok(await call(async (tx) => (await tx`select public.claude_clients() as r`)[0].r)) } catch (e) { return dbError(e) }
  })

  server.registerTool('buscar_ejercicios', {
    title: 'Buscar ejercicios en la biblioteca',
    description: 'Busca nombres en la biblioteca de ejercicios del entrenador. Devuelve la coincidencia exacta o hasta 5 parecidos. Usa el nombre exacto de la biblioteca al crear borradores para que el ejercicio lleve su video.',
    inputSchema: { nombres: z.array(z.string().min(1).max(200)).min(1).max(40) },
    annotations: { readOnlyHint: true },
  }, async ({ nombres }) => {
    try { return ok(await call(async (tx) => (await tx`select public.claude_find_exercises(${nombres}::text[]) as r`)[0].r)) } catch (e) { return dbError(e) }
  })

  server.registerTool('ver_semana', {
    title: 'Ver entrenamientos de un cliente',
    description: 'Muestra lo que un cliente ya tiene programado entre dos fechas (máximo 31 días), incluidos borradores.',
    inputSchema: { cliente_id: id, desde: fecha, hasta: fecha },
    annotations: { readOnlyHint: true },
  }, async ({ cliente_id, desde, hasta }) => {
    try { return ok(await call(async (tx) => (await tx`select public.claude_week(${cliente_id}::uuid, ${desde}::date, ${hasta}::date) as r`)[0].r)) } catch (e) { return dbError(e) }
  })

  const ejercicio = z.object({
    nombre: z.string().min(1).max(200).describe('Nombre exacto de la biblioteca si existe'),
    prescripcion: z.string().max(2000).optional().describe('Ej.: "4 sets x 8 reps" y notas en líneas siguientes'),
    superserie_con_siguiente: z.boolean().optional().describe('true si va en superserie con el ejercicio siguiente'),
    tipo: z.enum(['exercise', 'circuit']).optional(),
  })
  const entrenamiento = z.object({
    fecha,
    tipo: z.enum(['workout', 'rest']).optional().describe('rest = día de descanso, sin ejercicios'),
    titulo: z.string().max(200).optional(),
    notas: z.string().max(4000).optional(),
    calentamiento: z.string().max(4000).optional(),
    enfriamiento: z.string().max(4000).optional(),
    ejercicios: z.array(ejercicio).max(30).optional(),
  })

  server.registerTool('crear_borradores', {
    title: 'Crear entrenamientos en borrador',
    description: 'Crea entrenamientos NUEVOS en borrador para un cliente (hasta 20 por pedido, desde ayer hasta 8 semanas adelante). Nunca cambia ni borra lo que ya existe y no publica: el cliente no los ve hasta que el entrenador toque "Publicar semana" en Real Coach. Si un dato es inválido no se guarda nada del pedido.',
    inputSchema: { cliente_id: id, entrenamientos: z.array(entrenamiento).min(1).max(20) },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  }, async ({ cliente_id, entrenamientos }) => {
    const rows = entrenamientos.map((w) => ({
      date: w.fecha,
      kind: w.tipo || 'workout',
      title: w.titulo || '',
      notes: w.notas || '',
      warmup: w.calentamiento || '',
      cooldown: w.enfriamiento || '',
      items: (w.ejercicios || []).map((e) => ({
        name: e.nombre, rx: e.prescripcion || '', linked: !!e.superserie_con_siguiente, kind: e.tipo || 'exercise',
      })),
    }))
    try {
      return ok(await call(async (tx) => (await tx`select public.claude_create_drafts(${cliente_id}::uuid, ${tx.json(rows)}::jsonb) as r`)[0].r))
    } catch (e) { return dbError(e) }
  })

  server.registerTool('crear_invitado', {
    title: 'Crear cliente invitado con enlace temporal',
    description: 'Crea un cliente invitado (sin cuenta) con un enlace que dura de "desde" a "hasta" (máximo 31 días). Si pasas cliente_id, crea el enlace para ese cliente existente en vez de uno nuevo. El invitado solo ve entrenamientos publicados. Devuelve el enlace para que el entrenador lo envíe.',
    inputSchema: {
      nombre: z.string().min(1).max(120).optional(),
      correo: z.string().max(200).optional(),
      desde: fecha,
      hasta: fecha,
      cliente_id: id.optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  }, async ({ nombre, correo, desde, hasta, cliente_id }) => {
    if (!cliente_id && !nombre) return fail('Falta el nombre del invitado o el cliente_id.')
    try {
      const r = await call(async (tx) => (await tx`select public.claude_create_guest(${nombre ?? null}, ${correo ?? null}, ${desde}::date, ${hasta}::date, ${cliente_id ?? null}::uuid) as r`)[0].r)
      const out = { ...r, enlace: `${APP_URL}#/invitado/${r.token}` }
      delete (out as Record<string, unknown>).token
      return ok(out)
    } catch (e) { return dbError(e) }
  })

  return server
}

Deno.serve(async (req) => {
  const url = new URL(req.url)
  const expected = Deno.env.get('REALCOACH_MCP_KEY') || ''
  if (expected.length < 32) {
    return new Response('Falta configurar la clave REALCOACH_MCP_KEY (mínimo 32 caracteres).', { status: 503 })
  }
  const given = keyFrom(req, url)
  if (!given || !(await sameKey(given, expected))) {
    return new Response('No autorizado.', { status: 401 })
  }
  if (req.method !== 'POST') {
    return new Response('Usa POST (MCP sin sesión).', { status: 405, headers: { Allow: 'POST' } })
  }
  // Sin sesión: un servidor nuevo por pedido.
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  const server = buildServer()
  await server.connect(transport)
  return await transport.handleRequest(req)
})
