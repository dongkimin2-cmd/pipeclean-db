/** QR 코드 생성기 (45차) — 설정 탭 단지 행의 "신청 페이지 QR" 용. 외부 패키지 없이(package.json 변경 금지) 바이트 모드 · 오류정정 M · 버전 1~40 자동.
 *  ISO/IEC 18004 표준 절차(모드 지시자 → 데이터 코드워드 → 리드-솔로몬 → 인터리브 → 배치 → 마스크 8종 중 벌점 최소 → 포맷·버전 정보). 결과는 boolean 2차원 배열(true = 검은 모듈) */

const ECC_PER_BLOCK_M = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28];
const BLOCKS_M = [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49];
const ECL_M_BITS = 0;   // 포맷 정보의 오류정정 수준 비트 (L=1, M=0, Q=3, H=2)

const rawModules = (ver: number) => {
  let r = (16 * ver + 128) * ver + 64;
  if (ver >= 2) { const n = Math.floor(ver / 7) + 2; r -= (25 * n - 10) * n - 55; if (ver >= 7) r -= 36; }
  return r;
};
const dataCodewords = (ver: number) => Math.floor(rawModules(ver) / 8) - ECC_PER_BLOCK_M[ver] * BLOCKS_M[ver];

/** 문자열(UTF-8) → QR 모듈 행렬. 너무 길면 null */
export function qrMatrix(text: string): boolean[][] | null {
  const bytes = Array.from(new TextEncoder().encode(text));
  let ver = 1;
  for (; ver <= 40; ver++) { const cap = dataCodewords(ver) * 8 - 4 - (ver <= 9 ? 8 : 16); if (bytes.length * 8 <= cap) break; }
  if (ver > 40) return null;
  // 비트열: 모드(0100) · 글자 수 · 데이터 · 종단 · 패딩
  const bits: number[] = [];
  const put = (val: number, len: number) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(4, 4); put(bytes.length, ver <= 9 ? 8 : 16); for (const b of bytes) put(b, 8);
  const capBits = dataCodewords(ver) * 8;
  put(0, Math.min(4, capBits - bits.length));
  while (bits.length % 8) bits.push(0);
  for (let pad = 0xEC; bits.length < capBits; pad ^= 0xEC ^ 0x11) put(pad, 8);
  const data: number[] = []; for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => a * 2 + b, 0));
  const all = interleave(data, ver);
  const size = ver * 4 + 17;
  const modules: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const isFunc: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  drawFunctionPatterns(modules, isFunc, ver, size);
  drawCodewords(modules, isFunc, all, size);
  // 마스크 8종 중 벌점 최소
  let best = -1, bestPen = Infinity;
  for (let m = 0; m < 8; m++) {
    applyMask(modules, isFunc, m, size); drawFormatBits(modules, isFunc, m, size);
    const pen = penalty(modules, size); if (pen < bestPen) { bestPen = pen; best = m; }
    applyMask(modules, isFunc, m, size);   // 되돌림(XOR)
  }
  applyMask(modules, isFunc, best, size); drawFormatBits(modules, isFunc, best, size);
  return modules;
}

