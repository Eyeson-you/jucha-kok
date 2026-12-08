// 주차콕 화면 전체. 프레임워크 없이 해시 주소(#/scan 등)로 화면을 바꾼다.
import {
  normalizeConfig, floorLabels, floorName, floorColor, decodeConfig, configLink,
} from './config.js';
import { parseCode, formatCode, guide, isValidPillar } from './grid.js';
import { renderMap } from './map.js';
import { getWorker, isOcrReady, readPillar } from './ocr.js';
import { learnColor, guessFloorByColor } from './color.js';
import * as store from './store.js';

export const REPO_URL = 'https://github.com/Eyeson-you/jucha-kok';
const VERSION = '1.0.0';
const LIB = new URL('../lib/ocr/', import.meta.url);

const $bar = document.getElementById('bar');
const $view = document.getElementById('view');
const $dock = document.getElementById('dock');
const $toast = document.getElementById('toast');

const state = { cfg: store.loadConfig(), records: [], here: null, pending: null };
const photoUrls = new Map();
let cam = null;

// ---------------------------------------------------------------- 도우미
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const icon = {
  gear: svg('<circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  camera: svg('<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.6"/>'),
  route: svg('<circle cx="6" cy="18" r="2.2"/><circle cx="18" cy="6" r="2.2"/><path d="M8.2 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.8"/>'),
  image: svg('<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="M20.5 16l-5-5-8.5 8.5"/>'),
  flash: svg('<path d="M13 2.5 5 13.5h6l-1 8 8-11h-6z"/>'),
  close: svg('<path d="M6 6l12 12M18 6 6 18"/>'),
  back: svg('<path d="M15 5l-7 7 7 7"/>'),
  trash: svg('<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13"/>'),
  share: svg('<path d="M12 3v12M7.5 7.5 12 3l4.5 4.5M5 12v8h14v-8"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  pin: svg('<path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/>'),
};

function pillarOf(rec) {
  return rec && rec.letter ? { letter: rec.letter, number: rec.number } : null;
}

function photoUrl(rec) {
  if (!rec || !rec.photo) return null;
  if (!photoUrls.has(rec.id)) photoUrls.set(rec.id, URL.createObjectURL(rec.photo));
  return photoUrls.get(rec.id);
}

function spoken(rec) {
  const p = pillarOf(rec);
  return `${floorName(rec.floor)}, ${p ? `${p.letter}열 ${p.number}번 기둥` : '기둥 번호 없음'}`;
}

function signHtml(rec, { compact = false } = {}) {
  const p = pillarOf(rec);
  const known = !!rec.floor;
  const band = known
    ? `<span class="pillar-floor">${esc(rec.floor)}</span><span class="pillar-floor-ko">${floorName(rec.floor)}</span>`
    : '<span class="pillar-floor-ko">층 모름</span>';
  const code = p
    ? `<div class="pillar-code">${esc(formatCode(p, state.cfg))}</div>`
    : '<div class="pillar-code small">기둥 번호 없이<br>사진만 저장했어요</div>';
  return `<figure class="pillar${compact ? ' compact' : ''}${known ? '' : ' unknown'}" style="--floor:${floorColor(rec.floor)}">
    <div class="pillar-band" aria-hidden="true">${band}</div>${code.replace('class="pillar-code', 'aria-hidden="true" class="pillar-code')}
    <div class="pillar-base" aria-hidden="true"></div>
    <figcaption class="sr-only">${esc(spoken(rec))}</figcaption></figure>`;
}

function timeText(ts) {
  const d = new Date(ts);
  const now = new Date();
  const day = d.toDateString() === now.toDateString() ? '오늘'
    : new Date(now - 86_400_000).toDateString() === d.toDateString() ? '어제'
      : `${d.getMonth() + 1}월 ${d.getDate()}일`;
  const h = d.getHours();
  const t = `${day} ${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}`;
  const mins = Math.max(0, Math.round((now - d) / 60_000));
  const span = mins < 60 ? `${mins}분` : mins < 1440 ? `${Math.floor(mins / 60)}시간` : `${Math.floor(mins / 1440)}일`;
  const ago = mins < 1 ? '방금 저장했어요' : `주차한 지 ${span} 지났어요`;
  return { t, ago, days: mins / 1440 };
}

let toastTimer = null;
function toast(message, action) {
  $toast.innerHTML = `<span>${esc(message)}</span>${action ? `<button type="button">${esc(action.label)}</button>` : ''}`;
  if (action) $toast.querySelector('button').onclick = () => { $toast.classList.remove('show'); action.run(); };
  $toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $toast.classList.remove('show'), action ? 6000 : 3000);
}

function openSheet(html) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-backdrop';
  wrap.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
  document.body.appendChild(wrap);
  const close = () => wrap.remove();
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
  const first = wrap.querySelector('button, a, input');
  if (first) first.focus();
  return { el: wrap, close };
}

function viewPhoto(url) {
  const v = document.createElement('div');
  v.className = 'viewer';
  v.innerHTML = `<img src="${url}" alt="주차할 때 찍은 기둥 사진"><button class="icon-btn" aria-label="닫기">${icon.close}</button>`;
  v.querySelector('button').onclick = () => v.remove();
  v.onclick = (e) => { if (e.target === v) v.remove(); };
  document.body.appendChild(v);
}

function setBar(kind, title = '') {
  if (kind === 'none') { $bar.hidden = true; return; }
  $bar.hidden = false;
  if (kind === 'home') {
    $bar.innerHTML = `<a class="wordmark" href="#/"><span class="wordmark-mark" aria-hidden="true"><span></span></span>주차콕</a>
      <a class="icon-btn" href="#/settings" aria-label="설정">${icon.gear}</a>`;
  } else {
    $bar.innerHTML = `<a class="icon-btn" href="#/" aria-label="처음 화면으로">${icon.back}</a>
      <strong style="font-size:19px">${esc(title)}</strong><span style="width:48px"></span>`;
  }
}

