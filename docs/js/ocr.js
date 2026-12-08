// 기둥 사진 → 글자 읽기(OCR) → 층·기둥 번호.
// 엔진(Tesseract.js, WebAssembly)과 영어 글자 데이터는 lib/ocr 에 함께 들어 있어
// 한 번 내려받으면 지하 주차장처럼 인터넷이 안 되는 곳에서도 폰 안에서 읽는다.
import { parsePillarText } from './parser.js';
import { hueSignature } from './color.js';

const LIB = new URL('../lib/ocr/', import.meta.url);
const SIMD_TEST = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);

let workerPromise = null;
let ready = false;

function supportsSimd() {
  try { return WebAssembly.validate(SIMD_TEST); } catch { return false; }
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (globalThis.Tesseract) { resolve(); return; }
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('글자 읽기 엔진을 불러오지 못했어요'));
    document.head.appendChild(s);
  });
}

export function isOcrReady() {
  return ready;
}

export function getWorker(onProgress) {
  if (!workerPromise) {
    workerPromise = (async () => {
      await loadScript(new URL('tesseract.min.js', LIB).href);
      const core = supportsSimd() ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js';
      const worker = await globalThis.Tesseract.createWorker('eng', 1, {
        workerPath: new URL('worker.min.js', LIB).href,
        corePath: new URL(core, LIB).href,
        langPath: new URL('lang', LIB).href.replace(/\/$/, ''),
        workerBlobURL: false,
        gzip: true,
        logger: (m) => onProgress && onProgress(m),
      });
      await worker.setParameters({
        tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-',
        tessedit_pageseg_mode: '11',
        user_defined_dpi: '300',
      });
      ready = true;
      return worker;
    })();
    workerPromise.catch(() => { workerPromise = null; });
  }
  return workerPromise;
}

function sourceSize(src) {
  return {
    w: src.videoWidth || src.naturalWidth || src.width,
    h: src.videoHeight || src.naturalHeight || src.height,
  };
}