/** SVG 문자열 — 모듈 1 = 1 단위, 여백 4모듈(quiet zone), 검은색 */
export function qrSvg(text: string, px = 256): string | null {
  const m = qrMatrix(text); if (!m) return null;
  const n = m.length, q = 4, w = n + q * 2;
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (m[y][x]) d += `M${x + q},${y + q}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${w}" width="${px}" height="${px}" shape-rendering="crispEdges"><rect width="${w}" height="${w}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

/** PNG data URL (캔버스) — 모듈당 scale px, 여백 4모듈 */
export function qrPngDataUrl(text: string, scale = 12): string | null {
  const m = qrMatrix(text); if (!m) return null;
  const n = m.length, q = 4, w = (n + q * 2) * scale;
  const c = document.createElement('canvas'); c.width = w; c.height = w;
  const g = c.getContext('2d'); if (!g) return null;
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, w); g.fillStyle = '#000';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (m[y][x]) g.fillRect((x + q) * scale, (y + q) * scale, scale, scale);
  return c.toDataURL('image/png');
}

/* ---------- 내부 ---------- */
function interleave(data: number[], ver: number): number[] {
  const nb = BLOCKS_M[ver], ecc = ECC_PER_BLOCK_M[ver], raw = Math.floor(rawModules(ver) / 8);
  const shortBlocks = nb - raw % nb, shortLen = Math.floor(raw / nb) - ecc;
  const gen = rsDivisor(ecc);
  const blocks: number[][] = []; let k = 0;
  for (let i = 0; i < nb; i++) {
    const len = shortLen + (i < shortBlocks ? 0 : 1);
    const dat = data.slice(k, k + len); k += len;
    const e = rsRemainder(dat, gen);
    if (i < shortBlocks) dat.push(0);   // 짧은 블록은 자리 하나 비움(인터리브 때 건너뜀)
    blocks.push(dat.concat(e));
  }
  const out: number[] = [];
  for (let i = 0; i < blocks[0].length; i++) for (let j = 0; j < nb; j++) if (i !== shortLen || j >= shortBlocks) out.push(blocks[j][i]);
  return out;
}
function rsDivisor(deg: number): number[] {
  const r = Array(deg).fill(0); r[deg - 1] = 1; let root = 1;
  for (let i = 0; i < deg; i++) { for (let j = 0; j < deg; j++) { r[j] = gfMul(r[j], root); if (j + 1 < deg) r[j] ^= r[j + 1]; } root = gfMul(root, 2); }
  return r;
}
function rsRemainder(data: number[], div: number[]): number[] {
  const r = Array(div.length).fill(0);
  for (const b of data) { const f = b ^ r.shift()!; r.push(0); div.forEach((c, i) => { r[i] ^= gfMul(c, f); }); }
  return r;
}
function gfMul(x: number, y: number): number { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11D); z ^= ((y >>> i) & 1) * x; } return z; }

function drawFunctionPatterns(mod: boolean[][], fn: boolean[][], ver: number, size: number) {
  const set = (x: number, y: number, v: boolean) => { mod[y][x] = v; fn[y][x] = true; };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }   // 타이밍
  const finder = (cx: number, cy: number) => { for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const d = Math.max(Math.abs(dx), Math.abs(dy)); const x = cx + dx, y = cy + dy; if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, d !== 2 && d !== 4); } };
  finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
  const ap = alignPositions(ver, size), n = ap.length;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ap[i] + dx, ap[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }
  // 포맷 정보 자리 예약(값은 drawFormatBits), 버전 정보
  for (let i = 0; i <= 8; i++) { set(8, i, false); set(i, 8, false); }
  for (let i = 0; i < 8; i++) { set(size - 1 - i, 8, false); set(8, size - 1 - i, false); }
  if (ver >= 7) {
    let rem = ver; for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
    const bits = ver << 12 | rem;
    for (let i = 0; i < 18; i++) { const b = ((bits >>> i) & 1) === 1; const a = size - 11 + i % 3, c = Math.floor(i / 3); set(a, c, b); set(c, a, b); }
  }
}
function alignPositions(ver: number, size: number): number[] {
  if (ver === 1) return [];
  const n = Math.floor(ver / 7) + 2;
  const step = ver === 32 ? 26 : Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2;
  const r = [6]; for (let pos = size - 7; r.length < n; pos -= step) r.splice(1, 0, pos);
  return r;
}
function drawCodewords(mod: boolean[][], fn: boolean[][], data: number[], size: number) {
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j, up = ((right + 1) & 2) === 0, y = up ? size - 1 - vert : vert;
      if (!fn[y][x] && i < data.length * 8) { mod[y][x] = ((data[i >>> 3] >>> (7 - (i & 7))) & 1) === 1; i++; }
    }
  }
}
function applyMask(mod: boolean[][], fn: boolean[][], m: number, size: number) {
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    if (fn[y][x]) continue;
    let inv: boolean;
    switch (m) {
      case 0: inv = (x + y) % 2 === 0; break; case 1: inv = y % 2 === 0; break; case 2: inv = x % 3 === 0; break; case 3: inv = (x + y) % 3 === 0; break;
      case 4: inv = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break; case 5: inv = x * y % 2 + x * y % 3 === 0; break;
      case 6: inv = (x * y % 2 + x * y % 3) % 2 === 0; break; default: inv = ((x + y) % 2 + x * y % 3) % 2 === 0;
    }
    if (inv) mod[y][x] = !mod[y][x];
  }
}
function drawFormatBits(mod: boolean[][], fn: boolean[][], mask: number, size: number) {
  const data = ECL_M_BITS << 3 | mask; let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const bits = (data << 10 | rem) ^ 0x5412;
  const set = (x: number, y: number, v: boolean) => { mod[y][x] = v; fn[y][x] = true; };
  const b = (i: number) => ((bits >>> i) & 1) === 1;
  for (let i = 0; i <= 5; i++) set(8, i, b(i));
  set(8, 7, b(6)); set(8, 8, b(7)); set(7, 8, b(8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, b(i));
  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, b(i));
  for (let i = 8; i < 15; i++) set(8, size - 15 + i, b(i));
  set(8, size - 8, true);
}
function penalty(mod: boolean[][], size: number): number {
  // 마스크 선택용 벌점(표준 N1~N4 근사) — 어떤 마스크든 유효한 QR 이고, 벌점은 읽기 좋은 쪽을 고르는 기준일 뿐
  let res = 0;
  const line = (get: (i: number) => boolean) => {
    let run = 1;
    for (let i = 1; i <= size; i++) {
      if (i < size && get(i) === get(i - 1)) run++;
      else { if (run >= 5) res += 3 + (run - 5); run = 1; }
    }
    // 1:1:3:1:1 (파인더 비슷한 무늬) + 앞 또는 뒤 흰 4칸
    for (let i = 0; i + 7 <= size; i++) {
      const v = (k: number) => get(i + k);
      if (v(0) && !v(1) && v(2) && v(3) && v(4) && !v(5) && v(6)) {
        const before = i >= 4 && !get(i - 1) && !get(i - 2) && !get(i - 3) && !get(i - 4);
        const after = i + 10 < size + 1 && i + 10 <= size && !get(i + 7) && !get(i + 8) && !get(i + 9) && (i + 10 >= size || !get(i + 10));
        if (before || after) res += 40;
      }
    }
  };
  for (let y = 0; y < size; y++) line(x => mod[y][x]);
  for (let x = 0; x < size; x++) line(y => mod[y][x]);
  for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) { const c = mod[y][x]; if (c === mod[y][x + 1] && c === mod[y + 1][x] && c === mod[y + 1][x + 1]) res += 3; }
  let dark = 0; for (const row of mod) for (const c of row) if (c) dark++;
  const total = size * size, k = Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1;
  return res + k * 10;
}
