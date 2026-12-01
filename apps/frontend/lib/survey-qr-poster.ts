/**
 * 微信扫码校园田野调查矢量海报生成器与回收质量遥测安全解析引擎
 *
 * 零第三方运行时依赖、对全站 17 条路由首屏同步体积零冲击（0.0 KB，仅在发布回收台按需动态导入）：
 * 1. 纯 TypeScript 实现 ISO/IEC 18004 标准二维码矩阵编码（Version 1–10，Byte 模式，纠错等级 L，
 *    GF(256) Reed–Solomon 纠错码字、定位/校正/时序功能图案与 8 掩码最低惩罚自动优选）；
 * 2. 生成高对比度可打印、可转发微信群的国赛规范纯矢量海报 SVG（全程使用 rgb(...) 色彩表示，
 *    零裸十六进制色值、零脚本与外链资源，内置问卷标题、匿名学术用途声明、发布版本号、防伪校验码与直达短链）；
 * 3. 提供田野回收遥测回执严格校验器 parseFieldworkTelemetry 与零抛错降级包装器 tryParseFieldworkTelemetry。
 */

export const SURVEY_POSTER_SCHEMA = 'SurveyWechatPoster/v1' as const;
export const FIELDWORK_TELEMETRY_SCHEMA = 'SurveyFieldworkTelemetry/v1' as const;
export const SPEEDER_DURATION_THRESHOLD_MS = 15_000;
export const SPEEDER_DURATION_THRESHOLD_SECONDS = 15;
export const MAX_SURVEY_DURATION_MS = 86_400_000;

export interface QrMatrix {
  readonly version: number;
  readonly size: number;
  readonly mask: number;
  readonly modules: readonly (readonly boolean[])[];
}

export interface SurveyPosterInput {
  readonly releaseId: string;
  readonly token: string;
  readonly shareUrl: string;
  readonly title: string;
  readonly questionnaireRevision: number;
  readonly classification?: 'actual' | 'synthetic';
  readonly academicStatement?: string;
  readonly maxResponses?: number;
}

export interface SurveyPosterArtifact {
  readonly schema: typeof SURVEY_POSTER_SCHEMA;
  readonly svg: string;
  readonly fileName: string;
  readonly verificationCode: string;
  readonly shortDisplayUrl: string;
  readonly qrVersion: number;
  readonly qrSize: number;
}

export interface QuotaProgressItem {
  readonly questionId: string;
  readonly choiceCode: string;
  readonly label: string;
  readonly currentCount: number;
  readonly maxCount: number;
  readonly remainingCount: number;
  readonly fillRatio: number;
  readonly full: boolean;
}

export interface FieldworkTelemetry {
  readonly schema: typeof FIELDWORK_TELEMETRY_SCHEMA;
  readonly releaseId: string | null;
  readonly responseCount: number;
  readonly maxResponses: number;
  readonly perIpLimit: number;
  readonly uniqueIpCount: number;
  readonly medianDurationSeconds: number | null;
  readonly speederCount: number;
  readonly speederRatePct: number;
  readonly attentionFailedCount: number;
  readonly quotaProgress: readonly QuotaProgressItem[];
  readonly anyQuotaFull: boolean;
}

// ============================================================================
// ISO/IEC 18004 QR Code (Versions 1..10, EC Level L, Byte Mode)
// ============================================================================

interface QrVersionSpec {
  readonly version: number;
  readonly totalCodewords: number;
  readonly ecCodewordsPerBlock: number;
  readonly group1Blocks: number;
  readonly group1DataCodewords: number;
  readonly group2Blocks: number;
  readonly group2DataCodewords: number;
  readonly alignmentCenters: readonly number[];
}

