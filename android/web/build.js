// Builds the Android app's interface into android/app/src/main/assets/www (or OUT).
const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');
const out = process.env.OUT || path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'www');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
esbuild.buildSync({ entryPoints: [path.join(__dirname, 'src', 'app.js')], bundle: true, format: 'esm', target: ['chrome111'], minify: true, sourcemap: false, outfile: path.join(out, 'app.js'), legalComments: 'none', logLevel: 'warning' });
for (const f of ['index.html', 'styles.css']) fs.copyFileSync(path.join(__dirname, 'src', f), path.join(out, f));
fs.copyFileSync(require.resolve('@wllama/wllama/esm/wasm/wllama.wasm'), path.join(out, 'wllama.wasm'));
fs.copyFileSync(require.resolve('@wllama/wllama-compat/wasm/wllama.wasm'), path.join(out, 'compat.wasm'));
// Node 22 loads the source catalog. Use the same URLs and sizes as the web bundle.
const { MODELS, urlOf } = require('./src/models.js');
fs.writeFileSync(path.join(out, 'catalog.json'), JSON.stringify(Object.fromEntries(
  MODELS.map(m => ['/models/' + m.file, { url: urlOf(m), size: m.size }]))));
const size = fs.readdirSync(out).reduce((n, f) => n + fs.statSync(path.join(out, f)).size, 0);
console.log('built ' + out + ' (' + (size / 1e6).toFixed(1) + ' MB)');
