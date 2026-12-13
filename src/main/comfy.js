'use strict';
// Managed ComfyUI: OLLM installs the official portable build (GPL-3.0, a separate program), starts
// it only when a ComfyUI tool runs (127.0.0.1, --offline, --disable-api-nodes), sends it a fixed
// workflow through its HTTP API, saves the result and stops it after a few idle minutes.
// Models are pinned and SHA-256 verified (catalog/aux-models.json > comfyui).

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const AUX = require('../../catalog/aux-models.json');
const { freePort } = require('./engine');

const C = AUX.comfyui;

// Workflows in ComfyUI's API format. inp: uploaded input file name; opts: feature options.
const WORKFLOWS = {
  cutout: (inp) => ({
    1: { class_type: 'LoadImage', inputs: { image: inp } },
    2: { class_type: 'LoadBackgroundRemovalModel', inputs: { bg_removal_name: 'birefnet.safetensors' } },
    3: { class_type: 'RemoveBackground', inputs: { bg_removal_model: ['2', 0], image: ['1', 0] } },
    4: { class_type: 'InvertMask', inputs: { mask: ['3', 0] } },
    5: { class_type: 'JoinImageWithAlpha', inputs: { image: ['1', 0], alpha: ['4', 0] } },
    6: { class_type: 'SaveImage', inputs: { images: ['5', 0], filename_prefix: 'ollm-cutout' } },
  }),
  depth: (inp) => ({
    1: { class_type: 'LoadImage', inputs: { image: inp } },
    2: { class_type: 'LoadDA3Model', inputs: { model_name: 'depth_anything_3_base.safetensors', weight_dtype: 'default' } },
    3: { class_type: 'DA3Inference', inputs: { da3_model: ['2', 0], image: ['1', 0], resolution: 504, resize_method: 'upper_bound_resize', mode: 'mono' } },
    4: { class_type: 'DA3Render', inputs: { da3_geometry: ['3', 0], output: 'depth', 'output.normalization': 'v2_style', 'output.apply_sky_clip': false } },
    5: { class_type: 'SaveImage', inputs: { images: ['4', 0], filename_prefix: 'ollm-depth' } },
  }),
  'video-depth': (inp) => ({
    1: { class_type: 'LoadVideo', inputs: { file: inp } },
    2: { class_type: 'GetVideoComponents', inputs: { video: ['1', 0] } },
    3: { class_type: 'LoadDA3Model', inputs: { model_name: 'depth_anything_3_base.safetensors', weight_dtype: 'default' } },
    4: { class_type: 'DA3Inference', inputs: { da3_model: ['3', 0], image: ['2', 0], resolution: 504, resize_method: 'lower_bound_resize', mode: 'mono' } },
    5: { class_type: 'DA3Render', inputs: { da3_geometry: ['4', 0], output: 'depth', 'output.normalization': 'v2_style', 'output.apply_sky_clip': false } },
    6: { class_type: 'CreateVideo', inputs: { images: ['5', 0], fps: ['2', 2] } },
    7: { class_type: 'SaveVideo', inputs: { video: ['6', 0], filename_prefix: 'ollm-videodepth', format: 'auto', 'format.codec': 'auto' } },
  }),
  pose: (inp) => ({
    1: { class_type: 'LoadImage', inputs: { image: inp } },
    2: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'sdpose_wholebody_fp16.safetensors' } },
    3: { class_type: 'UNETLoader', inputs: { unet_name: 'rt_detr_v4-x-hgnet_fp16.safetensors', weight_dtype: 'default' } },
    4: { class_type: 'ResizeImageMaskNode', inputs: { input: ['1', 0], resize_type: 'scale longer dimension', 'resize_type.longer_size': 1024, scale_method: 'lanczos' } },
    5: { class_type: 'RTDETR_detect', inputs: { model: ['3', 0], image: ['4', 0], threshold: 0.5, class_name: 'person', max_detections: 10 } },
    6: { class_type: 'SDPoseKeypointExtractor', inputs: { model: ['2', 0], vae: ['2', 2], image: ['4', 0], batch_size: 16, bboxes: ['5', 0] } },
    7: { class_type: 'SDPoseDrawKeypoints', inputs: { keypoints: ['6', 0], draw_body: true, draw_hands: true, draw_face: true, draw_feet: true, stick_width: 4, face_point_size: 2, score_threshold: 0.5, draw_head: true } },
    8: { class_type: 'SaveImage', inputs: { images: ['7', 0], filename_prefix: 'ollm-pose' } },
  }),
  segment: (inp, o) => ({
    1: { class_type: 'LoadImage', inputs: { image: inp } },
    2: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'sam3.1_multiplex_fp16.safetensors' } },
    3: { class_type: 'CLIPTextEncode', inputs: { clip: ['2', 1], text: String(o.text || '').slice(0, 200) } },
    4: { class_type: 'SAM3_Detect', inputs: { model: ['2', 0], image: ['1', 0], conditioning: ['3', 0], threshold: 0.5, refine_iterations: 2, individual_masks: false } },
    5: { class_type: 'JoinImageWithAlpha', inputs: { image: ['1', 0], alpha: ['6', 0] } },
    6: { class_type: 'InvertMask', inputs: { mask: ['4', 0] } },
    7: { class_type: 'SaveImage', inputs: { images: ['5', 0], filename_prefix: 'ollm-segment' } },
    8: { class_type: 'MaskToImage', inputs: { mask: ['4', 0] } },
    9: { class_type: 'SaveImage', inputs: { images: ['8', 0], filename_prefix: 'ollm-segment-mask' } },
  }),
};

