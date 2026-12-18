// M3.3 本地 PDF / Excel (.xlsx/.xls) / CSV / TXT 喂数解析引擎（零外部依赖，仅用 Node 内建 node:zlib + TextDecoder）。
// 所有文件内容仅在本机内存解析并经过 redact() 隐私保护后注入专家上下文，绝不上传第三方解析服务。
import type {
  CurrencyCode,
  DataFeedAttachment,
  DataFeedFileType,
  DataFeedNumericStat,
  DataFeedSheetSummary,
  Locale,
  SessionLedgerState,
} from '@arkhe/shared-contracts';
import { redact } from './redact.js';

interface NodeZlibLike {
  inflateRawSync(buf: Uint8Array): Buffer;
  inflateSync(buf: Uint8Array): Buffer;
}

function getNodeZlib(): NodeZlibLike {
  const proc = (globalThis as unknown as { process?: { getBuiltinModule?: (id: string) => unknown } }).process;
  const mod = proc?.getBuiltinModule?.('node:zlib') as NodeZlibLike | undefined;
  if (!mod || typeof mod.inflateRawSync !== 'function' || typeof mod.inflateSync !== 'function') {
    throw new Error('当前运行环境不支持本地压缩表格/PDF 解压，请在 Node 服务端解析');
  }
  return mod;
}

export const MAX_DATA_FEED_BYTES = 8 * 1024 * 1024; // 8 MB
const MAX_SAMPLE_ROWS = 5;
const MAX_SHEETS = 6;
const MAX_COLS = 24;
const MAX_EXCERPT_CHARS = 3600;
const MAX_PREVIEW_CHARS = 1200;

export function inferDataFeedFileType(fileName: string, mimeType?: string): DataFeedFileType | null {
  const lower = fileName.trim().toLowerCase();
  if (lower.endsWith('.pdf') || mimeType === 'application/pdf') return 'pdf';
  if (
    lower.endsWith('.xlsx')
    || mimeType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ) {
    return 'xlsx';
  }
  if (lower.endsWith('.xls') || mimeType === 'application/vnd.ms-excel') return 'xls';
  if (lower.endsWith('.csv') || lower.endsWith('.tsv') || mimeType === 'text/csv') return 'csv';
  if (lower.endsWith('.txt') || lower.endsWith('.md') || mimeType === 'text/plain') return 'txt';
  return null;
}

/** 解码文本缓冲区：优先 UTF-8（剥离 BOM），若出现大量解码替换符则回退 GB18030（兼容国内财务/微信/ERP 导出）。 */
export function decodeTextBuffer(buf: Uint8Array): string {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(buf.subarray(2));
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(buf.subarray(2));
  }
  let raw = buf;
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    raw = buf.subarray(3);
  }
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(raw);
  const replacements = (utf8.match(/\uFFFD/g) ?? []).length;
  if (replacements > 0 && replacements / Math.max(1, utf8.length) > 0.005) {
    try {
      return new TextDecoder('gb18030', { fatal: false }).decode(raw);
    } catch {
      /* 环境不支持 gb18030 时保留 utf-8 */
    }
  }
  return utf8;
}

function parseNumericCell(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  // 排除日期/手机号/纯编号
  if (/^\d{4}[-/]\d{1,2}(?:[-/]\d{1,2})?$/.test(s)) return null;
  if (/^1[3-9]\d{9}$/.test(s)) return null;
  const pct = s.endsWith('%');
  const cleaned = s
    .replace(/^[¥$€£￥+\s]+/, '')
    .replace(/[,，\s%元块万千]+$/g, '')
    .replace(/[,，]/g, '');
  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) return null;
  let val = Number(cleaned);
  if (!Number.isFinite(val)) return null;
  if (/万/.test(s)) val *= 10_000;
  else if (/千/.test(s)) val *= 1_000;
  return pct ? val : val;
}

function roundNum(n: number): number {
  if (Math.abs(n) >= 100) return Math.round(n * 100) / 100;
  return Math.round(n * 1000) / 1000;
}

function formatCompactNumber(n: number): string {
  if (Math.abs(n) >= 100_000_000) return `${(n / 100_000_000).toFixed(2)}亿`;
  if (Math.abs(n) >= 10_000) return `${(n / 10_000).toFixed(2)}万`;
  if (Number.isInteger(n)) return String(n);
  return String(roundNum(n));
}

