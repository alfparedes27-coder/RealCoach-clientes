// Arma la versión que se publica: toma web/ y deja en dist/ lo mismo, junto y comprimido.
//   npm ci && npm run build
// - Cada parte (entrenador, cliente, invitado, inglés, Supabase) queda en su propio archivo.
// - Los nombres llevan una huella del contenido (coach-AB12CD34.js), así después de publicar
//   nadie mezcla archivos viejos con nuevos y lo que no cambió no se vuelve a descargar.
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const OUT = 'dist';
await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });

// La librería de Supabase trae un módulo de "tiempo real" que Real Coach no usa.
// Se cambia por uno vacío (unos 60 KB menos). Si algún día se usa, borra este plugin.
const noRealtime = {
  name: 'sin-tiempo-real',
  setup(b) {
    b.onResolve({ filter: /^@supabase\/realtime-js$/ }, () => ({ path: 'realtime', namespace: 'vacio' }));
    b.onLoad({ filter: /.*/, namespace: 'vacio' }, () => ({ contents: 'export class RealtimeClient { setAuth() { return Promise.resolve(); } }' }));
  },
};

const options = { bundle: true, minify: true, metafile: true, legalComments: 'none', logLevel: 'warning' };
const js = await build({
  ...options, target: 'es2020', entryPoints: ['web/js/app.js'], outdir: `${OUT}/js`, format: 'esm', splitting: true,
  chunkNames: '[name]-[hash]', plugins: [noRealtime],
});
const css = await build({ ...options, target: 'safari14', entryPoints: ['web/styles.css'], outdir: OUT });
for (const f of ['icons', 'manifest.webmanifest']) await cp(`web/${f}`, `${OUT}/${f}`, { recursive: true });

// ---------- index.html ----------
// Archivos que necesita cada parte: el suyo y los que ese importa.
const outputs = js.metafile.outputs;
const filesOf = (source) => {
  const main = Object.keys(outputs).find((f) => outputs[f].entryPoint === `web/js/${source}`);
  const all = new Set();
  const add = (f) => {
    if (all.has(f)) return;
    all.add(f);
    for (const i of outputs[f].imports) if (i.kind === 'import-statement') add(i.path);
  };
  add(main);
  return [...all].map((f) => path.relative(OUT, f));
};
const { SUPABASE_URL } = await import('./web/config.js');
const base = new Set(filesOf('app.js'));
const data = SUPABASE_URL ? 'data-supabase.js' : 'data-demo.js';
const extra = (...sources) => [...new Set(sources.flatMap(filesOf))].filter((f) => !base.has(f));
const PRE = { coach: extra(data, 'coach.js'), client: extra(data, 'client.js'), guest: extra(data, 'guest.js'), login: extra(data), en: extra('i18n-en.js') };

const version = async (f) => `${f}?v=${createHash('sha256').update(await readFile(`${OUT}/${f}`)).digest('hex').slice(0, 8)}`;
const swap = (html, from, to) => { if (!html.includes(from)) throw new Error(`index.html ya no contiene: ${from}`); return html.replace(from, () => to); };
let html = await readFile('web/index.html', 'utf8');
html = swap(html, 'href="styles.css"', `href="${await version('styles.css')}"`);
html = swap(html, 'src="js/app.js"', `src="${await version('js/app.js')}"`);
// Se empieza a bajar desde el inicio lo que esta persona va a usar, sin esperar a que app.js lo pida.
html = swap(html, '<!-- precarga -->', `${SUPABASE_URL ? `<link rel="preconnect" href="${SUPABASE_URL}" crossorigin>\n  ` : ''}${[...base].filter((f) => f !== 'js/app.js').map((f) => `<link rel="modulepreload" href="${f}">`).join('\n  ')}
  <script>
    (function (pre) {
      var get = function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } };
      var role = get('rc-role');
      var list = pre[/^#\\/invitado\\//.test(location.hash) ? 'guest' : pre[role] ? role : 'login'];
      (get('rc-lang') === 'en' ? list.concat(pre.en) : list).forEach(function (f) {
        var l = document.createElement('link'); l.rel = 'modulepreload'; l.href = f; document.head.appendChild(l);
      });
    })(${JSON.stringify(PRE)});
  </script>`);
await writeFile(`${OUT}/index.html`, html);

const total = [...Object.values(outputs), ...Object.values(css.metafile.outputs)].reduce((a, o) => a + o.bytes, 0);
console.log(`Listo: ${OUT}/ (${Object.keys(outputs).length + 1} archivos, ${(total / 1024).toFixed(0)} KB)`);
