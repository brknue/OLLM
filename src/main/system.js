'use strict';
// PC-level controls (Windows): Focus mode, PC optimization, Pause and the ultra panic wipe.
// Nothing here closes another program or changes system files: Focus lowers other programs'
// CPU priority and restores it exactly; Optimize only touches settings it can undo.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

// Programs that keep full speed in Focus mode: OLLM's own engines and the AI tools the user
// asked to keep working (Codex, ChatGPT, Claude, Claude Code), plus the shell that draws the desktop.
const ALLOW = /^(ollm|llama-server|llama-[\w-]+|sd-cli|sd|whisper-cli|crispasr|deep-filter|rife-ncnn-vulkan|moss-tts[\w-]*|kiwix-serve|acestep[\w-]*|trellis[\w-]*|ace-[\w-]+|ollama|ollama app|codex|chatgpt|claude|node|python|pythonw|uv|blender|comfyui|soffice|qdrant)(\.exe)?$/i;
// Never touched: Windows itself and security software.
const PROTECTED = /^(system|idle|registry|smss|csrss|wininit|winlogon|services|lsass|lsaiso|svchost|dwm|explorer|fontdrvhost|sihost|ctfmon|audiodg|conhost|runtimebroker|shellexperiencehost|startmenuexperiencehost|searchhost|searchapp|textinputhost|taskmgr|msmpeng|nissrv|securityhealthservice|securityhealthsystray|smartscreen|memcompression|dllhost|wudfhost|powershell|pwsh|openconsole|windowsterminal|applicationframehost|lockapp|userinit|spoolsv|wmiprvse|mpdefendercoreservice)(\.exe)?$/i;

const HIGH_PERF = '8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c';
const ULTIMATE = 'e9a42b02-d5df-448d-aa00-03f14749eb61';