function setDock(html) {
  $dock.hidden = !html;
  $dock.innerHTML = html ? `<div class="dock-inner">${html}</div>` : '';
}

async function refresh() {
  state.records = await store.listRecords();
}

async function saveRecord(rec) {
  await store.putRecord(rec);
  if (rec.floor && rec.sig && rec.floorSource && rec.floorSource !== 'color') {
    store.saveColorModel(learnColor(store.loadColorModel(), rec.floor, rec.sig));
  }
  await refresh();
}

// ---------------------------------------------------------------- 처음 화면
function home() {
  setBar('home');
  const rec = state.records[0];
  if (!rec) {
    const configured = store.hasConfig();
    $view.innerHTML = configured
      ? `<div class="empty"><h2>아직 주차 기록이 없어요</h2><p>주차하고 나서 가장 가까운 기둥 번호를 찍어 두세요. 찾으러 갈 때 이 화면에 크게 나와요.</p></div>`
      : `<h1 class="view-title">몇 층, 어느 기둥에 세웠는지<br>폰이 대신 기억해요</h1>
        <ol class="steps">
          <li>우리 아파트 주차장을 한 번만 설정해요. 자녀가 해서 링크로 보내도 돼요.</li>
          <li>주차하면 가장 가까운 기둥을 카메라로 비춰요. 번호를 읽으면 저절로 찍혀요.</li>
          <li class="arrive">차 타러 갈 때 앱을 열면 층과 기둥, 가는 길이 나와요.</li>
        </ol>
        <div class="stack">
          <a class="btn btn-secondary" href="#/settings">우리 주차장 설정하기</a>
          <button class="btn btn-quiet" id="demo">예시로 둘러보기</button>
        </div>`;
    const demo = document.getElementById('demo');
    if (demo) demo.onclick = loadDemo;
    setDock(`<a class="btn btn-primary" href="#/scan">${icon.camera}주차 위치 찍기</a>`);
    return;
  }
  const { t, ago, days } = timeText(rec.time);
  const url = photoUrl(rec);
  $view.innerHTML = `
    <h1 class="sr-only">내 차 위치</h1>
    ${signHtml(rec)}
    <p class="when"><strong>${t}</strong>에 주차했어요</p>
    <p class="when-sub">${days > 3 ? `<span class="stale">${ago}.</span> 그 뒤에 차를 옮겼다면 다시 찍어 주세요.` : ago}</p>
    <div class="home-row">
      ${url ? `<button class="thumb" id="photo" aria-label="기둥 사진 크게 보기"><img src="${url}" alt=""></button>` : ''}
      <div class="stack" style="${url ? '' : 'grid-column: 1 / -1'}">
        <a class="btn btn-secondary" href="#/find">${icon.route}길 안내 보기</a>
        <a class="btn btn-quiet" href="#/edit?id=${encodeURIComponent(rec.id)}">잘못됐으면 고치기</a>
      </div>
    </div>`;
  const ph = document.getElementById('photo');
  if (ph) ph.onclick = () => viewPhoto(url);
  setDock(`<a class="btn btn-primary" href="#/scan">${icon.camera}주차 위치 찍기</a>`);
}

// ---------------------------------------------------------------- 카메라
function stopCamera() {
  if (!cam) return;
  cam.running = false;
  if (cam.stream) cam.stream.getTracks().forEach((t) => t.stop());
  cam = null;
}

// 화면의 안내 네모가 실제 영상의 어느 부분인지 계산(영상은 화면을 꽉 채우도록 잘려 보인다).
// 글자가 네모에 꽉 차도 잘리지 않도록 네모보다 조금 넓게(사방 18%) 읽는다.
function guideCrop(video, frame, margin = 0.18) {
  const vr = video.getBoundingClientRect();
  const fr = frame.getBoundingClientRect();
  const vw = video.videoWidth; const vh = video.videoHeight;
  const scale = Math.max(vr.width / vw, vr.height / vh);
  const offX = (vr.width - vw * scale) / 2; const offY = (vr.height - vh * scale) / 2;
  const fw = fr.width / scale; const fh = fr.height / scale;
  const x0 = Math.max(0, (fr.left - vr.left - offX) / scale - fw * margin);
  const y0 = Math.max(0, (fr.top - vr.top - offY) / scale - fh * margin);
  const x1 = Math.min(vw, (fr.left - vr.left - offX) / scale + fw * (1 + margin));
  const y1 = Math.min(vh, (fr.top - vr.top - offY) / scale + fh * (1 + margin));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function snapshot(src, maxSide = 1600) {
  const w = src.videoWidth || src.naturalWidth || src.width;
  const h = src.videoHeight || src.naturalHeight || src.height;
  const s = Math.min(1, maxSide / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * s); c.height = Math.round(h * s);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return c;
}

const toJpeg = (canvas) => new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.82));

function centerCrop(w, h) {
  const cw = w * 0.84; const ch = Math.min(h * 0.6, cw / 1.45);
  return { x: (w - cw) / 2, y: h * 0.42 - ch / 2, w: cw, h: ch };
}