// Expands one of ComfyUI's own blueprint files (a subgraph saved by its UI) into API format.
// values: { <subgraph input name>: value or [nodeId, slot] }; objectInfo: GET /object_info.
function blueprintToApi(bp, objectInfo, values) {
  const outer = bp.nodes[0];
  const sg = (bp.definitions && bp.definitions.subgraphs || []).find((s) => s.id === outer.type) || bp.definitions.subgraphs[0];
  const sgIn = sg.inputs || [];
  // Defaults for subgraph inputs come from the outer node's widget values (widget inputs only, in order).
  const defaults = {};
  let wi = 0;
  for (const i of sgIn) if (!/^(IMAGE|VIDEO|MASK|AUDIO|LATENT|MODEL|CLIP|VAE|CONDITIONING|IMAGE,MASK)$/.test(String(i.type))) defaults[i.name] = (outer.widgets_values || [])[wi++];
  const links = new Map((sg.links || []).map((l) => (Array.isArray(l) ? [l[0], { origin_id: l[1], origin_slot: l[2], target_id: l[3], target_slot: l[4] }] : [l.id, l])));
  const api = {};
  for (const n of sg.nodes) {
    const info = objectInfo[n.type];
    if (!info) throw new Error('ComfyUI is missing the node ' + n.type);
    const spec = { ...(info.input.required || {}), ...(info.input.optional || {}) };
    const inputs = {};
    const widgets = (n.widgets_values || []).slice();
    let w = 0;
    for (const inp of n.inputs || []) {
      const isWidget = !!inp.widget;
      let val;
      if (isWidget) {
        val = widgets[w++];
        const s = spec[inp.name];
        if (s && s[1] && s[1].control_after_generate) w++; // the "randomize/fixed" value stored after seeds
      }
      if (inp.link != null) {
        const l = links.get(inp.link);
        if (l && l.origin_id === -10) { const name = sgIn[l.origin_slot].name; val = values[name] !== undefined ? values[name] : defaults[name]; }
        else if (l) val = [String(l.origin_id), l.origin_slot];
      }
      if (val !== undefined) inputs[inp.name] = val;
    }
    api[String(n.id)] = { class_type: n.type, inputs };
  }
  // Results: the nodes feeding the subgraph outputs, saved by the caller.
  const outs = [...links.values()].filter((l) => l.target_id === -20).map((l) => ({ slot: l.target_slot, from: [String(l.origin_id), l.origin_slot] }));
  return { api, outs };
}

