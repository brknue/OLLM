// First launch: detect the hardware, explain the recommendation and install the starter set
// (engine + one chat model + one embedding model). Nothing is downloaded without a click.
import { api, h, modal, guard, fmtBytes, toast } from '../ui.js';

export async function firstRun(app) {
  let hw = await api['hw:get']();
  for (let i = 0; !hw && i < 40; i++) { await new Promise((r) => setTimeout(r, 500)); hw = await api['hw:get'](); }
  if (!hw) hw = await guard(() => api['hw:detect']());
  const starter = await api['models:starter']();
  const engine = await api['engine:status']();
  const g = hw && hw.gpus.filter((x) => !x.integrated).sort((a, b) => b.vramBytes - a.vramBytes)[0];
  const engineSize = engine.sizes[hw.backend] || 0;
  const total = engineSize + starter.reduce((n, m) => n + (m.size || 0) + (m.mmprojSize || 0), 0);
  const body = h('div',
    h('p', 'OLLM runs AI models on this computer. Your conversations stay here unless you choose an online model.'),
    h('div.card', h('strong', 'This computer'), h('p.muted', `${hw.cpu.model.trim()} · ${fmtBytes(hw.ram.totalBytes)} RAM · ${g ? g.name + ' (' + fmtBytes(g.vramBytes) + ')' : 'no dedicated GPU'} · ${fmtBytes(hw.disk.freeBytes)} free`),
      h('p.muted', `Engine: ${hw.backend}. Profile: Balanced (change it any time in Models).`)),
    h('div.card', h('strong', 'Recommended starter set'), ...starter.map((m) => h('p.muted', `${m.name}: ${m.notes}`)), h('p.muted', `Download: about ${fmtBytes(total)} including the engine. Downloads resume if interrupted and are checked against their published checksums.`)),
    hw.disk.freeBytes < total * 1.2 ? h('p.warn', 'There may not be enough free disk space. Free up space or pick a smaller model in Models.') : null);
  const ok = await modal('Welcome to OLLM', body, [{ label: 'Skip for now', value: false }, { label: 'Install starter set', value: true, primary: true }]);
  await api['settings:set']({ firstRunDone: true });
  if (!ok) { toast('You can install models any time in Models'); return; }
  app.open('models');
  guard(() => api['engine:install'](hw.backend));
  for (const m of starter) await guard(() => api['models:install'](m.id));
  toast('Downloading the starter set; progress is shown in Models');
}
