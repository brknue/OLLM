// AI tools: native audio and image tools (voice, stems, MIDI, noise removal, upscaling, in-between
// frames, sound effects) and connections to other local programs (Ollama, ComfyUI, Blender, ...).
import { api, h, btn, toast, guard, promptText, serial, modal } from '../ui.js';

const TASKS = {
  stt: { label: 'Voice input', how: 'Used automatically by the microphone button in chat.' },
  tts: { label: 'Speak text', run: 'speak' },
  separate: { label: 'Split a song into stems', run: 'separate' },
  midi: { label: 'Audio to MIDI notes', run: 'midi' },
  denoise: { label: 'Remove background noise', run: 'denoise' },
  upscale: { label: 'Upscale an image 4x', run: 'upscale' },
  interpolate: { label: 'In-between frames', run: 'interpolate' },
  sfx: { label: 'Create a sound effect', run: 'sfx' },
};
const LANGS = ['', 'en', 'de', 'fr', 'es', 'it', 'pt', 'nl', 'tr', 'pl', 'ru', 'ar', 'zh', 'ja', 'ko', 'hi', 'sv', 'da', 'fi', 'no', 'el', 'he', 'ms', 'sw'];

export function create() {
  const el = h('section.page');
  const inner = h('div.page-inner');
  el.append(inner);
  const gb = (b) => (b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : Math.max(1, Math.round(b / 1e6)) + ' MB');

  async function runTool(t) {
    const task = TASKS[t.task].run;
    let opts = {};
    if (task === 'speak') {
      const text = await promptText('Speak text', 'Text to speak', 'Good morning! Your work is ready.', true); if (!text) return;
      const lang = h('select.input', LANGS.map((l) => h('option', { value: l }, l || 'Detect from the text')));
      if (await modal('Language', h('label.field', h('span', 'Language'), lang), [{ label: 'Cancel', value: false }, { label: 'Speak', value: true, primary: true }]) !== true) return;
      opts = { text, language: lang.value };
    } else if (task === 'sfx') {
      const prompt = await promptText('Sound effect', 'Describe the sound', 'rain on a tin roof, distant thunder'); if (!prompt) return;
      opts = { prompt, seconds: 6 };
    } else if (task === 'upscale') opts = { anime: t.id === 'realesrgan-anime' };
    else if (task === 'interpolate') { const n = await promptText('In-between frames', 'How many frames between the two images? (1-15)', '3'); if (!n) return; opts = { count: Number(n) }; }
    toast(t.name + ' is working…');
    const r = await guard(() => api['tools:run'](task, opts));
    if (!r) return;
    const file = r.file || (r.files && r.files[0]);
    const what = r.notes !== undefined ? `${r.notes} notes found. ` : r.files ? `${r.files.length} files. ` : '';
    const v = await modal('Done', h('p', what + 'Saved to ' + (r.dir || r.file)),
      [{ label: 'Show in folder', value: 'show' }, { label: 'OK', value: true, primary: true }]);
    if (v === 'show' && file) api['tools:reveal'](file);
  }

  async function usePy(m) {
    let r;
    if (m.id === 'entities') {
      const text = await promptText('Find in text', 'Paste the text', '', true); if (!text) return;
      const labels = await promptText('Find in text', 'What should be found? (comma separated)', 'person, company, place, date, price, product'); if (!labels) return;
      toast('GLiNER2 is reading…'); r = await guard(() => api['pym:run']('entities', { text, labels: labels.split(',') }));
      if (r) modal('Found', h('div', Object.entries(r.entities || r).map(([k, v]) => h('p', h('strong', k + ': '), Array.isArray(v) && v.length ? v.join(', ') : 'none'))));
    } else if (m.id === 'forecast') {
      const nums = await promptText('Forecast', 'Paste the numbers in time order (comma or line separated)', '', true); if (!nums) return;
      const hz = await promptText('Forecast', 'How many next values?', '6'); if (!hz) return;
      toast('Chronos-3 is forecasting…'); r = await guard(() => api['pym:run']('forecast', { series: nums.split(/[\s,;]+/).filter(Boolean).map(Number), horizon: Number(hz) }));
      if (r) modal('Forecast', h('div', h('p', h('strong', 'Most likely: '), r.median.join(', ')), h('p.muted.small', `Likely range: ${r.low.map((l, i) => l + ' to ' + r.high[i]).join('; ')}`)));
    } else if (m.id === 'visual_search') {
      const q = await promptText('Search images', 'Describe what you are looking for', ''); if (!q) return;
      toast('Granite is looking through the folder…'); r = await guard(() => api['pym:run']('visual_search', { query: q }));
      if (r) modal('Best matches', h('ol', r.slice(0, 10).map((x) => h('li', x.file + ' (' + x.score + ')'))));
    } else if (m.id === 'svg') {
      toast('StarVector is drawing…'); r = await guard(() => api['pym:run']('svg', {}));
      if (r) { const v = await modal('SVG ready', h('p', r.file), [{ label: 'Show in folder', value: 'show' }, { label: 'OK', value: true, primary: true }]); if (v === 'show') api['tools:reveal'](r.file); }
    }
  }

  const render = serial(async () => {
    const [st, hw] = await Promise.all([api['tools:status']().catch(() => null), api['hw:get']().catch(() => null)]);
    const vramGB = hw && hw.gpus ? Math.max(0, ...hw.gpus.filter((g) => !g.integrated).map((g) => (g.vramBytes || 0) / 1e9)) : 0;
    inner.replaceChildren(h('h2', 'AI tools'));
    if (!st || !st.available) { inner.append(h('p.muted', 'These tools are prebuilt for Windows.')); return; }
    const card = h('div.card', h('div.card-head', h('h3', 'Audio and image tools'), st.busy ? h('span.badge', 'Running: ' + st.busy) : null, st.busy ? btn('Stop', () => api['tools:stop'](), { small: true, danger: true }) : null),
      h('p.muted.small', 'Each tool runs on this PC as its own small program, on your graphics card. Downloads are checked with SHA-256. Results are saved in OLLM\'s "studio" folder.'));
    for (const t of st.tools) {
      const task = TASKS[t.task] || { label: t.task };
      card.append(h('div.list-item', h('div.list-main', h('strong', t.name), ' ', h('span.badge', task.label), t.recVramGB && vramGB && vramGB + 0.5 < t.recVramGB ? h('span.badge.warn', `needs ${t.recVramGB} GB graphics memory`) : null, h('div.muted.small', `${t.notes} · ${t.license}${t.installed ? '' : ' · ' + gb(t.size)}`), task.how && t.installed ? h('div.muted.small', task.how) : null),
        t.installed ? (task.run ? btn('Use', () => runTool(t), { small: true, primary: true }) : h('span.badge', 'Ready'))
          : btn('Install', () => { toast('Installing ' + t.name + ' (see Downloads)'); guard(() => api['tools:install'](t.id)).then((r) => { if (r) { toast(t.name + ' is ready'); render(); } }); }, { small: true })));
    }
    inner.append(card);
    const cst = await api['comfy:status']().catch(() => null);
    if (cst && cst.available) {
      const cc = h('div.card', h('div.card-head', h('h3', 'ComfyUI tools'), cst.running ? h('span.badge', cst.busy ? 'Working' : 'Running') : null),
        h('p.muted.small', `Image and video models that run inside ComfyUI. OLLM installs its own private ComfyUI (${gb(cst.size)} download, 4.5 GB on disk), starts it only while a tool works, keeps it offline and closes it after 10 idle minutes.`));
      if (!cst.installed) cc.append(h('div.list-item', h('div.list-main', h('strong', cst.program), h('div.muted.small', 'Needed once for the tools below. GPL-3.0, runs as a separate program.')),
        btn('Install ComfyUI', () => { toast('Installing ComfyUI (see Downloads)…'); guard(() => api['comfy:install']()).then((r) => { if (r) { toast('ComfyUI is ready'); render(); } }); }, { small: true, primary: true })));
      for (const f of cst.features) cc.append(h('div.list-item', h('div.list-main', h('strong', f.name), ' ', h('span.badge', f.task), f.openSource ? null : h('span.badge.warn', 'Own license'), f.recVramGB && vramGB && vramGB + 0.5 < f.recVramGB ? h('span.badge.warn', `best with ${f.recVramGB} GB graphics memory`) : null, h('div.muted.small', `${f.license}${f.ready ? '' : ' · ' + gb(f.size + (cst.installed ? 0 : cst.size))}`)),
        f.ready ? btn('Use', async () => {
          let text = '';
          if (f.id === 'segment') { text = await promptText('Cut out', 'What should be cut out? (for example: dog, red car, all people)', 'dog'); if (!text) return; }
          if (f.id === 'animate') { text = await promptText('Animate', 'Describe the result (optional). Next you pick the photo, then the motion video.', 'a person dancing'); if (text === null) return; }
          toast(f.name + ' is working…');
          const r = await guard(() => api['comfy:run'](f.id, { text }));
          if (!r) return;
          const v = await modal('Done', h('p', `${r.files.length} file${r.files.length === 1 ? '' : 's'} saved in the studio folder.`), [{ label: 'Show in folder', value: 'show' }, { label: 'OK', value: true, primary: true }]);
          if (v === 'show') api['tools:reveal'](r.files[0]);
        }, { small: true, primary: true }) : btn('Install', () => { toast('Installing ' + f.name + ' (see Downloads)'); guard(() => api['comfy:installFeature'](f.id)).then((r) => { if (r) { toast(f.name + ' is ready'); render(); } }); }, { small: true })));
      inner.append(cc);
    }
    const pst = await api['pym:status']().catch(() => null);
    if (pst) {
      const pc = h('div.card', h('div.card-head', h('h3', 'Text, data and image models'), pst.busy ? h('span.badge', 'Working') : null),
        h('p.muted.small', 'These run with the Python and graphics-card PyTorch that come with OLLM\'s ComfyUI (install ComfyUI first). Each model downloads the first time it is used.'));
      if (!pst.ready) pc.append(h('div.list-item', h('div.list-main', h('strong', 'Python AI models runtime'), h('div.muted.small', pst.comfyInstalled ? 'About 220 MB of extra packages in OLLM\'s own folder.' : 'Install ComfyUI above first.')),
        pst.comfyInstalled ? btn('Install', () => { toast('Installing the Python AI models…'); guard(() => api['pym:install']()).then((r) => { if (r) { toast('Python AI models ready'); render(); } }); }, { small: true, primary: true }) : null));
      for (const m of pst.models) pc.append(h('div.list-item', h('div.list-main', h('strong', m.name), m.needsHfToken && !pst.hfToken ? h('span.badge.warn', 'needs a Hugging Face token') : null, h('div.muted.small', `${m.notes} · ${m.license} · about ${m.sizeGB} GB`)),
        pst.ready ? btn('Use', () => usePy(m), { small: true, primary: true }) : null));
      inner.append(pc);
    }
    const ist = await api['int:status']().catch(() => null);
    if (ist) {
      const c = h('div.card', h('div.card-head', h('h3', 'Connections to other free programs')),
        h('p.muted.small', 'OLLM works with these when they are installed. Agents can then use Python, Blender and LibreOffice through tools that follow your permission mode.'));
      c.append(h('div.list-item', h('div.list-main', h('strong', 'Python toolbox'), ' ', h('span.badge', ist.python.ready ? 'Ready' : 'Not installed'),
        h('div.muted.small', 'A private Python 3.12 just for OLLM, with python-docx (Word), ReportLab (PDF), openpyxl (Excel), SymPy (exact math) and pandas (data). Optional CadQuery turns FutureCAD designs into STEP/STL files. Nothing changes your own Python.')),
        ist.python.ready ? null : btn('Install', () => { toast('Installing the Python toolbox (a few minutes)…'); guard(() => api['int:installPython'](false)).then((r) => { if (r) { toast('Python toolbox ready'); render(); } }); }, { small: true, primary: true }),
        ist.python.ready && !ist.python.cad ? btn('Add CadQuery', () => { toast('Adding CadQuery…'); guard(() => api['int:installPython'](true)).then((r) => { if (r) { toast('CadQuery ready'); render(); } }); }, { small: true }) : null));
      c.append(h('div.list-item', h('div.list-main', h('strong', 'Blender'), ' ', h('span.badge', ist.blender ? 'Found' : 'Not installed'), h('div.muted.small', ist.blender || 'Free 3D suite. Agents can build, convert and render scenes with it (blender_script tool).')), ist.blender ? null : btn('Get Blender', () => api['int:site']('blender'), { small: true })));
      c.append(h('div.list-item', h('div.list-main', h('strong', 'LibreOffice'), ' ', h('span.badge', ist.libreoffice ? 'Found' : 'Not installed'), h('div.muted.small', ist.libreoffice || 'Free office suite. Agents can convert documents (Word, Excel, PowerPoint, PDF) with it.')), ist.libreoffice ? null : btn('Get LibreOffice', () => api['int:site']('libreoffice'), { small: true })));
      c.append(h('div.list-item', h('div.list-main', h('strong', 'PptxGenJS'), ' ', h('span.badge', 'Built in'), h('div.muted.small', 'Agents create PowerPoint files directly (make_presentation tool).'))));
      c.append(h('div.list-item', h('div.list-main', h('strong', 'llama.cpp'), ' ', h('span.badge', 'Built in'), h('div.muted.small', 'OLLM\'s own engine for every chat, code, embedding, reranking and OCR model. Models load when needed and unload after a few idle minutes.'))));
      for (const s of ist.services) c.append(h('div.list-item', h('div.list-main', h('strong', s.name), ' ', h('span.badge', s.running ? 'Running' : 'Not running'), h('div.muted.small', s.note)),
        s.running && s.open ? btn('Open', () => api['int:open'](s.id), { small: true }) : btn('Website', () => api['int:site'](s.id), { small: true })));
      inner.append(c);
    }
  });
  render();
  return { el, onShow: render };
}