const QR_VERSION_L_SPECS: readonly QrVersionSpec[] = [
  { version: 1, totalCodewords: 26, ecCodewordsPerBlock: 7, group1Blocks: 1, group1DataCodewords: 19, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [] },
  { version: 2, totalCodewords: 44, ecCodewordsPerBlock: 10, group1Blocks: 1, group1DataCodewords: 34, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 18] },
  { version: 3, totalCodewords: 70, ecCodewordsPerBlock: 15, group1Blocks: 1, group1DataCodewords: 55, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 22] },
  { version: 4, totalCodewords: 100, ecCodewordsPerBlock: 20, group1Blocks: 1, group1DataCodewords: 80, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 26] },
  { version: 5, totalCodewords: 134, ecCodewordsPerBlock: 26, group1Blocks: 1, group1DataCodewords: 108, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 30] },
  { version: 6, totalCodewords: 172, ecCodewordsPerBlock: 18, group1Blocks: 2, group1DataCodewords: 68, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 34] },
  { version: 7, totalCodewords: 196, ecCodewordsPerBlock: 20, group1Blocks: 2, group1DataCodewords: 78, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 22, 38] },
  { version: 8, totalCodewords: 242, ecCodewordsPerBlock: 24, group1Blocks: 2, group1DataCodewords: 97, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 24, 42] },
  { version: 9, totalCodewords: 292, ecCodewordsPerBlock: 30, group1Blocks: 2, group1DataCodewords: 116, group2Blocks: 0, group2DataCodewords: 0, alignmentCenters: [6, 26, 46] },
  { version: 10, totalCodewords: 346, ecCodewordsPerBlock: 18, group1Blocks: 2, group1DataCodewords: 68, group2Blocks: 2, group2DataCodewords: 69, alignmentCenters: [6, 28, 50] },
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 256) x ^= 285; // Primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d = 285)
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function buildReedSolomonGenerator(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function computeReedSolomonRemainder(data: readonly number[], degree: number): number[] {
  const gen = buildReedSolomonGenerator(degree);
  const rem = new Uint8Array(degree);
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[degree - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < degree; j += 1) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return Array.from(rem);
}

function appendBits(bits: number[], value: number, bitLength: number): void {
  for (let i = bitLength - 1; i >= 0; i -= 1) {
    bits.push((value >>> i) & 1);
  }
}

function computeFormatBits(ecIndicator: number, mask: number): number {
  const data = ((ecIndicator & 3) << 3) | (mask & 7);
  let rem = data << 10;
  for (let i = 14; i >= 10; i -= 1) {
    if ((rem >>> i) & 1) {
      rem ^= 1335 << (i - 10); // Generator 0x537 = 1335
    }
  }
  return ((data << 10) | rem) ^ 21522; // XOR mask 0x5412 = 21522
}

function computeVersionBits(version: number): number {
  let rem = version << 12;
  for (let i = 17; i >= 12; i -= 1) {
    if ((rem >>> i) & 1) {
      rem ^= 7973 << (i - 12); // Golay generator 0x1f25 = 7973
    }
  }
  return (version << 12) | rem;
}

function drawFormatBits(
  modules: boolean[][],
  isFunction: boolean[][],
  size: number,
  ecIndicator: number,
  mask: number,
): void {
  const bits = computeFormatBits(ecIndicator, mask);
  const setMod = (r: number, c: number, dark: boolean) => {
    modules[r][c] = dark;
    isFunction[r][c] = true;
  };
  for (let i = 0; i <= 5; i += 1) setMod(8, i, ((bits >>> i) & 1) === 1);
  setMod(8, 7, ((bits >>> 6) & 1) === 1);
  setMod(8, 8, ((bits >>> 7) & 1) === 1);
  setMod(7, 8, ((bits >>> 8) & 1) === 1);
  for (let i = 9; i < 15; i += 1) setMod(14 - i, 8, ((bits >>> i) & 1) === 1);

  for (let i = 0; i < 8; i += 1) setMod(size - 1 - i, 8, ((bits >>> i) & 1) === 1);
  for (let i = 8; i < 15; i += 1) setMod(8, size - 15 + i, ((bits >>> i) & 1) === 1);
  setMod(size - 8, 8, true); // Dark module
}

function maskBit(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function computePenaltyScore(modules: readonly (readonly boolean[])[]): number {
  const n = modules.length;
  let penalty = 0;

  // N1: Adjacent modules in row/column of same color
  for (let r = 0; r < n; r += 1) {
    let runColor = modules[r][0];
    let runLen = 1;
    for (let c = 1; c < n; c += 1) {
      if (modules[r][c] === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let c = 0; c < n; c += 1) {
    let runColor = modules[0][c];
    let runLen = 1;
    for (let r = 1; r < n; r += 1) {
      if (modules[r][c] === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // N2: 2x2 blocks of same color
  for (let r = 0; r < n - 1; r += 1) {
    for (let c = 0; c < n - 1; c += 1) {
      const v = modules[r][c];
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
        penalty += 3;
      }
    }
  }

  // N3: Finder-like 1:1:3:1:1 patterns with 4 light modules on either side
  const matchesFinderLike = (line: readonly boolean[], start: number): boolean => {
    const p1 = [true, false, true, true, true, false, true, false, false, false, false];
    const p2 = [false, false, false, false, true, false, true, true, true, false, true];
    let m1 = true;
    let m2 = true;
    for (let k = 0; k < 11; k += 1) {
      if (line[start + k] !== p1[k]) m1 = false;
      if (line[start + k] !== p2[k]) m2 = false;
    }
    return m1 || m2;
  };
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c <= n - 11; c += 1) {
      if (matchesFinderLike(modules[r], c)) penalty += 40;
    }
  }
  for (let c = 0; c < n; c += 1) {
    const colLine = Array.from({ length: n }, (_, r) => modules[r][c]);
    for (let r = 0; r <= n - 11; r += 1) {
      if (matchesFinderLike(colLine, r)) penalty += 40;
    }
  }

  // N4: Balance of dark modules
  let darkCount = 0;
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (modules[r][c]) darkCount += 1;
    }
  }
  const total = n * n;
  const kSteps = Math.ceil(Math.abs(darkCount * 20 - total * 10) / total) - 1;
  if (kSteps > 0) penalty += kSteps * 10;

  return penalty;
}

export function encodeQrMatrix(payload: string): QrMatrix {
  const trimmed = String(payload ?? '').trim();
  if (!trimmed) {
    throw new Error('二维码编码内容不能为空。');
  }
  const utf8Bytes = Array.from(new TextEncoder().encode(trimmed));
  if (utf8Bytes.length > 271) {
    throw new Error('二维码链接长度超出海报单码容量上限（最多 271 字节）。');
  }

  const spec = QR_VERSION_L_SPECS.find(item => {
    const dataCodewords =
      item.group1Blocks * item.group1DataCodewords + item.group2Blocks * item.group2DataCodewords;
    const countBits = item.version <= 9 ? 8 : 16;
    const maxBytes = Math.floor((dataCodewords * 8 - 4 - countBits) / 8);
    return utf8Bytes.length <= maxBytes;
  });
  if (!spec) {
    throw new Error('未找到匹配的二维码版本规格。');
  }

  const dataCapacityCodewords =
    spec.group1Blocks * spec.group1DataCodewords + spec.group2Blocks * spec.group2DataCodewords;
  const countBits = spec.version <= 9 ? 8 : 16;
  const bitStream: number[] = [];
  appendBits(bitStream, 4, 4); // Byte mode indicator 0100
  appendBits(bitStream, utf8Bytes.length, countBits);
  for (const b of utf8Bytes) appendBits(bitStream, b, 8);

  const capacityBits = dataCapacityCodewords * 8;
  appendBits(bitStream, 0, Math.min(4, capacityBits - bitStream.length));
  appendBits(bitStream, 0, (8 - (bitStream.length % 8)) % 8);

  const dataCodewords: number[] = [];
  for (let i = 0; i < bitStream.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j += 1) byte = (byte << 1) | bitStream[i + j];
    dataCodewords.push(byte);
  }
  const padBytes = [236, 17]; // 0xEC, 0x11
  let padIdx = 0;
  while (dataCodewords.length < dataCapacityCodewords) {
    dataCodewords.push(padBytes[padIdx % 2]);
    padIdx += 1;
  }

  // Split into RS blocks & interleave
  const dataBlocks: number[][] = [];
  const ecBlocks: number[][] = [];
  let offset = 0;
  for (let b = 0; b < spec.group1Blocks; b += 1) {
    const block = dataCodewords.slice(offset, offset + spec.group1DataCodewords);
    offset += spec.group1DataCodewords;
    dataBlocks.push(block);
    ecBlocks.push(computeReedSolomonRemainder(block, spec.ecCodewordsPerBlock));
  }
  for (let b = 0; b < spec.group2Blocks; b += 1) {
    const block = dataCodewords.slice(offset, offset + spec.group2DataCodewords);
    offset += spec.group2DataCodewords;
    dataBlocks.push(block);
    ecBlocks.push(computeReedSolomonRemainder(block, spec.ecCodewordsPerBlock));
  }

  const interleaved: number[] = [];
  const maxDataLen = Math.max(spec.group1DataCodewords, spec.group2DataCodewords);
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const block of dataBlocks) {
      if (i < block.length) interleaved.push(block[i]);
    }
  }
  for (let i = 0; i < spec.ecCodewordsPerBlock; i += 1) {
    for (const ec of ecBlocks) {
      interleaved.push(ec[i]);
    }
  }

  const size = 17 + 4 * spec.version;
  const baseModules: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const isFunction: boolean[][] = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));

  const setFunc = (r: number, c: number, dark: boolean) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    baseModules[r][c] = dark;
    isFunction[r][c] = true;
  };

  // Finder patterns + white separators at 3 corners
  const drawFinder = (topR: number, leftC: number) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const rr = topR + dr;
        const cc = leftC + dc;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFunc(rr, cc, inOuter && (onBorder || inCore));
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const centers = spec.alignmentCenters;
  for (let i = 0; i < centers.length; i += 1) {
    for (let j = 0; j < centers.length; j += 1) {
      if (
        (i === 0 && j === 0) ||
        (i === 0 && j === centers.length - 1) ||
        (i === centers.length - 1 && j === 0)
      ) {
        continue;
      }
      const cr = centers[i];
      const cc = centers[j];
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(cr + dr, cc + dc, dist !== 1);
        }
      }
    }
  }

  // Version info blocks for Version >= 7
  if (spec.version >= 7) {
    const vBits = computeVersionBits(spec.version);
    for (let i = 0; i < 18; i += 1) {
      const dark = ((vBits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunc(a, b, dark);
      setFunc(b, a, dark);
    }
  }

  // Reserve format info slots before placing data bits
  drawFormatBits(baseModules, isFunction, size, 1, 0);

  // Zigzag upward/downward 2-column data bit placement
  let bitIdx = 0;
  const totalDataAndEcBits = interleaved.length * 8;
  let upward = true;
  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) rightCol = 5;
    for (let step = 0; step < size; step += 1) {
      const r = upward ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc += 1) {
        const c = rightCol - dc;
        if (!isFunction[r][c]) {
          let dark = false;
          if (bitIdx < totalDataAndEcBits) {
            const byte = interleaved[bitIdx >>> 3];
            dark = ((byte >>> (7 - (bitIdx & 7))) & 1) === 1;
          }
          baseModules[r][c] = dark;
          bitIdx += 1;
        }
      }
    }
    upward = !upward;
  }

  // Evaluate all 8 masks (EC level L -> format indicator 0b01 = 1)
  let bestMask = 0;
  let bestPenalty = Number.POSITIVE_INFINITY;
  let bestGrid: boolean[][] = baseModules;

  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = baseModules.map(row => [...row]);
    const funcCopy = isFunction.map(row => [...row]);
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        if (!funcCopy[r][c] && maskBit(mask, r, c)) {
          candidate[r][c] = !candidate[r][c];
        }
      }
    }
    drawFormatBits(candidate, funcCopy, size, 1, mask);
    const score = computePenaltyScore(candidate);
    if (score < bestPenalty) {
      bestPenalty = score;
      bestMask = mask;
      bestGrid = candidate;
    }
  }

  return {
    version: spec.version,
    size,
    mask: bestMask,
    modules: bestGrid,
  };
}

