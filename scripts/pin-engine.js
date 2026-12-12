'use strict';
// Pins a llama.cpp build: writes catalog/engines.json with the asset URLs, sizes and SHA-256
// digests GitHub reports for that release. OLLM only ever downloads engine files listed there.
// Usage: node scripts/pin-engine.js b13171
const fs = require('fs');
const path = require('path');

const tag = process.argv[2];
if (!/^b\d+$/.test(tag || '')) { console.error('usage: node scripts/pin-engine.js b<build>'); process.exit(1); }

// key: platform-arch, then backend -> asset name patterns (main archive first, runtime second)
const WANT = {
  'win32-x64': { cpu: ['bin-win-cpu-x64.zip'], vulkan: ['bin-win-vulkan-x64.zip'], cuda13: ['bin-win-cuda-13.5-x64.zip', 'cudart-llama-bin-win-cuda-13.5-x64.zip'], cuda12: ['bin-win-cuda-12.4-x64.zip', 'cudart-llama-bin-win-cuda-12.4-x64.zip'] },
  'win32-arm64': { cpu: ['bin-win-cpu-arm64.zip'], vulkan: ['bin-win-vulkan-arm64.zip'] },
  'linux-x64': { cpu: ['bin-ubuntu-x64.tar.gz'], vulkan: ['bin-ubuntu-vulkan-x64.tar.gz'], cuda13: ['bin-ubuntu-cuda-13.5-x64.tar.gz', 'cudart-llama-' + tag + '-bin-ubuntu-cuda-13.5-x64.tar.gz'] },
  'linux-arm64': { cpu: ['bin-ubuntu-arm64.tar.gz'], vulkan: ['bin-ubuntu-vulkan-arm64.tar.gz'] },
  'darwin-arm64': { metal: ['bin-macos-arm64.tar.gz'] },
  'darwin-x64': { cpu: ['bin-macos-x64.tar.gz'] },
};

(async () => {
  const res = await fetch('https://api.github.com/repos/ggml-org/llama.cpp/releases/tags/' + tag, { headers: { 'User-Agent': 'OLLM', Accept: 'application/vnd.github+json' } });
  if (!res.ok) throw new Error('GitHub ' + res.status);
  const rel = await res.json();
  const out = { engine: 'llama.cpp', tag, publishedAt: rel.published_at, license: 'MIT', source: rel.html_url, builds: {} };
  for (const [plat, backends] of Object.entries(WANT)) {
    out.builds[plat] = {};
    for (const [backend, names] of Object.entries(backends)) {
      const files = names.map((suffix) => {
        const a = rel.assets.find((x) => x.name.endsWith(suffix) && (suffix.startsWith('cudart') ? x.name === suffix : !x.name.startsWith('cudart')));
        if (!a) throw new Error('missing asset ' + suffix);
        const sha256 = String(a.digest || '').replace(/^sha256:/, '');
        if (!/^[a-f0-9]{64}$/.test(sha256)) throw new Error('no digest for ' + a.name);
        return { name: a.name, url: a.browser_download_url, size: a.size, sha256 };
      });
      out.builds[plat][backend] = files;
    }
  }
  const dest = path.join(__dirname, '..', 'catalog', 'engines.json');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, JSON.stringify(out, null, 1) + '\n');
  console.log('pinned', tag, '->', dest);
})().catch((e) => { console.error(e.message); process.exit(1); });
