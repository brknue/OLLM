'use strict';
// Lets an agent see and use the PC (Windows): screenshots, mouse clicks, typing, keys and scrolling.
// Only used while "Control PC" is on in a chat (confirmed once per session in a native dialog).
// Coordinates are in the screenshot the agent saw; they are scaled to the real screen here.

const { spawn } = require('child_process');

const HEADER = `
Add-Type -Namespace OLLM -Name Pc -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
[DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
[DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, int data, System.UIntPtr extra);
'@
[void][OLLM.Pc]::SetProcessDPIAware()
Add-Type -AssemblyName System.Windows.Forms
`;

function ps(script) {
  return new Promise((resolve, reject) => {
    const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', '-'], { windowsHide: true });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err.trim().split('\n').slice(-1)[0] || 'Input failed'))));
    p.stdin.end(HEADER + script);
  });
}

// SendKeys syntax for "ctrl+shift+s", "enter", "alt+f4" and so on.
const KEYS = { enter: '{ENTER}', return: '{ENTER}', tab: '{TAB}', esc: '{ESC}', escape: '{ESC}', backspace: '{BACKSPACE}', delete: '{DELETE}', del: '{DELETE}', up: '{UP}', down: '{DOWN}', left: '{LEFT}', right: '{RIGHT}',
  home: '{HOME}', end: '{END}', pageup: '{PGUP}', pagedown: '{PGDN}', space: ' ', insert: '{INSERT}', ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => ['f' + (i + 1), `{F${i + 1}}`])) };
function toSendKeys(combo) {
  const parts = String(combo).toLowerCase().split('+').map((s) => s.trim()).filter(Boolean);
  let mods = '', key = '';
  for (const p of parts) {
    if (p === 'ctrl' || p === 'control') mods += '^';
    else if (p === 'shift') mods += '+';
    else if (p === 'alt') mods += '%';
    else if (p === 'win' || p === 'windows' || p === 'meta') throw new Error('The Windows key cannot be pressed by the agent');
    else key = KEYS[p] || (p.length === 1 ? p.replace(/[+^%~(){}[\]]/g, (c) => `{${c}}`) : null);
  }
  if (!key) throw new Error('Unknown key: ' + combo);
  return mods + key;
}
const escText = (t) => String(t).replace(/[+^%~(){}[\]]/g, (c) => `{${c}}`).replace(/\r?\n/g, '{ENTER}');
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";

class PcControl {
  // capture(): Promise<{ dataUrl, width, height, screenWidth, screenHeight }> (from the main process)
  constructor({ capture, log }) { this.capture = capture; this.log = log; this.last = null; }

  async screenshot() {
    const s = await this.capture();
    this.last = s;
    return s;
  }
  _scale(x, y) {
    const s = this.last;
    if (!s) throw new Error('Take a screenshot first (screen_view) so coordinates match the screen');
    const sx = Math.round((Number(x) / s.width) * s.screenWidth), sy = Math.round((Number(y) / s.height) * s.screenHeight);
    if (!Number.isFinite(sx) || !Number.isFinite(sy) || sx < 0 || sy < 0 || sx > s.screenWidth || sy > s.screenHeight) throw new Error('Point is outside the screen');
    return [sx, sy];
  }
  async click(x, y, { button = 'left', double = false } = {}) {
    const [sx, sy] = this._scale(x, y);
    const [down, up] = button === 'right' ? [0x0008, 0x0010] : button === 'middle' ? [0x0020, 0x0040] : [0x0002, 0x0004];
    const once = `[OLLM.Pc]::mouse_event(${down},0,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 40; [OLLM.Pc]::mouse_event(${up},0,0,0,[UIntPtr]::Zero)`;
    await ps(`[void][OLLM.Pc]::SetCursorPos(${sx},${sy}); Start-Sleep -Milliseconds 60; ${once}${double ? `; Start-Sleep -Milliseconds 80; ${once}` : ''}`);
    this.log.add('agent', `PC control: ${double ? 'double-' : ''}${button} click at ${sx},${sy}`);
    return `Clicked at ${x},${y}`;
  }
  async move(x, y) { const [sx, sy] = this._scale(x, y); await ps(`[void][OLLM.Pc]::SetCursorPos(${sx},${sy})`); return `Moved to ${x},${y}`; }
  async scroll(x, y, amount) {
    const [sx, sy] = this._scale(x, y);
    const clicks = Math.max(-30, Math.min(30, Math.round(Number(amount) || -3)));
    await ps(`[void][OLLM.Pc]::SetCursorPos(${sx},${sy}); [OLLM.Pc]::mouse_event(0x0800,0,0,${clicks * 120},[UIntPtr]::Zero)`);
    return `Scrolled ${clicks > 0 ? 'up' : 'down'} ${Math.abs(clicks)}`;
  }
  async type(text) {
    const t = String(text).slice(0, 4000);
    await ps(`[System.Windows.Forms.SendKeys]::SendWait(${q(escText(t))})`);
    this.log.add('agent', `PC control: typed ${t.length} characters`);
    return `Typed ${t.length} characters`;
  }
  async keys(combo) {
    const k = toSendKeys(combo);
    await ps(`[System.Windows.Forms.SendKeys]::SendWait(${q(k)})`);
    this.log.add('agent', 'PC control: pressed ' + combo);
    return 'Pressed ' + combo;
  }
}

module.exports = { PcControl, toSendKeys, escText };