// ============================================================================
// WeChat Fieldwork SVG Poster & Verification Code
// ============================================================================

function sanitizeDisplayText(raw: string | undefined, fallback: string, maxLen = 160): string {
  const cleaned = String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/gu, ' ')
    .replace(/[\u3010\u3011\u300c\u300d\u300e\u300f]/gu, '')
    .replace(/\*\*/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLen);
}

function escapeXml(raw: string): string {
  return raw
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;')
    .replace(/'/gu, '&apos;');
}

function fnv1aHex(input: string, seed = 2166136261): string {
  let h = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(16).toUpperCase().padStart(8, '0');
}

export function computePosterVerificationCode(input: {
  readonly releaseId: string;
  readonly token: string;
  readonly questionnaireRevision: number;
}): string {
  const rev = Math.max(1, Math.floor(Number(input.questionnaireRevision) || 1));
  const canonical = `${String(input.releaseId).trim()}|${String(input.token).trim()}|v${rev}`;
  const left = fnv1aHex(canonical, 2166136261).slice(0, 4);
  const right = fnv1aHex(canonical, 2654435761).slice(0, 4);
  return `EVX-V${rev}-${left}${right}`;
}

export function formatShortDisplayUrl(shareUrl: string): string {
  const trimmed = String(shareUrl ?? '').trim();
  if (!trimmed) return '/s/待生成链接';
  if (trimmed.length <= 54) return trimmed;
  return `${trimmed.slice(0, 34)}…${trimmed.slice(-14)}`;
}

function wrapPosterTitle(title: string, lineMaxChars = 17): [string, string | null] {
  const chars = Array.from(title);
  if (chars.length <= lineMaxChars) return [title, null];
  const first = chars.slice(0, lineMaxChars).join('');
  const rest = chars.slice(lineMaxChars);
  const second =
    rest.length > lineMaxChars
      ? `${rest.slice(0, lineMaxChars - 1).join('')}…`
      : rest.join('');
  return [first, second];
}

export function renderWechatFieldworkPosterSvg(input: SurveyPosterInput): string {
  const safeShareUrl = String(input.shareUrl ?? '').trim();
  if (!safeShareUrl || /[\u0000-\u001f\s]/u.test(safeShareUrl)) {
    throw new Error('调查填写链接无效，无法生成扫码海报。');
  }
  if (!/^[A-Za-z0-9_-]{43}$/u.test(String(input.token ?? ''))) {
    throw new Error('调查访问令牌长度或字符集不符合 43 位安全规范。');
  }
  const rev = Math.max(1, Math.floor(Number(input.questionnaireRevision) || 1));
  const title = sanitizeDisplayText(input.title, '专题社会调查研究问卷', 80);
  const [titleLine1, titleLine2] = wrapPosterTitle(title, 17);
  const isSynthetic = input.classification === 'synthetic';
  const defaultStatement = isSynthetic
    ? '本次发布为合成流程验收专用问卷，回答仅用于课题组内部流程联调校核，不计入正式田野实证样本。'
    : '本问卷仅用于高校学术调查与统计汇总研究，全程实行严格匿名作答，不采集姓名、学号或手机号等个人身份信息。';
  const statement = sanitizeDisplayText(input.academicStatement, defaultStatement, 140);
  const [stmtLine1, stmtLine2] = wrapPosterTitle(statement, 31);
  const verificationCode = computePosterVerificationCode({
    releaseId: input.releaseId,
    token: input.token,
    questionnaireRevision: rev,
  });
  const shortUrl = formatShortDisplayUrl(safeShareUrl);
  const qr = encodeQrMatrix(safeShareUrl);

  // Quiet zone >= 4 modules on all 4 sides inside a crisp 384x384 QR frame
  const quietModules = 4;
  const totalGrid = qr.size + quietModules * 2;
  const frameSize = 384;
  const cell = frameSize / totalGrid;
  const frameLeft = (720 - frameSize) / 2;
  const frameTop = 332;

  const pathSegments: string[] = [];
  for (let r = 0; r < qr.size; r += 1) {
    let c = 0;
    while (c < qr.size) {
      if (!qr.modules[r][c]) {
        c += 1;
        continue;
      }
      let end = c + 1;
      while (end < qr.size && qr.modules[r][end]) end += 1;
      const x = Number((frameLeft + (c + quietModules) * cell).toFixed(3));
      const y = Number((frameTop + (r + quietModules) * cell).toFixed(3));
      const w = Number(((end - c) * cell).toFixed(3));
      const h = Number(cell.toFixed(3));
      pathSegments.push(`M${x} ${y}h${w}v${h}h-${w}Z`);
      c = end;
    }
  }

  const maxRespNote =
    typeof input.maxResponses === 'number' && Number.isFinite(input.maxResponses) && input.maxResponses > 0
      ? `单批容量上限 ${Math.floor(input.maxResponses)} 份`
      : '支持手机微信直接扫码作答';

  const ariaLabel = escapeXml(`${title} 微信扫码调查海报（发布版本 v${rev}，防伪校验码 ${verificationCode}）`);

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 1020" width="720" height="1020" role="img" aria-label="${ariaLabel}">`,
    `  <title>${escapeXml(title)} · 田野调查扫码海报</title>`,
    `  <desc>高校学术调查匿名扫码填写海报，发布版本 v${rev}，防伪校验码 ${escapeXml(verificationCode)}。</desc>`,
    `  <rect x="0" y="0" width="720" height="1020" fill="rgb(243, 241, 235)"/>`,
    `  <rect x="36" y="36" width="648" height="948" rx="22" fill="rgb(255, 254, 250)" stroke="rgb(207, 219, 213)" stroke-width="2"/>`,
    `  <rect x="36" y="36" width="648" height="16" rx="8" fill="rgb(0, 127, 114)"/>`,
    `  <g font-family="PingFang SC, Microsoft YaHei, Noto Sans SC, sans-serif">`,
    `    <rect x="76" y="80" width="168" height="32" rx="16" fill="rgb(231, 245, 235)" stroke="rgb(0, 127, 114)" stroke-width="1"/>`,
    `    <text x="160" y="101" text-anchor="middle" font-size="14" font-weight="600" fill="rgb(0, 121, 111)">${isSynthetic ? '合成验收问卷' : '学术田野实证调查'}</text>`,
    `    <text x="644" y="101" text-anchor="end" font-size="14" font-weight="600" fill="rgb(82, 112, 117)">发布版本 v${rev}</text>`,
    `    <text x="360" y="${titleLine2 ? 164 : 182}" text-anchor="middle" font-size="30" font-weight="700" fill="rgb(16, 44, 64)">${escapeXml(titleLine1)}</text>`,
    ...(titleLine2
      ? [`    <text x="360" y="206" text-anchor="middle" font-size="30" font-weight="700" fill="rgb(16, 44, 64)">${escapeXml(titleLine2)}</text>`]
      : []),
    `    <rect x="76" y="236" width="568" height="68" rx="10" fill="rgb(246, 248, 245)" stroke="rgb(218, 227, 221)" stroke-width="1"/>`,
    `    <text x="360" y="${stmtLine2 ? 264 : 276}" text-anchor="middle" font-size="14.5" fill="rgb(76, 97, 105)">${escapeXml(stmtLine1)}</text>`,
    ...(stmtLine2
      ? [`    <text x="360" y="288" text-anchor="middle" font-size="14.5" fill="rgb(76, 97, 105)">${escapeXml(stmtLine2)}</text>`]
      : []),
    `    <rect x="${frameLeft}" y="${frameTop}" width="${frameSize}" height="${frameSize}" rx="16" fill="rgb(255, 255, 255)" stroke="rgb(16, 44, 64)" stroke-width="2.5"/>`,
    `    <path d="${pathSegments.join('')}" fill="rgb(16, 44, 64)" shape-rendering="crispEdges"/>`,
    `    <text x="360" y="756" text-anchor="middle" font-size="20" font-weight="700" fill="rgb(0, 121, 111)">打开微信扫一扫 · 匿名参与填写</text>`,
    `    <text x="360" y="786" text-anchor="middle" font-size="13.5" fill="rgb(104, 124, 130)">自愿参与知情同意 · ${escapeXml(maxRespNote)} · 提交即生成唯一回执</text>`,
    `    <line x1="76" y1="816" x2="644" y2="816" stroke="rgb(220, 227, 223)" stroke-width="1.5"/>`,
    `    <text x="76" y="852" font-size="13" font-weight="600" fill="rgb(82, 112, 117)">直达填写短链</text>`,
    `    <text x="76" y="878" font-size="13.5" font-family="Consolas, Menlo, monospace" fill="rgb(16, 44, 64)">${escapeXml(shortUrl)}</text>`,
    `    <text x="76" y="918" font-size="13" font-weight="600" fill="rgb(82, 112, 117)">版本防伪校验码</text>`,
    `    <text x="76" y="944" font-size="15" font-weight="700" font-family="Consolas, Menlo, monospace" fill="rgb(0, 121, 111)">${escapeXml(verificationCode)}</text>`,
    `    <text x="644" y="944" text-anchor="end" font-size="12.5" fill="rgb(115, 129, 134)">证见结构化调查采信规范</text>`,
    `  </g>`,
    `</svg>`,
  ].join('\n');
}