// 원본(사진/영상/캔버스)의 일부를 잘라 원하는 크기로 그린 캔버스
export function cropToCanvas(src, crop, maxSide = 1000) {
  const { w, h } = sourceSize(src);
  const c = crop || { x: 0, y: 0, w, h };
  const scale = Math.min(2, maxSide / Math.max(c.w, c.h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(c.w * scale));
  canvas.height = Math.max(1, Math.round(c.h * scale));
  canvas.getContext('2d', { willReadFrequently: true }).drawImage(src, c.x, c.y, c.w, c.h, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function otsu(hist, total) {
  let sum = 0;
  for (let i = 0; i < 256; i += 1) sum += i * hist[i];
  let sumB = 0; let wB = 0; let best = 0; let threshold = 127;
  for (let t = 0; t < 256; t += 1) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB; const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) { best = between; threshold = t; }
  }
  return threshold;
}

// 흑백 + 대비 늘리기. mode: 'normal' | 'invert' | 'binary'
export function enhance(canvas, mode = 'normal') {
  const out = document.createElement('canvas');
  out.width = canvas.width; out.height = canvas.height;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0);
  const img = ctx.getImageData(0, 0, out.width, out.height);
  const d = img.data;
  const n = d.length / 4;
  const lum = new Uint8ClampedArray(n);
  const hist = new Uint32Array(256);
  for (let i = 0; i < n; i += 1) {
    const v = (d[i * 4] * 299 + d[i * 4 + 1] * 587 + d[i * 4 + 2] * 114) / 1000;
    lum[i] = v; hist[lum[i]] += 1;
  }
  let lo = 0; let hi = 255; let acc = 0;
  for (let i = 0; i < 256; i += 1) { acc += hist[i]; if (acc > n * 0.02) { lo = i; break; } }
  acc = 0;
  for (let i = 255; i >= 0; i -= 1) { acc += hist[i]; if (acc > n * 0.02) { hi = i; break; } }
  const range = Math.max(1, hi - lo);
  let threshold = 127;
  let darkText = true;
  if (mode === 'binary') {
    threshold = otsu(hist, n);
    // 글자는 보통 면적이 작다: 밝은 쪽이 적으면 밝은 글자(흰 글씨)로 본다
    let bright = 0;
    for (let i = threshold + 1; i < 256; i += 1) bright += hist[i];
    darkText = bright > n / 2;
  }
  for (let i = 0; i < n; i += 1) {
    let v = ((lum[i] - lo) * 255) / range;
    if (mode === 'invert') v = 255 - v;
    if (mode === 'binary') {
      const isBright = lum[i] > threshold;
      v = (darkText ? isBright : !isBright) ? 255 : 0;
    }
    d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v;
    d[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return out;
}

// ---- 글자 줄 찾기: 사진에서 "표지판 글자"만 골라 잘라낸다 ----
// 기둥 사진에는 조명, 기둥 모서리, 바닥 줄무늬 같은 잡동사니가 많아 그대로 읽으면 OCR이 헷갈린다.
// 1) 밝기를 두 가지 방향(어두운 글자/밝은 글자)으로 이진화  2) 붙어 있는 점 덩어리(연결 요소) 찾기
// 3) 글자처럼 생긴 덩어리만 남기기  4) 높이가 비슷하고 나란한 덩어리를 한 줄로 묶기  5) 줄 기울기 계산
function grayOf(canvas) {
  const { width: w, height: h } = canvas;
  const d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
  const g = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i += 1) g[i] = (d[i * 4] * 299 + d[i * 4 + 1] * 587 + d[i * 4 + 2] * 114) / 1000;
  return { w, h, g };
}

function otsuOf(g, from = 0, to = g.length) {
  const hist = new Uint32Array(256);
  for (let i = from; i < to; i += 1) hist[g[i]] += 1;
  return otsu(hist, to - from);
}

function components(bin, w, h) {
  const labels = new Int32Array(w * h);
  const parent = new Int32Array(Math.ceil((w * h) / 2) + 2);
  const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
  let next = 1;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x;
      if (!bin[i]) continue;
      const left = x > 0 ? labels[i - 1] : 0;
      const up = y > 0 ? labels[i - w] : 0;
      if (!left && !up) {
        if (next >= parent.length - 1) return []; // 잡음이 너무 많은 사진
        parent[next] = next; labels[i] = next; next += 1;
      } else if (left && up) {
        const a = find(left); const b = find(up);
        labels[i] = Math.min(a, b);
        if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
      } else labels[i] = left || up;
    }
  }
  const boxes = new Map();
  for (let i = 0; i < w * h; i += 1) {
    if (!labels[i]) continue;
    const r = find(labels[i]);
    const x = i % w; const y = (i - x) / w;
    let b = boxes.get(r);
    if (!b) { b = { x0: x, y0: y, x1: x, y1: y, area: 0 }; boxes.set(r, b); }
    if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x;
    if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y;
    b.area += 1;
  }
  return [...boxes.values()];
}

function glyphLike(c, w, h) {
  const cw = c.x1 - c.x0 + 1; const ch = c.y1 - c.y0 + 1;
  if (c.x0 === 0 || c.y0 === 0 || c.x1 === w - 1 || c.y1 === h - 1) return false;
  if (ch < h * 0.06 || ch > h * 0.8 || cw > w * 0.5) return false;
  const aspect = cw / ch;
  const fill = c.area / (cw * ch);
  return aspect >= 0.08 && aspect <= 1.6 && fill >= 0.12 && fill <= 0.95;
}

