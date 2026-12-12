'use strict';
// Hardware detection and automatic tuning.
// detect() gathers CPU, RAM, GPUs (with real VRAM: WMI's AdapterRAM caps at 4 GB, so the
// registry value qwMemorySize and nvidia-smi are preferred), disk space and OS.
// plan() turns that into llama-server settings for a performance profile, always leaving
// headroom so the PC stays usable.

const os = require('os');
const fs = require('fs');
const { execFile } = require('child_process');

function run(cmd, args, timeout = 15000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true, timeout, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => resolve(err ? '' : String(stdout)));
  });
}

const GB = 1024 ** 3;

function vendorOf(name) {
  const n = String(name).toLowerCase();
  if (/nvidia|geforce|quadro|rtx|gtx|tesla/.test(n)) return 'nvidia';
  if (/amd|radeon|ati /.test(n)) return 'amd';
  if (/intel|arc|iris|uhd/.test(n)) return 'intel';
  if (/apple/.test(n)) return 'apple';
  return 'other';
}

async function windowsGpus() {
  const script = [
    "$ErrorActionPreference='SilentlyContinue'",
    "$reg = Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0*' | Select-Object DriverDesc, @{n='mem';e={$_.'HardwareInformation.qwMemorySize'}}",
    "$wmi = Get-CimInstance Win32_VideoController | Select-Object Name, AdapterRAM, DriverVersion",
    "@{ reg = @($reg); wmi = @($wmi) } | ConvertTo-Json -Depth 4 -Compress",
  ].join('; ');
  const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]);
  let data;
  try { data = JSON.parse(out); } catch { return []; }
  const regMem = new Map((data.reg || []).filter((r) => r && r.DriverDesc).map((r) => [r.DriverDesc, Number(r.mem) || 0]));
  return (data.wmi || []).filter((g) => g && g.Name && !/virtual|remote|basic display|meta /i.test(g.Name)).map((g) => {
    const vram = regMem.get(g.Name) || Number(g.AdapterRAM) || 0;
    const vendor = vendorOf(g.Name);
    // Integrated GPUs report a small dedicated aperture and share system RAM.
    const integrated = vendor === 'intel' ? !/arc/i.test(g.Name) : vendor === 'amd' ? /graphics$|vega \d+$|radeon\(tm\) graphics/i.test(g.Name) : false;
    return { name: g.Name, vendor, vramBytes: vram, integrated, driver: g.DriverVersion || '' };
  });
}

async function nvidiaInfo() {
  const out = await run('nvidia-smi', ['--query-gpu=name,driver_version,compute_cap,memory.total,memory.used', '--format=csv,noheader,nounits']);
  return out.trim().split(/\r?\n/).filter(Boolean).map((line) => {
    const [name, driver, cc, total, used] = line.split(',').map((s) => s.trim());
    return { name, driver, computeCap: parseFloat(cc) || 0, vramBytes: Number(total) * 1024 * 1024, vramUsedBytes: Number(used) * 1024 * 1024 };
  });
}

async function linuxGpus() {
  const out = await run('lspci', []);
  return out.split('\n').filter((l) => /VGA|3D controller/.test(l)).map((l) => {
    const name = l.split(': ').slice(1).join(': ');
    return { name, vendor: vendorOf(name), vramBytes: 0, integrated: /intel/i.test(name), driver: '' };
  });
}

function cpuFeatures() {
  // Node doesn't expose CPUID; llama.cpp picks the best CPU kernels itself at runtime.
  const model = (os.cpus()[0] || {}).model || 'Unknown CPU';
  return { model, arch: process.arch };
}

async function diskFree(dir) {
  try {
    const s = await fs.promises.statfs(dir);
    return { freeBytes: s.bavail * s.bsize, totalBytes: s.blocks * s.bsize };
  } catch { return { freeBytes: 0, totalBytes: 0 }; }
}

