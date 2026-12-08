// 기둥 번호 = 주차장에 이미 칠해져 있는 좌표계.
// 알파벳은 한 축(x), 번호는 다른 축(y). 두 기둥 사이 길은 "몇 칸"으로 계산된다.

export function parseCode(input, cfg) {
  const s = String(input || '').toUpperCase().replace(/[\s_.·]/g, '').replace(/[—–]/g, '-');
  const m = /^([A-Z])-?(\d{1,2})$/.exec(s);
  if (!m) return null;
  const p = { letter: m[1], number: Number(m[2]) };
  return isValidPillar(p, cfg) ? p : null;
}

export function isValidPillar(p, cfg) {
  return !!p && typeof p.letter === 'string' && cfg.letters.includes(p.letter)
    && Number.isInteger(p.number) && p.number >= 1 && p.number <= cfg.maxNumber;
}

export function formatCode(p, cfg) {
  if (!p) return '';
  return cfg && cfg.style === 'plain' ? `${p.letter}${p.number}` : `${p.letter}-${p.number}`;
}

export function samePillar(a, b) {
  return !!a && !!b && a.letter === b.letter && a.number === b.number;
}

export function position(p, cfg) {
  return { x: cfg.letters.indexOf(p.letter), y: p.number - 1 };
}

function letterRun(from, to, cfg) {
  const a = cfg.letters.indexOf(from);
  const b = cfg.letters.indexOf(to);
  const dir = b >= a ? 1 : -1;
  const seq = [];
  for (let i = a; i !== b + dir; i += dir) seq.push(cfg.letters[i]);
  return seq;
}

function numberRun(from, to) {
  const dir = to >= from ? 1 : -1;
  const seq = [];
  for (let n = from; n !== to + dir; n += dir) seq.push(String(n));
  return seq;
}

// 긴 순서는 앞 두 개와 마지막만: "E → D → … → A"
export function shortRun(seq) {
  if (seq.length <= 4) return seq.join(' → ');
  return [seq[0], seq[1], '…', seq[seq.length - 1]].join(' → ');
}

// 출발 기둥(엘리베이터 앞 또는 지금 보이는 기둥)에서 차가 있는 기둥까지 안내문을 만든다.
export function guide(from, to, cfg, { fromLabel = '엘리베이터 앞 기둥' } = {}) {
  const a = position(from, cfg);
  const b = position(to, cfg);
  const cols = b.x - a.x;
  const rows = b.y - a.y;
  const spacing = cfg.spacing || 8;
  const meters = Math.round((Math.abs(cols) + Math.abs(rows)) * spacing);
  const straight = Math.round(Math.hypot(cols, rows) * spacing);
  const minutes = Math.max(1, Math.round(meters / 60)); // 천천히 걸어 분당 약 60m
  const steps = [];
  const fromCode = formatCode(from, cfg);
  const toCode = formatCode(to, cfg);

  if (cols === 0 && rows === 0) {
    steps.push({ kind: 'arrive', text: `${fromLabel} ${fromCode} 바로 옆에 차가 있어요.` });
    return { cols, rows, meters: 0, straight: 0, minutes: 0, steps };
  }

  steps.push({ kind: 'start', text: `${fromLabel} ${fromCode}에서 출발하세요.` });
  if (cols !== 0) {
    const run = letterRun(from.letter, to.letter, cfg);
    steps.push({
      kind: 'col',
      count: Math.abs(cols),
      text: `기둥 알파벳이 ${shortRun(run)} 순서로 바뀌는 쪽으로 ${Math.abs(cols)}칸 가세요.`,
    });
  }
  if (rows !== 0) {
    const run = numberRun(from.number, to.number);
    const way = rows > 0 ? '커지는' : '작아지는';
    steps.push({
      kind: 'row',
      count: Math.abs(rows),
      text: `${cols !== 0 ? '그다음 ' : ''}숫자가 ${shortRun(run)} 순서로 ${way} 쪽으로 ${Math.abs(rows)}칸 가세요.`,
    });
  }
  steps.push({ kind: 'arrive', text: `${toCode} 기둥 근처에 차가 있어요.` });
  return { cols, rows, meters, straight, minutes, steps };
}

// 지도에 그릴 L자 경로 (격자 좌표)
export function routePoints(from, to, cfg) {
  const a = position(from, cfg);
  const b = position(to, cfg);
  return [a, { x: b.x, y: a.y }, b];
}