function summarizeSheetTable(name: string, rows: string[][]): DataFeedSheetSummary {
  const nonEmpty = rows.filter((r) => r.some((cell) => cell.trim().length > 0));
  if (nonEmpty.length === 0) {
    return { name, headers: [], rowCount: 0, numericStats: [], sampleRows: [] };
  }
  const rawHeaders = nonEmpty[0].slice(0, MAX_COLS);
  const colCount = Math.max(1, rawHeaders.length);
  const headers = rawHeaders.map((h, i) => (h.trim() ? h.trim().slice(0, 48) : `列${i + 1}`));
  const dataRows = nonEmpty.slice(1);

  const numericStats: DataFeedNumericStat[] = [];
  for (let c = 0; c < colCount; c++) {
    const vals: number[] = [];
    for (const row of dataRows) {
      const parsed = parseNumericCell(row[c] ?? '');
      if (parsed !== null) vals.push(parsed);
    }
    if (vals.length >= Math.max(1, Math.ceil(dataRows.length * 0.5)) && vals.length > 0) {
      let min = vals[0];
      let max = vals[0];
      let sum = 0;
      for (const v of vals) {
        if (v < min) min = v;
        if (v > max) max = v;
        sum += v;
      }
      numericStats.push({
        column: headers[c],
        count: vals.length,
        min: roundNum(min),
        max: roundNum(max),
        sum: roundNum(sum),
        avg: roundNum(sum / vals.length),
        latest: roundNum(vals[vals.length - 1]),
      });
    }
  }

  const sampleRows: Record<string, string>[] = dataRows.slice(0, MAX_SAMPLE_ROWS).map((row) => {
    const rec: Record<string, string> = {};
    for (let c = 0; c < colCount; c++) {
      const val = (row[c] ?? '').trim();
      if (val) rec[headers[c]] = val.slice(0, 80);
    }
    return rec;
  });

  return {
    name,
    headers,
    rowCount: dataRows.length,
    numericStats: numericStats.slice(0, 12),
    sampleRows,
  };
}

function detectCsvDelimiter(text: string): string {
  const firstLines = text.split(/\r?\n/).slice(0, 5).filter((l) => l.trim().length > 0);
  const sample = firstLines.join('\n');
  const candidates = [',', '\t', ';'];
  let best = ',';
  let bestCount = -1;
  for (const delim of candidates) {
    const count = sample.split(delim).length - 1;
    if (count > bestCount) {
      bestCount = count;
      best = delim;
    }
  }
  return best;
}

/** RFC 4180 CSV/TSV 解析器（支持引号转义、字段内逗号与换行） */
export function parseCsvText(text: string, delimiter?: string): string[][] {
  const delim = delimiter ?? detectCsvDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, '&');
}

/** 纯 TypeScript ZIP 解压器：读取 EOCD 与 Central Directory，支持 STORED(0) 与 DEFLATE(8) */
export function extractZipEntries(buf: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const entries = new Map<string, Uint8Array>();

  // 从末尾向前查找 End of Central Directory 签名 0x06054b50
  const minPos = Math.max(0, buf.byteLength - 65557);
  let eocdOffset = -1;
  for (let i = buf.byteLength - 22; i >= minPos; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('不是有效的 ZIP / XLSX 压缩格式');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  let ptr = cdOffset;

  for (let idx = 0; idx < totalEntries && ptr + 46 <= buf.byteLength; idx++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) break;
    const method = view.getUint16(ptr + 10, true);
    const compSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);

    const name = new TextDecoder('utf-8').decode(buf.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/') || localHeaderOffset + 30 > buf.byteLength) continue;
    if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) continue;
    const lNameLen = view.getUint16(localHeaderOffset + 26, true);
    const lExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > buf.byteLength) continue;

    const rawSlice = buf.subarray(dataStart, dataEnd);
    if (method === 0) {
      entries.set(name, rawSlice);
    } else if (method === 8) {
      try {
        const inflated = getNodeZlib().inflateRawSync(rawSlice);
        entries.set(name, new Uint8Array(inflated.buffer, inflated.byteOffset, inflated.byteLength));
      } catch {
        /* 单个损坏项忽略，避免整本工作簿崩溃 */
      }
    }
  }

  return entries;
}

function excelColLettersToIndex(letters: string): number {
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function parseSharedStringsXml(xml: string): string[] {
  const out: string[] = [];
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  for (const m of xml.matchAll(siRe)) {
    const inner = m[1];
    const parts: string[] = [];
    const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
    for (const tm of inner.matchAll(tRe)) {
      parts.push(decodeXmlEntities(tm[1]));
    }
    out.push(parts.join(''));
  }
  return out;
}

function parseWorksheetXml(xml: string, sharedStrings: readonly string[]): string[][] {
  const rows: string[][] = [];
  const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  for (const rm of xml.matchAll(rowRe)) {
    const rowBody = rm[1];
    const rowCells: string[] = [];
    const cellRe = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
    let fallbackCol = 0;
    for (const cm of rowBody.matchAll(cellRe)) {
      const attrs = cm[1];
      const inner = cm[2];
      const refMatch = /\br="([A-Z]+)\d+"/i.exec(attrs);
      const colIdx = refMatch ? excelColLettersToIndex(refMatch[1].toUpperCase()) : fallbackCol;
      fallbackCol = colIdx + 1;
      if (colIdx < 0 || colIdx >= MAX_COLS) continue;

      const typeMatch = /\bt="([^"]+)"/.exec(attrs);
      const cellType = typeMatch?.[1] ?? '';
      let val = '';

      if (cellType === 's') {
        const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner);
        const sIdx = vMatch ? Number(vMatch[1].trim()) : -1;
        val = Number.isInteger(sIdx) && sIdx >= 0 && sIdx < sharedStrings.length ? sharedStrings[sIdx] : '';
      } else if (cellType === 'inlineStr') {
        const parts: string[] = [];
        for (const tm of inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) {
          parts.push(decodeXmlEntities(tm[1]));
        }
        val = parts.join('');
      } else if (cellType === 'b') {
        const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner);
        val = vMatch?.[1]?.trim() === '1' ? 'TRUE' : 'FALSE';
      } else {
        const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner);
        val = vMatch ? decodeXmlEntities(vMatch[1].trim()) : '';
      }

      while (rowCells.length <= colIdx) rowCells.push('');
      rowCells[colIdx] = val;
    }
    if (rowCells.some((c) => c.trim().length > 0)) {
      rows.push(rowCells);
    }
  }
  return rows;
}

