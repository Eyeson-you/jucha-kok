// 저장소: 모든 기록은 이 폰 안에만 남는다(서버 없음).
// 설정·학습값은 localStorage, 주차 기록(사진 포함)은 IndexedDB.
import { normalizeConfig, DEFAULT_CONFIG } from './config.js';

const KEY = { cfg: 'jk.cfg', color: 'jk.color', welcomed: 'jk.welcomed' };
const DB_NAME = 'jucha-kok';
const STORE = 'records';
const KEEP = 30;

function readJson(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v ? JSON.parse(v) : fallback;
  } catch { return fallback; }
}

function writeJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}

export function hasConfig() {
  try { return !!localStorage.getItem(KEY.cfg); } catch { return false; }
}

export function loadConfig() {
  return normalizeConfig(readJson(KEY.cfg, DEFAULT_CONFIG));
}

export function saveConfig(cfg) {
  const c = normalizeConfig(cfg);
  writeJson(KEY.cfg, c);
  return c;
}

export const loadColorModel = () => readJson(KEY.color, {});
export const saveColorModel = (m) => writeJson(KEY.color, m);
export const isWelcomed = () => readJson(KEY.welcomed, false);
export const setWelcomed = () => writeJson(KEY.welcomed, true);

// ---- IndexedDB (안 되는 환경이면 메모리에 보관) ----
let dbPromise = null;
const memory = new Map();

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const store = req.result.createObjectStore(STORE, { keyPath: 'id' });
          store.createIndex('time', 'time');
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch { resolve(null); }
    });
  }
  return dbPromise;
}

function tx(db, mode, fn) {
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const result = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(result && 'result' in result ? result.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export async function listRecords() {
  const db = await openDb();
  if (!db) return [...memory.values()].sort((a, b) => b.time - a.time);
  const all = await tx(db, 'readonly', (s) => s.getAll());
  return (all || []).sort((a, b) => b.time - a.time);
}

export async function putRecord(rec) {
  const db = await openDb();
  if (!db) { memory.set(rec.id, rec); return rec; }
  await tx(db, 'readwrite', (s) => s.put(rec));
  const all = await listRecords();
  if (all.length > KEEP) {
    await tx(db, 'readwrite', (s) => { all.slice(KEEP).forEach((r) => s.delete(r.id)); });
  }
  return rec;
}

export async function deleteRecord(id) {
  const db = await openDb();
  if (!db) { memory.delete(id); return; }
  await tx(db, 'readwrite', (s) => s.delete(id));
}

export async function clearRecords() {
  const db = await openDb();
  memory.clear();
  if (db) await tx(db, 'readwrite', (s) => s.clear());
}

export function newId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}
