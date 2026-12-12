/* Runs Bergamot, the on-device translation engine behind Firefox Translations, in a worker.
   Adapted from Firefox's translations-engine.worker.js (MPL-2.0). The engine binary and the
   language models are downloaded by the background script and passed in as ArrayBuffers. */
'use strict';
importScripts('bergamot-translator.js'); /* global loadBergamot */

const MODEL_FILE_ALIGNMENTS = { model: 256, lex: 64, vocab: 64, srcvocab: 64, trgvocab: 64 };
const WHITESPACE_REGEX = /^(\s*)(.*?)(\s*)$/s;
const FULL_WIDTH_PUNCTUATION_REGEX = /([。！？])“/g;
const FULL_WIDTH_PUNCTUATION_LANGUAGE_TAGS = ['ja', 'ko', 'zh'];

let bergamot = null, service = null;
const models = new Map();

function initializeWasm(wasmBinary) {
  return new Promise((resolve, reject) => {
    const b = loadBergamot({
      INITIAL_MEMORY: 41_943_040,
      print: () => {}, printErr: () => {},
      onAbort() { reject(new Error('The translation engine could not be loaded.')) },
      onRuntimeInitialized: async () => { await Promise.resolve(); resolve(b) },
      wasmBinary,
    });
  });
}

function generateTextConfig(config) {
  const indent = '            '; let result = '\n';
  for (const [key, value] of Object.entries(config)) result += `${indent}${key}: ${value}\n`;
  return result + indent;
}

function constructModel(src, tgt, buffers, modelName) {
  const mem = {};
  for (const [fileType, buf] of Object.entries(buffers)) {
    const alignment = MODEL_FILE_ALIGNMENTS[fileType]; if (!alignment) continue;
    const m = new bergamot.AlignedMemory(buf.byteLength, alignment);
    m.getByteArrayView().set(new Uint8Array(buf)); mem[fileType] = m;
  }
  const vocabList = new bergamot.AlignedMemoryList();
  if (mem.vocab) vocabList.push_back(mem.vocab);
  else if (mem.srcvocab && mem.trgvocab) { vocabList.push_back(mem.srcvocab); vocabList.push_back(mem.trgvocab) }
  else throw new Error('The language model has no vocabulary file.');
  const config = generateTextConfig({
    'beam-size': '1', normalize: '1.0', 'word-penalty': '0', 'max-length-break': '128', 'mini-batch-words': '1024',
    workspace: '128', 'max-length-factor': '2.0', 'skip-cost': 'true', 'cpu-threads': '0', quiet: 'true', 'quiet-translation': 'true',
    'gemm-precision': String(modelName).endsWith('intgemm8.bin') ? 'int8shiftAll' : 'int8shiftAlphaAll', alignment: 'soft',
  });
  return new bergamot.TranslationModel(src, tgt, config, mem.model, mem.lex ?? null, vocabList, null);
}

function translate(keys, text, srcLang) {
  const ws = WHITESPACE_REGEX.exec(text);
  let clean = ws[2].replaceAll('­', '');
  if (FULL_WIDTH_PUNCTUATION_LANGUAGE_TAGS.includes(srcLang)) clean = clean.replaceAll(FULL_WIDTH_PUNCTUATION_REGEX, '$1 “');
  if (!clean) return text;
  const messages = new bergamot.VectorString(), options = new bergamot.VectorResponseOptions();
  messages.push_back(clean); options.push_back({ qualityScores: false, alignment: true, html: false });
  let responses;
  try {
    const ms = keys.map(k => { const m = models.get(k); if (!m) throw new Error('model not loaded: ' + k); return m });
    responses = ms.length === 1 ? service.translate(ms[0], messages, options) : service.translateViaPivoting(ms[0], ms[1], messages, options);
    return ws[1] + responses.get(0).getTranslatedText() + ws[3];
  } finally { messages.delete(); options.delete(); responses && responses.delete && responses.delete() }
}

self.onmessage = async ({ data }) => {
  const { id, cmd } = data;
  try {
    let out = true;
    if (cmd === 'init') { if (!bergamot) { bergamot = await initializeWasm(data.wasm); service = new bergamot.BlockingService({ cacheSize: 0 }) } }
    else if (cmd === 'load') { if (!models.has(data.key)) models.set(data.key, constructModel(data.src, data.tgt, data.buffers, data.modelName)) }
    else if (cmd === 'unload') { const m = models.get(data.key); if (m) { try { m.delete() } catch (_) {} models.delete(data.key) } }
    else if (cmd === 'translate') out = translate(data.keys, data.text, data.src);
    else throw new Error('unknown command ' + cmd);
    postMessage({ id, ok: true, out });
  } catch (e) {
    /* a WebAssembly trap (e.g. "memory access out of bounds") or an abort leaves the engine's memory unusable */
    const fatal = (typeof WebAssembly !== 'undefined' && e instanceof WebAssembly.RuntimeError) || /Aborted|out of bounds|unreachable|out of memory/i.test(String(e && e.message || e));
    postMessage({ id, ok: false, fatal, err: String(e && e.message || e) });
  }
};
