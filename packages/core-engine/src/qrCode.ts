// M3.3 零依赖自包含最小 QR Code（ISO/IEC 18004 Byte Mode, Error Correction Level L, Versions 1..6）编码器与 SVG 渲染器。
// 专为本机局域网入房短链与 3 分钟手机问卷短链设计，绝不引入任何外部 npm 依赖。

interface QrVersionSpec {
  version: number;
  size: number;
  dataCodewords: number;
  ecCodewords: number;
  alignmentCenters: readonly number[];
}

// ISO/IEC 18004 Table 7 / Table 9 (EC Level L, single RS block for Versions 1..2; 1-2 blocks for 3..6)
// 为保持编码器精简且 100% 符合规范：Versions 1..6（Level L）覆盖 17..134 字节短链（足以覆盖所有局域网短链）
interface QrBlockSpec {
  version: number;
  size: number;
  totalDataCodewords: number;
  ecPerBlock: number;
  blocks: readonly { count: number; dataCodewords: number }[];
  alignmentCenters: readonly number[];
}

const QR_SPECS: readonly QrBlockSpec[] = [
  { version: 1, size: 21, totalDataCodewords: 19, ecPerBlock: 7, blocks: [{ count: 1, dataCodewords: 19 }], alignmentCenters: [] },
  { version: 2, size: 25, totalDataCodewords: 34, ecPerBlock: 10, blocks: [{ count: 1, dataCodewords: 34 }], alignmentCenters: [6, 18] },
  { version: 3, size: 29, totalDataCodewords: 55, ecPerBlock: 15, blocks: [{ count: 1, dataCodewords: 55 }], alignmentCenters: [6, 22] },
  { version: 4, size: 33, totalDataCodewords: 80, ecPerBlock: 20, blocks: [{ count: 1, dataCodewords: 80 }], alignmentCenters: [6, 26] },
  { version: 5, size: 37, totalDataCodewords: 108, ecPerBlock: 26, blocks: [{ count: 1, dataCodewords: 108 }], alignmentCenters: [6, 30] },
  { version: 6, size: 41, totalDataCodewords: 136, ecPerBlock: 18, blocks: [{ count: 2, dataCodewords: 68 }], alignmentCenters: [6, 34] },
];

// GF(256) 乘法表（本原多项式 x^8 + x^4 + x^3 + x^2 + 1 = 0x11d）
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly: Uint8Array = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(data: Uint8Array, ecLen: number): Uint8Array {
  const gen = rsGeneratorPoly(ecLen);
  const res = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ res[0];
    res.copyWithin(0, 1);
    res[ecLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j++) {
        res[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return res;
}

class BitBuffer {
  private readonly bits: number[] = [];
  push(value: number, bitLen: number) {
    for (let i = bitLen - 1; i >= 0; i--) {
      this.bits.push((value >>> i) & 1);
    }
  }
  get length(): number {
    return this.bits.length;
  }
  toBytes(): Uint8Array {
    const out = new Uint8Array(Math.ceil(this.bits.length / 8));
    for (let i = 0; i < this.bits.length; i++) {
      if (this.bits[i]) out[i >>> 3] |= 1 << (7 - (i & 7));
    }
    return out;
  }
}

export interface QrMatrix {
  version: number;
  size: number;
  /** modules[row][col] = true 表示黑色模块 */
  modules: boolean[][];
}

function selectSpec(byteLen: number): QrBlockSpec {
  // Byte mode header: 4 bits mode (0100) + 8 bits len (for V1..V9) = 12 bits -> needs ceil((12 + byteLen*8)/8) = byteLen + 2 bytes
  const needed = byteLen + 2;
  const spec = QR_SPECS.find((s) => s.totalDataCodewords >= needed);
  if (!spec) {
    throw new Error(`二维码链接长度超出上限（${byteLen} 字节，最大 134 字节）`);
  }
  return spec;
}

function buildCodewords(bytes: Uint8Array, spec: QrBlockSpec): Uint8Array {
  const bb = new BitBuffer();
  bb.push(0b0100, 4); // Byte mode
  bb.push(bytes.length, 8);
  for (const b of bytes) bb.push(b, 8);

  const capBits = spec.totalDataCodewords * 8;
  const term = Math.min(4, capBits - bb.length);
  bb.push(0, term);
  while (bb.length % 8 !== 0) bb.push(0, 1);

  const dataBytes = new Uint8Array(spec.totalDataCodewords);
  const raw = bb.toBytes();
  dataBytes.set(raw.subarray(0, spec.totalDataCodewords));
  let padIdx = raw.length;
  const PAD = [0xec, 0x11];
  for (let p = 0; padIdx < spec.totalDataCodewords; padIdx++, p ^= 1) {
    dataBytes[padIdx] = PAD[p];
  }

  // 分块计算 RS 纠错码并交错
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  for (const grp of spec.blocks) {
    for (let i = 0; i < grp.count; i++) {
      const blk = dataBytes.subarray(offset, offset + grp.dataCodewords);
      offset += grp.dataCodewords;
      dataBlocks.push(blk);
      ecBlocks.push(rsComputeEc(blk, spec.ecPerBlock));
    }
  }

  const out: number[] = [];
  const maxData = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxData; i++) {
    for (const blk of dataBlocks) if (i < blk.length) out.push(blk[i]);
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const ec of ecBlocks) out.push(ec[i]);
  }
  return new Uint8Array(out);
}

