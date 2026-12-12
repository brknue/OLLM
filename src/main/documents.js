'use strict';
// Text from documents: PDF (pdf.js) and Office/OpenDocument files (zip archives of XML:
// .docx .xlsx .pptx .odt .ods .odp), read from bytes in memory. Zip reading is limited in entry
// count and unpacked size, so a crafted file ("zip bomb") cannot exhaust memory.

const zlib = require('zlib');

const MAX_UNZIPPED = 200 * 1024 * 1024;
const DOC_EXT = /\.(pdf|docx|xlsx|pptx|odt|ods|odp)$/i;

function decodeXml(s) {
  return s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-f]+);/gi, (m, e) => ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[e.toLowerCase()]
    ?? (e[1] === 'x' || e[1] === 'X' ? String.fromCodePoint(parseInt(e.slice(2), 16)) : String.fromCodePoint(parseInt(e.slice(1), 10)))));
}

// Minimal zip reader (central directory, stored and deflate entries).
function unzip(buf, want = () => true) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Not a valid Office file (zip directory missing)');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  if (count > 20000) throw new Error('Too many entries in the file');
  const out = new Map();
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Corrupt zip directory');
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nlen);
    p += 46 + nlen + xlen + clen;
    if (!want(name) || name.endsWith('/')) continue;
    if (local + 30 > buf.length || buf.readUInt32LE(local) !== 0x04034b50) throw new Error('Corrupt zip entry');
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + csize);
    total += usize;
    if (total > MAX_UNZIPPED) throw new Error('The file unpacks to more than 200 MB');
    let data;
    if (method === 0) data = raw;
    else if (method === 8) data = zlib.inflateRawSync(raw, { maxOutputLength: Math.min(usize + 1024, MAX_UNZIPPED) });
    else continue;
    out.set(name, data.toString('utf8'));
  }
  return out;
}

const byNumber = (a, b) => (parseInt(a.replace(/\D+/g, ''), 10) || 0) - (parseInt(b.replace(/\D+/g, ''), 10) || 0);
const stripTags = (x) => decodeXml(x.replace(/<[^>]+>/g, ''));

function docx(files) {
  const xml = files.get('word/document.xml');
  if (!xml) throw new Error('No document text found');
  return decodeXml(xml.replace(/<w:tab\/>/g, '\t').replace(/<w:br[^>]*\/>/g, '\n').replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '')).replace(/\n{3,}/g, '\n\n').trim();
}

function xlsx(files) {
  const shared = [];
  const ss = files.get('xl/sharedStrings.xml') || '';
  for (const si of ss.match(/<si>[\s\S]*?<\/si>/g) || []) shared.push(stripTags(si.replace(/<rPh[\s\S]*?<\/rPh>/g, '')));
  const names = [...(files.get('xl/workbook.xml') || '').matchAll(/<sheet [^>]*name="([^"]*)"/g)].map((m) => decodeXml(m[1]));
  const sheets = [...files.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort(byNumber);
  return sheets.map((k, i) => {
    const rows = [];
    for (const row of files.get(k).match(/<row[^>]*>[\s\S]*?<\/row>/g) || []) {
      const cells = [];
      for (const c of row.match(/<c [^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) || []) {
        const t = (/ t="(\w+)"/.exec(c) || [])[1];
        const v = (/<v>([\s\S]*?)<\/v>/.exec(c) || [])[1];
        const inline = (/<is>([\s\S]*?)<\/is>/.exec(c) || [])[1];
        cells.push(t === 's' ? shared[Number(v)] ?? '' : inline ? stripTags(inline) : decodeXml(v || ''));
      }
      rows.push(cells.join('\t'));
    }
    return `## Sheet: ${names[i] || 'Sheet ' + (i + 1)}\n${rows.join('\n')}`;
  }).join('\n\n');
}

function pptx(files) {
  const slides = [...files.keys()].filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k)).sort(byNumber);
  return slides.map((k, i) => `## Slide ${i + 1}\n` + (files.get(k).match(/<a:t>[\s\S]*?<\/a:t>/g) || []).map(stripTags).join('\n')).join('\n\n');
}

function odf(files) {
  const xml = files.get('content.xml');
  if (!xml) throw new Error('No document text found');
  return decodeXml(xml.replace(/<text:tab\/>/g, '\t').replace(/<\/(text:p|text:h|table:table-row)>/g, '\n').replace(/<\/table:table-cell>/g, '\t').replace(/<[^>]+>/g, '')).replace(/\n{3,}/g, '\n\n').trim();
}

async function pdf(buf) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 });
  const doc = await task.promise;
  const pages = [];
  try {
    for (let i = 1; i <= Math.min(doc.numPages, 2000); i++) {
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      pages.push(tc.items.map((it) => (it.str || '') + (it.hasEOL ? '\n' : '')).join('').replace(/[ \t]+\n/g, '\n').trim());
      page.cleanup();
    }
  } finally { await task.destroy(); }
  const text = pages.map((t, i) => `--- page ${i + 1} ---\n${t}`).join('\n\n');
  if (!pages.join('').trim()) throw new Error('This PDF has no text layer (it is probably scanned). Attach it as an image for OCR with a vision model.');
  return text;
}

// Returns plain text for a supported document, or null if the extension isn't a document type.
async function extractText(buf, name) {
  const ext = (String(name).match(DOC_EXT) || [])[1];
  if (!ext) return null;
  const e = ext.toLowerCase();
  if (e === 'pdf') return pdf(buf);
  const files = unzip(buf, (n) => /^(word\/document|xl\/(sharedStrings|workbook|worksheets\/sheet\d+)|ppt\/slides\/slide\d+|content)\.xml$/.test(n));
  if (e === 'docx') return docx(files);
  if (e === 'xlsx') return xlsx(files);
  if (e === 'pptx') return pptx(files);
  return odf(files);
}

module.exports = { extractText, unzip, DOC_EXT };