/** 解析 SpreadsheetML XML 格式的 .xls（常见于财务软件、ERP、微信/支付宝导出） */
function parseSpreadsheetMlXml(xml: string): Array<{ name: string; rows: string[][] }> {
  const sheets: Array<{ name: string; rows: string[][] }> = [];
  const wsRe = /<Worksheet\b([^>]*)>([\s\S]*?)<\/Worksheet>/gi;
  let idx = 1;
  for (const wm of xml.matchAll(wsRe)) {
    const nameMatch = /Name="([^"]+)"/i.exec(wm[1]);
    const name = nameMatch ? decodeXmlEntities(nameMatch[1]) : `Sheet${idx}`;
    idx++;
    const rows: string[][] = [];
    for (const rm of wm[2].matchAll(/<Row\b[^>]*>([\s\S]*?)<\/Row>/gi)) {
      const cells: string[] = [];
      for (const cm of rm[1].matchAll(/<Cell\b[^>]*>([\s\S]*?)<\/Cell>/gi)) {
        const dm = /<Data\b[^>]*>([\s\S]*?)<\/Data>/i.exec(cm[1]);
        cells.push(dm ? decodeXmlEntities(dm[1].trim()) : '');
      }
      if (cells.some((c) => c.length > 0)) rows.push(cells);
    }
    sheets.push({ name, rows });
  }
  return sheets;
}

/** 解析 Excel（.xlsx 标准 OOXML ZIP，或 .xls SpreadsheetML / CSV-TSV 回退） */
export function parseExcelBuffer(
  buf: Uint8Array,
  fileName: string,
): { sheets: DataFeedSheetSummary[]; warnings: string[] } {
  const warnings: string[] = [];
  const isZip = buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b;

  if (isZip) {
    const entries = extractZipEntries(buf);
    const decoder = new TextDecoder('utf-8');

    const sharedStringsRaw = entries.get('xl/sharedStrings.xml');
    const sharedStrings = sharedStringsRaw ? parseSharedStringsXml(decoder.decode(sharedStringsRaw)) : [];

    // 映射 workbook sheet name -> rels target
    const relsMap = new Map<string, string>();
    const relsRaw = entries.get('xl/_rels/workbook.xml.rels');
    if (relsRaw) {
      const relsXml = decoder.decode(relsRaw);
      for (const m of relsXml.matchAll(/<Relationship\b([^>]+)\/?>/g)) {
        const attrs = m[1];
        const id = /\bId="([^"]+)"/.exec(attrs)?.[1];
        const target = /\bTarget="([^"]+)"/.exec(attrs)?.[1];
        if (id && target) {
          const norm = target.startsWith('/') ? target.slice(1) : target.startsWith('xl/') ? target : `xl/${target.replace(/^\.\//, '')}`;
          relsMap.set(id, norm);
        }
      }
    }

    const sheetSpecs: Array<{ name: string; path: string }> = [];
    const wbRaw = entries.get('xl/workbook.xml');
    if (wbRaw) {
      const wbXml = decoder.decode(wbRaw);
      for (const m of wbXml.matchAll(/<sheet\b([^>]+)\/?>/g)) {
        const attrs = m[1];
        const name = decodeXmlEntities(/\bname="([^"]+)"/.exec(attrs)?.[1] ?? `Sheet${sheetSpecs.length + 1}`);
        const rid = /\br:id="([^"]+)"/.exec(attrs)?.[1];
        const target = rid ? relsMap.get(rid) : undefined;
        if (target && entries.has(target)) {
          sheetSpecs.push({ name, path: target });
        }
      }
    }

    if (sheetSpecs.length === 0) {
      const wsPaths = [...entries.keys()]
        .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
        .sort();
      wsPaths.forEach((p, i) => sheetSpecs.push({ name: `Sheet${i + 1}`, path: p }));
    }

    const sheets: DataFeedSheetSummary[] = [];
    for (const spec of sheetSpecs.slice(0, MAX_SHEETS)) {
      const raw = entries.get(spec.path);
      if (!raw) continue;
      const rows = parseWorksheetXml(decoder.decode(raw), sharedStrings);
      sheets.push(summarizeSheetTable(spec.name, rows));
    }
    return { sheets, warnings };
  }

  // 非 ZIP（老版 .xls）：支持 SpreadsheetML XML 或制表符/逗号导出
  const text = decodeTextBuffer(buf);
  if (/<Worksheet\b/i.test(text) && /<Table\b/i.test(text)) {
    const parsed = parseSpreadsheetMlXml(text);
    return {
      sheets: parsed.slice(0, MAX_SHEETS).map((s) => summarizeSheetTable(s.name, s.rows)),
      warnings,
    };
  }
  if (/^[\s\S]*[\t,;][\s\S]*\n/.test(text) && !text.slice(0, 16).includes('\u0000')) {
    const rows = parseCsvText(text);
    return {
      sheets: [summarizeSheetTable(fileName.replace(/\.[^.]+$/, '') || 'Sheet1', rows)],
      warnings,
    };
  }

  warnings.push('检测到旧版二进制 .xls 格式，建议在 Excel/WPS 中另存为 .xlsx 或 .csv 后重新喂入以获得完整表格数据');
  return { sheets: [], warnings };
}

