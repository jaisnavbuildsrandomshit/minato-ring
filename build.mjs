// Bundles src/ into one self-contained dist/index.html. `--serve` also serves it on localhost and rebuilds on every page load.
import { build } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { gzipSync } from 'node:zlib';
import { pack } from './src/pack.js';

const packed = new Map();
// car files: a small JSON header, then the packed meshes. Wheels and brakes are the same model on every car, so only Kestrel carries them.
const gzipBin = { name: 'gzip-bin', setup(b) { b.onLoad({ filter: /\.bin$/ }, async a => {
  if (!packed.has(a.path)) {
    const { lods: all, ...meta } = JSON.parse(await readFile(a.path.replace(/bin$/, 'json'), 'utf8')), { bytes, lods } = pack(await readFile(a.path), { lods: all }, k => /kestrel/.test(a.path) || k === 'body' || k === 'glass');
    const head = Buffer.from(JSON.stringify({ meta, lods })), n = Buffer.alloc(4); n.writeUInt32LE(head.length); packed.set(a.path, gzipSync(Buffer.concat([n, head, bytes]), { level: 9 }));
  }
  return { contents: packed.get(a.path), loader: 'base64' };
}); } };

async function make() {
  const r = await build({
    entryPoints: ['src/main.js'], bundle: true, minify: !process.argv.includes('--serve'), format: 'iife', target: 'es2022', write: false, outdir: 'dist', logLevel: 'warning', plugins: [gzipBin],
    loader: { '.jpg': 'dataurl', '.webp': 'dataurl', '.png': 'dataurl', '.ttf': 'dataurl', '.woff2': 'dataurl' },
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