function ps(script, timeout = 60000) {
  return new Promise((resolve, reject) => {
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', '-'], { windowsHide: true });
    let out = '', err = '';
    const t = setTimeout(() => { try { p.kill(); } catch { /* ignore */ } reject(new Error('Timed out')); }, timeout);
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => { clearTimeout(t); reject(e); });
    p.on('close', (code) => { clearTimeout(t); if (code === 0) resolve(out.trim()); else reject(new Error(err.trim() || 'PowerShell exited ' + code)); });
    p.stdin.end(script);
  });
}
const psJson = (v) => "'" + JSON.stringify(v).replace(/'/g, "''") + "'";

// Which processes Focus mode raises and lowers. procs: [{ pid, ppid, name, session }]
function focusPlan(procs, ownPid) {
  const own = procs.find((p) => p.pid === ownPid);
  const session = own ? own.session : null;
  const kids = new Set([ownPid]);
  for (let grew = true; grew;) { grew = false; for (const p of procs) if (!kids.has(p.pid) && kids.has(p.ppid)) { kids.add(p.pid); grew = true; } }
  const raise = [], lower = [];
  for (const p of procs) {
    if (!p.name || p.session === 0 || (session !== null && p.session !== session) || PROTECTED.test(p.name)) continue;
    if (kids.has(p.pid) || ALLOW.test(p.name)) raise.push(p.pid);
    else lower.push(p.pid);
  }
  return { raise, lower };
}

// Ultra focus: which processes in this Windows session are frozen. Kept running: OLLM and everything
// it started, the AI apps (Codex, ChatGPT, Claude, Claude Code) and everything they started,
// Windows itself, and drivers for screen, sound and input devices.
const ULTRA_KEEP = /^(nv|nvidia|igfx|intel|amd|radeon|rtk|realtek|nahimic|waves|syn|etd|elan|logi|razer|wacom|corsair|steelseries|tabtip|shellhost|widgets|textinputhost|ctfmon|rundll32|sppsvc|securityhealth|smartscreen|lsaiso|fontdrvhost|sihost|winlogon)/i;
const AI_APPS = /^(codex|chatgpt|claude|ollama|ollama app)(\.exe)?$/i;
function ultraPlan(procs, ownPid) {
  const own = procs.find((p) => p.pid === ownPid);
  const session = own ? own.session : null;
  const keep = new Set([ownPid]);
  for (const p of procs) if (AI_APPS.test(p.name)) keep.add(p.pid);
  for (let grew = true; grew;) { grew = false; for (const p of procs) if (!keep.has(p.pid) && keep.has(p.ppid)) { keep.add(p.pid); grew = true; } }
  const freeze = [];
  for (const p of procs) {
    if (!p.name || p.session === 0 || (session !== null && p.session !== session) || keep.has(p.pid) || PROTECTED.test(p.name) || ULTRA_KEEP.test(p.name)) continue;
    freeze.push(p.pid);
  }
  return { freeze, keep: [...keep] };
}

// Folders the ultra panic deletes. Only folders that are clearly OLLM's own are ever listed.
// Folders OLLM makes outside its data folder get this marker, so a wipe never deletes a user's own folder of the same name.
const OWN_MARK = '.made-by-ollm';
function markOwnFolder(dir) {
  const fresh = !fs.existsSync(dir);
  fs.mkdirSync(dir, { recursive: true });
  // Adopt an existing folder only if it does not look like a user's project.
  if (fresh || !['.git', 'package.json', '.made-by-user'].some((f) => fs.existsSync(path.join(dir, f)))) { try { fs.writeFileSync(path.join(dir, OWN_MARK), 'Created by OLLM. Ultra panic deletes this folder.\n'); } catch { /* read-only */ } }
}
function wipeTargets({ dataDir, exePath, packaged, localAppData, tmp, extra = [] }) {
  const own = (p) => {
    if (!p) return false;
    const r = path.resolve(p);
    return path.parse(r).root !== r && /ollm/i.test(path.basename(r)) && r.split(path.sep).length >= 3;
  };
  const dirs = [dataDir, ...extra.filter((d) => d && fs.existsSync(path.join(d, OWN_MARK)))];
  if (packaged) {
    dirs.push(path.dirname(exePath));
    if (localAppData) dirs.push(path.join(localAppData, 'ollm-updater'));
  }
  if (tmp) { try { for (const e of fs.readdirSync(tmp)) if (/^ollm-/i.test(e)) dirs.push(path.join(tmp, e)); } catch { /* ignore */ } }
  return [...new Set(dirs.filter(own).map((d) => path.resolve(d)))];
}

class SystemControl {
  constructor({ dir, log, ownPid = process.pid, exePath = process.execPath, packaged = false, run = ps }) {
    Object.assign(this, { dir, log, ownPid, exePath, packaged, run });
    this.stateFile = path.join(dir, 'system-state.json');
    this.focusTimer = null;
  }

  _state() { try { return JSON.parse(fs.readFileSync(this.stateFile, 'utf8')); } catch { return {}; } }
  _saveState(s) { fs.writeFileSync(this.stateFile, JSON.stringify(s)); }
  status() { const s = this._state(); return { focus: !!s.focus, ultra: !!s.ultra, optimized: !!s.optimized, platform: process.platform }; }
  _win() { if (process.platform !== 'win32') throw new Error('Available on Windows only'); }

  async _procs() {
    const out = await this.run("Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,SessionId | ConvertTo-Json -Compress");
    return (JSON.parse(out || '[]') || []).map((p) => ({ pid: p.ProcessId, ppid: p.ParentProcessId, name: String(p.Name || ''), session: p.SessionId }));
  }

  async _powerPlan(target) {
    const cur = /([0-9a-f-]{36})/i.exec(await this.run('powercfg /getactivescheme')) || [];
    const list = await this.run('powercfg /list');
    const pick = target || (list.includes(ULTIMATE) ? ULTIMATE : list.includes(HIGH_PERF) ? HIGH_PERF : null);
    if (pick && pick !== cur[1]) await this.run('powercfg /setactive ' + pick);
    return { previous: cur[1] || null, now: pick || cur[1] || null, changed: !!pick && pick !== cur[1] };
  }

  // Focus mode: every other program in this Windows session drops to Idle CPU priority (it keeps
  // running, so nothing is lost); OLLM and the allowed AI tools go to High; maximum performance power plan.
  async focusOn() {
    this._win();
    const s = this._state();
    if (s.focus) return this.status();
    const plan = focusPlan(await this._procs(), this.ownPid);
    const changed = JSON.parse(await this.run(`
$plan = ${psJson(plan)} | ConvertFrom-Json
$done = @()
foreach ($id in $plan.lower) { try { $p = Get-Process -Id $id -ErrorAction Stop; $prev = [string]$p.PriorityClass; if ($prev -ne 'Idle') { $p.PriorityClass = 'Idle'; $done += @{ pid = $id; name = $p.ProcessName; prev = $prev } } } catch {} }
foreach ($id in $plan.raise) { try { $p = Get-Process -Id $id -ErrorAction Stop; $prev = [string]$p.PriorityClass; if ($prev -eq 'Normal' -or $prev -eq 'BelowNormal' -or $prev -eq 'Idle') { $p.PriorityClass = 'High'; $done += @{ pid = $id; name = $p.ProcessName; prev = $prev } } } catch {} }
ConvertTo-Json -Compress -InputObject @($done)`, 120000) || '[]');
    let power = { previous: null, changed: false };
    try { power = await this._powerPlan(); } catch (e) { this.log.add('system', 'Focus mode: power plan unchanged (' + e.message + ')'); }
    this._saveState({ ...s, focus: { at: Date.now(), changed, power: power.changed ? power.previous : null } });
    this.log.add('system', `Focus mode on: ${plan.lower.length} other programs lowered to idle priority, ${plan.raise.length} AI programs raised${power.changed ? ', maximum performance power plan' : ''}`);
    // Programs started later are lowered too, while Focus mode stays on.
    clearInterval(this.focusTimer);
    this.focusTimer = setInterval(() => this._refocus().catch(() => {}), 60000);
    return { ...this.status(), lowered: plan.lower.length, raised: plan.raise.length };
  }

  async _refocus() {
    const s = this._state();
    if (!s.focus) return clearInterval(this.focusTimer);
    const known = new Set(s.focus.changed.map((c) => c.pid));
    const plan = focusPlan(await this._procs(), this.ownPid);
    const fresh = plan.lower.filter((p) => !known.has(p));
    if (!fresh.length) return;
    const more = JSON.parse(await this.run(`
$ids = ${psJson(fresh)} | ConvertFrom-Json; $done = @()
foreach ($id in $ids) { try { $p = Get-Process -Id $id -ErrorAction Stop; $prev = [string]$p.PriorityClass; if ($prev -ne 'Idle') { $p.PriorityClass = 'Idle'; $done += @{ pid = $id; name = $p.ProcessName; prev = $prev } } } catch {} }
ConvertTo-Json -Compress -InputObject @($done)`) || '[]');
    s.focus.changed.push(...more);
    this._saveState(s);
  }

  async focusOff() {
    clearInterval(this.focusTimer); this.focusTimer = null;
    const s = this._state();
    if (!s.focus) return this.status();
    await this.run(`
$list = ${psJson(s.focus.changed)} | ConvertFrom-Json
foreach ($c in $list) { try { $p = Get-Process -Id $c.pid -ErrorAction Stop; if ($p.ProcessName -eq $c.name) { $p.PriorityClass = $c.prev } } catch {} }
exit 0`, 120000).catch((e) => this.log.add('error', 'Focus mode restore: ' + e.message));
    if (s.focus.power) await this._powerPlan(s.focus.power).catch(() => {});
    delete s.focus; this._saveState(s);
    this.log.add('system', 'Focus mode off: every program is back to its normal priority');
    return this.status();
  }

  // PC optimization: maximum performance power plan, OLLM on the fast GPU, old temporary files
  // removed, and a report of what slows the PC down. Undo restores the power plan and GPU setting.
  async optimize() {
    this._win();
    const s = this._state();
    const report = [];
    let power = { changed: false };
    try { power = await this._powerPlan(); report.push(power.changed ? 'Switched to the maximum performance power plan' : 'Power plan was already set for performance (or this PC has no high-performance plan)'); } catch (e) { report.push('Power plan unchanged: ' + e.message); }
    const exes = [this.exePath];
    try {
      await this.run(exes.map((e) => `reg add "HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences" /v "${e.replace(/"/g, '')}" /t REG_SZ /d "GpuPreference=2;" /f | Out-Null`).join('\n'));
      report.push('OLLM set to use the high-performance graphics card');
    } catch (e) { report.push('Graphics preference unchanged: ' + e.message); }
    const freed = cleanTemp(os.tmpdir(), 24 * 3600e3);
    report.push(`Removed ${freed.files} old temporary files (${(freed.bytes / 1e6).toFixed(0)} MB)`);
    try {
      const info = JSON.parse(await this.run(`
$os = Get-CimInstance Win32_OperatingSystem
$start = @(Get-CimInstance Win32_StartupCommand | Select-Object -ExpandProperty Name)
$top = Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 5 ProcessName, @{n='mb';e={[int]($_.WorkingSet64/1MB)}}
@{ freeMb = [int]($os.FreePhysicalMemory/1KB); totalMb = [int]($os.TotalVisibleMemorySize/1KB); startup = $start; top = @($top) } | ConvertTo-Json -Compress -Depth 3`));
      report.push(`Memory: ${info.freeMb} MB free of ${info.totalMb} MB`);
      if (info.startup && info.startup.length) report.push(`${info.startup.length} programs start with Windows (${info.startup.slice(0, 6).join(', ')}${info.startup.length > 6 ? '…' : ''}); turn off the ones you do not need in Task Manager > Startup apps`);
      if (info.top) report.push('Largest programs now: ' + info.top.map((t) => `${t.ProcessName} ${t.mb} MB`).join(', '));
    } catch { /* report is best effort */ }
    this._saveState({ ...s, optimized: { at: Date.now(), power: power.changed ? power.previous : (s.optimized && s.optimized.power) || null, gpu: exes } });
    this.log.add('system', 'PC optimized: ' + report.join('; '));
    return { ...this.status(), report };
  }

  async undoOptimize() {
    const s = this._state();
    if (!s.optimized) return this.status();
    if (s.optimized.power) await this._powerPlan(s.optimized.power).catch(() => {});
    for (const e of s.optimized.gpu || []) await this.run(`reg delete "HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences" /v "${e.replace(/"/g, '')}" /f | Out-Null`).catch(() => {});
    delete s.optimized; this._saveState(s);
    this.log.add('system', 'PC optimization undone');
    return this.status();
  }

  // Ultra focus on: freezes every other program (they keep their windows and data, using no CPU),
  // raises OLLM and the AI apps, switches to maximum performance and starts a watchdog that
  // unfreezes everything if OLLM ever exits without turning Ultra focus off.
  async ultraOn({ only } = {}) {
    this._win();
    const s = this._state();
    if (s.ultra) return { ...this.status(), ultra: true };
    let plan = ultraPlan(await this._procs(), this.ownPid);
    if (only) plan = { ...plan, freeze: plan.freeze.filter(only) }; // tests limit what is frozen
    const frozen = JSON.parse(await this.run(`
Add-Type -Namespace OLLM -Name Nt -MemberDefinition '[DllImport("ntdll.dll")] public static extern int NtSuspendProcess(IntPtr h); [DllImport("ntdll.dll")] public static extern int NtResumeProcess(IntPtr h);'
$done = @()
foreach ($id in (${psJson(plan.freeze)} | ConvertFrom-Json)) { try { $p = [Diagnostics.Process]::GetProcessById($id); if ([OLLM.Nt]::NtSuspendProcess($p.Handle) -eq 0) { $done += @{ pid = $id; name = $p.ProcessName } } } catch {} }
ConvertTo-Json -Compress -InputObject @($done)`, 120000) || '[]');
    s.ultra = { at: Date.now(), frozen };
    this._saveState(s);
    // Watchdog: a separate hidden PowerShell that waits for OLLM to exit, then unfreezes the list.
    const script = path.join(os.tmpdir(), `ollm-ultra-watchdog-${this.ownPid}-${Date.now()}.ps1`);
    fs.writeFileSync(script, `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -Namespace OLLM -Name Nt -MemberDefinition '[DllImport("ntdll.dll")] public static extern int NtResumeProcess(IntPtr h);'
Wait-Process -Id ${this.ownPid}
$st = Get-Content -Raw -LiteralPath '${this.stateFile.replace(/'/g, "''")}' | ConvertFrom-Json
foreach ($f in $st.ultra.frozen) { try { $p = [Diagnostics.Process]::GetProcessById($f.pid); if ($p.ProcessName -eq $f.name) { [void][OLLM.Nt]::NtResumeProcess($p.Handle) } } catch {} }
$st.PSObject.Properties.Remove('ultra'); $st | ConvertTo-Json -Compress | Set-Content -LiteralPath '${this.stateFile.replace(/'/g, "''")}'
Remove-Item -LiteralPath $PSCommandPath -Force
`);
    // Started through Windows' process service so it is not ended together with OLLM.
    const wpid = Number(await this.run(`(Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = 'powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "${script}"' }).ProcessId`).catch(() => 0));
    s.ultra.watchdog = wpid; s.ultra.script = script; this._saveState(s);
    if (!s.focus) await this.focusOn().catch(() => {});
    this.log.add('system', `Ultra focus on: ${frozen.length} programs frozen, only OLLM, the AI apps and Windows keep running`);
    return { ...this.status(), ultra: true, frozen: frozen.length };
  }

  async ultraOff() {
    const s = this._state();
    if (!s.ultra) return { ...this.status(), ultra: false };
    await this.run(`
Add-Type -Namespace OLLM -Name Nt -MemberDefinition '[DllImport("ntdll.dll")] public static extern int NtResumeProcess(IntPtr h);'
foreach ($f in (${psJson(s.ultra.frozen)} | ConvertFrom-Json)) { try { $p = [Diagnostics.Process]::GetProcessById($f.pid); if ($p.ProcessName -eq $f.name) { [void][OLLM.Nt]::NtResumeProcess($p.Handle) } } catch {} }
exit 0`, 120000).catch((e) => this.log.add('error', 'Ultra focus restore: ' + e.message));
    const n = s.ultra.frozen.length;
    const s2 = this._state(); delete s2.ultra; this._saveState(s2);
    if (s.ultra.watchdog) await this.run(`Stop-Process -Id ${Number(s.ultra.watchdog)} -Force -ErrorAction SilentlyContinue`).catch(() => {});
    if (s.ultra.script) fs.rmSync(s.ultra.script, { force: true });
    await this.focusOff().catch(() => {});
    this.log.add('system', `Ultra focus off: ${n} programs unfrozen, everything is back to normal`);
    return { ...this.status(), ultra: false };
  }

  // Pause: freezes OLLM's helper programs (engines, media tools) so they use no CPU or GPU time.
  async _childPids() {
    const procs = await this._procs();
    const self = path.basename(this.exePath).toLowerCase();
    const kids = new Set([this.ownPid]);
    for (let grew = true; grew;) { grew = false; for (const p of procs) if (!kids.has(p.pid) && kids.has(p.ppid)) { kids.add(p.pid); grew = true; } }
    return procs.filter((p) => p.pid !== this.ownPid && kids.has(p.pid) && p.name.toLowerCase() !== self && !/^(conhost|powershell|openconsole)\.exe$/i.test(p.name)).map((p) => p.pid);
  }
  async suspendChildren(resume = false) {
    if (process.platform !== 'win32') return 0;
    const ids = await this._childPids();
    if (!ids.length) return 0;
    const fn = resume ? 'NtResumeProcess' : 'NtSuspendProcess';
    await this.run(`
Add-Type -Namespace OLLM -Name Nt -MemberDefinition '[DllImport("ntdll.dll")] public static extern int NtSuspendProcess(IntPtr h); [DllImport("ntdll.dll")] public static extern int NtResumeProcess(IntPtr h);'
foreach ($id in (${psJson(ids)} | ConvertFrom-Json)) { try { $p = [Diagnostics.Process]::GetProcessById($id); [void][OLLM.Nt]::${fn}($p.Handle) } catch {} }
exit 0`);
    return ids.length;
  }

  // Ultra panic, step 2 (after the app stopped everything): a detached script waits for OLLM to
  // exit, runs the uninstaller silently and deletes every OLLM folder, then itself.
  // Clear OLLM: after OLLM exits, deletes its data folder except the kept downloads, then starts OLLM again.
  // Runs a cleanup script through Windows' process service, so it outlives OLLM (and any job object OLLM runs in).
  async _detached(script) {
    try { await this.run(`Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = 'powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "${script}"' } | Out-Null`); }
    catch { spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', script], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); }
  }
  async resetData({ keep = [], relaunch }) {
    const [exe, args, cwd] = relaunch;
    const q = (s) => String(s).replace(/'/g, "''");
    const script = path.join(os.tmpdir(), 'ollm-reset-' + Date.now() + '.ps1');
    fs.writeFileSync(script, `
$ErrorActionPreference = 'SilentlyContinue'
Wait-Process -Id ${this.ownPid} -Timeout 60
Get-Process | Where-Object { $_.Path -and $_.Path -eq '${q(exe)}' } | Wait-Process -Timeout 20
Get-Process | Where-Object { $_.Path -and $_.Path -like '${q(this.dir)}\\*' } | Stop-Process -Force
Start-Sleep -Milliseconds 500
$keep = ${psJson(keep)} | ConvertFrom-Json
Get-ChildItem -LiteralPath '${q(this.dir)}' -Force | Where-Object { $keep -notcontains $_.Name } | Remove-Item -Recurse -Force
Start-Process -FilePath '${q(exe)}' ${args.length ? `-ArgumentList ${args.map((a) => `'${q(a)}'`).join(',')} ` : ''}-WorkingDirectory '${q(cwd)}'
Remove-Item -LiteralPath $PSCommandPath -Force
`);
    if (process.platform === 'win32') await this._detached(script);
    return { script };
  }
  async ultraWipe({ extra = [] } = {}) {
    const targets = wipeTargets({ dataDir: this.dir, exePath: this.exePath, packaged: this.packaged, localAppData: process.env.LOCALAPPDATA, tmp: os.tmpdir(), extra });
    this.log && this.log.add('security', 'Ultra panic wipe: ' + targets.join(', '));
    if (process.platform !== 'win32') {
      for (const d of targets) fs.rmSync(d, { recursive: true, force: true });
      return { targets, deferred: false };
    }
    const uninstaller = path.join(path.dirname(this.exePath), 'Uninstall OLLM.exe');
    const script = path.join(os.tmpdir(), 'ollm-wipe-' + Date.now() + '.ps1');
    fs.writeFileSync(script, `
$ErrorActionPreference = 'SilentlyContinue'
Wait-Process -Id ${this.ownPid} -Timeout 60
Get-Process | Where-Object { $_.Path -and ($_.Path -like '${path.dirname(this.exePath).replace(/'/g, "''")}*' -or $_.Path -like '${this.dir.replace(/'/g, "''")}\\*') } | Stop-Process -Force
if (${this.packaged ? '$true' : '$false'} -and (Test-Path -LiteralPath '${uninstaller.replace(/'/g, "''")}')) { Start-Process -FilePath '${uninstaller.replace(/'/g, "''")}' -ArgumentList '/S' -Wait }
foreach ($d in (${psJson(targets)} | ConvertFrom-Json)) { Remove-Item -LiteralPath $d -Recurse -Force }
reg delete "HKCU\\Software\\Microsoft\\DirectX\\UserGpuPreferences" /v "${this.exePath.replace(/"/g, '')}" /f | Out-Null
foreach ($l in @("$([Environment]::GetFolderPath('Desktop'))\\OLLM.lnk", "$env:APPDATA\\Microsoft\\Windows\\Start Menu\\Programs\\OLLM.lnk")) { Remove-Item -LiteralPath $l -Force }
Remove-Item -LiteralPath $PSCommandPath -Force
`);
    await this._detached(script);
    return { targets, deferred: true };
  }
}

// Deletes files in dir older than maxAge (ms), skipping anything in use. Returns { files, bytes }.
function cleanTemp(dir, maxAge) {
  let files = 0, bytes = 0;
  const now = Date.now();
  const walk = (d, depth) => {
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(d, e.name);
      try {
        if (e.isSymbolicLink()) continue;
        if (e.isDirectory()) {
          if (depth < 6) walk(p, depth + 1);
          // Only old, now-empty folders go: a fresh empty folder may belong to a program that is running.
          try { if (now - fs.statSync(p).mtimeMs >= maxAge) fs.rmdirSync(p); } catch { /* not empty or in use */ }
          continue;
        }
        const st = fs.statSync(p);
        if (now - st.mtimeMs < maxAge) continue;
        fs.unlinkSync(p); files++; bytes += st.size;
      } catch { /* in use */ }
    }
  };
  walk(dir, 0);
  return { files, bytes };
}

module.exports = { SystemControl, focusPlan, ultraPlan, wipeTargets, markOwnFolder, cleanTemp, ALLOW, PROTECTED };
