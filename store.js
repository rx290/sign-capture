// Shared by the recorder (app.js) and the review page (review.js).
// Storage: IndexedDB on this device only. Export: one ZIP in the same layout capture/server.py writes:
//   landmarks/<take>.npz   lm float16 (T, K, 3) in the psl/landmarks.py layout, fps float32, aspect float32
//   index.csv              id,label,signer,dataset,frames,hand_frac,error,region,device,created
//   consent/<signer>.json  the consent record
//   review.csv             id,mark (good / bad) when takes were reviewed
//   manifest.json          app name, version, export time, take count

export const APP_VERSION = "2026-12-14e";
export const K = 115;   // 33 pose + 21 left hand + 21 right hand + 40 face points (psl/landmarks.py)
export const FIELDS = ["id", "label", "signer", "dataset", "frames", "hand_frac", "error", "region", "device", "created"];
export const REGIONS = ["punjab", "sindh", "kp", "balochistan", "gb", "ajk", "islamabad", "other"];

export const safe = (s, n = 60) => String(s ?? "").trim().toLowerCase().replace(/[^a-z0-9_\-]+/g, "-").slice(0, n).replace(/^-+|-+$/g, "") || "x";
export const signerCode = s => String(s ?? "").trim().toLowerCase().replace(/[^a-z0-9\-]+/g, "-").slice(0, 40).replace(/^-+|-+$/g, "");

const pad = (n, w = 2) => String(n).padStart(w, "0");
export function localIso(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
export function stamp(d = new Date()) {   // yymmddHHMMSSmmm, like the server's take ids
  return `${pad(d.getFullYear() % 100)}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}${pad(d.getMilliseconds(), 3)}`;
}

// ---------- IndexedDB ----------
let dbp = null;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open("sign-capture", 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore("takes", { keyPath: "id" });
      d.createObjectStore("consent", { keyPath: "signer" });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode), s = t.objectStore(store);
    const r = fn(s);
    t.oncomplete = () => res(r && "result" in r ? r.result : undefined);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error("storage aborted (phone storage full?)"));
  });
}
export const putTake = t => tx("takes", "readwrite", s => s.put(t));
export const getTake = id => tx("takes", "readonly", s => s.get(id));
export const delTake = id => tx("takes", "readwrite", s => s.delete(id));
export const allTakes = () => tx("takes", "readonly", s => s.getAll());
export const putConsent = c => tx("consent", "readwrite", s => s.put(c));
export const allConsent = () => tx("consent", "readonly", s => s.getAll());
export async function wipeAll() { await tx("takes", "readwrite", s => s.clear()); await tx("consent", "readwrite", s => s.clear()); }
export async function persist() { try { return navigator.storage && navigator.storage.persist ? await navigator.storage.persist() : false; } catch { return false; } }

// ---------- float16 ----------
const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
export function toHalf(v) {
  if (Number.isNaN(v)) return 0x7e00;
  f32[0] = v; const x = u32[0];
  const sign = (x >>> 16) & 0x8000; let e = ((x >>> 23) & 0xff) - 127 + 15; let m = x & 0x7fffff;
  if (e >= 31) return sign | 0x7c00;                      // overflow to inf
  if (e <= 0) {                                            // subnormal or zero
    if (e < -10) return sign;
    m = (m | 0x800000) >> (1 - e);
    return sign | ((m + 0x1000) >> 13);
  }
  const h = sign | (e << 10) | (m >> 13);
  return (m & 0x1000) ? h + 1 : h;                          // round half up (fine for landmark coordinates)
}
export function fromHalf(h) {
  const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 0x1f, m = h & 0x3ff;
  if (e === 0) return s * m * 2 ** -24;
  if (e === 31) return m ? NaN : s * Infinity;
  return s * (1 + m / 1024) * 2 ** (e - 15);
}