// 주변 평균보다 확실히 밝은(또는 어두운) 점만 글자 후보로 본다(적응형 이진화).
// 사진 전체에 한 기준을 쓰면 어두운 배경 + 주황 띠 + 흰 글자처럼 밝기 층이 셋 이상일 때 글자가 띠에 묻힌다.
function adaptiveMask(g, w, h, polarity, radius, offset = 12) {
  const W1 = w + 1;
  const integral = new Float64Array(W1 * (h + 1));
  for (let y = 0; y < h; y += 1) {
    let row = 0;
    for (let x = 0; x < w; x += 1) {
      row += g[y * w + x];
      integral[(y + 1) * W1 + x + 1] = integral[y * W1 + x + 1] + row;
    }
  }
  const bin = new Uint8Array(w * h);
  for (let y = 0; y < h; y += 1) {
    const ya = Math.max(0, y - radius); const yb = Math.min(h, y + radius + 1);
    for (let x = 0; x < w; x += 1) {
      const xa = Math.max(0, x - radius); const xb = Math.min(w, x + radius + 1);
      const sum = integral[yb * W1 + xb] - integral[ya * W1 + xb] - integral[yb * W1 + xa] + integral[ya * W1 + xa];
      const mean = sum / ((xb - xa) * (yb - ya));
      const v = g[y * w + x];
      bin[y * w + x] = polarity === 'light' ? v > mean + offset : v < mean - offset;
    }
  }
  return bin;
}

export function findTextLines(canvas) {
  const { w, h, g } = grayOf(canvas);
  const radius = Math.max(12, Math.round(Math.min(w, h) / 6));
  const lines = [];
  for (const polarity of ['dark', 'light']) {
    const bin = adaptiveMask(g, w, h, polarity, radius);
    const comps = components(bin, w, h).filter((c) => glyphLike(c, w, h))
      .map((c) => ({ ...c, cx: (c.x0 + c.x1) / 2, cy: (c.y0 + c.y1) / 2, ch: c.y1 - c.y0 + 1, cw: c.x1 - c.x0 + 1 }))
      .sort((a, b) => b.area - a.area).slice(0, 160);
    // 나란한 덩어리 묶기
    const parent = comps.map((_, i) => i);
    const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
    for (let i = 0; i < comps.length; i += 1) {
      for (let j = i + 1; j < comps.length; j += 1) {
        const a = comps[i]; const b = comps[j];
        const hMax = Math.max(a.ch, b.ch);
        if (Math.min(a.ch, b.ch) / hMax < 0.6) continue;
        if (Math.abs(a.cy - b.cy) > hMax * 0.35) continue;
        const gap = Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1);
        if (gap > hMax * 1.3) continue;
        parent[find(i)] = find(j);
      }
    }
    const groups = new Map();
    comps.forEach((c, i) => {
      const r = find(i);
      if (!groups.has(r)) groups.set(r, []);
      groups.get(r).push(c);
    });
    for (const members of groups.values()) {
      const k = members.length;
      if (k > 7) continue; // 줄무늬·격자 같은 반복 무늬
      const heights = members.map((m) => m.ch);
      const uniform = Math.min(...heights) / Math.max(...heights);
      const x0 = Math.min(...members.map((m) => m.x0)); const x1 = Math.max(...members.map((m) => m.x1));
      const y0 = Math.min(...members.map((m) => m.y0)); const y1 = Math.max(...members.map((m) => m.y1));
      const avgH = heights.reduce((s, v) => s + v, 0) / k;
      // 기울기: 글자 아래끝의 직선 회귀
      let angle = 0;
      if (k >= 2) {
        const xs = members.map((m) => m.cx); const ys = members.map((m) => m.y1);
        const mx = xs.reduce((s, v) => s + v, 0) / k; const my = ys.reduce((s, v) => s + v, 0) / k;
        let num = 0; let den = 0;
        for (let i = 0; i < k; i += 1) { num += (xs[i] - mx) * (ys[i] - my); den += (xs[i] - mx) ** 2; }
        angle = den > 0 ? Math.atan(num / den) : 0;
        if (Math.abs(angle) > 0.3) angle = 0;
      }
      const countFactor = k === 1 ? 0.35 : k <= 5 ? 1 : 0.6;
      const area = members.reduce((s, m) => s + m.area, 0);
      lines.push({ polarity, x0, y0, x1, y1, angle, k, avgH, score: area * uniform * countFactor });
    }
  }
  return lines.sort((a, b) => b.score - a.score);
}