// Expands a full workflow template (saved by ComfyUI's UI, possibly with nested subgraphs) into API
// format. Widget values are matched to inputs using GET /object_info. overrides(node) may return
// input values to replace (for example the image of a LoadImage node).
const SKIP = new Set(['Note', 'MarkdownNote']); // preview nodes stay: some pass their image on
const UI_WIDGETS = new Set(['LOAD_3D', 'COLOR']); // custom types the UI stores as widget values
const LINK_ONLY = (t) => typeof t === 'string' && /^[A-Z][A-Z0-9_,]*$/.test(t) && !['INT', 'FLOAT', 'STRING', 'BOOLEAN', 'COMBO'].includes(t) && !t.startsWith('COMFY_') && !UI_WIDGETS.has(t);
function widgetValues(n, info) {
  const spec = { ...(info.input.required || {}), ...(info.input.optional || {}) };
  const vals = (n.widgets_values || []).slice();
  const out = {};
  let k = 0;
  const take = (name, s) => {
    if (k >= vals.length) return;
    out[name] = vals[k++];
    if (s && s[1] && s[1].control_after_generate) k++;
    if (s && s[0] === 'COMFY_DYNAMICCOMBO_V3') {
      const opt = (s[1].options || []).find((o) => o.key === out[name]);
      if (opt) for (const [sub, ss] of Object.entries({ ...((opt.inputs || {}).required || {}), ...((opt.inputs || {}).optional || {}) })) if (!LINK_ONLY(ss[0])) take(name + '.' + sub, ss);
    }
  };
  if (Array.isArray(n.widgets_values)) for (const [name, s] of Object.entries(spec)) if (!LINK_ONLY(Array.isArray(s[0]) ? 'COMBO' : s[0])) take(name, s);
  return out;
}
function templateToApi(tpl, objectInfo, overrides = () => null, enable = []) {
  const on = new Set(enable.map(String));
  const defs = new Map(((tpl.definitions && tpl.definitions.subgraphs) || []).map((s) => [s.id, s]));
  const api = {};
  const pending = []; // [nodeKey, inputName, ref] where ref may point at a subgraph output
  const sgOut = new Map(); // "<instanceKey>" -> [[key, slot] per output slot]
  const passthrough = new Map(); // reroute key -> ref
  const linkMapOf = (links) => new Map((links || []).map((l) => (Array.isArray(l) ? [l[0], { origin_id: l[1], origin_slot: l[2], target_id: l[3], target_slot: l[4] }] : [l.id, l])));
  function flatten(nodes, links, prefix, sgInputs) {
    const lm = linkMapOf(links);
    const ref = (linkId) => {
      const l = lm.get(linkId);
      if (!l) return undefined;
      if (l.origin_id === -10) return sgInputs ? sgInputs[l.origin_slot] : undefined;
      return { key: prefix + l.origin_id, slot: l.origin_slot };
    };
    for (const n of nodes) {
      const key = prefix + n.id;
      if (SKIP.has(n.type) || ((n.mode === 2 || n.mode === 4) && !on.has(String(key)))) continue;
      if (n.type === 'Reroute') { const inp = (n.inputs || [])[0]; if (inp && inp.link != null) passthrough.set(key, ref(inp.link)); continue; }
      const def = defs.get(n.type);
      if (def) {
        // A subgraph instance: its inputs come from this node's links or widget values.
        const wv = (n.widgets_values || []).slice(); let wi = 0;
        const byName = {};
        for (const inp of n.inputs || []) { if (inp.link != null) byName[inp.name] = ref(inp.link); else if (inp.widget) byName[inp.name] = wv[wi++]; }
        const inner = (def.inputs || []).map((i) => byName[i.name]);
        flatten(def.nodes, def.links, key + ':', inner);
        const outs = [];
        for (const l of linkMapOf(def.links).values()) if (l.target_id === -20) outs[l.target_slot] = { key: key + ':' + l.origin_id, slot: l.origin_slot };
        sgOut.set(key, outs);
        continue;
      }
      const info = objectInfo[n.type];
      if (!info) throw new Error('ComfyUI is missing the node ' + n.type);
      const inputs = widgetValues(n, info);
      for (const inp of n.inputs || []) if (inp.link != null) { const r = ref(inp.link); if (r !== undefined) pending.push([key, inp.name, r]); }
      Object.assign(inputs, overrides(n, inputs) || {});
      api[key] = { class_type: n.type, inputs };
    }
  }
  flatten(tpl.nodes || [], tpl.links || [], '', null);
  // Resolve references to subgraph outputs and reroutes into real [nodeId, slot] pairs.
  const resolve = (r, depth = 0) => {
    if (!r || typeof r !== 'object' || Array.isArray(r) || depth > 20) return r;
    if (passthrough.has(r.key)) return resolve(passthrough.get(r.key), depth + 1);
    if (sgOut.has(r.key)) return resolve(sgOut.get(r.key)[r.slot], depth + 1);
    return [r.key, r.slot];
  };
  for (const [key, name, r] of pending) if (api[key]) { const v = resolve(r); if (Array.isArray(v) && !api[v[0]]) delete api[key].inputs[name]; else api[key].inputs[name] = v; }
  // Drop nodes whose required link inputs point at skipped nodes (outputs nobody needs).
  return api;
}

