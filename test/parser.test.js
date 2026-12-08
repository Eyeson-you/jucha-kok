import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePillarText, normalizeText, readPillarToken } from '../docs/js/parser.js';
import { normalizeConfig } from '../docs/js/config.js';

const cfg = normalizeConfig({ floors: 2, letters: 'ABCDEFGH', maxNumber: 16 });
const code = (r) => (r.pillar ? `${r.pillar.letter}-${r.pillar.number}` : null);

const cases = [
  // [OCR 원문, 기대 층, 기대 기둥]
  ['B2 C-14', 'B2', 'C-14'],
  ['B2\nC-14', 'B2', 'C-14'],
  ['C-14\nB2', 'B2', 'C-14'],
  ['C-14', null, 'C-14'],
  ['C14', null, 'C-14'],
  ['C 14', null, 'C-14'],
  ['C - 14', null, 'C-14'],
  ['B1 A-3', 'B1', 'A-3'],
  ['B1 A-03', 'B1', 'A-3'],
  ['지하2층 D-7', 'B2', 'D-7'],
  ['지하 1층\nE-12', 'B1', 'E-12'],
  ['B2F E-12', 'B2', 'E-12'],
  ['B2C14', 'B2', 'C-14'],
  ['B2-C-14', 'B2', 'C-14'],
  ['| B2 = C—14 .', 'B2', 'C-14'],
  ['C-I4', null, 'C-14'],       // I → 1
  ['C-1A', null, 'C-14'],       // A → 4
  ['8-12', null, 'B-12'],       // 8 → B
  ['CO7', null, 'C-7'],         // O → 0
  ['B2', 'B2', null],           // 층 표시만 크게
  ['B-2', null, 'B-2'],         // 대시가 있으면 기둥
  ['Z-99', null, null],         // 설정 범위 밖
  ['14', null, null],           // 숫자만으로는 기둥이 아님
  ['', null, null],
  ['B3 C-14', null, 'C-14'],    // 지하 3층은 이 주차장에 없음
];

for (const [raw, floor, pillar] of cases) {
  test(`"${raw.replace(/\n/g, '\\n')}" → ${floor ?? '층?'} / ${pillar ?? '기둥?'}`, () => {
    const r = parsePillarText(raw, cfg);
    assert.equal(r.floor, floor);
    assert.equal(code(r), pillar);
  });
}

test('층마다 알파벳이 다르면 기둥 글자로 층을 알아낸다', () => {
  const c = normalizeConfig({ floors: 2, letters: 'ABCDEFGH', maxNumber: 16, floorLetters: { B1: 'ABCD', B2: 'EFGH' } });
  const r = parsePillarText('F-9', c);
  assert.equal(r.floor, 'B2');
  assert.equal(r.floorSource, 'letters');
  assert.equal(code(r), 'F-9');
});

test('글자가 B를 쓰지 않는 주차장에서는 B2가 항상 층이다', () => {
  const c = normalizeConfig({ floors: 2, letters: 'ACDEFGH', maxNumber: 16 });
  const r = parsePillarText('B-2 D-5', c);
  assert.equal(r.floor, 'B2');
  assert.equal(code(r), 'D-5');
});

test('점수: 층과 기둥을 모두 읽으면 더 높다', () => {
  const both = parsePillarText('B2 C-14', cfg).score;
  const only = parsePillarText('C-14', cfg).score;
  const none = parsePillarText('???', cfg).score;
  assert.ok(both > only && only > none);
});

test('normalizeText는 대시 종류와 잡문자를 정리한다', () => {
  assert.equal(normalizeText(' c—14 '), 'C-14');
  assert.equal(normalizeText('B2 | C_14'), 'B2 - C-14');
});

test('readPillarToken: 숫자만 있는 토큰은 증거 없이 알파벳으로 바꾸지 않는다', () => {
  assert.equal(readPillarToken('14', cfg), null);
  assert.deepEqual(
    (({ letter, number }) => ({ letter, number }))(readPillarToken('814', cfg)),
    { letter: 'B', number: 14 },
  );
});

test('"B1C-5"처럼 층과 기둥 알파벳이 붙어 읽혀도 나눈다', () => {
  const r = parsePillarText('B1C-5', cfg);
  assert.equal(r.floor, 'B1');
  assert.equal(code(r), 'C-5');
});

test('"BI"(B1을 잘못 읽음)도 층으로 본다', () => {
  const r = parsePillarText('BI\n6-16', cfg);
  assert.equal(r.floor, 'B1');
  assert.equal(code(r), 'G-16');
});
