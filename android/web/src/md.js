// Small, safe Markdown renderer for answers: everything is escaped first, then code blocks, inline
// code, headings, lists, quotes, bold, italics, tables and https links are formatted.
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// LaTeX that models like to write ($x + 1$, \\frac{a}{b}, \\times) shown as readable text.
const TEX = { '\\times': '×', '\\cdot': '·', '\\div': '÷', '\\pm': '±', '\\le': '≤', '\\ge': '≥', '\\neq': '≠', '\\approx': '≈', '\\infty': '∞', '\\pi': 'π', '\\rightarrow': '→', '\\to': '→', '\\degree': '°', '\\circ': '°', '\\%': '%', '\\$': '$', '\\,': ' ', '\\;': ' ', '\\quad': '  ', '\\left': '', '\\right': '', '\\text': '', '\\mathrm': '', '\\boxed': '' };
function tex(m) {
  let t = m.replace(/\\(?:d|t)?frac\{([^{}]*)\}\{([^{}]*)\}/g, '($1)/($2)').replace(/\\sqrt\{([^{}]*)\}/g, '√($1)').replace(/\^\{([^{}]*)\}/g, '^$1');
  for (const [k, v] of Object.entries(TEX).sort((x, y) => y[0].length - x[0].length)) t = t.split(k).join(v); // longest first: \\left before \\le
  return '<span class="math">' + t.replace(/[{}]/g, '') + '</span>';
}
function inline(s) {
  return s
    .replace(/\$\$([^$]+)\$\$/g, (_, m) => tex(m))
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, m) => tex(m))
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, m) => tex(m))
    .replace(/\$(?=\S)([^$\n]+?)(?<=\S)\$(?!\d)/g, (_, m) => tex(m)) // not prices like $1.10 and $1.00
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https:\/\/[^)\s"]+)\)/g, '<a href="$2" data-link>$1</a>')
    .replace(/(^|\s)(https:\/\/[^\s<]+)/g, '$1<a href="$2" data-link>$2</a>');
}
export function markdown(src) {
  const blocks = [];
  let text = String(src || '').replace(/```(\w*)\n?([\s\S]*?)(```|$)/g, (_, lang, code) => { blocks.push('<pre><code>' + esc(code.replace(/\n$/, '')) + '</code></pre>'); return '\u0000' + (blocks.length - 1) + '\u0000'; });
  const out = [];
  let list = null, para = [], table = null;
  const flush = () => {
    if (para.length) { out.push('<p>' + inline(para.join('<br>')) + '</p>'); para = []; }
    if (list) { out.push(`<${list.tag}>` + list.items.map((i) => '<li>' + inline(i) + '</li>').join('') + `</${list.tag}>`); list = null; }
    if (table) { out.push('<div class="tbl"><table>' + table.map((r, i) => '<tr>' + r.map((c) => (i ? '<td>' : '<th>') + inline(c) + (i ? '</td>' : '</th>')).join('') + '</tr>').join('') + '</table></div>'); table = null; }
  };
  for (const raw of esc(text).split('\n')) {
    const line = raw.trimEnd();
    let m;
    if ((m = /^\u0000(\d+)\u0000$/.exec(line.trim()))) { flush(); out.push(blocks[+m[1]]); continue; }
    if (/^\s*\|.*\|\s*$/.test(line)) { if (/^\s*\|[\s:|-]+\|\s*$/.test(line)) continue; if (para.length || list) flush(); (table = table || []).push(line.trim().slice(1, -1).split('|').map((c) => c.trim())); continue; }
    if (table) flush();
    if ((m = /^(#{1,4})\s+(.*)$/.exec(line))) { flush(); out.push(`<h${m[1].length + 2}>` + inline(m[2]) + `</h${m[1].length + 2}>`); continue; }
    if ((m = /^\s*([-*+]|\d+[.)])\s+(.*)$/.exec(line))) { if (para.length) flush(); const tag = /\d/.test(m[1]) ? 'ol' : 'ul'; if (!list || list.tag !== tag) { flush(); list = { tag, items: [] }; } list.items.push(m[2]); continue; }
    if ((m = /^&gt;\s?(.*)$/.exec(line))) { flush(); out.push('<blockquote>' + inline(m[1]) + '</blockquote>'); continue; }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { flush(); out.push('<hr>'); continue; }
    if (!line.trim()) { flush(); continue; }
    if (list) flush();
    para.push(line);
  }
  flush();
  return out.join('').replace(/\u0000(\d+)\u0000/g, (_, i) => blocks[+i]);
}