// 찾은 줄을 잘라 바로 세우고(기울기 보정), 글자 높이를 OCR이 좋아하는 크기로 맞춘 흑백 이미지
export function lineImage(src, line, targetH = 46) {
  const pad = line.avgH * 0.35;
  const bx = Math.max(0, line.x0 - pad); const by = Math.max(0, line.y0 - pad);
  const bw = Math.min(src.width - bx, line.x1 - line.x0 + 2 * pad);
  const bh = Math.min(src.height - by, line.y1 - line.y0 + 2 * pad);
  const scale = targetH / line.avgH;
  const out = document.createElement('canvas');
  out.width = Math.max(8, Math.round(bw * scale)); out.height = Math.max(8, Math.round(bh * scale));
  const ctx = out.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = line.polarity === 'dark' ? '#fff' : '#000'; // 회전으로 생긴 모서리가 글자로 보이지 않게
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate(-line.angle);
  ctx.scale(scale, scale);
  ctx.drawImage(src, bx, by, bw, bh, -bw / 2, -bh / 2, bw, bh);
  // 줄 안에서 다시 이진화: 글자는 검정, 바탕은 흰색
  const { g } = grayOf(out);
  const t = otsuOf(g);
  const img = ctx.getImageData(0, 0, out.width, out.height);
  for (let i = 0; i < g.length; i += 1) {
    const fg = line.polarity === 'dark' ? g[i] <= t : g[i] > t;
    const v = fg ? 0 : 255;
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.putImageData(img, 0, 0);
  return spreadGlyphs(out, targetH);
}

// 이진화된 줄 이미지를 손본다:
// ① 가장자리에 닿은 조각(옆 줄 글자 끄트머리 등)을 지우고
// ② 빈 세로줄을 기준으로 글자를 나눠 일정한 간격으로 다시 늘어놓는다.
//    주차장 표지판은 폭이 좁은 글꼴이 많아 "11"처럼 붙어 보이는 글자를 OCR이 하나로 읽는 일이 잦다.
export function spreadGlyphs(canvas, targetH = 46) {
  const W = canvas.width; const H = canvas.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, W, H);
  const d = img.data;
  const ink = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i += 1) ink[i] = d[i * 4] < 128 ? 1 : 0;
  const stack = [];
  for (let x = 0; x < W; x += 1) stack.push(x, (H - 1) * W + x);
  for (let y = 0; y < H; y += 1) stack.push(y * W, y * W + W - 1);
  while (stack.length) {
    const i = stack.pop();
    if (i < 0 || i >= W * H || !ink[i]) continue;
    ink[i] = 0;
    const x = i % W;
    if (x > 0) stack.push(i - 1);
    if (x < W - 1) stack.push(i + 1);
    stack.push(i - W, i + W);
  }
  const col = new Uint16Array(W);
  let top = H; let bottom = -1;
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      if (ink[y * W + x]) { col[x] += 1; if (y < top) top = y; if (y > bottom) bottom = y; }
    }
  }
  const segs = [];
  let start = -1;
  for (let x = 0; x <= W; x += 1) {
    const on = x < W && col[x] > 0;
    if (on && start < 0) start = x;
    if (!on && start >= 0) { segs.push([start, x]); start = -1; }
  }
  const gap = Math.round(targetH * 0.28);
  const margin = Math.round(targetH * 0.35);
  if (!segs.length || bottom < top) return canvas;
  const textH = bottom - top + 1;
  const width = segs.reduce((s, [a, b]) => s + (b - a), 0) + gap * (segs.length - 1) + margin * 2;
  const out = document.createElement('canvas');
  out.width = width; out.height = textH + margin * 2;
  const octx = out.getContext('2d', { willReadFrequently: true });
  const oimg = octx.createImageData(out.width, out.height);
  oimg.data.fill(255);
  let ox = margin;
  for (const [a, b] of segs) {
    for (let y = top; y <= bottom; y += 1) {
      for (let x = a; x < b; x += 1) {
        if (!ink[y * W + x]) continue;
        const j = ((y - top + margin) * out.width + (ox + x - a)) * 4;
        oimg.data[j] = oimg.data[j + 1] = oimg.data[j + 2] = 0;
      }
    }
    ox += (b - a) + gap;
  }
  octx.putImageData(oimg, 0, 0);
  return out;
}