async function scan(params) {
  const mode = params.get('mode') === 'here' ? 'here' : 'park';
  setBar('none');
  setDock('');
  const closeHref = mode === 'here' ? '#/find' : '#/';
  $view.innerHTML = `
    <section class="scan" aria-label="기둥 번호 찍기">
      <video playsinline muted autoplay></video>
      <div class="scan-top"><a class="icon-btn" href="${closeHref}" aria-label="닫기">${icon.close}</a></div>
      <p class="scan-status" role="status" aria-live="polite">카메라를 켜는 중…</p>
      <div class="scan-frame" aria-hidden="true"><i></i></div>
      <div class="scan-bottom">
        <div class="scan-controls">
          <label class="scan-side">${icon.image}<span>사진에서 고르기</span><input type="file" accept="image/*"></label>
          <button class="shutter" aria-label="지금 찍기"></button>
          <button class="scan-side torch" aria-pressed="false" hidden>${icon.flash}<span>불 켜기</span></button>
        </div>
        <button class="scan-type">${mode === 'here' ? '기둥 번호 직접 고르기' : '직접 입력하기'}</button>
      </div>
    </section>`;
  const root = $view.querySelector('.scan');
  const video = root.querySelector('video');
  const frame = root.querySelector('.scan-frame');
  const $status = root.querySelector('.scan-status');
  const torch = root.querySelector('.torch');
  const ctx = { running: true, stream: null, busy: false, done: false };
  cam = ctx;
  const status = (text, good = false) => { $status.textContent = text; $status.classList.toggle('good', good); };

  root.querySelector('.scan-type').onclick = () => {
    stopCamera();
    location.hash = mode === 'here' ? '#/edit?mode=here' : '#/edit';
  };

  const finish = async (result, photoSource) => {
    if (ctx.done) return;
    ctx.done = true;
    frame.classList.add('hit');
    status(result && result.pillar ? `${result.floor ? `${result.floor} ` : ''}${formatCode(result.pillar, state.cfg)} 읽었어요` : '사진을 찍었어요', true);
    const still = snapshot(photoSource);
    const photo = mode === 'park' ? await toJpeg(still) : null;
    stopCamera();
    if (mode === 'here') {
      if (result && result.pillar) {
        state.here = result.pillar;
        location.hash = '#/find';
        toast(`지금 위치: ${formatCode(result.pillar, state.cfg)}`);
      } else {
        location.hash = '#/edit?mode=here';
        toast('번호를 못 읽었어요. 보이는 번호를 골라 주세요');
      }
      return;
    }
    await finishParking(result, photo);
  };

  // 갤러리 사진
  const handleFile = async (file) => {
    if (!file) return;
    ctx.running = false;
    status('사진에서 번호를 읽는 중…');
    let img;
    try { img = await createImageBitmap(file); } catch { status('사진을 열지 못했어요. 다른 사진을 골라 주세요'); return; }
    let r = null;
    try {
      r = await readPillar(img, state.cfg, { crop: centerCrop(img.width, img.height) });
      if (!r.pillar) r = await readPillar(img, state.cfg, { crop: null });
    } catch { r = null; } // 번호 읽기를 못 불러와도 사진은 저장한다
    await finish(r, img);
  };
  root.querySelector('input[type=file]').onchange = (e) => handleFile(e.target.files && e.target.files[0]);

  // 셔터: 지금 화면을 찍고 꼼꼼하게 한 번 더 읽는다
  root.querySelector('.shutter').onclick = async () => {
    if (!ctx.stream || ctx.done) return;
    ctx.running = false;
    const still = snapshot(video);
    status('번호를 읽는 중…');
    let r = null;
    try {
      const crop = guideCrop(video, frame);
      const s = still.width / video.videoWidth;
      r = await readPillar(still, state.cfg, { crop: { x: crop.x * s, y: crop.y * s, w: crop.w * s, h: crop.h * s } });
      if (!r.pillar) r = await readPillar(still, state.cfg, { crop: null });
    } catch { r = null; }
    await finish(r, still);
  };

  torch.onclick = async () => {
    const track = ctx.stream && ctx.stream.getVideoTracks()[0];
    if (!track) return;
    const on = torch.getAttribute('aria-pressed') !== 'true';
    try {
      await track.applyConstraints({ advanced: [{ torch: on }] });
      torch.setAttribute('aria-pressed', String(on));
      torch.querySelector('span').textContent = on ? '불 끄기' : '불 켜기';
    } catch { torch.hidden = true; }
  };

  // 카메라 켜기
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('no-camera');
    ctx.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false,
    });
    if (!ctx.running) { ctx.stream.getTracks().forEach((t) => t.stop()); return; }
    video.srcObject = ctx.stream;
    await video.play();
    const track = ctx.stream.getVideoTracks()[0];
    const caps = track && track.getCapabilities ? track.getCapabilities() : {};
    if (caps && caps.torch) torch.hidden = false;
  } catch (err) {
    showCameraProblem(root, mode, handleFile);
    return;
  }

  // 번호 읽기 엔진 준비
  if (!isOcrReady()) status('번호 읽기 준비 중… (처음 한 번만 조금 걸려요)');
  try {
    await getWorker();
  } catch {
    status('번호 읽기를 못 불러왔어요. 셔터로 사진만 찍어 두세요');
    return;
  }
  if (!ctx.running) return;
  status('기둥 번호를 네모 안에 맞춰 주세요');

  // 자동 촬영: 같은 기둥 번호를 두 번 연속 비슷하게 읽으면 찍는다
  const votes = [];
  const floorsSeen = {};
  const started = Date.now();
  while (ctx.running) {
    if (video.readyState < 2 || !video.videoWidth) { await sleep(150); continue; }
    let r = null;
    try {
      r = await readPillar(video, state.cfg, { crop: guideCrop(video, frame), wholeFallback: false, maxLines: 3 });
    } catch { await sleep(300); continue; }
    if (!ctx.running) return;
    const key = r.pillar ? formatCode(r.pillar, state.cfg) : '';
    votes.push(key);
    if (votes.length > 4) votes.shift();
    if (key) {
      if (r.floor) floorsSeen[key] = { ...(floorsSeen[key] || {}), [r.floor]: ((floorsSeen[key] || {})[r.floor] || 0) + 1 };
      status(`${r.floor ? `${r.floor} ` : ''}${key} 같아요. 그대로 잠깐만요`, true);
      if (votes.filter((v) => v === key).length >= 2) {
        const seen = floorsSeen[key] || {};
        const floor = Object.keys(seen).sort((a, b) => seen[b] - seen[a])[0] || r.floor || null;
        await finish({ ...r, floor, floorSource: floor ? (r.floorSource || 'text') : null }, video);
        return;
      }
    } else {
      status(Date.now() - started > 20_000 ? '조금 더 가까이, 번호가 네모에 꽉 차게 비춰 주세요' : '기둥 번호를 네모 안에 맞춰 주세요');
    }
    await sleep(120);
  }
}

