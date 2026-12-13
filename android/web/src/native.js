// Bridge to the Android shell (window.OLLMNative, see MainActivity.java). In a normal browser
// (development) the same functions fall back to web APIs, so the interface can be tested on a PC.
const N = window.OLLMNative || null;
const call = (fn, ...a) => { try { return N && typeof N[fn] === 'function' ? N[fn](...a) : undefined; } catch { return undefined; } };

export const native = {
  isApp: !!N,
  version: () => call('version') || 'dev',
  // Real RAM of the phone in bytes (navigator.deviceMemory is rounded and capped at 8 GB).
  memory() {
    const j = call('memory');
    if (j) { try { return JSON.parse(j); } catch { /* fall through */ } }
    return { total: (navigator.deviceMemory || 4) * 2 ** 30, avail: null };
  },
  cores: () => navigator.hardwareConcurrency || 4,
  isNight() { const v = call('isNight'); return v === undefined ? matchMedia('(prefers-color-scheme: dark)').matches : !!v; },
  speak(text, lang) {
    if (N) return call('speak', String(text), String(lang || ''));
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(String(text));
    if (lang) u.lang = lang;
    u.onend = u.onerror = () => window.dispatchEvent(new Event('ollm-tts-done'));
    speechSynthesis.speak(u);
  },
  stopSpeaking() { if (N) call('stopSpeaking'); else speechSynthesis.cancel(); },
  share(text) { if (N) return call('share', String(text)); if (navigator.share) navigator.share({ text: String(text) }).catch(() => {}); },
  copy(text) { if (N) return call('copy', String(text)); return navigator.clipboard.writeText(String(text)); },
  keepAwake(on) { call('keepAwake', !!on); },
  setTheme(dark, color) { call('setTheme', !!dark, String(color || '')); },
  openUrl(u) { if (N) call('openUrl', String(u)); else window.open(u, '_blank', 'noopener'); },
  vibrate(ms) { if (N) call('vibrate', ms | 0); else if (navigator.vibrate) navigator.vibrate(ms); },
};