/* ---------- 零依赖纯 TS PDF 文本解析器（支持 FlateDecode + ToUnicode CMap + UTF-16BE + 关键经营指标抓取） ---------- */

function parseToUnicodeCMap(cmapText: string): Map<string, string> {
  const map = new Map<string, string>();
  const decodeHexToUnicode = (hex: string): string => {
    const clean = hex.replace(/\s+/g, '');
    if (clean.length === 0) return '';
    let out = '';
    for (let i = 0; i + 3 < clean.length; i += 4) {
      const code = parseInt(clean.slice(i, i + 4), 16);
      if (!Number.isNaN(code) && code > 0) out += String.fromCharCode(code);
    }
    if (!out && clean.length === 2) {
      out = String.fromCharCode(parseInt(clean, 16));
    }
    return out;
  };

  for (const blk of cmapText.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const m of blk[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) {
      map.set(m[1].toUpperCase(), decodeHexToUnicode(m[2]));
    }
  }
  for (const blk of cmapText.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const m of blk[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) {
      const start = parseInt(m[1], 16);
      const end = parseInt(m[2], 16);
      const dstStart = parseInt(m[3], 16);
      const hexLen = m[1].length;
      if (end >= start && end - start <= 512) {
        for (let c = start; c <= end; c++) {
          const key = c.toString(16).toUpperCase().padStart(hexLen, '0');
          map.set(key, String.fromCodePoint(dstStart + (c - start)));
        }
      }
    }
  }
  return map;
}

function unescapePdfLiteral(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    const next = raw[++i];
    if (next === undefined) break;
    if (next === 'n') out += '\n';
    else if (next === 'r') out += '\r';
    else if (next === 't') out += '\t';
    else if (next === 'b') out += '\b';
    else if (next === 'f') out += '\f';
    else if (next === '(' || next === ')' || next === '\\') out += next;
    else if (next === '\r' || next === '\n') {
      if (next === '\r' && raw[i + 1] === '\n') i++;
    } else if (/[0-7]/.test(next)) {
      let oct = next;
      if (/[0-7]/.test(raw[i + 1] ?? '')) oct += raw[++i];
      if (/[0-7]/.test(raw[i + 1] ?? '')) oct += raw[++i];
      out += String.fromCharCode(parseInt(oct, 8));
    } else {
      out += next;
    }
  }
  // 处理 UTF-16BE BOM (\xFE\xFF)
  if (out.length >= 2 && out.charCodeAt(0) === 0xfe && out.charCodeAt(1) === 0xff) {
    let u = '';
    for (let i = 2; i + 1 < out.length; i += 2) {
      u += String.fromCharCode((out.charCodeAt(i) << 8) | out.charCodeAt(i + 1));
    }
    return u;
  }
  return out;
}

