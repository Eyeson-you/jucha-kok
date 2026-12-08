// 기둥 격자 지도 (SVG). 알파벳 = 가로, 번호 = 세로.
import { position, routePoints, formatCode, samePillar } from './grid.js';

const CELL = 34;
const LEFT = 32;
const TOP = 30;

const cx = (x) => LEFT + x * CELL + CELL / 2;
const cy = (y) => TOP + y * CELL + CELL / 2;

function carGlyph(x, y, color) {
  return `<g transform="translate(${x - 15} ${y - 15})">
    <circle cx="15" cy="15" r="16" fill="${color}" stroke="var(--surface)" stroke-width="3"/>
    <path d="M7.5 17.5 L9.5 11.8 Q10.2 10 12 10 H18 Q19.8 10 20.5 11.8 L22.5 17.5 V21 H7.5 Z" fill="#fff"/>
    <circle cx="11" cy="21.3" r="2.1" fill="#fff"/><circle cx="19" cy="21.3" r="2.1" fill="#fff"/>
    <rect x="11.3" y="12.2" width="7.4" height="3.6" rx="1" fill="${color}"/>
  </g>`;
}

function elevatorGlyph(x, y) {
  return `<g transform="translate(${x - 13} ${y - 13})">
    <rect width="26" height="26" rx="6" fill="var(--epoxy)" stroke="var(--surface)" stroke-width="2.5"/>
    <path d="M13 5.5 L17.5 11 H8.5 Z M13 20.5 L8.5 15 H17.5 Z" fill="#fff"/>
  </g>`;
}

function hereGlyph(x, y) {
  return `<g transform="translate(${x} ${y})">
    <circle r="15" fill="var(--ink)" stroke="var(--surface)" stroke-width="3"/>
    <text y="5" text-anchor="middle" font-size="13" font-weight="700" fill="var(--surface)">나</text>
  </g>`;
}

export function renderMap(cfg, { car, start, here, color = '#E07A1F' } = {}) {
  const cols = cfg.letters.length;
  const rows = cfg.maxNumber;
  const width = LEFT + cols * CELL + 8;
  const height = TOP + rows * CELL + 8;
  const parts = [];

  // 축 이름
  for (let x = 0; x < cols; x += 1) {
    const on = car && position(car, cfg).x === x;
    parts.push(`<text x="${cx(x)}" y="${TOP - 10}" text-anchor="middle" class="map-axis${on ? ' on' : ''}">${cfg.letters[x]}</text>`);
  }
  const every = rows > 24 ? 2 : 1;
  for (let y = 0; y < rows; y += 1) {
    if ((y + 1) % every && y !== rows - 1) continue;
    const on = car && position(car, cfg).y === y;
    parts.push(`<text x="${LEFT - 8}" y="${cy(y) + 5}" text-anchor="end" class="map-axis${on ? ' on' : ''}">${y + 1}</text>`);
  }

  // 차가 있는 줄 강조
  if (car) {
    const p = position(car, cfg);
    parts.push(`<rect x="${LEFT + p.x * CELL + 4}" y="${TOP}" width="${CELL - 8}" height="${rows * CELL}" rx="6" class="map-lane"/>`);
    parts.push(`<rect x="${LEFT}" y="${TOP + p.y * CELL + 4}" width="${cols * CELL}" height="${CELL - 8}" rx="6" class="map-lane"/>`);
  }

  // 기둥
  for (let x = 0; x < cols; x += 1) {
    for (let y = 0; y < rows; y += 1) {
      parts.push(`<rect x="${cx(x) - 6}" y="${cy(y) - 6}" width="12" height="12" rx="2.5" class="map-pillar"/>`);
    }
  }

  // 경로
  const from = here || start;
  if (from && car && !samePillar(from, car)) {
    const pts = routePoints(from, car, cfg).map((p) => `${cx(p.x)},${cy(p.y)}`).join(' ');
    parts.push(`<polyline points="${pts}" class="map-route-under"/>`);
    parts.push(`<polyline points="${pts}" class="map-route"/>`);
  }

  for (const e of cfg.elevators) {
    const m = /^([A-Z])-(\d+)$/.exec(e.pillar);
    if (!m) continue;
    const p = position({ letter: m[1], number: Number(m[2]) }, cfg);
    parts.push(elevatorGlyph(cx(p.x), cy(p.y)));
  }
  if (here) { const p = position(here, cfg); parts.push(hereGlyph(cx(p.x), cy(p.y))); }
  if (car) { const p = position(car, cfg); parts.push(carGlyph(cx(p.x), cy(p.y), color)); }

  const label = car ? `주차장 기둥 지도. 차는 ${formatCode(car, cfg)} 기둥에 있어요.` : '주차장 기둥 지도';
  return `<svg class="map" viewBox="0 0 ${width} ${height}" role="img" aria-label="${label}">${parts.join('')}</svg>`;
}
