// 작동 원리 페이지: 기압 시뮬레이터, 번호 읽기 과정, 길 계산 예시
import { simulateParking, estimateDepth, defaultFloorModel, classifyDepth, altitude, pressureAt } from './floor.js';
import { normalizeConfig, floorName, floorColor } from './config.js';
import { cropToCanvas, pickLines, lineImage, readPillar, getWorker, isOcrReady } from './ocr.js';
import { guide, formatCode } from './grid.js';
import { renderMap } from './map.js';

const $ = (id) => document.getElementById(id);

// ------------------------------------------------------------ 1. 기압 시뮬레이터
const GROUND = 49; // 대구 도심 해발 약 49m
const DEPTHS = [4.2, 8.0, 11.8];
const model = defaultFloorModel(3);
let floorIndex = 1;
let seed = 11;

function chart(sim, est) {
  // 화면 폭에 맞춰 그려서 휴대폰에서도 글자가 작아지지 않게 한다
  const W = Math.max(320, Math.min(640, Math.round($('sim-chart').clientWidth || 640)));
  const H = W < 480 ? 250 : 300; const L = 50; const R = 12; const T = 34; const B = 32;
  const t0 = sim.samples[0].t; const t1 = 0;
  const ps = sim.samples.map((s) => s.p);
  const lo = Math.min(...ps) - 0.15; const hi = Math.max(...ps) + 0.15;
  const x = (t) => L + ((t - t0) / (t1 - t0)) * (W - L - R);
  const y = (p) => T + ((p - lo) / (hi - lo)) * (H - T - B); // 아래로 갈수록 기압이 높다 = 깊다
  const parts = [];
  for (let i = 0; i <= 4; i += 1) {
    const p = lo + ((hi - lo) * i) / 4;
    parts.push(`<line class="grid" x1="${L}" x2="${W - R}" y1="${y(p)}" y2="${y(p)}"/><text class="axis" x="${L - 8}" y="${y(p) + 4}" text-anchor="end">${p.toFixed(1)}</text>`);
  }
  for (let s = -240; s <= 0; s += 60) {
    parts.push(`<text class="axis" x="${x(s * 1000)}" y="${H - 10}" text-anchor="${s === 0 ? 'end' : 'middle'}">${s === 0 ? '주차' : `${s / 60}분`}</text>`);
  }
  parts.push(`<rect class="gps" x="${L}" y="${T}" width="${x(est.tEntry) - L}" height="${H - T - B}"/>`);
  parts.push(`<text class="lbl" x="${L + 8}" y="${T + 18}">GPS 잡힘 (지상)</text>`);
  parts.push(`<rect class="win" x="${x(est.tEntry - 10_000)}" y="${T}" width="${x(est.tEntry) - x(est.tEntry - 10_000)}" height="${H - T - B}"/>`);
  parts.push(`<rect class="win" x="${x(-15_000)}" y="${T}" width="${x(0) - x(-15_000)}" height="${H - T - B}"/>`);
  parts.push(`<line class="mark" x1="${x(est.tEntry)}" x2="${x(est.tEntry)}" y1="${T - 6}" y2="${H - B}"/><text class="lbl" x="${x(est.tEntry) + 6}" y="${T - 12}">GPS 끊김</text>`);
  parts.push(`<line class="mark" x1="${x(0)}" x2="${x(0)}" y1="${T - 6}" y2="${H - B}"/><text class="lbl" x="${x(0) - 4}" y="${T - 12}" text-anchor="end">블루투스 끊김</text>`);
  const pts = sim.samples.map((s) => `${x(s.t).toFixed(1)},${y(s.p).toFixed(1)}`).join(' ');
  parts.push(`<polyline class="trace" points="${pts}"/>`);
  parts.push(`<text class="axis" x="${L}" y="${H - B + 0}" dy="-6" dx="6">↓ 기압이 높을수록(아래로 갈수록) 깊다</text>`);
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="주차 전 4분 동안의 기압. 노란 구간 두 곳의 차이로 깊이를 잰다.">${parts.join('')}</svg>`;
}

function runSim() {
  const p0 = Number($('sim-p0').value);
  const drift = Number($('sim-drift').value);
  const noise = Number($('sim-noise').value);
  $('sim-p0-out').textContent = `${p0} hPa`;
  $('sim-drift-out').textContent = `${drift > 0 ? '+' : ''}${drift} hPa/시간`;
  $('sim-noise-out').textContent = `±${noise.toFixed(2)} hPa`;
  const sim = simulateParking({ floorIndex, floorDepths: DEPTHS, groundAlt: GROUND, p0, driftPerHour: drift, noise, seed });
  const est = estimateDepth(sim.samples, sim.tPark);
  if (!est.ok) { $('sim-diff').textContent = est.reason; return; }
  $('sim-chart').innerHTML = chart(sim, est);
  const cls = classifyDepth(est.depth, model);
  const truth = `B${floorIndex + 1}`;
  $('sim-diff').innerHTML = `<b>차이로 계산: ${floorName(cls.label)}${cls.label === truth ? ', 정답' : ', 오답'}</b>
    GPS가 끊긴 순간 ${est.pRef.toFixed(2)} hPa → 주차한 순간 ${est.pPark.toFixed(2)} hPa.
    차이 ${est.deltaP >= 0 ? '+' : ''}${est.deltaP.toFixed(2)} hPa는 약 ${est.depth.toFixed(1)}m 아래라는 뜻이에요 (확신 ${cls.confidence > 0.99 ? '99% 이상' : `${Math.round(cls.confidence * 100)}%`}).`;

  // 비교: 기압 절댓값만 보는 방법 (어느 날 재 둔 "지상 기압"과 지금 기압을 비교)
  const calibrated = pressureAt(GROUND, 1013.25);
  const depthAbs = altitude(calibrated) - altitude(est.pPark);
  let absLabel;
  if (depthAbs < 1.5) absLabel = depthAbs < -1.5 ? `지상 ${Math.round(-depthAbs)}m 위` : '지상';
  else absLabel = `지하 ${Math.max(1, Math.round((depthAbs - DEPTHS[0]) / 3.8) + 1)}층`;
  const ok = absLabel === floorName(truth);
  $('sim-abs').innerHTML = `<b>절댓값으로 계산: ${absLabel}${ok ? ', 우연히 정답' : ', 오답'}</b>
    평소(해면기압 1013 hPa) 재 둔 지상 기압과 지금 기압을 비교하면 ${depthAbs.toFixed(1)}m 아래로 나와요.
    오늘 날씨가 ${(p0 - 1013.25).toFixed(1)} hPa 다를 뿐인데 약 ${Math.abs((p0 - 1013.25) * 8.3).toFixed(0)}m 오차가 생겨요.`;
}

document.querySelectorAll('.seg [data-floor]').forEach((b) => {
  b.onclick = () => {
    floorIndex = Number(b.dataset.floor);
    document.querySelectorAll('.seg [data-floor]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    runSim();
  };
});
['sim-p0', 'sim-drift', 'sim-noise'].forEach((id) => $(id).addEventListener('input', runSim));
$('sim-again').onclick = () => { seed += 1; runSim(); };
runSim();

// ------------------------------------------------------------ 2. 번호 읽기 과정
const demoCfg = normalizeConfig({ floors: 3, letters: 'ABCDEFGH', maxNumber: 16, elevators: [{ name: '엘리베이터', pillar: 'E-8' }] });
let sample = 'samples/pillar-b2-c14.jpg';
document.querySelectorAll('.ocr-pick button').forEach((b) => {
  b.onclick = () => {
    sample = b.dataset.src;
    document.querySelectorAll('.ocr-pick button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  };
});

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function signMini(floor, pillar) {
  return `<figure class="pillar compact${floor ? '' : ' unknown'}" style="--floor:${floorColor(floor)}">
    <div class="pillar-band">${floor ? `<span class="pillar-floor">${floor}</span><span class="pillar-floor-ko">${floorName(floor)}</span>` : '<span class="pillar-floor-ko">층 표시 없음</span>'}</div>
    <div class="pillar-code">${pillar ? formatCode(pillar, demoCfg) : '?'}</div><div class="pillar-base"></div></figure>`;
}

$('ocr-run').onclick = async () => {
  const btn = $('ocr-run');
  btn.disabled = true;
  $('ocr-note').textContent = isOcrReady() ? '읽는 중…' : '번호 읽기 엔진을 내려받는 중… (처음 한 번)';
  try {
    await getWorker();
    const img = await loadImage(sample);
    const w = img.naturalWidth; const h = img.naturalHeight;
    const cw = w * 0.84; const ch = Math.min(h * 0.6, cw / 1.45);
    const crop = { x: (w - cw) / 2, y: h * 0.42 - ch / 2, w: cw, h: ch };
    const base = cropToCanvas(img, crop, 1000);
    const small = cropToCanvas(base, null, 480);
    const lines = pickLines(small, 4);
    const ctx = small.getContext('2d');
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#F2C230';
    lines.forEach((l) => ctx.strokeRect(l.x0 - 4, l.y0 - 4, l.x1 - l.x0 + 8, l.y1 - l.y0 + 8));
    $('st-lines').replaceChildren(small);
    const ratio = base.width / small.width;
    $('st-clean').replaceChildren(...lines.map((l) => lineImage(base, {
      ...l, x0: l.x0 * ratio, x1: l.x1 * ratio, y0: l.y0 * ratio, y1: l.y1 * ratio, avgH: l.avgH * ratio,
    }, 40)));
    const t = performance.now();
    const r = await readPillar(img, demoCfg, { crop });
    const ms = Math.round(performance.now() - t);
    $('st-result').innerHTML = `<pre>${(r.raw || '').trim().replace(/[<&]/g, '') || '(못 읽음)'}</pre><span class="arrow" aria-hidden="true">→</span>${signMini(r.floor, r.pillar)}`;
    $('ocr-stages').hidden = false;
    $('ocr-note').textContent = `${ms}ms 걸렸어요. 사진은 이 기기 밖으로 나가지 않았어요.${r.pillar && !r.floor ? ' 층 표시가 없는 기둥이라 앱에서는 층을 한 번 물어봐요.' : ''}`;
  } catch (err) {
    $('ocr-note').textContent = '번호 읽기 엔진을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.';
  }
  btn.disabled = false;
};

// ------------------------------------------------------------ 3. 길 계산 예시
const car = { letter: 'C', number: 14 };
const start = { letter: 'E', number: 8 };
$('route-map').innerHTML = renderMap(demoCfg, { car, start, color: floorColor('B2') });
const g = guide(start, car, demoCfg, { fromLabel: '엘리베이터 앞 기둥' });
$('route-steps').innerHTML = [
  '<li>엘리베이터를 타고 <strong>지하 2층(B2)</strong>에서 내리세요.</li>',
  ...g.steps.map((s) => `<li class="${s.kind === 'arrive' ? 'arrive' : ''}">${s.text}</li>`),
].join('');
$('route-note').textContent = `알파벳 E→C ${Math.abs(g.cols)}칸 + 번호 8→14 ${Math.abs(g.rows)}칸 = ${Math.abs(g.cols) + Math.abs(g.rows)}칸 × 기둥 간격 ${demoCfg.spacing}m ≈ 걸어서 ${g.meters}m`;