function showCameraProblem(root, mode, handleFile) {
  const box = document.createElement('div');
  box.className = 'scan-msg';
  box.innerHTML = `<h2>카메라를 쓸 수 없어요</h2>
    <p>카메라 권한을 허용하거나, 기둥 사진을 찍어 고르거나, 번호를 직접 골라 주세요.</p>
    <div class="stack">
      <label class="btn btn-primary">${icon.image}사진 찍기·고르기<input type="file" accept="image/*" capture="environment" hidden></label>
      <a class="btn btn-secondary" href="${mode === 'here' ? '#/edit?mode=here' : '#/edit'}">직접 입력하기</a>
    </div>`;
  root.appendChild(box);
  root.querySelector('.scan-status').textContent = '카메라를 쓸 수 없어요';
  box.querySelector('input').onchange = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    box.remove();
    handleFile(file);
  };
}

function askFloor(photo) {
  return new Promise((resolve) => {
    const url = photo ? URL.createObjectURL(photo) : null;
    const floors = floorLabels(state.cfg);
    const sheet = openSheet(`
      <h2>몇 층에 세웠나요?</h2>
      <p>기둥 번호는 읽었는데 층 표시는 사진에 없었어요.</p>
      ${url ? `<div class="thumb" style="aspect-ratio:4/3"><img src="${url}" alt="방금 찍은 기둥 사진"></div>` : ''}
      <div class="chips floors">${floors.map((f) => `<button class="chip floor" data-floor="${f}" style="min-height:84px;background:${floorColor(f)};color:#fff;box-shadow:none">
        <span style="display:block;font-size:34px;line-height:1">${f}</span><span style="display:block;font-family:var(--ko);font-size:15px;font-weight:700;margin-top:4px">${floorName(f)}</span></button>`).join('')}</div>
      <button class="btn btn-quiet btn-block" data-floor="">층은 모르겠어요</button>`);
    sheet.el.querySelectorAll('[data-floor]').forEach((b) => {
      b.onclick = () => { sheet.close(); if (url) URL.revokeObjectURL(url); resolve(b.dataset.floor || null); };
    });
  });
}

async function finishParking(result, photo) {
  let floor = (result && result.floor) || null;
  let floorSource = floor ? ((result && result.floorSource) || 'text') : null;
  if (!floor && result && result.sig) {
    const g = guessFloorByColor(store.loadColorModel(), result.sig);
    if (g) { floor = g.floor; floorSource = 'color'; }
  }
  if (!result || !result.pillar) {
    state.pending = { photo, floor, floorSource, sig: result ? result.sig : null, raw: result ? result.raw : '' };
    location.hash = '#/edit?from=scan';
    toast('번호를 못 읽었어요. 사진을 보고 골라 주세요');
    return;
  }
  if (!floor) {
    floor = await askFloor(photo);
    floorSource = floor ? 'user' : null;
  }
  const rec = {
    id: store.newId(), time: Date.now(), floor, letter: result.pillar.letter, number: result.pillar.number,
    source: 'camera', floorSource, raw: result.raw || '', confidence: result.confidence || 0, photo, sig: result.sig || null,
  };
  await saveRecord(rec);
  location.hash = '#/';
  toast(`${rec.floor ? `${floorName(rec.floor)} ` : ''}${formatCode(result.pillar, state.cfg)} 저장했어요`, {
    label: '고치기', run: () => { location.hash = `#/edit?id=${encodeURIComponent(rec.id)}`; },
  });
}