function listFiles(dir) { const out = []; const walk = (d) => { let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of es) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else out.push(p); } }; walk(dir); return out; }

class Comfy {
  constructor({ dir, media, log, idleMinutes = 10 }) { Object.assign(this, { dir, media, log, idleMinutes }); this.proc = null; this.port = 0; this.starting = null; this.busy = false; this.timer = null; }

  root() { return path.join(this.dir, 'ComfyUI_windows_portable'); }
  python() { return path.join(this.root(), 'python_embeded', 'python.exe'); }
  installed() { return fs.existsSync(this.python()) && fs.existsSync(path.join(this.root(), 'ComfyUI', 'main.py')); }
  _model(f) { return path.join(this.root(), 'ComfyUI', 'models', f.dir, f.file); }
  featureReady(id) { const f = C.features.find((x) => x.id === id); return !!f && this.installed() && f.files.every((m) => fs.existsSync(this._model(m))); }

  status() {
    return { available: process.platform === 'win32', installed: this.installed(), running: !!this.proc, busy: this.busy, size: C.program.size, program: C.program.name,
      features: C.features.map((f) => ({ id: f.id, name: f.name, task: f.task, input: f.input, license: f.license, openSource: f.openSource !== false, recVramGB: f.recVramGB || 0, size: f.files.reduce((n, m) => n + (fs.existsSync(this._model(m)) ? 0 : m.size), 0), ready: this.featureReady(f.id) })) };
  }

