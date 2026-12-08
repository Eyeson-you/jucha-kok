// 층마다 기둥 색이 다른 주차장이 많다(예: 지하1층 파랑, 지하2층 주황).
// 층이 확인된 사진의 "대표 색상(hue)"을 층별로 모아 두었다가,
// 글자에 층 표시가 없는 사진이 들어오면 색으로 층을 추정한다. (보조 신호)

export function rgbToHsv(r, g, b) {
  const rn = r / 255; const gn = g / 255; const bn = b / 255;
  const max = Math.max(rn, gn, bn); const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

// RGBA 픽셀 배열 → 채도가 충분한 픽셀들의 평균 색상(원형 평균)
export function hueSignature(data, { minSat = 0.35, minVal = 0.22, step = 4 } = {}) {
  let x = 0; let y = 0; let wsum = 0; let count = 0; let total = 0;
  for (let i = 0; i < data.length; i += 4 * step) {
    total += 1;
    const { h, s, v } = rgbToHsv(data[i], data[i + 1], data[i + 2]);
    if (s < minSat || v < minVal) continue;
    const w = s * v;
    const rad = (h * Math.PI) / 180;
    x += Math.cos(rad) * w; y += Math.sin(rad) * w; wsum += w; count += 1;
  }
  if (!count || wsum === 0) return { hue: null, strength: 0 };
  let hue = (Math.atan2(y, x) * 180) / Math.PI;
  if (hue < 0) hue += 360;
  const coherence = Math.hypot(x, y) / wsum; // 1에 가까울수록 한 가지 색
  return { hue, strength: (count / total) * coherence };
}

export function hueDistance(a, b) {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

// model: { B1: { x, y, n }, ... }  (색상 단위벡터 합)
export function learnColor(model, floor, sig) {
  if (!floor || !sig || sig.hue === null || sig.strength < 0.04) return model;
  const next = { ...model };
  const prev = next[floor] || { x: 0, y: 0, n: 0 };
  const rad = (sig.hue * Math.PI) / 180;
  next[floor] = { x: prev.x + Math.cos(rad), y: prev.y + Math.sin(rad), n: prev.n + 1 };
  return next;
}

export function floorHue(entry) {
  if (!entry || !entry.n) return null;
  let h = (Math.atan2(entry.y, entry.x) * 180) / Math.PI;
  if (h < 0) h += 360;
  return h;
}

// 두 층 이상이 서로 다른 색으로 학습돼 있을 때만 추정한다. 애매하면 null.
export function guessFloorByColor(model, sig, { maxDist = 25, minGap = 15, minSeparation = 40 } = {}) {
  if (!sig || sig.hue === null || sig.strength < 0.04) return null;
  const learned = Object.entries(model || {})
    .map(([floor, e]) => ({ floor, hue: floorHue(e), n: e.n }))
    .filter((e) => e.hue !== null && e.n >= 1);
  if (learned.length < 2) return null;
  for (let i = 0; i < learned.length; i += 1) {
    for (let j = i + 1; j < learned.length; j += 1) {
      if (hueDistance(learned[i].hue, learned[j].hue) < minSeparation) return null; // 층끼리 색이 비슷한 주차장
    }
  }
  const ranked = learned
    .map((e) => ({ ...e, dist: hueDistance(e.hue, sig.hue) }))
    .sort((a, b) => a.dist - b.dist);
  if (ranked[0].dist > maxDist) return null;
  if (ranked[1].dist - ranked[0].dist < minGap) return null;
  return { floor: ranked[0].floor, distance: ranked[0].dist };
}
