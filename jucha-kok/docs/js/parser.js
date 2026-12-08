// OCR로 읽은 글자에서 "층"과 "기둥 번호"를 골라낸다.
// 예) "B2 C-14" → { floor: 'B2', pillar: C-14 },  "지하2층 D-7" → { floor: 'B2', pillar: D-7 }
// 카메라 OCR은 8↔B, 0↔O/D, 1↔I 같은 실수를 자주 하므로 자리(알파벳 자리/숫자 자리)에 맞춰 고친다.

const LETTER_LOOKALIKE = { 0: ['D', 'O', 'Q'], 1: ['I', 'L', 'T'], 2: ['Z'], 4: ['A'], 5: ['S'], 6: ['G'], 7: ['T'], 8: ['B'] };
const DIGIT_LOOKALIKE = { O: '0', D: '0', Q: '0', U: '0', I: '1', L: '1', J: '1', T: '7', Z: '2', S: '5', B: '8', G: '6', A: '4' };

export function normalizeText(raw) {
  return String(raw || '')
    .toUpperCase()
    .replace(/[—–_·.:~=|\\/]/g, '-')
    .replace(/[^A-Z0-9\-\s가-힣]/g, ' ')
    .replace(/-{2,}/g, '-')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

// 글자 덩어리로 나누고, 덩어리 사이가 '-'였는지 공백이었는지 기억한다.
function splitPieces(text) {
  const pieces = [];
  const re = /[A-Z0-9가-힣]+/g;
  let m;
  let prevEnd = 0;
  while ((m = re.exec(text))) {
    const sep = text.slice(prevEnd, m.index);
    pieces.push({ s: m[0], dashBefore: pieces.length > 0 && sep.includes('-'), newlineBefore: /\n/.test(sep) });
    prevEnd = m.index + m[0].length;
  }
  return pieces;
}

// 기둥 번호로 읽어 본다.  예) "C-14", "C14", "8-12"(→B-12), "C-I4"(→C-14)
export function readPillarToken(token, cfg) {
  const m = /^([A-Z0-9])(-?)([A-Z0-9]{1,2})$/.exec(String(token).replace(/^-+|-+$/g, ''));
  if (!m) return null;
  const [, L, sep, N] = m;
  let fixes = 0;
  let letter = null;
  if (/[A-Z]/.test(L)) {
    letter = cfg.letters.includes(L) ? L : null;
  } else {
    // 숫자를 알파벳으로 고치는 건 근거가 있을 때만: "8-12", "814"(B14) 처럼
    const allowed = sep === '-' || (N.length === 2 && (L === '8' || L === '0'));
    if (!allowed) return null;
    letter = (LETTER_LOOKALIKE[L] || []).find((ch) => cfg.letters.includes(ch)) || null;
    fixes += 1;
  }
  if (!letter) return null;
  let digits = '';
  for (const ch of N) {
    if (ch >= '0' && ch <= '9') digits += ch;
    else if (DIGIT_LOOKALIKE[ch]) { digits += DIGIT_LOOKALIKE[ch]; fixes += 1; }
    else return null;
  }
  const number = Number(digits);
  if (!(number >= 1 && number <= cfg.maxNumber)) return null;
  return { letter, number, sep: sep === '-', fixes, score: 2 + (sep ? 0.5 : 0) - fixes * 0.8 };
}

const FLOOR_DIGIT = { I: 1, L: 1, Z: 2, S: 5 };

function readFloorPiece(s) {
  let m = /^지하([1-9])층?$/.exec(s);
  if (m) return { n: Number(m[1]), explicit: true };
  m = /^B([1-9])(F|층)?$/.exec(s);
  if (m) return { n: Number(m[1]), explicit: !!m[2] };
  m = /^B([ILZS])(F|층)?$/.exec(s); // "BI" → B1, "BZ" → B2 (OCR이 숫자를 글자로 읽은 경우)
  if (m) return { n: FLOOR_DIGIT[m[1]], explicit: !!m[2], fixed: true };
  return null;
}

function readComboPiece(s, cfg) {
  // "B2C14": 층과 기둥이 붙어 읽힌 경우
  const m = /^B([1-9])([A-Z][0-9A-Z]{1,2})$/.exec(s);
  if (!m || Number(m[1]) > cfg.floors) return null;
  const pillar = readPillarToken(m[2], cfg);
  return pillar ? { n: Number(m[1]), pillar } : null;
}

export function parsePillarText(raw, cfg) {
  const text = normalizeText(raw);
  const result = { floor: null, floorSource: null, pillar: null, score: 0, text };
  if (!text) return result;

  const pieces = splitPieces(text);
  const pillars = []; // { letter, number, score, uses: [piece idx] }
  const floors = [];  // { n, explicit, dashed, uses }
  const combos = [];

  pieces.forEach((piece, i) => {
    const combo = readComboPiece(piece.s, cfg);
    if (combo) combos.push({ n: combo.n, pillar: combo.pillar, uses: [i] });
    const f = readFloorPiece(piece.s);
    if (f && f.n <= cfg.floors) floors.push({ ...f, dashed: false, uses: [i] });
    const p = readPillarToken(piece.s, cfg);
    if (p) pillars.push({ ...p, uses: [i] });

    const next = pieces[i + 1];
    if (!next) return;
    // "C-14", "C 14": 알파벳 한 글자 + 숫자 덩어리
    if (/^[A-Z0-9]$/.test(piece.s) && /^[0-9A-Z]{1,2}$/.test(next.s) && !next.newlineBefore) {
      const q = readPillarToken(`${piece.s}-${next.s}`, cfg);
      if (q) pillars.push({ ...q, sep: next.dashBefore, score: q.score - (next.dashBefore ? 0 : 0.8), uses: [i, i + 1] });
    }
    // "B1C-5": 층과 기둥 알파벳이 붙고 번호만 떨어진 경우
    const joined = /^B([1-9])([A-Z0-9])$/.exec(piece.s);
    if (joined && Number(joined[1]) <= cfg.floors && /^[0-9A-Z]{1,2}$/.test(next.s) && !next.newlineBefore) {
      const q = readPillarToken(`${joined[2]}-${next.s}`, cfg);
      if (q) combos.push({ n: Number(joined[1]), pillar: q, uses: [i, i + 1] });
    }
    // "B-2", "B 2": 층일 수도, B열 2번 기둥일 수도
    if (piece.s === 'B' && /^[1-9]$/.test(next.s) && Number(next.s) <= cfg.floors) {
      floors.push({ n: Number(next.s), explicit: false, dashed: next.dashBefore, uses: [i, i + 1] });
    }
    // "지하 2층"
    if (piece.s === '지하') {
      const m = /^([1-9])층?$/.exec(next.s);
      if (m && Number(m[1]) <= cfg.floors) floors.push({ n: Number(m[1]), explicit: true, dashed: false, uses: [i, i + 1] });
    }
  });

  pillars.sort((x, y) => y.score - x.score);
  const disjoint = (a, b) => !a.uses.some((u) => b.uses.includes(u));

  let floor = null;
  let pillar = null;
  const explicit = floors.find((f) => f.explicit);

  if (combos.length) {
    combos.sort((a, b) => b.pillar.score - a.pillar.score);
    floor = combos[0];
    pillar = { ...combos[0].pillar, score: combos[0].pillar.score + 0.5 };
  } else if (explicit) {
    floor = explicit;
    pillar = pillars.find((p) => disjoint(p, explicit)) || null;
  } else if (floors.length) {
    // "B2"와 다른 기둥 후보가 함께 있으면 B2는 층이다
    for (const f of floors) {
      const other = pillars.find((p) => disjoint(p, f));
      if (other) { floor = f; pillar = other; break; }
    }
    if (!floor) {
      const f = floors[0];
      const own = pillars.find((p) => !disjoint(p, f));
      const looksLikePillar = own && (f.dashed || own.sep);
      if (looksLikePillar) pillar = own; // "B-2" → 기둥
      else floor = f;                     // "B2" 하나만 크게 → 층 표시
    }
  } else {
    pillar = pillars[0] || null;
  }

  if (floor) {
    result.floor = `B${floor.n}`;
    result.floorSource = 'text';
  }
  if (pillar) result.pillar = { letter: pillar.letter, number: pillar.number };

  if (!result.floor && result.pillar && cfg.floorLetters) {
    const owners = Object.entries(cfg.floorLetters).filter(([, set]) => set.includes(result.pillar.letter));
    if (owners.length === 1) {
      result.floor = owners[0][0];
      result.floorSource = 'letters';
    }
  }

  result.score = (pillar ? 3 + pillar.score * 0.5 : 0) + (result.floor ? 1.5 : 0);
  return result;
}