// EC Level L (01) + Mask 0 (000) -> 5-bit data = 01000 -> BCH(15,5) + XOR 101010000010010 = 0x77c4
function computeFormatBits(mask: number): number {
  const ecBits = 0b01; // Level L
  const data = (ecBits << 3) | (mask & 0b111);
  let rem = data << 10;
  const poly = 0b10100110111;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) rem ^= poly << (i - 10);
  }
  return ((data << 10) | rem) ^ 0b101010000010010;
}

function maskCondition(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

export function encodeQrMatrix(text: string): QrMatrix {
  const bytes = new TextEncoder().encode(text);
  const spec = selectSpec(bytes.length);
  const n = spec.size;
  const codewords = buildCodewords(bytes, spec);

  const isFunc = Array.from({ length: n }, () => new Uint8Array(n));
  const modules = Array.from({ length: n }, () => Array<boolean>(n).fill(false));

  const setFunc = (r: number, c: number, dark: boolean) => {
    if (r < 0 || r >= n || c < 0 || c >= n) return;
    modules[r][c] = dark;
    isFunc[r][c] = 1;
  };

  // 1) Finder patterns + separators
  const drawFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= n || c < 0 || c >= n) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark = inOuter && (
          dr === 0 || dr === 6 || dc === 0 || dc === 6
          || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)
        );
        setFunc(r, c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, n - 7);
  drawFinder(n - 7, 0);

  // 2) Timing patterns
  for (let i = 8; i < n - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // 3) Alignment patterns
  const centers = spec.alignmentCenters;
  for (const r of centers) {
    for (const c of centers) {
      if ((r <= 8 && c <= 8) || (r <= 8 && c >= n - 9) || (r >= n - 9 && c <= 8)) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(r + dr, c + dc, dist !== 1);
        }
      }
    }
  }

  // 4) Reserve format info + dark module
  setFunc(n - 8, 8, true);
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      if (!isFunc[8][i]) setFunc(8, i, false);
      if (!isFunc[i][8]) setFunc(i, 8, false);
    }
  }
  for (let i = n - 8; i < n; i++) {
    if (!isFunc[8][i]) setFunc(8, i, false);
    if (!isFunc[i][8]) setFunc(i, 8, false);
  }

  // 5) Place data bits in zigzag
  let bitIdx = 0;
  const totalBits = codewords.length * 8;
  let upward = true;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < n; step++) {
      const r = upward ? n - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = right - dx;
        if (isFunc[r][c]) continue;
        let dark = false;
        if (bitIdx < totalBits) {
          dark = Boolean((codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1);
          bitIdx++;
        }
        modules[r][c] = dark;
      }
    }
    upward = !upward;
  }

  // 6) Pick best mask (0..7) by simple run-length + balance penalty
  let bestMask = 0;
  let bestPenalty = Number.POSITIVE_INFINITY;
  for (let mask = 0; mask < 8; mask++) {
    let darkCount = 0;
    let penalty = 0;
    for (let r = 0; r < n; r++) {
      let run = 1;
      let prev = modules[r][0] !== (!isFunc[r][0] && maskCondition(mask, r, 0));
      if (prev) darkCount++;
      for (let c = 1; c < n; c++) {
        const cur = modules[r][c] !== (!isFunc[r][c] && maskCondition(mask, r, c));
        if (cur) darkCount++;
        if (cur === prev) {
          run++;
          if (run === 5) penalty += 3;
          else if (run > 5) penalty += 1;
        } else {
          prev = cur;
          run = 1;
        }
      }
    }
    const pct = (darkCount * 100) / (n * n);
    penalty += Math.floor(Math.abs(pct - 50) / 5) * 10;
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMask = mask;
    }
  }

  // Apply chosen mask
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!isFunc[r][c] && maskCondition(bestMask, r, c)) {
        modules[r][c] = !modules[r][c];
      }
    }
  }

  // 7) Write format information bits
  const fmt = computeFormatBits(bestMask);
  const fbit = (i: number) => Boolean((fmt >>> i) & 1);
  // Around top-left finder
  for (let i = 0; i <= 5; i++) modules[8][i] = fbit(14 - i);
  modules[8][7] = fbit(8);
  modules[8][8] = fbit(7);
  modules[7][8] = fbit(6);
  for (let i = 0; i <= 5; i++) modules[5 - i][8] = fbit(5 - i);
  // Bottom-left & top-right
  for (let i = 0; i < 7; i++) modules[n - 1 - i][8] = fbit(14 - i);
  for (let i = 0; i < 8; i++) modules[8][n - 8 + i] = fbit(7 - i);

  return { version: spec.version, size: n, modules };
}

/** 将 QR 矩阵渲染为轻量内联 SVG 字符串（可直接用于 <img> data URI 或 React dangerouslySetInnerHTML / SVG path） */
export function renderQrSvg(text: string, quietZone = 2): string {
  const qr = encodeQrMatrix(text);
  const total = qr.size + quietZone * 2;
  const rects: string[] = [];
  for (let r = 0; r < qr.size; r++) {
    for (let c = 0; c < qr.size; c++) {
      if (qr.modules[r][c]) {
        rects.push(`M${c + quietZone},${r + quietZone}h1v1h-1z`);
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#ffffff"/><path d="${rects.join('')}" fill="#111111"/></svg>`;
}