function decodePdfHexString(hexRaw: string, cmap: Map<string, string>): string {
  const hex = hexRaw.replace(/\s+/g, '').toUpperCase();
  if (!hex) return '';
  if (hex.startsWith('FEFF') && hex.length >= 8) {
    let out = '';
    for (let i = 4; i + 3 < hex.length; i += 4) {
      out += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
    }
    return out;
  }
  if (cmap.size > 0) {
    let out = '';
    let matched = 0;
    for (let i = 0; i < hex.length;) {
      const k4 = i + 4 <= hex.length ? hex.slice(i, i + 4) : '';
      if (k4 && cmap.has(k4)) {
        out += cmap.get(k4)!;
        matched++;
        i += 4;
        continue;
      }
      const k2 = i + 2 <= hex.length ? hex.slice(i, i + 2) : '';
      if (k2 && cmap.has(k2)) {
        out += cmap.get(k2)!;
        matched++;
        i += 2;
        continue;
      }
      i += 2;
    }
    if (matched > 0) return out;
  }
  // 回退按单字节 Latin/UTF-8 解码
  const bytes = new Uint8Array(Math.floor(hex.length / 2));
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

function extractTextFromPdfStream(streamText: string, cmap: Map<string, string>): string[] {
  const chunks: string[] = [];
  // 解析 Tj / ' / " 单字符串操作符
  const singleRe = /(\((?:\\.|[^\\)])*\)|<[0-9a-fA-F\s]+>)\s*(?:Tj|'|"|\*)/g;
  // 解析 TJ 数组操作符
  const arrayRe = /\[([\s\S]*?)\]\s*TJ/g;

  const hits: Array<{ pos: number; text: string }> = [];
  for (const m of streamText.matchAll(singleRe)) {
    const tok = m[1];
    const decoded = tok.startsWith('(')
      ? unescapePdfLiteral(tok.slice(1, -1))
      : decodePdfHexString(tok.slice(1, -1), cmap);
    if (decoded.trim()) hits.push({ pos: m.index ?? 0, text: decoded });
  }
  for (const m of streamText.matchAll(arrayRe)) {
    const arrBody = m[1];
    let buf = '';
    for (const part of arrBody.matchAll(/\((?:\\.|[^\\)])*\)|<[0-9a-fA-F\s]+>|-?\d+(?:\.\d+)?/g)) {
      const tok = part[0];
      if (tok.startsWith('(')) buf += unescapePdfLiteral(tok.slice(1, -1));
      else if (tok.startsWith('<')) buf += decodePdfHexString(tok.slice(1, -1), cmap);
      else {
        const kerning = Number(tok);
        if (kerning <= -180) buf += ' ';
      }
    }
    if (buf.trim()) hits.push({ pos: m.index ?? 0, text: buf });
  }
  hits.sort((a, b) => a.pos - b.pos);
  for (const h of hits) chunks.push(h.text);
  return chunks;
}

export function parsePdfBuffer(
  buf: Uint8Array,
): { text: string; pageCount: number; warnings: string[] } {
  const warnings: string[] = [];
  const latin = Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength).toString('latin1');
  if (!latin.slice(0, 1024).includes('%PDF-')) {
    throw new Error('不是有效的 PDF 文件（缺少 %PDF- 文件头）');
  }

  const pageMatches = latin.match(/\/Type\s*\/Page\b(?!s)/g);
  const pageCount = Math.max(1, pageMatches?.length ?? 1);

  const decodedStreams: string[] = [];
  const mergedCMap = new Map<string, string>();

  // 遍历 PDF stream ... endstream
  const streamRe = /stream\r?\n([\s\S]*?)\r?\n?endstream/g;
  for (const m of latin.matchAll(streamRe)) {
    const startIdx = m.index ?? 0;
    const dictWindow = latin.slice(Math.max(0, startIdx - 400), startIdx);
    const isFlate = /\/FlateDecode\b/.test(dictWindow);
    const streamBodyStart = startIdx + m[0].indexOf('\n') + 1;
    const rawStr = m[1];
    const rawBytes = buf.subarray(streamBodyStart, streamBodyStart + rawStr.length);

    let text = rawStr;
    if (isFlate) {
      const zlib = getNodeZlib();
      try {
        const out = zlib.inflateSync(rawBytes);
        text = out.toString('latin1');
      } catch {
        try {
          const out = zlib.inflateRawSync(rawBytes);
          text = out.toString('latin1');
        } catch {
          continue;
        }
      }
    }

    if (/begincmap|beginbfchar|beginbfrange/.test(text)) {
      const cmap = parseToUnicodeCMap(text);
      for (const [k, v] of cmap.entries()) mergedCMap.set(k, v);
    } else if (/\b(?:Tj|TJ|BT)\b/.test(text)) {
      decodedStreams.push(text);
    }
  }

  const extractedParts: string[] = [];
  for (const st of decodedStreams) {
    extractedParts.push(...extractTextFromPdfStream(st, mergedCMap));
  }

  // 如果 PDF 使用未压缩文本块且无 stream 封装，也直接兜底扫一遍
  if (extractedParts.length === 0) {
    extractedParts.push(...extractTextFromPdfStream(latin, mergedCMap));
  }

  const cleaned = extractedParts
    .join('\n')
    .replace(/\u0000/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!cleaned) {
    warnings.push('该 PDF 可能是纯图片扫描件或使用了自定义字体加密，未能提取可搜索正文；可补充复制关键数字或转为 CSV/Excel 喂入');
  }

  return { text: cleaned, pageCount, warnings };
}

