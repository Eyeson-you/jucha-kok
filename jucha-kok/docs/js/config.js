// 주차장 설정: 층 수, 기둥 좌표계(알파벳 × 번호), 엘리베이터 위치
// 설정은 자녀가 한 번 해 두고, "설정 링크"로 부모님 폰에 그대로 옮긴다.

export const FLOOR_COLORS = ['#2D7FC1', '#E07A1F', '#7A4FB5', '#23936A', '#C23B6E', '#5B6670'];

export const DEFAULT_CONFIG = Object.freeze({
  v: 1,
  name: '우리 아파트 주차장',
  floors: 2,              // 지하 몇 층까지 있는지 (B1 ~ Bn)
  letters: 'ABCDEFGH',    // 기둥 알파벳 (실제 배치 순서대로)
  maxNumber: 16,          // 기둥 번호 최댓값 (1 ~ maxNumber)
  style: 'dash',          // 'dash' → C-14, 'plain' → C14
  spacing: 8,             // 기둥 간격 (m)
  elevators: [{ name: '엘리베이터', pillar: 'E-8' }],
  floorLetters: {},       // 선택: 층마다 쓰는 알파벳이 다를 때 { B1: 'ABCD', B2: 'EFGH' }
});

export function floorLabels(cfg) {
  return Array.from({ length: cfg.floors }, (_, i) => `B${i + 1}`);
}

export function floorName(label) {
  const m = /^B(\d)$/.exec(label || '');
  return m ? `지하 ${m[1]}층` : '층 모름';
}

export function floorColor(label) {
  const m = /^B(\d)$/.exec(label || '');
  return m ? FLOOR_COLORS[(Number(m[1]) - 1) % FLOOR_COLORS.length] : '#7C8580';
}

function cleanLetters(s) {
  const seen = new Set();
  let out = '';
  for (const ch of String(s || '').toUpperCase()) {
    if (ch >= 'A' && ch <= 'Z' && !seen.has(ch)) { seen.add(ch); out += ch; }
  }
  return out;
}

function clampInt(v, lo, hi, fallback) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
}

// 어떤 입력이 와도 앱이 쓸 수 있는 설정으로 다듬는다.
export function normalizeConfig(raw = {}) {
  const d = DEFAULT_CONFIG;
  const letters = cleanLetters(raw.letters) || d.letters;
  const maxNumber = clampInt(raw.maxNumber, 1, 99, d.maxNumber);
  const floors = clampInt(raw.floors, 1, 6, d.floors);
  const cfg = {
    v: 1,
    name: String(raw.name ?? d.name).trim().slice(0, 40) || d.name,
    floors,
    letters,
    maxNumber,
    style: raw.style === 'plain' ? 'plain' : 'dash',
    spacing: Math.min(20, Math.max(3, Number(raw.spacing) || d.spacing)),
    elevators: [],
    floorLetters: {},
  };
  const elevators = Array.isArray(raw.elevators) ? raw.elevators : d.elevators;
  for (const e of elevators.slice(0, 3)) {
    const code = String(e?.pillar || '').toUpperCase().replace(/\s+/g, '');
    const m = /^([A-Z])-?(\d{1,2})$/.exec(code);
    if (!m) continue;
    const n = Number(m[2]);
    if (!letters.includes(m[1]) || n < 1 || n > maxNumber) continue;
    cfg.elevators.push({ name: String(e.name || '엘리베이터').trim().slice(0, 20) || '엘리베이터', pillar: `${m[1]}-${n}` });
  }
  const fl = raw.floorLetters && typeof raw.floorLetters === 'object' ? raw.floorLetters : {};
  for (const label of floorLabels(cfg)) {
    const set = cleanLetters(fl[label]).split('').filter((ch) => letters.includes(ch)).join('');
    if (set) cfg.floorLetters[label] = set;
  }
  return cfg;
}

// ---- 설정 링크: 설정을 URL 해시(#cfg=...)에 담아 메신저로 보낸다 ----
function toBase64Url(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s) {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function encodeConfig(cfg) {
  const c = normalizeConfig(cfg);
  return toBase64Url(JSON.stringify(c));
}

export function decodeConfig(token) {
  const json = JSON.parse(fromBase64Url(String(token).trim()));
  if (!json || typeof json !== 'object') throw new Error('설정 링크가 올바르지 않아요');
  return normalizeConfig(json);
}

export function configLink(baseUrl, cfg) {
  const url = new URL(baseUrl);
  url.hash = `cfg=${encodeConfig(cfg)}`;
  return url.href;
}
