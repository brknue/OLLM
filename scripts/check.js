'use strict';
// Syntax check of every main-process, preload, script and test file (no dependencies needed).
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const files = [];
const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(js|cjs)$/.test(e.name)) files.push(p); } };
for (const d of ['src/main', 'src/preload', 'src/shared', 'scripts', 'test']) walk(path.join(__dirname, '..', d));
let bad = 0;
for (const f of files) { try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); } catch (e) { bad++; console.error(String(e.stderr)); } }
// JSON catalogs must parse.
for (const f of ['catalog/models.json', 'catalog/engines.json', 'catalog/aux-models.json']) JSON.parse(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'));
console.log(bad ? bad + ' file(s) failed' : 'ok: ' + files.length + ' files');
process.exit(bad ? 1 : 0);