async function detect(dataDir) {
  const cpus = os.cpus();
  // Physical cores aren't exposed by Node; on SMT CPUs logical = 2x physical, which we estimate.
  let physical = Math.max(1, Math.round(cpus.length / 2));
  if (process.platform === 'win32') {
    const n = parseInt(await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '(Get-CimInstance Win32_Processor | Measure-Object -Property NumberOfCores -Sum).Sum']), 10);
    if (n > 0) physical = n;
  }
  let gpus = process.platform === 'win32' ? await windowsGpus() : process.platform === 'linux' ? await linuxGpus() : [];
  const nv = await nvidiaInfo();
  for (const n of nv) {
    const g = gpus.find((x) => x.vendor === 'nvidia' && x.name.includes(n.name.replace(/^NVIDIA\s+/, ''))) || null;
    if (g) Object.assign(g, { vramBytes: n.vramBytes, vramUsedBytes: n.vramUsedBytes, computeCap: n.computeCap, driver: n.driver, integrated: false });
    else gpus.push({ name: n.name, vendor: 'nvidia', vramBytes: n.vramBytes, vramUsedBytes: n.vramUsedBytes, computeCap: n.computeCap, driver: n.driver, integrated: false });
  }
  if (process.platform === 'darwin' && process.arch === 'arm64') gpus = [{ name: 'Apple Silicon GPU', vendor: 'apple', vramBytes: os.totalmem(), integrated: true, driver: '' }];
  const disk = await diskFree(dataDir || os.homedir());
  return {
    detectedAt: new Date().toISOString(),
    os: { platform: process.platform, release: os.release(), arch: process.arch },
    cpu: { ...cpuFeatures(), logical: cpus.length, physical },
    ram: { totalBytes: os.totalmem(), freeBytes: os.freemem() },
    gpus,
    disk,
  };
}

// Which llama.cpp build fits this PC. Returns a key of engine.MANIFEST's per-platform builds.
function pickBackend(hw) {
  const p = hw.os.platform, a = hw.os.arch;
  if (p === 'darwin') return a === 'arm64' ? 'metal' : 'cpu';
  const dgpu = hw.gpus.filter((g) => !g.integrated).sort((x, y) => y.vramBytes - x.vramBytes)[0];
  if (dgpu && dgpu.vendor === 'nvidia' && p !== 'darwin') {
    const driverMajor = parseInt(String(dgpu.driver).split('.')[0], 10) || 0;
    // CUDA 13 builds need driver branch 580+; CUDA 12.4 builds lack Blackwell (compute 12.x) kernels.
    if (driverMajor >= 580) return 'cuda13';
    if ((dgpu.computeCap || 0) < 12 && driverMajor >= 551) return 'cuda12';
    return 'vulkan';
  }
  if (dgpu && ['amd', 'intel'].includes(dgpu.vendor)) return 'vulkan';
  if (hw.gpus.some((g) => g.integrated && ['amd', 'intel'].includes(g.vendor))) return 'vulkan';
  return 'cpu';
}

function bestGpu(hw) {
  return hw.gpus.filter((g) => !g.integrated).sort((x, y) => y.vramBytes - x.vramBytes)[0] || null;
}

// Hardware tier used to recommend models: tiny (<8 GB RAM), small, medium, large.
function tier(hw) {
  const ram = hw.ram.totalBytes / GB;
  const g = bestGpu(hw);
  const vram = g ? g.vramBytes / GB : 0;
  if (ram >= 30 && vram >= 11.5) return 'large';
  if (ram >= 15 || vram >= 6) return vram >= 5.5 || ram >= 24 ? 'medium' : 'small';
  if (ram >= 7.5) return 'small';
  return 'tiny';
}

const PROFILES = {
  performance: { label: 'Maximum Performance', threadShare: 1.0, ctx: 8192, batch: 2048, marginMiB: 512, idleMin: 30, gpu: true },
  balanced: { label: 'Balanced', threadShare: 0.75, ctx: 8192, batch: 1024, marginMiB: 1024, idleMin: 10, gpu: true },
  quality: { label: 'Maximum Quality', threadShare: 0.75, ctx: 16384, batch: 1024, marginMiB: 768, idleMin: 15, gpu: true },
  low: { label: 'Low Resource Usage', threadShare: 0.5, ctx: 4096, batch: 512, marginMiB: 2048, idleMin: 3, gpu: true },
  battery: { label: 'Battery Saver', threadShare: 0.35, ctx: 4096, batch: 256, marginMiB: 4096, idleMin: 2, gpu: false },
  custom: { label: 'Custom', threadShare: 0.75, ctx: 8192, batch: 1024, marginMiB: 1024, idleMin: 10, gpu: true },
};