export function colorSignature(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  return hueSignature(ctx.getImageData(0, 0, canvas.width, canvas.height).data);
}

function overlap(a, b) {
  const ix = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
  const iy = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  const inter = ix * iy;
  const area = (l) => (l.x1 - l.x0) * (l.y1 - l.y0);
  return inter / Math.max(1, Math.min(area(a), area(b)));
}

// 글자가 둘 이상인 줄 중 점수 높은 순으로, 서로 겹치지 않게 고른다
export function pickLines(small, maxLines = 4) {
  const picked = [];
  for (const line of findTextLines(small)) {
    if (line.k < 2) continue;
    if (picked.some((p) => overlap(p, line) > 0.5)) continue;
    picked.push(line);
    if (picked.length >= maxLines) break;
  }
  return picked;
}

let currentPsm = '11';
async function setPsm(worker, psm) {
  if (currentPsm !== psm) { await worker.setParameters({ tessedit_pageseg_mode: psm }); currentPsm = psm; }
}

// 한 장을 읽는다: ① 글자 줄을 찾아 줄마다 읽기 → ② 못 읽으면 사진 통째로 여러 방식으로 읽기
export async function readPillar(src, cfg, {
  crop = null, modes = ['normal', 'binary', 'invert'], maxSide = 1000, onProgress, maxLines = 4, wholeFallback = true,
} = {}) {
  const worker = await getWorker(onProgress);
  const base = cropToCanvas(src, crop, maxSide);
  const sig = colorSignature(base);
  let best = null;
  const consider = (text, confidence, mode) => {
    const parsed = parsePillarText(text, cfg);
    const candidate = { ...parsed, raw: text, confidence, mode, total: parsed.score * 100 + confidence };
    if (!best || candidate.total > best.total) best = candidate;
    return candidate;
  };

  // ① 글자 줄 단위
  const small = cropToCanvas(base, null, 480);
  const ratio = base.width / small.width;
  const picked = pickLines(small, maxLines);
  if (picked.length) {
    await setPsm(worker, '13'); // 한 줄 그대로 읽기
    const reads = [];
    for (const line of picked) {
      const scaled = {
        ...line, x0: line.x0 * ratio, x1: line.x1 * ratio, y0: line.y0 * ratio, y1: line.y1 * ratio, avgH: line.avgH * ratio,
      };
      // 줄에서 찾은 글자 덩어리 수(k)와 읽은 글자 수가 다르면 다른 크기로 다시 읽는다.
      // "B-15"를 "B-5"로 읽는 것처럼 '말은 되지만 틀린' 결과를 막는다.
      let pick = null;
      for (const targetH of [40, 30, 54]) {
        const { data } = await worker.recognize(lineImage(base, scaled, targetH));
        const text = data.text.trim();
        const diff = Math.abs((text.match(/[A-Z0-9]/g) || []).length - line.k);
        const cand = { text, conf: data.confidence || 0, diff };
        if (!pick || diff < pick.diff || (diff === pick.diff && cand.conf > pick.conf)) pick = cand;
        if (diff === 0) break;
      }
      if (pick && pick.text) reads.push({ y: scaled.y0, x: scaled.x0, ...pick });
    }
    reads.sort((a, b) => (Math.abs(a.y - b.y) < 10 ? a.x - b.x : a.y - b.y));
    if (reads.length) {
      const conf = reads.reduce((s, r) => s + r.conf, 0) / reads.length;
      consider(reads.map((r) => r.text).join('\n'), conf, 'lines');
    }
    if (best && best.pillar && best.floor) return { ...best, sig };
  }

  // ② 통째로
  if (wholeFallback && !(best && best.pillar)) {
    await setPsm(worker, '6');
    for (const mode of modes) {
      const { data } = await worker.recognize(enhance(cropToCanvas(base, null, 420), mode));
      const c = consider(data.text, data.confidence || 0, mode);
      if (c.pillar && c.floor) break;
    }
  }
  return { ...(best || parsePillarText('', cfg)), sig };
}
