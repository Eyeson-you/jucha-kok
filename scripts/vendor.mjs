// 외부 CDN 없이도(지하 주차장 오프라인에서도) 동작하도록
// OCR 엔진과 글꼴을 docs/ 아래로 복사한다.  사용법: npm install && npm run vendor
import { copyFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const nm = join(root, 'node_modules');
const out = join(root, 'docs');

const files = [
  // [원본, 대상]
  ['tesseract.js/dist/tesseract.min.js', 'lib/ocr/tesseract.min.js'],
  ['tesseract.js/dist/worker.min.js', 'lib/ocr/worker.min.js'],
  ['tesseract.js/LICENSE.md', 'lib/ocr/LICENSE-tesseract.js.md'],
  ['tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'lib/ocr/tesseract-core-simd-lstm.wasm.js'],
  ['tesseract.js-core/tesseract-core-lstm.wasm.js', 'lib/ocr/tesseract-core-lstm.wasm.js'],
  ['tesseract.js-core/LICENSE', 'lib/ocr/LICENSE-tesseract.js-core'],
  ['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'lib/ocr/lang/eng.traineddata.gz'],
  ['@fontsource/barlow-condensed/files/barlow-condensed-latin-600-normal.woff2', 'fonts/barlow-condensed-600.woff2'],
  ['@fontsource/barlow-condensed/files/barlow-condensed-latin-800-normal.woff2', 'fonts/barlow-condensed-800.woff2'],
  ['@fontsource/barlow-condensed/LICENSE', 'fonts/LICENSE-barlow-condensed.txt'],
];

for (const [from, to] of files) {
  const src = join(nm, from);
  if (!existsSync(src)) {
    console.error(`없음: ${from} (npm install 먼저 실행)`);
    process.exitCode = 1;
    continue;
  }
  const dest = join(out, to);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(src, dest);
  console.log(`복사: ${to}`);
}
