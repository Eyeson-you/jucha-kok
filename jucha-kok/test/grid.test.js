import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCode, formatCode, guide, routePoints, shortRun, isValidPillar } from '../docs/js/grid.js';
import { normalizeConfig } from '../docs/js/config.js';

const cfg = normalizeConfig({ letters: 'ABCDEFGH', maxNumber: 16, spacing: 8 });

test('parseCode: 여러 표기를 같은 기둥으로 읽는다', () => {
  for (const s of ['C-14', 'c14', 'C 14', 'c—14']) {
    assert.deepEqual(parseCode(s, cfg), { letter: 'C', number: 14 });
  }
  assert.equal(parseCode('Z-1', cfg), null);
  assert.equal(parseCode('C-17', cfg), null);
  assert.equal(parseCode('C-0', cfg), null);
});

test('formatCode: 주차장 표기 방식을 따른다', () => {
  assert.equal(formatCode({ letter: 'C', number: 14 }, cfg), 'C-14');
  assert.equal(formatCode({ letter: 'C', number: 14 }, { ...cfg, style: 'plain' }), 'C14');
});

test('guide: 엘리베이터 E-8 → 차 C-14', () => {
  const g = guide({ letter: 'E', number: 8 }, { letter: 'C', number: 14 }, cfg);
  assert.equal(g.cols, -2);
  assert.equal(g.rows, 6);
  assert.equal(g.meters, 64);
  assert.equal(g.straight, Math.round(Math.hypot(2, 6) * 8));
  const kinds = g.steps.map((s) => s.kind);
  assert.deepEqual(kinds, ['start', 'col', 'row', 'arrive']);
  assert.match(g.steps[1].text, /E → D → C 순서로/);
  assert.match(g.steps[1].text, /2칸/);
  assert.match(g.steps[2].text, /8 → 9 → … → 14 순서로 커지는/);
  assert.match(g.steps[3].text, /C-14/);
});

test('guide: 같은 줄이면 한 방향만 안내한다', () => {
  const g = guide({ letter: 'C', number: 10 }, { letter: 'C', number: 6 }, cfg);
  assert.deepEqual(g.steps.map((s) => s.kind), ['start', 'row', 'arrive']);
  assert.match(g.steps[1].text, /작아지는 쪽으로 4칸/);
});

test('guide: 같은 기둥이면 바로 옆이라고 알려준다', () => {
  const g = guide({ letter: 'C', number: 10 }, { letter: 'C', number: 10 }, cfg);
  assert.equal(g.meters, 0);
  assert.equal(g.steps.length, 1);
});

test('routePoints: L자 경로', () => {
  assert.deepEqual(routePoints({ letter: 'E', number: 8 }, { letter: 'C', number: 14 }, cfg), [
    { x: 4, y: 7 }, { x: 2, y: 7 }, { x: 2, y: 13 },
  ]);
});

test('shortRun: 긴 순서는 줄여서 보여준다', () => {
  assert.equal(shortRun(['A', 'B', 'C']), 'A → B → C');
  assert.equal(shortRun(['1', '2', '3', '4', '5', '6']), '1 → 2 → … → 6');
});

test('isValidPillar', () => {
  assert.ok(isValidPillar({ letter: 'H', number: 16 }, cfg));
  assert.ok(!isValidPillar({ letter: 'I', number: 1 }, cfg));
});
