// Bundles src/ into one self-contained dist/index.html. `--serve` also serves it on localhost and rebuilds on every page load.
import { build } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';

async function make() {
  const r = await build({
    entryPoints: ['src/main.js'], bundle: true, minify: !process.argv.includes('--serve'), format: 'iife', target: 'es2022', write: false, outdir: 'dist', logLevel: 'warning',
    loader: { '.ttf': 'dataurl', '.woff2': 'dataurl' },
  });
  const js = r.outputFiles.find(f => f.path.endsWith('.js')).text.replaceAll('</script', '<\\/script');
  const css = r.outputFiles.find(f => f.path.endsWith('.css'))?.text ?? '';
  const html = (await readFile('src/index.html', 'utf8')).replace('/*CSS*/', () => css).replace('/*JS*/', () => js);
  await mkdir('dist', { recursive: true }); await writeFile('dist/index.html', html);
  return html;
}

const html = await make();
console.log(`dist/index.html ${(Buffer.byteLength(html) / 1e6).toFixed(2)} MB`);
if (process.argv.includes('--serve')) {
  const port = Number(process.env.PORT) || 5178;
  createServer(async (q, s) => {
    if (new URL(q.url, 'http://x').pathname !== '/') { s.writeHead(404).end(); return; }
    try { const page = await make(); s.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(page); }
    catch (e) { s.writeHead(500, { 'content-type': 'text/plain' }).end(String(e)); }
  }).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`));
}
