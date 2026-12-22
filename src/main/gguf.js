'use strict';
// Minimal GGUF header reader: validates the file and extracts the metadata OLLM needs
// (architecture, name, context length, size label, license, layer count). Tensor data is
// never read; large arrays (tokenizer vocab) are skipped without being kept in memory.

const fs = require('fs');

const T = { U8: 0, I8: 1, U16: 2, I16: 3, U32: 4, I32: 5, F32: 6, BOOL: 7, STR: 8, ARR: 9, U64: 10, I64: 11, F64: 12 };
const FIXED = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 };
const WANT = /^(general\.(architecture|name|size_label|license|file_type|basename|quantized_by|type)|adapter\.(type|lora\.alpha)|[a-z0-9_]+\.(context_length|block_count|embedding_length|expert_count|nextn_predict_layers)|tokenizer\.chat_template)$/;

class Reader {
  constructor(fd) { this.fd = fd; this.buf = Buffer.alloc(1 << 20); this.start = 0; this.len = 0; this.pos = 0; }
  need(n) {
    if (this.pos + n <= this.start + this.len) return;
    const keep = Math.max(0, this.start + this.len - this.pos); // a skip may have jumped past the window
    const size = Math.max(this.buf.length, n);
    const nb = Buffer.alloc(size);
    if (keep > 0) this.buf.copy(nb, 0, this.pos - this.start, this.pos - this.start + keep);
    const got = fs.readSync(this.fd, nb, keep, size - keep, this.pos + keep);
    this.buf = nb; this.start = this.pos; this.len = keep + got;
    if (this.len < n) throw new Error('Unexpected end of file');
  }
  skip(n) { this.pos += n; }
  u32() { this.need(4); const v = this.buf.readUInt32LE(this.pos - this.start); this.pos += 4; return v; }
  u64() { this.need(8); const v = this.buf.readBigUInt64LE(this.pos - this.start); this.pos += 8; if (v > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Value too large'); return Number(v); }
  str(keep = true) {
    const n = this.u64();
    if (n > 64 * 1024 * 1024) throw new Error('String too long');
    if (!keep) { this.skip(n); return null; }
    this.need(n); const s = this.buf.toString('utf8', this.pos - this.start, this.pos - this.start + n); this.pos += n; return s;
  }
  value(type, keep) {
    if (type === T.STR) return this.str(keep);
    if (type === T.ARR) {
      const it = this.u32(), n = this.u64();
      if (FIXED[it]) { this.skip(FIXED[it] * n); return keep ? { array: n } : null; }
      for (let i = 0; i < n; i++) this.value(it, false);
      return keep ? { array: n } : null;
    }
    const size = FIXED[type];
    if (!size) throw new Error('Unknown GGUF value type ' + type);
    this.need(size);
    const o = this.pos - this.start; this.pos += size;
    if (!keep) return null;
    switch (type) {
      case T.U8: return this.buf.readUInt8(o); case T.I8: return this.buf.readInt8(o);
      case T.U16: return this.buf.readUInt16LE(o); case T.I16: return this.buf.readInt16LE(o);
      case T.U32: return this.buf.readUInt32LE(o); case T.I32: return this.buf.readInt32LE(o);
      case T.F32: return this.buf.readFloatLE(o); case T.BOOL: return this.buf.readUInt8(o) !== 0;
      case T.U64: return Number(this.buf.readBigUInt64LE(o)); case T.I64: return Number(this.buf.readBigInt64LE(o));
      case T.F64: return this.buf.readDoubleLE(o);
    }
    return null;
  }
}

function isGguf(file) {
  try {
    const fd = fs.openSync(file, 'r');
    const b = Buffer.alloc(4); fs.readSync(fd, b, 0, 4, 0); fs.closeSync(fd);
    return b.toString('latin1') === 'GGUF';
  } catch { return false; }
}

function readMeta(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const r = new Reader(fd);
    r.need(4);
    if (r.buf.toString('latin1', 0, 4) !== 'GGUF') throw new Error('Not a GGUF file');
    r.skip(4);
    const version = r.u32();
    if (version < 2 || version > 3) throw new Error('Unsupported GGUF version ' + version);
    const tensors = r.u64(), count = r.u64();
    if (count > 100000) throw new Error('Corrupt GGUF header');
    const kv = {};
    for (let i = 0; i < count; i++) {
      const key = r.str();
      const type = r.u32();
      const keep = WANT.test(key);
      const v = r.value(type, keep);
      if (keep) kv[key] = v;
    }
    const arch = kv['general.architecture'] || 'unknown';
    return {
      version, tensors, arch,
      name: kv['general.name'] || kv['general.basename'] || null,
      sizeLabel: kv['general.size_label'] || null,
      license: kv['general.license'] || null,
      contextLength: kv[arch + '.context_length'] || null,
      layers: kv[arch + '.block_count'] || null,
      draftLayers: kv[arch + '.nextn_predict_layers'] || 0,
      embeddingLength: kv[arch + '.embedding_length'] || null,
      experts: kv[arch + '.expert_count'] || null,
      hasChatTemplate: typeof kv['tokenizer.chat_template'] === 'string',
      isProjector: arch === 'clip' || /mmproj/i.test(file),
      isAdapter: kv['general.type'] === 'adapter',
      adapterType: kv['adapter.type'] || null,
      fileType: kv['general.file_type'] ?? null,
      size: fs.fstatSync(fd).size,
    };
  } finally { fs.closeSync(fd); }
}

module.exports = { readMeta, isGguf };