/** 从文本或表格摘要中抽取关键经营数字指标（营收、毛利、复购、客单价、账期、人数等） */
export function extractKeyBusinessMetrics(text: string, sheets?: readonly DataFeedSheetSummary[]): string[] {
  const metrics: string[] = [];
  const seen = new Set<string>();
  const push = (item: string) => {
    const clean = item.replace(/\s+/g, ' ').trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    metrics.push(clean);
  };

  for (const s of sheets ?? []) {
    for (const st of s.numericStats.slice(0, 6)) {
      push(`${s.name}·${st.column}：合计 ${formatCompactNumber(st.sum)}，均值 ${formatCompactNumber(st.avg)}（区间 ${formatCompactNumber(st.min)}~${formatCompactNumber(st.max)}）`);
    }
  }

  const metricRe = /(?:营收|收入|流水|销售额|毛利(?:率)?|净利(?:率|润)?|成本|房租|人工|客单价|复购(?:率)?|转化(?:率)?|留存(?:率)?|获客成本|现金流|回款|账期|预算|投入|亏损|月活|日活|客户数|订单(?:量|数)?|估值|股权)[^。；;\n]{0,12}?[0-9]+(?:\.[0-9]+)?\s*(?:%|亿|万|千|元|块|天|个月|年|人|单|家)?/g;
  for (const m of text.matchAll(metricRe)) {
    push(m[0]);
    if (metrics.length >= 12) break;
  }
  return metrics.slice(0, 12);
}

export function parseLocalDataFeed(input: {
  id: string;
  sessionId: string;
  fileName: string;
  mimeType?: string;
  buffer: Uint8Array;
  uploadedBy: string;
  uploadedAt: number;
}): DataFeedAttachment {
  if (input.buffer.byteLength === 0) {
    throw new Error('文件内容为空');
  }
  if (input.buffer.byteLength > MAX_DATA_FEED_BYTES) {
    throw new Error(`单个文件不能超过 ${Math.round(MAX_DATA_FEED_BYTES / (1024 * 1024))} MB`);
  }
  const fileType = inferDataFeedFileType(input.fileName, input.mimeType);
  if (!fileType) {
    throw new Error('目前支持本地 PDF、Excel（.xlsx / .xls）、CSV/TSV 或 TXT 文件');
  }

  let sheets: DataFeedSheetSummary[] | undefined;
  let pageCount: number | undefined;
  let rawText = '';
  let warnings: string[] = [];

  if (fileType === 'csv') {
    const decoded = decodeTextBuffer(input.buffer);
    const rows = parseCsvText(decoded);
    const sheet = summarizeSheetTable(input.fileName.replace(/\.[^.]+$/, '') || 'CSV', rows);
    if (sheet.headers.length === 0 || (sheet.rowCount === 0 && sheet.headers.length <= 1)) {
      throw new Error('CSV 文件里没有读到有效的表头或数据行，请检查文件是否为空或格式损坏');
    }
    sheets = [sheet];
    rawText = decoded;
  } else if (fileType === 'xlsx' || fileType === 'xls') {
    const parsed = parseExcelBuffer(input.buffer, input.fileName);
    if (parsed.sheets.length === 0 || parsed.sheets.every((s) => s.headers.length === 0 && s.rowCount === 0)) {
      throw new Error(parsed.warnings[0] ?? 'Excel 文件解析失败或表格为空，请确认是有效的 .xlsx / .xls 文件后再重试');
    }
    sheets = parsed.sheets;
    warnings = parsed.warnings;
    rawText = sheets
      .map((s) => {
        const lines = [`[表: ${s.name} | 共 ${s.rowCount} 行 | 列: ${s.headers.join('、')}]`];
        for (const r of s.sampleRows) {
          lines.push(Object.entries(r).map(([k, v]) => `${k}=${v}`).join(' | '));
        }
        return lines.join('\n');
      })
      .join('\n\n');
  } else if (fileType === 'pdf') {
    const parsed = parsePdfBuffer(input.buffer);
    if (!parsed.text.trim()) {
      throw new Error(parsed.warnings[0] ?? 'PDF 未能提取出可识别文字（可能是纯图片扫描件或加密文件），请转成可复制文字的 PDF 或 CSV/Excel 后再试');
    }
    pageCount = parsed.pageCount;
    rawText = parsed.text;
    warnings = parsed.warnings;
  } else {
    rawText = decodeTextBuffer(input.buffer);
    if (!rawText.trim()) {
      throw new Error('文本文件里没有可读内容');
    }
  }

  const extractedMetrics = extractKeyBusinessMetrics(rawText, sheets);

  // 生成易懂的中文摘要
  let rawSummary: string;
  if (fileType === 'csv' && sheets?.[0]) {
    const s = sheets[0];
    const statPart = s.numericStats.slice(0, 2).map((st) => `${st.column}合计 ${formatCompactNumber(st.sum)}`).join('、');
    rawSummary = `CSV 表格（${s.rowCount} 行 × ${s.headers.length} 列：${s.headers.slice(0, 5).join('、')}）${statPart ? `；${statPart}` : ''}`;
  } else if ((fileType === 'xlsx' || fileType === 'xls') && sheets?.length) {
    const totalRows = sheets.reduce((acc, s) => acc + s.rowCount, 0);
    const first = sheets[0];
    const statPart = first.numericStats.slice(0, 2).map((st) => `${st.column}合计 ${formatCompactNumber(st.sum)}`).join('、');
    rawSummary = `Excel 工作簿（${sheets.length} 张表，共 ${totalRows} 行；主表「${first.name}」含 ${first.headers.slice(0, 5).join('、')}）${statPart ? `；${statPart}` : ''}`;
  } else if (fileType === 'pdf') {
    const charLen = rawText.length;
    rawSummary = charLen > 0
      ? `PDF 文档（约 ${pageCount ?? 1} 页，提取正文 ${charLen} 字${extractedMetrics.length ? `，识别 ${extractedMetrics.length} 项关键数据` : ''}）`
      : `PDF 文档（约 ${pageCount ?? 1} 页，未提取到可搜索正文）`;
  } else {
    rawSummary = `本地文本文件（${rawText.length} 字${extractedMetrics.length ? `，识别 ${extractedMetrics.length} 项关键数据` : ''}）`;
  }

  // 构建供 AI 顾问读取的本地脱敏摘录
  const excerptBlocks: string[] = [`文件：${input.fileName}（${rawSummary}）`];
  if (extractedMetrics.length > 0) {
    excerptBlocks.push(`关键指标：${extractedMetrics.slice(0, 8).join('；')}`);
  }
  if (sheets?.length) {
    for (const s of sheets.slice(0, 3)) {
      if (s.sampleRows.length === 0) continue;
      excerptBlocks.push(
        `表「${s.name}」抽样（前 ${s.sampleRows.length}/${s.rowCount} 行）：\n`
        + s.sampleRows.map((r, i) => `  ${i + 1}. ${Object.entries(r).map(([k, v]) => `${k}:${v}`).join('，')}`).join('\n'),
      );
    }
  } else if (rawText) {
    excerptBlocks.push(`正文摘录：${rawText.slice(0, 2200)}`);
  }

  // 仅剥离个人隐私（手机号、邮箱、身份证、公司名、尊称），保留用于经营核算的硬数字（发往外部模型前会由通道层统一脱敏还原）
  const stripPiiKeepNumbers = (s: string): string => {
    const { text: red, map } = redact(s);
    return red.replace(/\[AMOUNT_\d+\]/g, (ph) => map[ph] ?? ph);
  };

  const redactedSummary = stripPiiKeepNumbers(rawSummary);
  const redactedExcerpt = stripPiiKeepNumbers(excerptBlocks.join('\n')).slice(0, MAX_EXCERPT_CHARS);
  const redactedMetrics = extractedMetrics.map((m) => stripPiiKeepNumbers(m));
  const rawTextPreview = rawText.slice(0, MAX_PREVIEW_CHARS);

  return {
    id: input.id,
    sessionId: input.sessionId,
    fileName: input.fileName.trim().slice(0, 120),
    fileType,
    byteSize: input.buffer.byteLength,
    uploadedBy: input.uploadedBy.trim().slice(0, 60) || '我',
    uploadedAt: input.uploadedAt,
    summary: redactedSummary,
    ...(pageCount !== undefined ? { pageCount } : {}),
    ...(sheets ? { sheets } : {}),
    extractedMetrics: redactedMetrics,
    redactedExcerpt,
    rawTextPreview,
    ...(warnings.length ? { warnings } : {}),
  };
}

