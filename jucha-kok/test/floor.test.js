import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  altitude, pressureAt, median, estimateDepth, defaultFloorModel, classifyDepth, learnFloor, simulateParking,
} from '../docs/js/floor.js';

test('고도 공식: 1 hPa ≈ 8.3 m (지표 근처)', () => {
  const dh = altitude(1012.25) - altitude(1013.25);
  assert.ok(dh > 8.2 && dh < 8.5, `dh=${dh}`);
  assert.ok(Math.abs(altitude(pressureAt(123.4)) - 123.4) < 1e-6);
});

test('median', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 2, 3]), 2.5);
  assert.ok(Number.isNaN(median([])));
});

test('시뮬레이션한 지하 1층/2층/3층 주차를 맞힌다 (날씨 변화·잡음 포함)', () => {
  const model = defaultFloorModel(3);
  for (const floorIndex of [0, 1, 2]) {
    for (const driftPerHour of [-1.5, 0, 1.5]) {
      for (const seed of [1, 2, 3, 4, 5]) {
        const sim = simulateParking({ floorIndex, driftPerHour, noise: 0.06, seed });
        const est = estimateDepth(sim.samples, sim.tPark);
        assert.ok(est.ok, est.reason);
        assert.ok(Math.abs(est.depth - sim.trueDepth) < 0.9, `floor ${floorIndex} drift ${driftPerHour} seed ${seed}: ${est.depth} vs ${sim.trueDepth}`);
        const c = classifyDepth(est.depth, model);
        assert.equal(c.label, `B${floorIndex + 1}`);
      }
    }
  }
});

test('절댓값만 쓰면 날씨 때문에 틀린다 (차이를 써야 하는 이유)', () => {
  const sunny = simulateParking({ floorIndex: 0, p0: 1024, seed: 3 });
  const rainy = simulateParking({ floorIndex: 0, p0: 1006, seed: 3 });
  const lastP = (sim) => sim.samples[sim.samples.length - 1].p;
  // 같은 지하 1층인데 날씨에 따라 기압이 18 hPa(약 150 m 고도차) 차이 난다
  assert.ok(Math.abs(lastP(sunny) - lastP(rainy)) > 15);
  // 차이로 계산하면 둘 다 약 4.2 m
  for (const sim of [sunny, rainy]) {
    const est = estimateDepth(sim.samples, sim.tPark);
    assert.ok(Math.abs(est.depth - 4.2) < 0.6);
  }
});

test('GPS가 끝까지 잡히면 지상 주차로 본다', () => {
  const samples = Array.from({ length: 60 }, (_, i) => ({ t: i * 1000 - 59_000, p: 1010, gps: true }));
  const est = estimateDepth(samples, 0);
  assert.equal(est.ok, false);
  assert.equal(est.aboveGround, true);
});

test('GPS 기록이 전혀 없으면 판정하지 않는다', () => {
  const samples = Array.from({ length: 30 }, (_, i) => ({ t: i * 1000 - 29_000, p: 1010, gps: false }));
  assert.equal(estimateDepth(samples, 0).ok, false);
});

test('classifyDepth: 경계 근처는 확신도가 낮다', () => {
  const model = defaultFloorModel(2); // 중심 4.0, 7.8 → 경계 5.9
  const sure = classifyDepth(7.8, model);
  const edge = classifyDepth(5.95, model);
  assert.equal(sure.label, 'B2');
  assert.ok(sure.confidence > 0.95);
  assert.ok(edge.confidence < 0.6);
  assert.equal(classifyDepth(0.5, model).label, 'G');
});

test('learnFloor: 확인된 기록으로 층 깊이를 보정한다', () => {
  let model = defaultFloorModel(2);
  for (let i = 0; i < 6; i += 1) model = learnFloor(model, 9.1, 1);
  assert.ok(Math.abs(model.centers[1] - 9.1) < 0.2);
  assert.equal(model.counts[1], 6);
  assert.equal(classifyDepth(8.9, model).label, 'B2');
  // 순서가 뒤집히지 않는다
  const weird = learnFloor(defaultFloorModel(2), 1.0, 1);
  assert.ok(weird.centers[1] >= weird.centers[0] + 2);
});
