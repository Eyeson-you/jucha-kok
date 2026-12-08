import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeConfig, encodeConfig, decodeConfig, configLink, floorLabels, floorName, DEFAULT_CONFIG,
} from '../docs/js/config.js';
import { hueSignature, learnColor, guessFloorByColor, hueDistance, rgbToHsv } from '../docs/js/color.js';

test('normalizeConfig: 이상한 값도 쓸 수 있게 다듬는다', () => {
  const c = normalizeConfig({
    floors: 9, letters: 'aabbz!', maxNumber: -3, spacing: 100,
    elevators: [{ name: '101동', pillar: 'b 2' }, { pillar: 'Q-1' }],
    floorLetters: { B1: 'ab', B2: 'xyz' },
  });
  assert.equal(c.floors, 6);
  assert.equal(c.letters, 'ABZ');
  assert.equal(c.maxNumber, 1);
  assert.equal(c.spacing, 20);
  assert.deepEqual(c.elevators, []); // B-2는 maxNumber 1을 넘고, Q는 알파벳에 없음
  assert.deepEqual(c.floorLetters, { B1: 'AB', B2: 'Z' }); // x, y는 기둥 알파벳에 없어서 빠진다
});

test('기본 설정', () => {
  const c = normalizeConfig({});
  assert.equal(c.letters, DEFAULT_CONFIG.letters);
  assert.deepEqual(c.elevators, [{ name: '엘리베이터', pillar: 'E-8' }]);
  assert.deepEqual(floorLabels(c), ['B1', 'B2']);
  assert.equal(floorName('B2'), '지하 2층');
  assert.equal(floorName(null), '층 모름');
});

test('설정 링크: 한글 이름까지 그대로 왕복한다', () => {
  const c = normalizeConfig({ name: '푸른마을 3단지', floors: 3, letters: 'ABCDEFGHJK', maxNumber: 24, elevators: [{ name: '103동', pillar: 'F-11' }] });
  const back = decodeConfig(encodeConfig(c));
  assert.deepEqual(back, c);
  const link = configLink('https://example.github.io/jucha-kok/', c);
  assert.match(link, /^https:\/\/example\.github\.io\/jucha-kok\/#cfg=[A-Za-z0-9_-]+$/);
  assert.throws(() => decodeConfig('not-a-config!!'));
});

function solid(r, g, b, n = 400) {
  const data = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i += 1) { data[i * 4] = r; data[i * 4 + 1] = g; data[i * 4 + 2] = b; data[i * 4 + 3] = 255; }
  return data;
}

test('rgbToHsv / hueDistance', () => {
  assert.equal(Math.round(rgbToHsv(255, 0, 0).h), 0);
  assert.equal(Math.round(rgbToHsv(0, 0, 255).h), 240);
  assert.equal(hueDistance(350, 10), 20);
});

test('층별 기둥 색을 학습해 층을 추정한다', () => {
  const blue = hueSignature(solid(45, 127, 193));   // 지하 1층 파랑
  const orange = hueSignature(solid(224, 122, 31)); // 지하 2층 주황
  const gray = hueSignature(solid(128, 128, 128));
  assert.equal(gray.hue, null);

  let model = {};
  assert.equal(guessFloorByColor(model, blue), null); // 아직 배운 게 없음
  model = learnColor(model, 'B1', blue);
  model = learnColor(model, 'B2', orange);
  assert.equal(guessFloorByColor(model, hueSignature(solid(50, 120, 200))).floor, 'B1');
  assert.equal(guessFloorByColor(model, hueSignature(solid(230, 130, 40))).floor, 'B2');
  assert.equal(guessFloorByColor(model, hueSignature(solid(40, 180, 60))), null); // 초록은 어느 층도 아님
});

test('층끼리 색이 비슷한 주차장에서는 색으로 추정하지 않는다', () => {
  let model = {};
  model = learnColor(model, 'B1', hueSignature(solid(45, 127, 193)));
  model = learnColor(model, 'B2', hueSignature(solid(60, 110, 200)));
  assert.equal(guessFloorByColor(model, hueSignature(solid(45, 127, 193))), null);
});