// ---------------------------------------------------------------- 직접 입력 / 고치기
async function edit(params) {
  const id = params.get('id');
  const mode = params.get('mode') === 'here' ? 'here' : 'park';
  const existing = id ? state.records.find((r) => r.id === id) : null;
  const pending = params.get('from') === 'scan' ? state.pending : null;
  const draft = {
    floor: existing ? existing.floor : pending ? pending.floor : null,
    letter: existing ? existing.letter : null,
    number: existing ? existing.number : null,
  };
  const photo = existing ? existing.photo : pending ? pending.photo : null;
  const url = existing ? photoUrl(existing) : photo ? URL.createObjectURL(photo) : null;
  const title = mode === 'here' ? '지금 보이는 기둥' : existing ? '기록 고치기' : '직접 입력';
  setBar('sub', title);
  const cfg = state.cfg;
  const numbers = Array.from({ length: cfg.maxNumber }, (_, i) => i + 1);

  const draw = () => {
    const rec = { ...draft, id: 'draft' };
    $view.querySelector('#preview').innerHTML = signHtml(rec, { compact: true });
    $view.querySelectorAll('[data-floor]').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.floor || null) === draft.floor)));
    $view.querySelectorAll('[data-letter]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.letter === draft.letter)));
    $view.querySelectorAll('[data-number]').forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.number) === draft.number)));
    document.getElementById('save').disabled = !(draft.letter && draft.number);
  };

  $view.innerHTML = `
    ${url ? `<button class="thumb" id="photo" style="aspect-ratio:4/3;margin-bottom:16px" aria-label="사진 크게 보기"><img src="${url}" alt=""></button>` : ''}
    <div id="preview" class="preview-pillar"></div>
    ${mode === 'park' ? `<fieldset class="field"><legend>몇 층인가요?</legend><div class="chips floors">
      ${floorLabels(cfg).map((f) => `<button class="chip floor" data-floor="${f}" style="--floor:${floorColor(f)}">${f}</button>`).join('')}
      <button class="chip ko" data-floor="">모름</button></div></fieldset>` : ''}
    <fieldset class="field"><legend>기둥 알파벳</legend><div class="chips">
      ${cfg.letters.split('').map((l) => `<button class="chip" data-letter="${l}">${l}</button>`).join('')}</div></fieldset>
    <fieldset class="field"><legend>기둥 번호</legend><div class="chips">
      ${numbers.map((n) => `<button class="chip" data-number="${n}">${n}</button>`).join('')}</div></fieldset>`;
  setDock(`<button class="btn btn-primary" id="save">${mode === 'here' ? '이 기둥에서 길 찾기' : '저장하기'}</button>
    ${mode === 'park' && photo && !existing ? '<button class="btn btn-quiet" id="photo-only">번호 없이 사진만 저장</button>' : ''}`);

  $view.querySelectorAll('[data-floor]').forEach((b) => { b.onclick = () => { draft.floor = b.dataset.floor || null; draw(); }; });
  $view.querySelectorAll('[data-letter]').forEach((b) => { b.onclick = () => { draft.letter = b.dataset.letter; draw(); }; });
  $view.querySelectorAll('[data-number]').forEach((b) => { b.onclick = () => { draft.number = Number(b.dataset.number); draw(); }; });
  const ph = document.getElementById('photo');
  if (ph) ph.onclick = () => viewPhoto(url);

  document.getElementById('save').onclick = async () => {
    const p = { letter: draft.letter, number: draft.number };
    if (!isValidPillar(p, cfg)) return;
    if (mode === 'here') {
      state.here = p;
      location.hash = '#/find';
      return;
    }
    const rec = existing
      ? { ...existing, floor: draft.floor, letter: p.letter, number: p.number, floorSource: draft.floor ? 'user' : null, edited: true }
      : {
        id: store.newId(), time: Date.now(), floor: draft.floor, letter: p.letter, number: p.number,
        source: pending ? 'camera' : 'manual', floorSource: draft.floor ? 'user' : null, photo, sig: pending ? pending.sig : null, raw: pending ? pending.raw : '',
      };
    await saveRecord(rec);
    state.pending = null;
    location.hash = '#/';
    toast(existing ? '고쳤어요' : `${formatCode(p, cfg)} 저장했어요`);
  };
  const only = document.getElementById('photo-only');
  if (only) {
    only.onclick = async () => {
      await saveRecord({ id: store.newId(), time: Date.now(), floor: draft.floor, letter: null, number: null, source: 'camera', floorSource: draft.floor ? 'user' : null, photo });
      state.pending = null;
      location.hash = '#/';
      toast('사진을 저장했어요');
    };
  }
  draw();
}

// ---------------------------------------------------------------- 길 안내
function startPillar() {
  const e = state.cfg.elevators[0];
  if (!e) return null;
  const p = parseCode(e.pillar, state.cfg);
  return p ? { pillar: p, name: e.name } : null;
}

function find() {
  setBar('sub', '길 안내');
  const rec = state.records[0];
  const car = pillarOf(rec);
  if (!rec || !car) {
    $view.innerHTML = `<div class="empty"><h2>안내할 기둥 번호가 없어요</h2><p>${rec ? '마지막 기록에 기둥 번호가 없어요. 사진을 보고 번호를 넣어 주세요.' : '먼저 주차 위치를 찍어 주세요.'}</p>
      ${rec ? `<a class="btn btn-secondary" href="#/edit?id=${encodeURIComponent(rec.id)}">번호 넣기</a>` : ''}</div>`;
    setDock(`<a class="btn btn-primary" href="#/scan">${icon.camera}주차 위치 찍기</a>`);
    return;
  }
  const cfg = state.cfg;
  const start = startPillar();
  const from = state.here || (start && start.pillar);
  const color = floorColor(rec.floor);
  const steps = [];
  if (rec.floor && !state.here) steps.push({ kind: 'floor', text: `엘리베이터를 타고 <strong>${floorName(rec.floor)}(${rec.floor})</strong>에서 내리세요.` });
  let g = null;
  if (from && isValidPillar(from, cfg)) {
    g = guide(from, car, cfg, { fromLabel: state.here ? '지금 있는 기둥' : `${start.name} 앞 기둥` });
    g.steps.forEach((s) => steps.push({ kind: s.kind, text: esc(s.text) }));
  }
  const url = photoUrl(rec);
  $view.innerHTML = `
    <div class="find-head" style="--floor:${color}">
      ${signHtml(rec, { compact: true })}
      ${url ? `<button class="thumb" id="photo" aria-label="기둥 사진 크게 보기"><img src="${url}" alt=""></button>` : ''}
    </div>
    ${g && g.meters ? `<p class="distance">걸어서 약 ${g.meters}m, ${g.minutes}분 정도</p>` : ''}
    ${steps.length ? `<ol class="steps" style="--floor:${color}">${steps.map((s) => `<li class="${s.kind === 'arrive' ? 'arrive' : ''}">${s.text}</li>`).join('')}</ol>`
    : `<div class="empty" style="margin-bottom:16px"><h2>엘리베이터 위치가 필요해요</h2><p>설정에서 엘리베이터 앞 기둥 번호를 넣으면 가는 길을 알려드려요.</p><a class="btn btn-secondary" href="#/settings">설정하기</a></div>`}
    <div class="map-wrap">${renderMap(cfg, { car, start: start && start.pillar, here: state.here, color })}</div>
    <p class="legend"><span><i style="background:${color}"></i>내 차</span><span><i style="background:var(--epoxy)"></i>엘리베이터</span>${state.here ? '<span><i style="background:var(--ink)"></i>지금 위치</span>' : ''}<span>그림의 방향은 실제와 다를 수 있어요. 기둥 글자와 숫자를 따라가세요.</span></p>
    ${state.here ? '<button class="btn btn-quiet btn-block" id="reset-here">엘리베이터 기준으로 다시 보기</button>' : ''}`;
  const ph = document.getElementById('photo');
  if (ph) ph.onclick = () => viewPhoto(url);
  const reset = document.getElementById('reset-here');
  if (reset) reset.onclick = () => { state.here = null; find(); };
  setDock(`<a class="btn btn-primary" href="#/scan?mode=here">${icon.pin}지금 보이는 기둥 찍기</a>`);
}