  async install() {
    if (process.platform !== 'win32') throw new Error('Managed ComfyUI is set up for Windows only for now');
    if (this.installed()) return this.status();
    const p = C.program, archive = path.join(this.dir, '_downloads', 'ComfyUI_windows_portable_nvidia.7z');
    await this.media._get('comfyui:program', p.url, archive, p.sha256, p.size, p.name);
    const staging = path.join(this.dir, '_staging');
    fs.rmSync(staging, { recursive: true, force: true }); fs.mkdirSync(staging, { recursive: true });
    await new Promise((res, rej) => execFile(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', archive, '-C', staging], { windowsHide: true, timeout: 30 * 60000 }, (e) => (e ? rej(new Error('Could not unpack ComfyUI: ' + e.message)) : res())));
    fs.rmSync(this.root(), { recursive: true, force: true });
    fs.renameSync(path.join(staging, 'ComfyUI_windows_portable'), this.root());
    fs.rmSync(staging, { recursive: true, force: true }); fs.rmSync(archive, { force: true });
    this.log.add('media', 'Installed ' + p.name);
    return this.status();
  }

  async installFeature(id) {
    const f = C.features.find((x) => x.id === id);
    if (!f) throw new Error('Unknown ComfyUI tool');
    await this.install();
    for (const m of f.files) await this.media._get('comfyui:' + m.file, m.url, this._model(m), m.sha256, m.size, f.name);
    this.log.add('media', 'Installed ComfyUI tool: ' + f.name);
    return this.status();
  }

  async _ensure() {
    if (this.proc) return this.port;
    if (this.starting) return this.starting;
    this.starting = (async () => {
      if (!this.installed()) throw new Error('ComfyUI is not installed (AI tools > ComfyUI tools)');
      const port = await freePort();
      const args = ['-s', path.join('ComfyUI', 'main.py'), '--listen', '127.0.0.1', '--port', String(port), '--disable-auto-launch', '--offline', '--disable-api-nodes', '--disable-product-tips',
        '--output-directory', path.join(this.dir, 'output'), '--input-directory', path.join(this.dir, 'input')];
      fs.mkdirSync(path.join(this.dir, 'output'), { recursive: true }); fs.mkdirSync(path.join(this.dir, 'input'), { recursive: true });
      const p = spawn(this.python(), args, { cwd: this.root(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      const tail = []; const keep = (b) => { for (const l of String(b).split(/\r?\n/)) if (l.trim()) { tail.push(l); if (tail.length > 40) tail.shift(); } };
      p.stdout.on('data', keep); p.stderr.on('data', keep);
      p.on('exit', () => { if (this.proc === p) { this.proc = null; this.port = 0; } });
      for (let i = 0; i < 240; i++) {
        if (p.exitCode !== null) throw new Error('ComfyUI stopped while starting: ' + tail.slice(-3).join(' '));
        try { if ((await fetch(`http://127.0.0.1:${port}/system_stats`, { signal: AbortSignal.timeout(1500) })).ok) { this.proc = p; this.port = port; this.log.add('media', 'ComfyUI started'); return port; } } catch { /* starting */ }
        await new Promise((r) => setTimeout(r, 500));
      }
      try { p.kill(); } catch { /* gone */ }
      throw new Error('ComfyUI did not start in 2 minutes');
    })().finally(() => { this.starting = null; });
    return this.starting;
  }

  _idle() { clearTimeout(this.timer); this.timer = setTimeout(() => { if (!this.busy) this.stop(); }, this.idleMinutes * 60000); }
  stop() { clearTimeout(this.timer); if (this.proc) { try { this.proc.kill(); } catch { /* gone */ } this.proc = null; this.port = 0; this.log.add('media', 'ComfyUI stopped'); } }

  async _upload(port, file) {
    const name = 'ollm-' + crypto.randomBytes(4).toString('hex') + path.extname(file).toLowerCase();
    const form = new FormData();
    form.append('image', new Blob([fs.readFileSync(file)]), name);
    form.append('overwrite', 'true');
    const r = await fetch(`http://127.0.0.1:${port}/upload/image`, { method: 'POST', body: form });
    if (!r.ok) throw new Error('Could not send the file to ComfyUI (HTTP ' + r.status + ')');
    return (await r.json()).name;
  }

  // Runs one feature on an input file; saves the outputs into outDir. Returns { files }.
  async run(id, file, opts = {}, { outDir, signal } = {}) {
    const feat = C.features.find((x) => x.id === id);
    if (!feat || (!WORKFLOWS[id] && !feat.blueprint && !feat.template)) throw new Error('Unknown ComfyUI tool');
    if (!this.featureReady(id)) throw new Error('This ComfyUI tool is not installed yet');
    if (this.busy) throw new Error('ComfyUI is busy with another job');
    this.busy = true; clearTimeout(this.timer);
    try {
      const port = await this._ensure();
      const before = new Set(listFiles(path.join(this.dir, 'output')));
      const inp = await this._upload(port, file);
      const uploaded = [inp];
      let prompt;
      if (feat.blueprint) {
        // Built from ComfyUI's own template for this model (read from the installed ComfyUI).
        const bp = JSON.parse(fs.readFileSync(path.join(this.root(), 'ComfyUI', 'blueprints', feat.blueprint), 'utf8'));
        const info = await (await fetch(`http://127.0.0.1:${port}/object_info`)).json();
        const vid = await this._upload(port, opts.video); uploaded.push(vid);
        const { api, outs } = blueprintToApi(bp, info, { input: ['9001', 0], video: ['9002', 0], text: String(opts.text || '').slice(0, 500), noise_seed: Math.floor(Math.random() * 2 ** 40), ...(opts.frames ? { length: Math.max(17, Math.min(121, (Math.round((Number(opts.frames) - 1) / 4) * 4) + 1)) } : {}) });
        const final = (outs.find((o) => o.slot === 2) || outs[0]).from;
        prompt = { ...api, 9001: { class_type: 'LoadImage', inputs: { image: inp } }, 9002: { class_type: 'LoadVideo', inputs: { file: vid } },
          9003: { class_type: 'GetVideoComponents', inputs: { video: ['9002', 0] } }, 9004: { class_type: 'CreateVideo', inputs: { images: final, fps: ['9003', 2] } },
          9005: { class_type: 'SaveVideo', inputs: { video: ['9004', 0], filename_prefix: 'ollm-' + id, format: 'auto', 'format.codec': 'auto' } } };
      } else if (feat.template) {
        // Built from ComfyUI's own installed workflow template for this model.
        const tpl = JSON.parse(fs.readFileSync(path.join(this.root(), 'python_embeded', 'Lib', 'site-packages', 'comfyui_workflow_templates_json', 'templates', feat.template), 'utf8'));
        const info = await (await fetch(`http://127.0.0.1:${port}/object_info`)).json();
        prompt = templateToApi(tpl, info, (n) => (n.type === 'LoadImage' ? { image: inp } : /^Save/.test(n.type) ? { filename_prefix: 'ollm-' + id } : null), feat.enable || []);
      } else prompt = WORKFLOWS[id](inp, opts);
      const r = await fetch(`http://127.0.0.1:${port}/prompt`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt, client_id: 'ollm' }) });
      const j = await r.json();
      if (!r.ok || !j.prompt_id) throw new Error('ComfyUI refused the workflow: ' + JSON.stringify(j.node_errors || j.error || j).slice(0, 300));
      const onAbort = () => fetch(`http://127.0.0.1:${port}/interrupt`, { method: 'POST' }).catch(() => {});
      signal && signal.addEventListener('abort', onAbort, { once: true });
      let h; const t0 = Date.now();
      for (;;) {
        if (signal && signal.aborted) throw new Error('Stopped');
        if (Date.now() - t0 > (feat.blueprint ? 180 : 20) * 60000) { onAbort(); throw new Error('ComfyUI took too long'); }
        h = (await (await fetch(`http://127.0.0.1:${port}/history/${j.prompt_id}`)).json())[j.prompt_id];
        if (h && h.status && h.status.completed !== undefined && (h.status.completed || h.status.status_str === 'error')) break;
        await new Promise((res) => setTimeout(res, 700));
      }
      signal && signal.removeEventListener('abort', onAbort);
      if (h.status.status_str !== 'success') {
        const err = (h.status.messages || []).find((m) => m[0] === 'execution_error');
        throw new Error('ComfyUI could not finish: ' + (err ? String(err[1].exception_message || '').trim().slice(0, 300) : 'unknown error'));
      }
      fs.mkdirSync(outDir, { recursive: true });
      // Every file the run saved (images, videos, 3D models) is moved to the studio folder.
      const files = [];
      for (const src of listFiles(path.join(this.dir, 'output'))) {
        if (before.has(src)) continue;
        const dest = path.join(outDir, `${id}-${new Date().toISOString().replace(/[:.]/g, '-')}-${path.basename(src)}`);
        fs.renameSync(src, dest); files.push(dest);
      }
      for (const u of uploaded) fs.rmSync(path.join(this.dir, 'input', u), { force: true });
      if (!files.length) throw new Error('ComfyUI finished without a result');
      this.log.add('media', 'ComfyUI tool finished: ' + id);
      return { files };
    } finally { this.busy = false; this._idle(); }
  }
}

module.exports = { Comfy, WORKFLOWS, blueprintToApi, templateToApi };
