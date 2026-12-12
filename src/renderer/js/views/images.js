// Image studio: text-to-image on this computer with stable-diffusion.cpp.
import { api, h, btn, toast, guard, cleanErr } from '../ui.js';
import { setRunning } from '../app.js';

export function create(tab, app) {
  const el = h('section.page');
  const inner = h('div.page-inner');
  el.append(inner);
  const prompt = h('textarea.input', { rows: 3, placeholder: 'Describe the image: subject, style, lighting, composition' });
  const size = h('select.input', {}, ['1024x1024', '1152x896', '896x1152', '1344x768', '768x1344', '768x768', '512x512'].map((s) => h('option', { value: s }, s.replace('x', ' × '))));
  const steps = h('input.input', { type: 'number', min: 1, max: 50, placeholder: 'auto', style: { width: '90px' } });
  const seed = h('input.input', { type: 'number', placeholder: 'random', style: { width: '120px' } });
  const status = h('p.muted.small');
  const gallery = h('div.gallery');
  const go = btn('Generate', () => generate(), { primary: true });
  const stopBtn = btn('Stop', () => api['media:stop'](), { danger: true });
  stopBtn.hidden = true;
  const offProg = api.on('media:progress', (t) => { status.textContent = t; });

  async function check() {
    const st = await api['media:status']();
    inner.replaceChildren(h('h2', 'Image studio'));
    if (!st.image.installed) {
      inner.append(h('div.card', h('p', 'Image generation runs on this computer and needs a one-time download (about 5–7 GB).'), btn('Set it up in Models', () => app.open('models'), { primary: true })));
      return;
    }
    inner.append(h('div.card', prompt, h('div.row', { style: { marginTop: '8px' } }, h('span.muted', 'Size'), size, h('span.muted', 'Steps'), steps, h('span.muted', 'Seed'), seed, h('span.spacer'), stopBtn, go), status),
      h('p.muted.small', 'Images are saved in OLLM\'s images folder. ', h('button.linkbtn', { type: 'button', onclick: () => api['app:reveal']('images') }, 'Open folder')), gallery);
  }

  async function generate() {
    const p = prompt.value.trim();
    if (!p) return toast('Describe the image first', 'error');
    const [w, hgt] = size.value.split('x').map(Number);
    go.disabled = true; stopBtn.hidden = false; status.textContent = 'Starting (the first image loads the model, which takes a while)…';
    setRunning(tab.id, true);
    try {
      const r = await api['media:generate']({ prompt: p, width: w, height: hgt, steps: steps.value ? Number(steps.value) : undefined, seed: seed.value ? Number(seed.value) : -1 });
      status.textContent = `Done in ${(r.ms / 1000).toFixed(1)} s with ${r.model}`;
      gallery.prepend(h('figure', h('img', { src: r.dataUrl, alt: p }), h('figcaption', p)));
    } catch (e) { status.textContent = ''; toast(cleanErr(e), 'error'); } finally { go.disabled = false; stopBtn.hidden = true; setRunning(tab.id, false); }
  }

  check();
  return { el, onShow: () => { if (!inner.querySelector('textarea')) check(); }, dispose: offProg };
}
