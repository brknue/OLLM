// Read aloud: one reader for the whole app. Speaks sentence by sentence (fast start, no length limit,
// no Chromium cut-off after ~15 s), can be stopped, and picks a voice for the text's language:
// the local Kokoro voice for English when installed, otherwise a matching Windows voice.
import { api } from './ui.js';

let current = null; // { stop(), done: Promise, button }

// Markdown and chat markup to plain speakable text.
export function speakable(text) {
  return String(text || '')
    .replace(/<think>[\s\S]*?<\/think>/g, ' ')
    .replace(/<details>[\s\S]*?<\/details>/g, ' ')
    .replace(/```[\s\S]*?```/g, ' (code block) ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\((?:https?|file|mailto):[^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' (link) ')
    .replace(/^\s*\|?\s*:?-{3,}.*$/gm, ' ')
    .replace(/^[ \t]*\|(.*?)\|?[ \t]*$/gm, (_, row) => row.split('|').map((c) => c.trim()).filter(Boolean).join(', ') + '.')
    .replace(/\|/g, ', ')
    .replace(/^\s{0,3}#{1,6}\s*/gm, '')
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, '')
    .replace(/(\*\*|__|\*|_|~~|`)/g, '')
    .replace(/^>\s?/gm, '')
    .replace(/\[\d+\]/g, '')
    .replace(/\s+\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

// Sentence-sized pieces (at most ~280 characters, split at a sentence, line or comma).
export function chunks(text, max = 280) {
  const out = [];
  for (const para of speakable(text).split(/\n+/)) {
    let rest = para.trim();
    while (rest.length > max) {
      const head = rest.slice(0, max);
      let cut = Math.max(head.lastIndexOf('. '), head.lastIndexOf('! '), head.lastIndexOf('? '), head.lastIndexOf('; '));
      if (cut < max * 0.4) cut = head.lastIndexOf(', ');
      if (cut < max * 0.4) cut = head.lastIndexOf(' ');
      if (cut < 1) cut = max - 1;
      out.push(rest.slice(0, cut + 1).trim()); rest = rest.slice(cut + 1).trim();
    }
    if (/\w/.test(rest)) out.push(rest);
  }
  return out;
}

// Rough language guess from common words; English unless another language clearly wins.
const WORDS = {
  de: ['der', 'die', 'und', 'ist', 'nicht', 'das', 'ich', 'mit', 'sie', 'ein', 'eine', 'auf', 'für', 'auch', 'wird', 'sind', 'oder', 'wie'],
  tr: ['ve', 'bir', 'bu', 'için', 'ile', 'da', 'de', 'çok', 'olarak', 'daha', 'ama', 'gibi', 'ne', 'var', 'olan', 'değil'],
  fr: ['le', 'la', 'les', 'et', 'est', 'des', 'une', 'pour', 'dans', 'que', 'pas', 'qui', 'sur', 'avec', 'sont'],
  es: ['el', 'la', 'los', 'las', 'y', 'es', 'que', 'una', 'para', 'por', 'con', 'del', 'como', 'pero', 'son'],
  it: ['il', 'che', 'di', 'e', 'la', 'per', 'non', 'una', 'sono', 'con', 'della', 'come', 'anche'],
  nl: ['de', 'het', 'een', 'en', 'is', 'niet', 'van', 'dat', 'voor', 'met', 'zijn', 'ook', 'maar'],
  en: ['the', 'and', 'is', 'to', 'of', 'a', 'in', 'that', 'it', 'for', 'you', 'with', 'are', 'this', 'not', 'be', 'or'],
};
const LANG_NAMES = { de: 'German', tr: 'Turkish', fr: 'French', es: 'Spanish', it: 'Italian', nl: 'Dutch', zh: 'Chinese', en: 'English' };
export function guessLang(text) {
  const words = String(text || '').toLowerCase().match(/\p{L}+/gu) || [];
  if (!words.length) return 'en';
  if (/[一-鿿]/.test(text)) return 'zh';
  const score = {};
  for (const [lang, list] of Object.entries(WORDS)) { const set = new Set(list); score[lang] = words.filter((w) => set.has(w)).length; }
  const best = Object.entries(score).sort((a, b) => b[1] - a[1])[0];
  return best[1] > score.en * 1.3 && best[1] >= 2 ? best[0] : 'en';
}

function voicesReady() {
  const v = speechSynthesis.getVoices();
  if (v.length) return Promise.resolve(v);
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(speechSynthesis.getVoices()), 1500);
    speechSynthesis.addEventListener('voiceschanged', () => { clearTimeout(t); resolve(speechSynthesis.getVoices()); }, { once: true });
  });
}

function playBytes(bytes, state) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
  const a = new Audio(url);
  state.audio = a;
  return new Promise((resolve) => { const done = () => { URL.revokeObjectURL(url); state.audio = null; resolve(); }; a.onended = done; a.onerror = done; a.play().catch(done); });
}

function setButton(btn, on) {
  if (!btn) return;
  btn.classList.toggle('on', on);
  btn.title = on ? 'Stop reading' : 'Read aloud';
  btn.setAttribute('aria-label', btn.title);
}

export function stopReading() {
  if (!current) return;
  const c = current; current = null;
  c.stopped = true;
  if (c.audio) { c.audio.pause(); c.audio.src = ''; }
  speechSynthesis.cancel();
  setButton(c.button, false);
  c.finish();
}
export const isReading = (button) => !!current && (!button || current.button === button);

// Reads text aloud; resolves when finished or stopped. With a button, a second click stops it.
export async function readAloud(text, { button = null, onError = () => {} } = {}) {
  if (button && isReading(button)) { stopReading(); return; }
  stopReading();
  const parts = chunks(text);
  if (!parts.length) return;
  let finish;
  const state = { stopped: false, audio: null, button, finish: () => finish && finish() };
  const done = new Promise((r) => { finish = r; });
  current = state;
  setButton(button, true);
  const lang = guessLang(text);
  (async () => {
    const st = await api['speech:status']().catch(() => null);
    let kokoro = !!(st && st.available && (st.components || []).some((c) => c.id === 'kokoro' && c.installed)) && (lang === 'en' || lang === 'zh');
    if (kokoro) {
      // Synthesis of the next piece runs while the current one plays.
      let next = api['speech:speak'](parts[0]);
      for (let i = 0; i < parts.length && !state.stopped; i++) {
        const wav = await next.catch((e) => { onError(e); return null; });
        if (state.stopped) break;
        next = i + 1 < parts.length ? api['speech:speak'](parts[i + 1]) : null;
        if (!wav) { if (i === 0) { kokoro = false; break; } continue; } // Kokoro failed: the Windows voice takes over
        await playBytes(wav, state);
      }
      if (next) next.catch(() => {});
    }
    if (!kokoro && !state.stopped) {
      const voices = await voicesReady();
      const voice = voices.find((v) => v.lang.toLowerCase().startsWith(lang) && v.localService) || voices.find((v) => v.lang.toLowerCase().startsWith(lang)) || null;
      if (!voices.length) onError(new Error('No Windows voice is installed. Add one in Windows Settings > Time & language > Speech.'));
      else if (!voice && lang !== 'en') onError(new Error(`No ${LANG_NAMES[lang] || lang} voice is installed in Windows, so another voice reads it. Add one in Windows Settings > Time & language > Speech.`));
      for (const p of parts) {
        if (state.stopped) break;
        await new Promise((resolve) => {
          const u = new SpeechSynthesisUtterance(p);
          if (voice) { u.voice = voice; u.lang = voice.lang; }
          u.onend = resolve; u.onerror = resolve;
          speechSynthesis.speak(u);
        });
      }
    }
  })().catch(onError).finally(() => { if (current === state) { current = null; setButton(button, false); } finish(); });
  return done;
}
