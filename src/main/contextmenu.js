'use strict';
// Right-click menu for text fields, selections, links and images (with spelling suggestions), in the app
// and in browser tabs. p: Electron's context-menu params. Returns an Electron menu template.
function contextMenuTemplate(p, { browser = false, canBack = false, canForward = false } = {}, act = {}) {
  const t = [];
  const sep = () => { if (t.length && t[t.length - 1].type !== 'separator') t.push({ type: 'separator' }); };
  if (p.misspelledWord) {
    const sug = (p.dictionarySuggestions || []).slice(0, 5);
    for (const s of sug) t.push({ label: s, click: () => act.spell(s) });
    if (!sug.length) t.push({ label: 'No spelling suggestions', enabled: false });
    t.push({ label: 'Add to dictionary', click: () => act.addWord(p.misspelledWord) });
    sep();
  }
  if (p.linkURL && /^(https?|mailto):/i.test(p.linkURL)) {
    t.push({ label: browser ? 'Open link in new tab' : 'Open link', click: () => act.openLink(p.linkURL) });
    t.push({ label: 'Copy link address', click: () => act.copyText(p.linkURL) });
    sep();
  }
  if (p.mediaType === 'image' && p.srcURL) {
    t.push({ label: 'Copy image', click: () => act.copyImage() }, { label: 'Save image as...', click: () => act.saveImage(p.srcURL) });
    sep();
  }
  const ef = p.editFlags || {};
  const q = String(p.selectionText || '').trim();
  if (p.isEditable) {
    t.push({ role: 'undo', enabled: !!ef.canUndo }, { role: 'redo', enabled: !!ef.canRedo });
    sep();
    t.push({ role: 'cut', enabled: !!ef.canCut }, { role: 'copy', enabled: !!ef.canCopy }, { role: 'paste', enabled: !!ef.canPaste }, { role: 'pasteAndMatchStyle', label: 'Paste as plain text', enabled: !!ef.canPaste });
    sep();
    t.push({ role: 'selectAll', label: 'Select all' });
  } else if (q) {
    const short = (q.length > 30 ? q.slice(0, 30) + '...' : q).replace(/\s+/g, ' ');
    t.push({ role: 'copy' });
    t.push({ label: 'Ask OLLM about this', click: () => act.ask(q.slice(0, 8000)) });
    t.push({ label: 'Search the web for "' + short + '"', click: () => act.search(q.slice(0, 300)) });
    t.push({ label: 'Read aloud', click: () => act.read(q.slice(0, 20000)) });
  }
  if (browser) {
    sep();
    t.push({ label: 'Back', enabled: canBack, click: () => act.back() }, { label: 'Forward', enabled: canForward, click: () => act.forward() }, { label: 'Reload', click: () => act.reload() });
  }
  while (t.length && t[t.length - 1].type === 'separator') t.pop();
  while (t.length && t[0].type === 'separator') t.shift();
  return t;
}
module.exports = { contextMenuTemplate };
