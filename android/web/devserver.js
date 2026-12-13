// Development server for the Android interface: same cross-origin isolation headers as the app shell.
const http = require('http');
const fs = require('fs');
const path = require('path');
const root = process.env.WWW || path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'www');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml' };
http.createServer((req, res) => {
  const p = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '') || 'index.html');
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Resource-Policy': 'same-origin', 'Cache-Control': 'no-store' });
  fs.createReadStream(p).pipe(res);
}).listen(Number(process.env.PORT || 5178), '127.0.0.1', () => console.log('http://127.0.0.1:' + (process.env.PORT || 5178)));
