// Check for updates: one flow shared by the sidebar button, Settings and the start-up check.
// Check -> "version X is available" -> Download (with progress) -> Restart and install.
import { api, h, toast, modal, cleanErr, openLink, fmtBytes } from './ui.js';

let busy = false;
const RELEASES = 'https://github.com/brknue/OLLM/releases/latest';

// Marks the sidebar button when a newer version exists.
export function markAvailable(version) {
  const b = document.getElementById('update-btn');
  if (!b) return;
  b.textContent = version ? 'Update to ' + version : 'Check for updates';
  b.classList.toggle('primary', !!version);
}

export async function checkForUpdates() {
  if (busy) return;
  busy = true;
  const b = document.getElementById('update-btn');
  const label = b && b.textContent;
  if (b) { b.disabled = true; b.textContent = 'Checking…'; }
  let r;
  try { r = await api['update:check'](); } catch (e) { toast('Could not check for updates: ' + cleanErr(e), 'error'); }
  finally { busy = false; if (b) { b.disabled = false; b.textContent = label; } }
  if (!r) return;
  if (!r.available) { markAvailable(null); toast(r.message || `You have the newest version (OLLM ${r.current}).`); return; }
  markAvailable(r.version);
  if (r.downloaded) return restartPrompt(r.version);
  const go = await modal('Update available', h('div',
    h('p', `OLLM ${r.version} is available. You have ${r.current}.`),
    h('p.muted.small', 'Your models, chats and settings are kept. The installer is checked (SHA-512) before it runs, and OLLM restarts by itself when it is done.'),
    h('button.linkbtn', { type: 'button', onclick: () => openLink(RELEASES) }, "What's new")),
  [{ label: 'Later', value: false }, { label: 'Download and install', value: true, primary: true }]);
  if (go) download(r.version);
}

async function download(version) {
  busy = true;
  const dl = api['update:download']();
  const done = dl.then(() => true, (e) => { toast('Update failed: ' + cleanErr(e), 'error'); return false; });
  await modal('Downloading OLLM ' + version, (close) => {
    const bar = h('div', { style: { width: '0%' } });
    const text = h('p.muted.small', 'Starting download…');
    const off = api.on('update:progress', (p) => {
      bar.style.width = p.percent + '%';
      text.textContent = `${p.percent}% · ${fmtBytes(p.transferred)} of ${fmtBytes(p.total)}${p.speed ? ' · ' + fmtBytes(p.speed) + '/s' : ''}`;
    });
    done.then(() => { off(); close(true); });
    return h('div', text, h('div.progress', bar), h('p.muted.small', 'You can close this window and keep working; the download continues.'));
  }, []);
  const ok = await done; // also waits if the window was closed early
  busy = false;
  if (ok) restartPrompt(version);
}

async function restartPrompt(version) {
  const now = await modal('Update ready', h('p', `OLLM ${version} is downloaded. Restart now to install it? Save any open work first.`),
    [{ label: 'Later', value: false }, { label: 'Restart and install', value: true, primary: true }]);
  if (now) api['update:install']().catch((e) => toast(cleanErr(e), 'error'));
  else toast('Click "Update to ' + version + '" in the sidebar when you are ready to restart.');
}