// ---------------------------------------------------------------- 설정
function settings() {
  setBar('sub', '설정');
  const cfg = state.cfg;
  const floors = floorLabels(cfg);
  const link = configLink(new URL('./', location.href).href, cfg);
  $view.innerHTML = `
    <form class="group" id="cfg-form" novalidate>
      <h2>우리 주차장</h2>
      <p>주차장 기둥에 적힌 대로 한 번만 넣어 두면 돼요.</p>
      <div class="form-row"><label for="f-name">이름</label><input class="input" id="f-name" value="${esc(cfg.name)}" maxlength="40"></div>
      <div class="form-row"><label>지하 몇 층까지 있나요?</label>
        <div class="stepper"><button type="button" data-step="-1" aria-label="한 층 줄이기">−</button><output id="f-floors">지하 ${cfg.floors}층</output><button type="button" data-step="1" aria-label="한 층 늘리기">+</button></div></div>
      <div class="form-row"><label for="f-letters">기둥 알파벳</label><input class="input mono" id="f-letters" value="${esc(cfg.letters)}" autocapitalize="characters" autocomplete="off" spellcheck="false">
        <span class="hint">주차장에 실제로 쓰인 순서대로. I, O처럼 안 쓰는 글자는 빼세요.</span></div>
      <div class="two">
        <div class="form-row"><label for="f-max">가장 큰 기둥 번호</label><input class="input" id="f-max" type="number" inputmode="numeric" min="1" max="99" value="${cfg.maxNumber}"></div>
        <div class="form-row"><label for="f-spacing">기둥 간격(m)</label><input class="input" id="f-spacing" type="number" inputmode="decimal" min="3" max="20" step="0.1" value="${cfg.spacing}"></div>
      </div>
      <div class="form-row"><label>표기 방식</label>
        <div class="chips floors"><button type="button" class="chip" data-style="dash" aria-pressed="${cfg.style === 'dash'}">C-14</button><button type="button" class="chip" data-style="plain" aria-pressed="${cfg.style === 'plain'}">C14</button></div></div>
      <div class="form-row"><label>엘리베이터 앞 기둥</label><div id="ev-list"></div>
        <button type="button" class="btn btn-quiet" id="ev-add">${icon.plus}엘리베이터 추가</button>
        <span class="hint">길 안내의 출발점이에요. 엘리베이터에서 내리면 가장 먼저 보이는 기둥 번호를 넣으세요.</span></div>
      <details><summary>층마다 기둥 알파벳이 다르다면</summary>
        <p class="note">예: 지하 1층은 A~D, 지하 2층은 E~H. 넣어 두면 알파벳만 보고도 층을 알아내요.</p>
        ${floors.map((f) => `<div class="form-row"><label for="fl-${f}">${floorName(f)}</label><input class="input mono" id="fl-${f}" data-fl="${f}" value="${esc(cfg.floorLetters[f] || '')}" placeholder="비워 두면 모든 알파벳" autocapitalize="characters"></div>`).join('')}
      </details>
      <button class="btn btn-primary btn-block" type="submit" style="margin-top:14px">설정 저장</button>
    </form>

    <section class="group">
      <h2>엄마 폰으로 보내기</h2>
      <p>이 링크를 카카오톡 등으로 보내면, 받은 폰에서 열기만 해도 같은 설정이 들어가요.</p>
      <p class="share-link" id="share-link"><span>${esc(link)}</span></p>
      <div class="two"><button class="btn btn-secondary" id="copy">링크 복사</button><button class="btn btn-secondary" id="share">${icon.share}보내기</button></div>
    </section>

    <section class="group">
      <h2>인터넷 없이 쓰기</h2>
      <p>지하 주차장은 인터넷이 안 될 때가 많아요. 집에서 한 번 준비해 두면 그다음부터는 폰 안에서 번호를 읽어요(약 7MB).</p>
      <div class="progress" hidden><i></i></div>
      <button class="btn btn-secondary btn-block" id="warm">${isOcrReady() ? '준비됐어요' : '번호 읽기 준비하기'}</button>
    </section>

    <section class="group">
      <h2>주차 기록</h2>
      <p>최근 30개까지 이 폰에만 저장돼요. 맨 위 기록이 처음 화면에 나와요.</p>
      <ul class="history" id="history"></ul>
    </section>

    <section class="group">
      <h2>체험과 초기화</h2>
      <div class="stack"><button class="btn btn-secondary" id="demo">예시 데이터로 둘러보기</button><button class="btn btn-danger" id="wipe">모든 주차 기록 지우기</button></div>
    </section>

    <p class="note" style="text-align:center">주차콕 ${VERSION} · <a href="how.html">작동 원리</a> · <a href="${REPO_URL}" rel="noopener">소스 코드</a></p>`;
  setDock('');

  const form = document.getElementById('cfg-form');
  let floorsN = cfg.floors;
  let style = cfg.style;
  let elevators = cfg.elevators.map((e) => ({ ...e }));
  form.querySelectorAll('[data-step]').forEach((b) => {
    b.onclick = () => { floorsN = Math.min(6, Math.max(1, floorsN + Number(b.dataset.step))); document.getElementById('f-floors').textContent = `지하 ${floorsN}층`; };
  });
  form.querySelectorAll('[data-style]').forEach((b) => {
    b.onclick = () => { style = b.dataset.style; form.querySelectorAll('[data-style]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); };
  });
  const evList = document.getElementById('ev-list');
  const drawEv = () => {
    evList.innerHTML = elevators.map((e, i) => `<div class="ev-row">
      <input class="input" data-ev-name="${i}" value="${esc(e.name)}" aria-label="엘리베이터 이름">
      <input class="input mono" data-ev-pillar="${i}" value="${esc(e.pillar)}" aria-label="엘리베이터 앞 기둥 번호" placeholder="E-8" autocapitalize="characters">
      <button type="button" class="icon-btn" data-ev-del="${i}" aria-label="이 엘리베이터 지우기">${icon.trash}</button></div>`).join('');
    evList.querySelectorAll('[data-ev-name]').forEach((x) => { x.oninput = () => { elevators[x.dataset.evName].name = x.value; }; });
    evList.querySelectorAll('[data-ev-pillar]').forEach((x) => { x.oninput = () => { elevators[x.dataset.evPillar].pillar = x.value; }; });
    evList.querySelectorAll('[data-ev-del]').forEach((x) => { x.onclick = () => { elevators.splice(Number(x.dataset.evDel), 1); drawEv(); }; });
  };
  drawEv();
  document.getElementById('ev-add').onclick = () => { if (elevators.length < 3) { elevators.push({ name: `${elevators.length + 1}번 엘리베이터`, pillar: '' }); drawEv(); } };

  form.onsubmit = (e) => {
    e.preventDefault();
    const letters = document.getElementById('f-letters').value;
    const raw = {
      name: document.getElementById('f-name').value,
      floors: floorsN,
      letters,
      maxNumber: document.getElementById('f-max').value,
      spacing: document.getElementById('f-spacing').value,
      style,
      elevators: elevators.map((x) => ({ name: x.name, pillar: String(x.pillar).toUpperCase().replace(/\s/g, '').replace(/^([A-Z])(\d)/, '$1-$2') })),
      floorLetters: Object.fromEntries([...form.querySelectorAll('[data-fl]')].map((x) => [x.dataset.fl, x.value])),
    };
    const next = normalizeConfig(raw);
    const dropped = raw.elevators.filter((x) => x.pillar).length - next.elevators.length;
    state.cfg = store.saveConfig(next);
    store.setWelcomed();
    toast(dropped > 0 ? '저장했어요. 알파벳·번호 범위를 벗어난 엘리베이터 위치는 뺐어요' : '설정을 저장했어요');
    settings();
  };

  document.getElementById('copy').onclick = async () => {
    try { await navigator.clipboard.writeText(link); toast('링크를 복사했어요'); } catch { toast('길게 눌러 링크를 복사해 주세요'); }
  };
  document.getElementById('share').onclick = async () => {
    if (navigator.share) {
      try { await navigator.share({ title: '주차콕 설정', text: `${cfg.name} 주차장 설정이에요. 열면 바로 적용돼요.`, url: link }); } catch { /* 취소 */ }
    } else {
      try { await navigator.clipboard.writeText(link); toast('보내기가 안 되는 브라우저라 링크를 복사했어요'); } catch { toast('링크를 길게 눌러 복사해 주세요'); }
    }
  };

  const warm = document.getElementById('warm');
  warm.onclick = async () => {
    if (isOcrReady()) return;
    const bar = $view.querySelector('.progress');
    bar.hidden = false;
    warm.disabled = true;
    warm.textContent = '내려받는 중…';
    try {
      await getWorker((m) => { if (typeof m.progress === 'number') bar.firstElementChild.style.width = `${Math.round(m.progress * 100)}%`; });
      bar.firstElementChild.style.width = '100%';
      warm.textContent = '준비됐어요';
      toast('이제 인터넷 없이도 번호를 읽어요');
    } catch {
      warm.disabled = false;
      warm.textContent = '다시 시도';
      toast('내려받지 못했어요. 인터넷 연결을 확인해 주세요');
    }
  };

  const list = document.getElementById('history');
  list.innerHTML = state.records.length ? state.records.map((r) => {
    const p = pillarOf(r);
    const u = photoUrl(r);
    return `<li>${u ? `<img src="${u}" alt="">` : '<span class="ph"></span>'}
      <div><div class="code">${p ? esc(formatCode(p, cfg)) : '사진만'}</div>
      <div class="meta">${r.floor ? `<span class="tag" style="background:${floorColor(r.floor)}">${r.floor}</span>` : ''}${timeText(r.time).t}</div></div>
      <button class="icon-btn" data-del="${esc(r.id)}" aria-label="이 기록 지우기">${icon.trash}</button></li>`;
  }).join('') : '<li><span></span><span class="meta">아직 기록이 없어요</span><span></span></li>';
  list.querySelectorAll('[data-del]').forEach((b) => {
    b.onclick = async () => {
      await store.deleteRecord(b.dataset.del);
      const u = photoUrls.get(b.dataset.del);
      if (u) { URL.revokeObjectURL(u); photoUrls.delete(b.dataset.del); }
      await refresh();
      settings();
      toast('기록을 지웠어요');
    };
  });
  document.getElementById('demo').onclick = loadDemo;
  document.getElementById('wipe').onclick = () => {
    const sheet = openSheet(`<h2>모든 주차 기록을 지울까요?</h2><p>사진까지 지워지고 되돌릴 수 없어요. 주차장 설정은 그대로 남아요.</p>
      <div class="stack"><button class="btn btn-danger" id="wipe-yes">모두 지우기</button><button class="btn btn-secondary" id="wipe-no">그만두기</button></div>`);
    sheet.el.querySelector('#wipe-no').onclick = sheet.close;
    sheet.el.querySelector('#wipe-yes').onclick = async () => {
      await store.clearRecords();
      photoUrls.forEach((u) => URL.revokeObjectURL(u));
      photoUrls.clear();
      await refresh();
      sheet.close();
      settings();
      toast('기록을 모두 지웠어요');
    };
  };
}

// ---------------------------------------------------------------- 예시 데이터
async function loadDemo() {
  if (!store.hasConfig()) {
    state.cfg = store.saveConfig({
      name: '예시 아파트 주차장', floors: 2, letters: 'ABCDEFGH', maxNumber: 16, spacing: 8,
      elevators: [{ name: '101동 엘리베이터', pillar: 'E-8' }],
    });
  }
  let photo = null;
  try { photo = await (await fetch(new URL('../samples/pillar-b2-c14.jpg', import.meta.url))).blob(); } catch { photo = null; }
  const letter = state.cfg.letters.includes('C') ? 'C' : state.cfg.letters[0];
  const number = Math.min(14, state.cfg.maxNumber);
  await saveRecord({
    id: store.newId(), time: Date.now() - (2 * 60 + 40) * 60_000, floor: state.cfg.floors >= 2 ? 'B2' : 'B1',
    letter, number, source: 'sample', floorSource: 'text', photo, raw: 'B2\nC-14',
  });
  state.here = null;
  location.hash = '#/';
  home();
  toast('예시 기록을 넣었어요. 길 안내도 눌러 보세요');
}

// ---------------------------------------------------------------- 설정 링크 받기
function handleConfigLink() {
  const m = /^#cfg=([A-Za-z0-9_-]+)/.exec(location.hash);
  if (!m) return false;
  let incoming;
  try { incoming = decodeConfig(m[1]); } catch { toast('설정 링크가 올바르지 않아요'); history.replaceState(null, '', location.pathname); return false; }
  history.replaceState(null, '', `${location.pathname}#/`);
  const ev = incoming.elevators.map((e) => `${esc(e.name)} ${esc(e.pillar)}`).join(', ') || '없음';
  const sheet = openSheet(`<h2>주차장 설정을 받았어요</h2>
    <p><strong>${esc(incoming.name)}</strong><br>지하 ${incoming.floors}층까지, 기둥 ${esc(incoming.letters[0])}~${esc(incoming.letters.slice(-1))} × 1~${incoming.maxNumber}<br>엘리베이터: ${ev}</p>
    <div class="stack"><button class="btn btn-primary" id="cfg-yes">이 설정 쓰기</button><button class="btn btn-secondary" id="cfg-no">그만두기</button></div>`);
  sheet.el.querySelector('#cfg-no').onclick = sheet.close;
  sheet.el.querySelector('#cfg-yes').onclick = () => {
    state.cfg = store.saveConfig(incoming);
    store.setWelcomed();
    sheet.close();
    render();
    toast('설정을 적용했어요');
    prefetchOcr();
  };
  return true;
}

// ---------------------------------------------------------------- 오프라인 준비
function supportsSimd() {
  try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch { return false; }
}

// 번호 읽기 엔진 파일을 미리 내려받아 서비스 워커 캐시에 넣는다(지하에서 인터넷이 안 돼도 읽도록).
function prefetchOcr() {
  if (!('serviceWorker' in navigator)) return;
  const core = supportsSimd() ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js';
  const urls = ['tesseract.min.js', 'worker.min.js', core, 'lang/eng.traineddata.gz'].map((f) => new URL(f, LIB).href);
  navigator.serviceWorker.ready.then((reg) => { if (reg.active) reg.active.postMessage({ type: 'warm', urls }); }).catch(() => {});
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  if (location.protocol !== 'https:' && !local) return;
  navigator.serviceWorker.register('sw.js').then(() => {
    if (store.hasConfig() || state.records.length) setTimeout(prefetchOcr, 1500);
  }).catch(() => {});
}

// ---------------------------------------------------------------- 시작
const routes = { '': home, scan, edit, find, settings };

function render() {
  stopCamera();
  const hash = location.hash.replace(/^#\/?/, '');
  const [path, query] = hash.split('?');
  const view = routes[path] || home;
  window.scrollTo(0, 0);
  view(new URLSearchParams(query || ''));
}

window.addEventListener('hashchange', () => { if (!location.hash.startsWith('#cfg=')) render(); else handleConfigLink(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !cam) { refresh().then(() => { if (!location.hash.startsWith('#/scan') && !location.hash.startsWith('#/edit') && !location.hash.startsWith('#/settings')) render(); }); } });

(async () => {
  await refresh();
  handleConfigLink();
  render();
  registerServiceWorker();
})();
