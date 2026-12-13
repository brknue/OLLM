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
const size = fs.readdirSync(out).reduce((n, f) => n + fs.statSync(path.join(out, f)).size, 0);
console.log('built ' + out + ' (' + (size / 1e6).toFixed(1) + ' MB)');