// frames: array of T frames, each K entries of [x,y,z] or null  ->  Uint16Array (T*K*3) float16, NaN for missing
export function framesToHalf(frames) {
  const T = frames.length, out = new Uint16Array(T * K * 3).fill(0x7e00);
  frames.forEach((f, t) => f.forEach((p, k) => { if (p && k < K) for (let i = 0; i < 3; i++) out[(t * K + k) * 3 + i] = toHalf(p[i]); }));
  return out;
}
export function halfToFrames(u16, T) {
  const frames = [];
  for (let t = 0; t < T; t++) {
    const f = new Array(K).fill(null);
    for (let k = 0; k < K; k++) {
      const o = (t * K + k) * 3, x = fromHalf(u16[o]);
      if (Number.isFinite(x)) f[k] = [x, fromHalf(u16[o + 1]), fromHalf(u16[o + 2])];
    }
    frames.push(f);
  }
  return frames;
}
export const handFrac = frames => frames.filter(f => f.slice(33, 75).some(Boolean)).length / Math.max(frames.length, 1);

// ---------- .npy / .npz ----------
function npy(descr, shape, bytes) {
  const shp = shape.length === 0 ? "()" : shape.length === 1 ? `(${shape[0]},)` : `(${shape.join(", ")})`;
  let header = `{'descr': '${descr}', 'fortran_order': False, 'shape': ${shp}, }`;
  const total = 10 + header.length + 1;
  header += " ".repeat((64 - (total % 64)) % 64) + "\n";
  const out = new Uint8Array(10 + header.length + bytes.byteLength);
  out.set([0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59, 1, 0], 0);
  out[8] = header.length & 0xff; out[9] = header.length >> 8;
  for (let i = 0; i < header.length; i++) out[10 + i] = header.charCodeAt(i);
  out.set(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), 10 + header.length);
  return out;
}
export function parseNpy(u8) {
  const hl = u8[8] | (u8[9] << 8), header = new TextDecoder().decode(u8.subarray(10, 10 + hl));
  const descr = /'descr':\s*'([^']+)'/.exec(header)[1];
  const shape = (/'shape':\s*\(([^)]*)\)/.exec(header)[1]).split(",").map(s => s.trim()).filter(Boolean).map(Number);
  const raw = u8.slice(10 + hl).buffer;
  const data = descr === "<f2" ? new Uint16Array(raw) : descr === "<f4" ? new Float32Array(raw) : descr === "<f8" ? new Float64Array(raw) : null;
  if (!data) throw new Error("unsupported dtype " + descr);
  return { descr, shape, data };
}
export async function makeNpz(take) {
  const z = new JSZip();
  const lm = new Uint16Array(take.lm);
  z.file("lm.npy", npy("<f2", [take.frames, K, 3], lm));
  z.file("fps.npy", npy("<f4", [], new Float32Array([take.fps])));
  z.file("aspect.npy", npy("<f4", [], new Float32Array([take.aspect])));
  return z.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 6 } });
}
export async function readNpz(u8) {
  const z = await JSZip.loadAsync(u8);
  const get = async n => z.file(n) ? parseNpy(await z.file(n).async("uint8array")) : null;
  const lm = await get("lm.npy"), fps = await get("fps.npy"), aspect = await get("aspect.npy");
  if (!lm || lm.descr !== "<f2") throw new Error("lm.npy missing or not float16");
  return { lm: lm.data, T: lm.shape[0], fps: fps ? fps.data[0] : 15, aspect: aspect ? aspect.data[0] : 0.75 };
}

// ---------- CSV ----------
const cell = v => { const s = String(v ?? ""); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const toCsv = (fields, rows) => [fields.join(","), ...rows.map(r => fields.map(f => cell(r[f])).join(","))].join("\r\n") + "\r\n";
export function parseCsv(text) {
  const rows = []; let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; continue; }
    if (c === '"') q = true; else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cur); cur = ""; if (row.some(x => x !== "")) rows.push(row); row = []; }
    else cur += c;
  }
  row.push(cur); if (row.some(x => x !== "")) rows.push(row);
  const head = rows.shift() || [];
  return rows.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}