export function buildWechatFieldworkPoster(input: SurveyPosterInput): SurveyPosterArtifact {
  const rev = Math.max(1, Math.floor(Number(input.questionnaireRevision) || 1));
  const svg = renderWechatFieldworkPosterSvg(input);
  const qr = encodeQrMatrix(String(input.shareUrl ?? '').trim());
  const verificationCode = computePosterVerificationCode({
    releaseId: input.releaseId,
    token: input.token,
    questionnaireRevision: rev,
  });
  const safeStem = sanitizeDisplayText(input.title, '调查问卷', 36).replace(/[<>:"/\\|?*]+/gu, '_');
  const shortId = String(input.releaseId ?? '').replace(/[^A-Za-z0-9]/gu, '').slice(0, 8) || 'release';
  return {
    schema: SURVEY_POSTER_SCHEMA,
    svg,
    fileName: `微信扫码调查海报-${safeStem}-v${rev}-${shortId}.svg`,
    verificationCode,
    shortDisplayUrl: formatShortDisplayUrl(input.shareUrl),
    qrVersion: qr.version,
    qrSize: qr.size,
  };
}

// ============================================================================
// Monotonic Duration Helper & Fieldwork Telemetry Safe Parser
// ============================================================================

export function computeSubmissionDurationMs(openedAtMs: number, submittedAtMs: number): number {
  if (!Number.isFinite(openedAtMs) || !Number.isFinite(submittedAtMs)) return 0;
  const delta = Math.round(submittedAtMs - openedAtMs);
  return Math.min(MAX_SURVEY_DURATION_MS, Math.max(0, delta));
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

function parseNonNegativeInt(value: unknown, fallback: number | null, max = 1_000_000): number {
  if (value === undefined && fallback !== null) return fallback;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > max) {
    throw new Error('田野回收遥测计数字段无效。');
  }
  return value;
}

function parseSafeShortText(value: unknown, maxLen: number, label: string): string {
  if (typeof value !== 'string' || !value.trim() || value.length > maxLen) {
    throw new Error(`${label}格式无效。`);
  }
  if (/[\u0000-\u001f\u007f]/u.test(value)) {
    throw new Error(`${label}包含非法控制字符。`);
  }
  return sanitizeDisplayText(value, '', maxLen);
}

export function parseFieldworkTelemetry(
  value: unknown,
  expectedReleaseId?: string,
): FieldworkTelemetry {
  if (!isPlainRecord(value)) {
    throw new Error('田野回收遥测回执格式无效。');
  }
  const hasTelemetrySignal =
    Object.hasOwn(value, 'uniqueIpCount') ||
    Object.hasOwn(value, 'unique_ip_count') ||
    Object.hasOwn(value, 'uniqueDevices') ||
    Object.hasOwn(value, 'speederCount') ||
    Object.hasOwn(value, 'speeder_count') ||
    Object.hasOwn(value, 'fastResponseCount') ||
    Object.hasOwn(value, 'medianDurationSeconds') ||
    Object.hasOwn(value, 'median_duration_seconds') ||
    Object.hasOwn(value, 'medianDurationMs') ||
    Object.hasOwn(value, 'median_duration_ms') ||
    Object.hasOwn(value, 'quotaProgress') ||
    Object.hasOwn(value, 'quota_progress') ||
    Object.hasOwn(value, 'quotas');

  if (!hasTelemetrySignal) {
    throw new Error('田野回收遥测回执缺少核心指标字段。');
  }

  const rawReleaseId = value.releaseId ?? value.release_id ?? null;
  let releaseId: string | null = null;
  if (rawReleaseId !== null && rawReleaseId !== undefined) {
    releaseId = parseSafeShortText(rawReleaseId, 64, '发布记录标识');
    if (expectedReleaseId && releaseId !== expectedReleaseId) {
      throw new Error('遥测数据不属于当前问卷发布版本。');
    }
  }

  const responseCount = parseNonNegativeInt(
    value.responseCount ?? value.response_count ?? value.totalResponses ?? value.total_responses,
    0,
  );
  const maxResponses = parseNonNegativeInt(
    value.maxResponses ?? value.max_responses,
    5000,
    1_000_000,
  );
  const perIpLimit = parseNonNegativeInt(value.perIpLimit ?? value.per_ip_limit, 10, 100_000);
  const uniqueIpCount = parseNonNegativeInt(
    value.uniqueIpCount ?? value.unique_ip_count ?? value.uniqueDevices ?? value.unique_devices,
    0,
  );
  const speederCount = parseNonNegativeInt(
    value.speederCount ?? value.speeder_count ?? value.fastResponseCount ?? value.fast_response_count,
    0,
  );
  const attentionFailedCount = parseNonNegativeInt(
    value.attentionFailedCount ?? value.attention_failed_count,
    0,
  );

  let medianDurationSeconds: number | null = null;
  const rawSec = value.medianDurationSeconds ?? value.median_duration_seconds;
  const rawMs = value.medianDurationMs ?? value.median_duration_ms;
  if (rawSec !== undefined && rawSec !== null) {
    if (typeof rawSec !== 'number' || !Number.isFinite(rawSec) || rawSec < 0 || rawSec > 86_400) {
      throw new Error('中位作答时长数值无效。');
    }
    medianDurationSeconds = Math.round(rawSec * 10) / 10;
  } else if (rawMs !== undefined && rawMs !== null) {
    if (typeof rawMs !== 'number' || !Number.isFinite(rawMs) || rawMs < 0 || rawMs > MAX_SURVEY_DURATION_MS) {
      throw new Error('中位作答毫秒数值无效。');
    }
    medianDurationSeconds = Math.round((rawMs / 1000) * 10) / 10;
  }

  const rawQuotas = value.quotaProgress ?? value.quota_progress ?? value.quotas ?? [];
  if (!Array.isArray(rawQuotas) || rawQuotas.length > 100) {
    throw new Error('分层配额进度列表格式无效。');
  }
  const quotaProgress: QuotaProgressItem[] = rawQuotas.map(item => {
    if (!isPlainRecord(item)) {
      throw new Error('分层配额条目格式无效。');
    }
    const questionId = parseSafeShortText(item.questionId ?? item.question_id, 64, '配额题项标识');
    const choiceCode = parseSafeShortText(item.choiceCode ?? item.choice_code, 32, '配额选项编码');
    const rawLabel = item.label ?? item.choiceLabel ?? item.choice_label;
    const label =
      typeof rawLabel === 'string' && rawLabel.trim()
        ? sanitizeDisplayText(rawLabel, `${questionId}:${choiceCode}`, 120)
        : `${questionId} · 选项 ${choiceCode}`;
    const currentCount = parseNonNegativeInt(
      item.currentCount ?? item.current_count ?? item.count ?? item.filled,
      0,
    );
    const maxCount = parseNonNegativeInt(
      item.maxCount ?? item.max_count ?? item.limit ?? item.target,
      null,
    );
    if (maxCount < 1) {
      throw new Error('分层配额上限必须为正整数。');
    }
    const remainingCount = Math.max(0, maxCount - currentCount);
    const fillRatio = Math.min(1, currentCount / maxCount);
    const full = Boolean(item.full ?? item.isFull ?? item.is_full) || currentCount >= maxCount;
    return {
      questionId,
      choiceCode,
      label,
      currentCount,
      maxCount,
      remainingCount,
      fillRatio,
      full,
    };
  });

  const speederRatePct =
    responseCount > 0 ? Number(((speederCount / responseCount) * 100).toFixed(1)) : 0;

  return {
    schema: FIELDWORK_TELEMETRY_SCHEMA,
    releaseId,
    responseCount,
    maxResponses,
    perIpLimit,
    uniqueIpCount,
    medianDurationSeconds,
    speederCount,
    speederRatePct,
    attentionFailedCount,
    quotaProgress,
    anyQuotaFull: quotaProgress.some(q => q.full),
  };
}

export function tryParseFieldworkTelemetry(
  value: unknown,
  expectedReleaseId?: string,
): FieldworkTelemetry | null {
  try {
    return parseFieldworkTelemetry(value, expectedReleaseId);
  } catch {
    return null;
  }
}