// llama-server settings for one model on this PC. llama.cpp's own --fit places layers on the GPU
// and shrinks the context when memory is short; we set the margin it must leave free, the threads
// and an upper bound for the context. custom: user overrides (Custom profile).
function plan(hw, profileId, modelBytes, custom = {}) {
  const prof = PROFILES[profileId] || PROFILES.balanced;
  const physical = hw.cpu.physical || 1;
  // Leave at least one core free so the desktop stays responsive.
  const threads = Math.max(1, Math.min(physical - (physical > 2 ? 1 : 0), Math.round(physical * prof.threadShare)));
  const g = bestGpu(hw);
  const ramGB = hw.ram.totalBytes / GB;
  let ctx = prof.ctx;
  if (ramGB < 7.5) ctx = Math.min(ctx, 2048); else if (ramGB < 15) ctx = Math.min(ctx, 4096);
  const useGpu = prof.gpu && (g || hw.gpus.some((x) => x.integrated));
  const memAvail = hw.ram.totalBytes * 0.8 + (g ? g.vramBytes : 0);
  const out = {
    threads, ctx, batch: prof.batch, idleMinutes: prof.idleMin,
    gpuLayers: useGpu ? 'auto' : '0', fitTargetMiB: prof.marginMiB,
    fitsMemory: !modelBytes || modelBytes * 1.15 + 0.6 * GB <= memAvail,
    fitsGpu: !!(g && modelBytes && modelBytes * 1.1 + 0.6 * GB <= g.vramBytes),
  };
  if (profileId === 'custom') {
    if (Number.isInteger(custom.threads) && custom.threads > 0 && custom.threads <= 256) out.threads = custom.threads;
    if (Number.isInteger(custom.ctx) && custom.ctx >= 512 && custom.ctx <= 1048576) out.ctx = custom.ctx;
    if (Number.isInteger(custom.batch) && custom.batch >= 32 && custom.batch <= 8192) out.batch = custom.batch;
    if (Number.isInteger(custom.idleMinutes) && custom.idleMinutes >= 0 && custom.idleMinutes <= 1440) out.idleMinutes = custom.idleMinutes;
    if (/^(auto|all|\d{1,3})$/.test(String(custom.gpuLayers || ''))) out.gpuLayers = String(custom.gpuLayers);
  }
  return out;
}

// How many requests can run at once next to a model of modelBytes: each extra slot needs room for
// its own context (KV cache), so slots depend on the memory left after the weights.
function parallelSlots(hw, modelBytes) {
  if (!hw || !modelBytes) return 1;
  const g = bestGpu(hw);
  if (g && modelBytes * 1.1 + 0.6 * GB <= g.vramBytes) {
    const spare = g.vramBytes - modelBytes * 1.1 - 0.6 * GB;
    // Measured on an 8 GB RTX 5060 with a 6.5 GB model: 2 slots ran 1.4x faster; 3 pushed layers off the
    // GPU and became slower than 1. So extra slots need clear headroom.
    return spare > 3.5 * GB ? 4 : spare > 2 * GB ? 3 : spare > 0.5 * GB ? 2 : 1;
  }
  // A model split between GPU and CPU: extra slots would take GPU memory from the model's layers
  // (measured: a 21 GB MoE model fell from ~30 to ~4 tok/s with 3 slots). Keep one.
  if (g) return 1;
  const spare = hw.ram.totalBytes * 0.8 - modelBytes * 1.15;
  return spare > 10 * GB ? 2 : 1;
}

module.exports = { detect, pickBackend, tier, plan, bestGpu, parallelSlots, PROFILES, vendorOf, _test: { GB } };