// ---------- ZIP export / import ----------
export async function buildZip(takes, consents, note = "") {
  const z = new JSZip();
  for (const t of takes) z.file(`landmarks/${t.id}.npz`, await makeNpz(t), { compression: "STORE" });
  z.file("index.csv", toCsv(FIELDS, takes));
  for (const c of consents) z.file(`consent/${c.signer}.json`, JSON.stringify(c, null, 1));
  const marked = takes.filter(t => t.mark);
  if (marked.length) z.file("review.csv", toCsv(["id", "mark"], marked));
  z.file("manifest.json", JSON.stringify({ app: "sign-capture", version: APP_VERSION, exported: localIso(), takes: takes.length, note }, null, 1));
  return z.generateAsync({ type: "blob", mimeType: "application/zip", compression: "DEFLATE" });
}

// Reads a capture ZIP (or the base64 .zip.txt fallback) back into take objects (lm as float16 ArrayBuffer).
export async function readZip(file) {
  let data = new Uint8Array(await file.arrayBuffer());
  if (!(data[0] === 0x50 && data[1] === 0x4b)) {   // not "PK": try the base64 text fallback
    const s = new TextDecoder().decode(data).replace(/[^A-Za-z0-9+/=]/g, "");
    data = Uint8Array.from(atob(s), c => c.charCodeAt(0));
  }
  const z = await JSZip.loadAsync(data);
  const idx = z.file("index.csv") ? parseCsv(await z.file("index.csv").async("string")) : [];
  const marks = z.file("review.csv") ? Object.fromEntries(parseCsv(await z.file("review.csv").async("string")).map(r => [r.id, r.mark])) : {};
  const consents = [];
  for (const n of Object.keys(z.files).filter(n => /^consent\/.+\.json$/.test(n))) consents.push(JSON.parse(await z.file(n).async("string")));
  const takes = [];
  for (const r of idx) {
    const f = z.file(`landmarks/${r.id}.npz`);
    if (!f) continue;
    const n = await readNpz(await f.async("uint8array"));
    takes.push({ ...r, frames: n.T, hand_frac: Number(r.hand_frac), fps: n.fps, aspect: n.aspect, lm: n.lm.buffer, mark: marks[r.id] || "" });
  }
  return { takes, consents };
}

// ---------- skeleton drawing ----------
const HAND = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]];
const POSE = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [0, 7], [0, 8], [9, 10]];
// f: K points in image units (x 0..1 of width, y 0..1 of height). Draws into canvas g of size W x H keeping the camera aspect.
export function drawSkeleton(g, f, W, H, opts = {}) {
  const { aspect = 0.75, mirror = false, bg = "#10161c", clear = true } = opts;
  if (clear) { g.fillStyle = bg; g.fillRect(0, 0, W, H); }
  if (!f) return;
  let w = W, h = W * aspect; if (h > H) { h = H; w = H / aspect; }
  const ox = (W - w) / 2, oy = (H - h) / 2;
  const P = k => f[k] && Number.isFinite(f[k][0]) ? [ox + (mirror ? 1 - f[k][0] : f[k][0]) * w, oy + f[k][1] * h] : null;
  const seg = (a, b, col, lw) => { const p = P(a), q = P(b); if (!p || !q) return; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.strokeStyle = col; g.lineWidth = lw; g.lineCap = "round"; g.stroke(); };
  const lw = Math.max(2, w / 160);
  for (const [a, b] of POSE) seg(a, b, "#4fc3f7", lw * 1.6);
  for (const [a, b] of HAND) { seg(33 + a, 33 + b, "#ffb74d", lw); seg(54 + a, 54 + b, "#81c784", lw); }
  g.fillStyle = "#e0e0e0";
  for (let k = 75; k < K; k++) { const p = P(k); if (p) g.fillRect(p[0] - lw / 2, p[1] - lw / 2, lw, lw); }
}