/** 将本会话上传的本地 PDF/Excel/CSV 格式化为顾问上下文实证块 */
export function formatDataFeedsForPrompt(
  feeds: readonly DataFeedAttachment[] | undefined,
  maxChars = 1500,
  locale: Locale = 'zh-CN',
): string {
  if (!feeds || feeds.length === 0) return '';
  const isEn = locale === 'en-US';
  const lines: string[] = [
    isEn
      ? '[Uploaded Local Files & Real Numbers (cite these exact figures rather than guessing)]'
      : '【用户上传的本地实证材料（请优先引用其中真实数字，不要无视或编造）】',
  ];
  for (const f of feeds.slice(-5)) {
    lines.push(`- ${f.fileName} (${f.summary})`);
    if (f.extractedMetrics.length > 0) {
      lines.push(isEn ? `  Key figures: ${f.extractedMetrics.slice(0, 5).join('; ')}` : `  关键数：${f.extractedMetrics.slice(0, 5).join('；')}`);
    }
    if (f.redactedExcerpt) {
      const compact = f.redactedExcerpt.replace(/\s+/g, ' ').slice(0, 360);
      lines.push(isEn ? `  Excerpt: ${compact}` : `  摘录：${compact}`);
    }
  }
  const joined = lines.join('\n');
  return joined.length <= maxChars ? joined : `${joined.slice(0, maxChars - 1)}…`;
}

const DEFAULT_FX_RATES: Record<CurrencyCode, number> = {
  CNY: 1,
  USD: 7.2,
  EUR: 7.8,
  GBP: 9.1,
  SGD: 5.4,
};

