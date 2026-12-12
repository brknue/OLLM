// Create: images, video, music and 3D models, all generated on this computer.
import { api, h, btn, toast, guard, cleanErr, serial } from '../ui.js';
import { setRunning } from '../app.js';

const MODES = [
  { id: 'image', label: 'Image' },
  { id: 'video', label: 'Video' },
  { id: 'music', label: 'Music' },
  { id: 'model3d', label: '3D model' },
];

export function create(tab, app) {
  const el = h('section.page');
  const inner = h('div.page-inner');
  el.append(inner);
  let mode = tab.state.mode || 'image';
  const status = h('p.muted.small');
  const gallery = h('div.gallery');
  const offProg = api.on('media:progress', (t) => { status.textContent = t; });
  const stopBtn = btn('Stop', () => api['media:stop'](), { danger: true });

  const blobUrl = (bytes, type) => URL.createObjectURL(new Blob([bytes], { type }));
  const readImage = (file) => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(file); });

  const render = serial(renderNow);
  async function renderNow() {
    const [img, bundles] = await Promise.all([api['media:status'](), api['media:bundles']()]);
    const installed = { image: img.image.installed, video: bundles.video.some((b) => b.installed), music: bundles.music.some((b) => b.installed), model3d: bundles.model3d.some((b) => b.installed) };
    inner.replaceChildren(h('h2', 'Create'),
      h('div.views', { role: 'group', 'aria-label': 'What to create', style: { display: 'inline-flex', border: '1px solid var(--line)', borderRadius: '8px', overflow: 'hidden', marginBottom: '8px' } },
        MODES.map((m) => h('button.btn.small', { type: 'button', 'aria-pressed': String(m.id === mode), style: { border: 0, borderRadius: 0, background: m.id === mode ? 'var(--fg)' : 'none', color: m.id === mode ? 'var(--bg)' : '' }, onclick: () => { mode = m.id; tab.state.mode = mode; app.saveSession(); render(); } }, m.label))));
    if (!installed[mode]) {
      const sizes = { image: '5–7 GB', video: 'about 8.5 GB', music: 'about 4.5 GB', model3d: 'about 5 GB' };
      inner.append(h('div.card', h('p', `${MODES.find((m) => m.id === mode).label} generation runs on this computer and needs a one-time download (${sizes[mode]}).`), btn('Set it up in Models', () => app.open('models'), { primary: true })), gallery);
      return;
    }
    inner.append(form(), h('p.muted.small', 'Results are saved in OLLM\'s media folder. ', h('button.linkbtn', { type: 'button', onclick: () => api['app:reveal']('images') }, 'Open folder')), gallery);
  }

  function form() {
    const card = h('div.card');
    const go = btn('Generate', () => run(), { primary: true });
    stopBtn.hidden = true;
    let fields = {};
    if (mode === 'image') {
      fields.prompt = h('textarea.input', { rows: 3, placeholder: 'Describe the image: subject, style, lighting, composition' });
      fields.size = h('select.input', {}, ['1024x1024', '1152x896', '896x1152', '1344x768', '768x1344', '768x768', '512x512'].map((s) => h('option', { value: s }, s.replace('x', ' × '))));
      fields.steps = h('input.input', { type: 'number', min: 1, max: 50, placeholder: 'auto', style: { width: '90px' } });
      fields.seed = h('input.input', { type: 'number', placeholder: 'random', style: { width: '120px' } });
      card.append(fields.prompt, h('div.row', { style: { marginTop: '8px' } }, h('span.muted', 'Size'), fields.size, h('span.muted', 'Steps'), fields.steps, h('span.muted', 'Seed'), fields.seed, h('span.spacer'), stopBtn, go));
    } else if (mode === 'video') {
      fields.prompt = h('textarea.input', { rows: 3, placeholder: 'Describe the scene and the motion, e.g. "a paper boat drifting on a calm lake at sunset"' });
      fields.size = h('select.input', {}, ['832x480', '480x832', '640x384', '512x320'].map((s) => h('option', { value: s }, s.replace('x', ' × '))));
      fields.frames = h('input.input', { type: 'number', min: 5, max: 121, value: 49, style: { width: '90px' } });
      fields.image = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp' });
      card.append(fields.prompt, h('div.row', { style: { marginTop: '8px' } }, h('span.muted', 'Size'), fields.size, h('span.muted', 'Frames (24 per second)'), fields.frames, h('span.muted', 'Start image (optional)'), fields.image, h('span.spacer'), stopBtn, go),
        h('p.muted.small', 'Video is demanding: a 2-second clip takes several minutes on an 8 GB graphics card.'));
    } else if (mode === 'music') {
      fields.prompt = h('textarea.input', { rows: 2, placeholder: 'Describe the music: genre, mood, instruments, voice, e.g. "upbeat synth pop with female vocals"' });
      fields.lyrics = h('textarea.input', { rows: 5, placeholder: 'Lyrics (optional). Leave empty to let the model write them. Use [verse], [chorus] tags if you like.' });
      fields.instrumental = h('input', { type: 'checkbox' });
      fields.duration = h('input.input', { type: 'number', min: 0, max: 240, value: 60, style: { width: '90px' } });
      card.append(fields.prompt, fields.lyrics, h('div.row', { style: { marginTop: '8px' } }, h('label.toggle', { style: { margin: 0 } }, fields.instrumental, h('span', 'Instrumental')), h('span.muted', 'Length in seconds (0 = model decides)'), fields.duration, h('span.spacer'), stopBtn, go));
    } else {
      fields.image = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp' });
      card.append(h('p', 'Pick a photo or picture of a single object. OLLM removes the background and builds a textured 3D model (GLB).'), h('div.row', fields.image, h('span.spacer'), stopBtn, go),
        h('p.muted.small', 'Tip: make the picture in Image mode first, e.g. "a wooden chair, studio photo, plain background".'));
    }
    card.append(status);

    async function run() {
      go.disabled = true; stopBtn.hidden = false; status.textContent = 'Starting (the first run loads the models, which takes a while)…';
      setRunning(tab.id, true);
      try {
        if (mode === 'image') {
          const p = fields.prompt.value.trim();
          if (!p) throw new Error('Describe the image first');
          const [w, hgt] = fields.size.value.split('x').map(Number);
          const r = await api['media:generate']({ prompt: p, width: w, height: hgt, steps: fields.steps.value ? Number(fields.steps.value) : undefined, seed: fields.seed.value ? Number(fields.seed.value) : -1 });
          status.textContent = `Done in ${(r.ms / 1000).toFixed(1)} s with ${r.model}`;
          gallery.prepend(h('figure', h('img', { src: r.dataUrl, alt: p }), h('figcaption', p)));
        } else if (mode === 'video') {
          const p = fields.prompt.value.trim();
          if (!p) throw new Error('Describe the video first');
          const [w, hgt] = fields.size.value.split('x').map(Number);
          const image = fields.image.files[0] ? await readImage(fields.image.files[0]) : null;
          const r = await api['media:video']({ prompt: p, width: w, height: hgt, frames: Number(fields.frames.value), image });
          status.textContent = `Done in ${(r.ms / 1000 / 60).toFixed(1)} min with ${r.model}`;
          gallery.prepend(h('figure', h('video', { src: blobUrl(r.bytes, 'video/webm'), controls: true, loop: true, autoplay: true, muted: true, style: { width: '100%' } }), h('figcaption', p)));
        } else if (mode === 'music') {
          const p = fields.prompt.value.trim();
          if (!p) throw new Error('Describe the music first');
          const r = await api['media:music']({ caption: p, lyrics: fields.lyrics.value, instrumental: fields.instrumental.checked, duration: Number(fields.duration.value) || 0 });
          status.textContent = `Done in ${(r.ms / 1000).toFixed(0)} s with ${r.model}`;
          gallery.prepend(h('figure', { style: { gridColumn: '1 / -1' } }, h('audio', { src: blobUrl(r.bytes, 'audio/mpeg'), controls: true, style: { width: '100%' } }), h('figcaption', p + (r.bpm ? ` · ${r.bpm} bpm` : '')), r.lyrics && r.lyrics !== '[Instrumental]' ? h('pre.preview', r.lyrics) : null));
        } else {
          const f = fields.image.files[0];
          if (!f) throw new Error('Pick an image first');
          const image = await readImage(f);
          const r = await api['media:model3d']({ image });
          status.textContent = `Done in ${(r.ms / 1000 / 60).toFixed(1)} min with ${r.model}`;
          gallery.prepend(h('figure', h('img', { src: image, alt: 'Source image' }), h('figcaption', 'Saved as ' + r.file.split(/[\\/]/).pop() + ' ', h('button.linkbtn', { type: 'button', onclick: () => guard(() => api['media:open'](r.file)) }, 'Open in 3D viewer'))));
        }
      } catch (e) { status.textContent = ''; toast(cleanErr(e), 'error'); } finally { go.disabled = false; stopBtn.hidden = true; setRunning(tab.id, false); }
    }
    return card;
  }

  render();
  return { el, state: () => ({ mode }), focus: (st) => { if (st && st.mode && st.mode !== mode) { mode = st.mode; render(); } }, onShow: () => { if (!inner.querySelector('textarea, input[type=file]')) render(); }, dispose: offProg };
}
