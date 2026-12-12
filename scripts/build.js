'use strict';
// Bundles the interface into dist/ (esbuild) and copies the static files.
const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');

const root = path.join(__dirname, '..');
const out = path.join(root, 'dist');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
esbuild.buildSync({
  entryPoints: [path.join(root, 'src/renderer/js/app.js')], bundle: true, format: 'iife', platform: 'browser', target: 'chrome140',
  outfile: path.join(out, 'app.js'), minify: process.env.NODE_ENV !== 'development', sourcemap: false, legalComments: 'linked', logLevel: 'warning',
});
for (const f of ['index.html', 'styles.css']) fs.copyFileSync(path.join(root, 'src/renderer', f), path.join(out, f));
fs.copyFileSync(path.join(root, 'node_modules/@xterm/xterm/css/xterm.css'), path.join(out, 'xterm.css'));
console.log('built dist/ (' + Math.round(fs.statSync(path.join(out, 'app.js')).size / 1024) + ' KB app.js)');