/** 从上传的 CSV/XLSX 表格列统计中自动提取单账本初值（不编造缺失项）。 */
export function extractLedgerInitialValuesFromFeeds(
  feeds: readonly DataFeedAttachment[],
  now = Date.now(),
): Partial<SessionLedgerState> | null {
  let monthlyRevenue: number | null = null;
  let monthlyCost: number | null = null;
  let grossMarginPct: number | null = null;
  let initialInvest: number | null = null;
  let unitPrice: number | null = null;
  let unitCost: number | null = null;
  let cac: number | null = null;
  let currency: CurrencyCode | null = null;
  let extractedFromFileId: string | undefined;

  for (const f of [...feeds].reverse()) {
    if (!currency) {
      const sample = `${f.summary} ${f.rawTextPreview}`;
      if (/\$|\bUSD\b|美元|美金/i.test(sample)) currency = 'USD';
      else if (/€|\bEUR\b|欧元/i.test(sample)) currency = 'EUR';
      else if (/£|\bGBP\b|英镑/i.test(sample)) currency = 'GBP';
      else if (/S\$|\bSGD\b|新币/i.test(sample)) currency = 'SGD';
    }
    for (const s of f.sheets ?? []) {
      const assignByLabel = (label: string, numVal: number, sumVal: number) => {
        const col = label.toLowerCase();
        if (monthlyRevenue === null && /(营收|收入|流水|销售额|revenue|sales|mrr)/i.test(col)) {
          monthlyRevenue = Math.round(numVal * 100) / 100;
          extractedFromFileId = f.id;
        } else if (monthlyCost === null && /(成本|支出|费用|房租|开销|cost|expense|opex)/i.test(col) && !/(获客|单客|单件|cac|unit)/i.test(col)) {
          monthlyCost = Math.round(numVal * 100) / 100;
          extractedFromFileId = f.id;
        } else if (grossMarginPct === null && /(毛利率|gross\s*margin)/i.test(col)) {
          grossMarginPct = Math.round(numVal * 100) / 100;
          extractedFromFileId = f.id;
        } else if (initialInvest === null && /(投入|预算|启动|装修|开模|capex|investment|startup)/i.test(col)) {
          initialInvest = Math.round(sumVal * 100) / 100;
          extractedFromFileId = f.id;
        } else if (unitPrice === null && /(客单价|单价|售价|price|arpu|aov)/i.test(col)) {
          unitPrice = Math.round(numVal * 100) / 100;
          extractedFromFileId = f.id;
        } else if (unitCost === null && /(单件成本|单客成本|unit\s*cost|cogs)/i.test(col)) {
          unitCost = Math.round(numVal * 100) / 100;
          extractedFromFileId = f.id;
        } else if (cac === null && /(获客成本|拉新成本|cac)/i.test(col)) {
          cac = Math.round(numVal * 100) / 100;
          extractedFromFileId = f.id;
        }
      };

      for (const st of s.numericStats) {
        const val = st.latest ?? st.avg;
        assignByLabel(st.column, st.avg, st.sum);
        if (grossMarginPct === null && /(毛利率|gross\s*margin)/i.test(st.column)) {
          grossMarginPct = Math.round(val * 100) / 100;
          extractedFromFileId = f.id;
        }
      }

      // 兼容两列键值对式表格（例如「指标,数值(USD)\nInitial Investment,12000\nMonthly Revenue,4500」）
      for (const row of s.sampleRows ?? []) {
        const cells = Array.isArray(row) ? row : Object.values(row);
        if (cells.length < 2) continue;
        const keyCell = String(cells[0] ?? '').trim();
        const valCell = String(cells[1] ?? '').trim();
        if (!keyCell || !valCell) continue;
        const cleaned = valCell.replace(/[,¥￥$€£%\s]|USD|CNY|RMB|EUR|GBP|SGD/gi, '');
        const parsedNum = Number(cleaned);
        if (!Number.isFinite(parsedNum)) continue;
        assignByLabel(keyCell, parsedNum, parsedNum);
      }
    }
  }

  // 若仅有营收与毛利列但缺毛利率，自动推算毛利率
  if (grossMarginPct === null && monthlyRevenue && monthlyRevenue > 0) {
    for (const f of [...feeds].reverse()) {
      for (const s of f.sheets ?? []) {
        const gmStat = s.numericStats.find((st) => /^(?:毛利|gross\s*profit)$/i.test(st.column.trim()));
        if (gmStat && gmStat.avg > 0 && gmStat.avg <= monthlyRevenue) {
          grossMarginPct = Math.round((gmStat.avg / monthlyRevenue) * 1000) / 10;
          extractedFromFileId = extractedFromFileId ?? f.id;
          break;
        }
      }
      if (grossMarginPct !== null) break;
    }
  }

  if (!extractedFromFileId) return null;
  const resolvedCurrency: CurrencyCode = currency ?? 'CNY';
  return {
    currency: resolvedCurrency,
    fxRate: DEFAULT_FX_RATES[resolvedCurrency],
    ...(initialInvest !== null ? { initialInvest } : {}),
    ...(monthlyRevenue !== null ? { monthlyRevenue } : {}),
    ...(monthlyCost !== null ? { monthlyCost } : {}),
    ...(grossMarginPct !== null ? { grossMarginPct } : {}),
    ...(unitPrice !== null ? { unitPrice } : {}),
    ...(unitCost !== null ? { unitCost } : {}),
    ...(cac !== null ? { cac } : {}),
    extractedFromFileId,
    updatedAt: now,
  };
}
