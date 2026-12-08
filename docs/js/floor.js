// 기압으로 "지상에서 몇 m 내려왔는지" 재서 주차 층을 판정한다.
// 날씨 때문에 기압의 절댓값은 하루에도 수 hPa씩 바뀌므로, 지하로 들어가기 직전(GPS가 끊긴 순간)과
// 주차한 순간(차 블루투스가 끊긴 순간)의 "차이"만 쓴다. 그 사이 1~3분 동안 날씨 변화는 무시할 만하다.
//
// 브라우저는 기압 센서에 접근할 수 없어서, 이 모듈은 안드로이드 앱(2단계)과 원리 시뮬레이터에서 쓴다.

export const SEA_LEVEL_HPA = 1013.25;

// 국제표준대기 공식: 기압(hPa) → 고도(m)
export function altitude(p, p0 = SEA_LEVEL_HPA) {
  return 44330.77 * (1 - Math.pow(p / p0, 0.190263));
}

// 고도(m) → 기압(hPa) (시뮬레이터용 역함수)
export function pressureAt(h, p0 = SEA_LEVEL_HPA) {
  return p0 * Math.pow(1 - h / 44330.77, 1 / 0.190263);
}

export function median(values) {
  if (!values.length) return NaN;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function windowMedian(samples, from, to) {
  return median(samples.filter((s) => s.t >= from && s.t <= to).map((s) => s.p));
}

// samples: [{ t: ms, p: hPa, gps: boolean }] 시간순.  tPark: 블루투스가 끊긴 시각(ms)
export function estimateDepth(samples, tPark, { refWindow = 10_000, parkWindow = 15_000, maxLookback = 15 * 60_000 } = {}) {
  const usable = samples.filter((s) => s.t <= tPark && s.t >= tPark - maxLookback && Number.isFinite(s.p));
  if (usable.length < 3) return { ok: false, reason: '기록된 기압 값이 부족해요' };

  let entry = null;
  for (let i = usable.length - 1; i >= 0; i -= 1) {
    if (usable[i].gps) { entry = usable[i]; break; }
  }
  if (!entry) return { ok: false, reason: '지하로 들어간 시점(GPS 끊김)을 찾지 못했어요' };
  if (tPark - entry.t < 5_000) return { ok: false, reason: '주차 직전까지 GPS가 잡혀 지상 주차로 보여요', aboveGround: true };

  const pRef = windowMedian(usable, entry.t - refWindow, entry.t);
  const pPark = windowMedian(usable, tPark - parkWindow, tPark);
  if (!Number.isFinite(pRef) || !Number.isFinite(pPark)) return { ok: false, reason: '기압 값이 부족해요' };

  const depth = altitude(pRef) - altitude(pPark); // 양수 = 지상보다 아래
  return { ok: true, depth, pRef, pPark, deltaP: pPark - pRef, tEntry: entry.t, tPark };
}

// 층별 "진입로 기준 깊이"의 기본값. 아파트 지하주차장은 층고 약 3.6~4.2m.
export function defaultFloorModel(floors = 2) {
  return {
    centers: Array.from({ length: floors }, (_, i) => 4.0 + i * 3.8),
    counts: Array.from({ length: floors }, () => 0),
    sigma: 0.8,
  };
}

// 깊이 → 층.  각 층 중심값과의 거리로 확률을 계산한다(가우시안).
export function classifyDepth(depth, model) {
  const { centers, sigma } = model;
  if (!Number.isFinite(depth)) return { index: -1, label: null, confidence: 0, note: '깊이를 계산하지 못했어요' };
  if (depth < 1.5) return { index: -1, label: 'G', confidence: 0.9, note: '거의 내려가지 않았어요(지상 주차)' };

  const weights = centers.map((c) => Math.exp(-((depth - c) ** 2) / (2 * sigma * sigma)));
  const total = weights.reduce((a, b) => a + b, 0);
  let index = 0;
  for (let i = 1; i < centers.length; i += 1) {
    if (Math.abs(depth - centers[i]) < Math.abs(depth - centers[index])) index = i;
  }
  const confidence = total > 1e-12 ? weights[index] / total : 0.5;
  const tooDeep = depth > centers[centers.length - 1] + 2.5;
  const boundaries = centers.slice(1).map((c, i) => (centers[i] + c) / 2);
  return {
    index,
    label: `B${index + 1}`,
    confidence: tooDeep ? Math.min(confidence, 0.5) : confidence,
    boundaries,
    note: tooDeep ? '예상보다 깊어요. 층 설정을 확인해 주세요' : null,
  };
}

// 사진(기둥 번호)으로 층이 확인된 기록이 쌓이면 층별 깊이를 조금씩 보정한다.
export function learnFloor(model, depth, index, alpha = 0.3) {
  const centers = [...model.centers];
  const counts = [...model.counts];
  if (index < 0 || index >= centers.length || !Number.isFinite(depth)) return model;
  const a = counts[index] === 0 ? 0.5 : alpha;
  centers[index] = centers[index] * (1 - a) + depth * a;
  counts[index] += 1;
  // 층 순서가 뒤집히지 않도록 최소 2m 간격 유지
  for (let i = 1; i < centers.length; i += 1) {
    if (centers[i] < centers[i - 1] + 2) centers[i] = centers[i - 1] + 2;
  }
  return { ...model, centers, counts };
}

// ---- 시뮬레이터: 지상 도로 → 진입로 → 지하 n층 주차까지의 기압 기록을 만든다 ----
export function simulateParking({
  floorIndex = 1,
  floorDepths = [4.2, 8.0, 11.8],
  groundAlt = 49,          // 대구 도심 해발 약 49m
  p0 = 1016.0,             // 그날 해면기압
  driftPerHour = 0,        // 날씨에 따른 기압 변화 (hPa/시간)
  noise = 0.04,            // 센서 잡음 (hPa)
  hz = 1,
  seed = 7,
} = {}) {
  let s = seed >>> 0;
  const rand = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());

  const tStart = -240_000;  // 주차 4분 전부터
  const tEntry = -75_000;   // 주차 75초 전 지하 입구(GPS 끊김)
  const rampTime = 35_000 + floorIndex * 15_000;
  const depth = floorDepths[floorIndex] ?? floorDepths[floorDepths.length - 1];
  // 지상 도로: 단지 밖 도로는 몇 m씩 오르내리고, 단지 안 도로(입구 1분 전부터)는 거의 평평하다
  const road = (t) => groundAlt + 2.5 * Math.sin(Math.min(t, tEntry - 60_000) / 30_000) + 0.25 * Math.sin(t / 7_000);
  const portal = road(tEntry);
  const samples = [];
  for (let t = tStart; t <= 0; t += 1000 / hz) {
    let h;
    if (t < tEntry) {
      h = road(t);
    } else if (t < tEntry + rampTime) {
      const k = (t - tEntry) / rampTime;
      h = portal - depth * (0.5 - 0.5 * Math.cos(Math.PI * k)); // 나선형 진입로를 부드럽게 내려감
    } else {
      h = portal - depth + 0.15 * Math.sin(t / 4_000); // 주차장 안 이동
    }
    const drift = driftPerHour * ((t - tStart) / 3_600_000);
    const p = pressureAt(h, p0 + drift) + noise * gauss();
    samples.push({ t, p, gps: t < tEntry || (t < tEntry + 3_000 && rand() < 0.3), h });
  }
  return { samples, tPark: 0, tEntry, trueDepth: depth };
}
