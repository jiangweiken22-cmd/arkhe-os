// 参考实现（Opus 2026-12-14 本机验证）：onnxruntime-web(wasm, MIT) + 手写 WordPiece，不依赖 @huggingface/transformers（其 sharp 依赖含 LGPL-3.0 的 libvips，onnxruntime-node 依赖 BlueOak-1.0.0 的 tar，均过不了 check-licenses）。
// 用法：node embed-reference.mjs <模型目录>，目录内需有 tokenizer.json 与 onnx/model_quantized.onnx。
import { readFileSync } from 'node:fs';
import * as ort from 'onnxruntime-web';
const dir = process.argv[2];
const tok = JSON.parse(readFileSync(`${dir}/tokenizer.json`, 'utf8'));
const vocab = new Map(Object.entries(tok.model.vocab));
const UNK = vocab.get('[UNK]'), CLS = vocab.get('[CLS]'), SEP = vocab.get('[SEP]');
const isCjk = c => /[一-鿿㐀-䶿豈-﫿\u{20000}-\u{2FA1F}]/u.test(c);
const isPunct = c => /\p{P}/u.test(c) || /[!-\/:-@\[-`{-~]/.test(c); // 同 BERT：ASCII 符号 + Unicode P 类，不含 S 类
// 复刻 bge-small-zh-v1.5 的 tokenizer.json：BertNormalizer(clean_text, handle_chinese_chars, lowercase=false, strip_accents=null) + BertPreTokenizer + WordPiece
export function tokenize(text, max = 512) {
  let s = '';
  for (const c of text) {
    const cp = c.codePointAt(0);
    if (cp === 0 || cp === 0xfffd || /\p{Cc}/u.test(c) && !/[\t\n\r]/.test(c)) continue;
    s += /\s/.test(c) ? ' ' : isCjk(c) ? ` ${c} ` : c;
  }
  const words = [];
  for (const w of s.split(/\s+/).filter(Boolean)) { let cur = ''; for (const c of w) { if (isPunct(c)) { if (cur) words.push(cur); words.push(c); cur = ''; } else cur += c; } if (cur) words.push(cur); }
  const ids = [CLS];
  for (const w of words) {
    const chars = [...w]; if (chars.length > 100) { ids.push(UNK); continue; }
    const sub = []; let start = 0, bad = false;
    while (start < chars.length) { let end = chars.length, hit = null; while (start < end) { const piece = (start ? '##' : '') + chars.slice(start, end).join(''); if (vocab.has(piece)) { hit = vocab.get(piece); break; } end--; } if (hit == null) { bad = true; break; } sub.push(hit); start = end; }
    ids.push(...(bad ? [UNK] : sub));
  }
  return [...ids.slice(0, max - 1), SEP];
}
ort.env.wasm.numThreads = 1;
const sess = await ort.InferenceSession.create(readFileSync(`${dir}/onnx/model_quantized.onnx`));
export async function embed(texts) {
  const out = [];
  for (const t of texts) {
    const ids = tokenize(t); const n = ids.length;
    const feeds = { input_ids: new ort.Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [1, n]), attention_mask: new ort.Tensor('int64', BigInt64Array.from(ids.map(() => 1n)), [1, n]) };
    if (sess.inputNames.includes('token_type_ids')) feeds.token_type_ids = new ort.Tensor('int64', new BigInt64Array(n), [1, n]);
    const r = await sess.run(feeds); const h = r[sess.outputNames[0]].data; const d = h.length / n;
    const v = Array.from(h.slice(0, d)); const norm = Math.hypot(...v); out.push(v.map(x => x / norm));
  }
  return out;
}
