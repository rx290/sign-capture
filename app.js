import { FilesetResolver, HolisticLandmarker } from "./vendor/mediapipe/vision_bundle.mjs";
import { K, REGIONS, safe, signerCode, localIso, stamp, framesToHalf, handFrac, putTake, delTake, allTakes, putConsent, allConsent,
  wipeAll, persist, buildZip, drawSkeleton, parseCsv, APP_VERSION } from "./store.js";

const $ = id => document.getElementById(id);
const FACE = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185,
  70, 63, 105, 66, 107, 336, 296, 334, 293, 300, 33, 133, 159, 145, 362, 263, 386, 374, 1, 152];   // same as psl/landmarks.py
const FPS = 15, MIN_HAND = 0.5;
// Basic batch: words.csv has no "basic" group, so the first batch is the everyday + numbers + adjectives groups (97 words)
// plus three common words from the main list. Order inside the batch follows words.csv.
const BASIC_GROUPS = ["everyday", "numbers", "adjectives"], BASIC_EXTRA = ["aap", "boy", "book"];
// Reference 100 (default for new recorders): the words.csv rows in group "ref100", in file order. Each has an open-licence
// reference clip (pk-hfad-1, CC BY 4.0) shared with recorders as 001_word.mp4 ... 100_word.mp4 in this same order.
// A reference link is shown only when words.csv itself has a url column with a psl.org.pk word page. Nothing is fetched or embedded.
const REF_OK = /^https:\/\/(www\.)?psl\.org\.pk\//;
// Owner's MEGA file request link (upload-only: uploaders cannot see or download anything in the account).
// Change it here only. No MEGA login, session key or token may ever go in this repo: the page is public.
const MEGA_UPLOAD_URL = "https://mega.nz/filerequest/xd0BjLJWfr0";
// Reference videos (owner 19 Dec 2026: play them on this page, phone and laptop). The 788 pk-hfad-1 clips (CC BY 4.0) are served
// by GitHub Pages from rx290/psl-ref-clips (same origin as this page, video/mp4), because GitHub release assets download as
// application/octet-stream from another host. words.csv and list788.json carry the file name in "ref". No FESF video is used.
const CLIP_BASE = "https://rx290.github.io/psl-ref-clips/clips/";

const ls = {
  get(k, d) { try { const v = localStorage.getItem("sc." + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("sc." + k, JSON.stringify(v)); } catch { /* private mode */ } },
};

// Full list (owner 15 Dec 2026): one signer walks all signs in a fixed order: phase 1 = the 50 stage-1 words, phase 2 = the signs
// used in the Ensei app, phase 3 = the rest of pk-hfad-1 (788 signs). list788.json is built by tools/build_list788.py.
const PHASES = { 1: "Phase 1: stage-1 words", 2: "Phase 2: Ensei app signs", 3: "Phase 3: the rest" };
const MIN_PER_SIGN = 6;
let full = null, fullP = null;
const loadFull = () => fullP || (fullP = fetch("list788.json").then(r => { if (!r.ok) throw new Error("list788.json " + r.status); return r.json(); })
  .then(d => { full = d.items.map(e => ({ word: e.en, label: e.label, urdu: e.ur, roman: "", group: "", url: "", phase: e.phase, clip: e.clip, hfad: e.hfad, ref: e.ref || "", alt: e.alt })); return full; })
  .catch(e => { fullP = null; throw e; }));

let consent = null, words = [], list = [], pos = 0, counts = {}, holistic = null, holisticP = null, stream = null, wake = null;
let recording = false, busy = false, frames = [], lastTake = null, lastT = 0, cancelHandsfree = null, rate = 0, rateN = 0, rateT0 = 0;

function status(t, cls = "") { const s = $("status"); s.textContent = t; s.className = "status " + cls; }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pretty = w => w.replace(/[_-]+/g, " ").trim();

// ---------- consent ----------
for (const r of REGIONS) $("region").add(new Option(r, r, false, r === "punjab"));
$("role").onchange = () => {
  $("roleNote").textContent = $("role").value === "learner"
    ? 'Learner takes are marked "learner": used for training only, never as the correct form of a sign.'
    : "Takes are marked as fluent signing (dataset psl-lab-capture).";
};

$("consentBtn").onclick = async () => {
  if (!$("cLm").checked) return alert("Please tick the points consent box. / نقطوں کی رضامندی ضروری ہے۔");
  if (!$("cAdult").checked) return alert("Only adults (18+) can record in this stage. / اس مرحلے میں صرف ۱۸ سال سے زیادہ عمر۔");
  const sid = signerCode($("sid").value);
  if (!sid) return alert("Please type a signer code, not a real name (e.g. lrn-01). / کوڈ لکھیں۔");
  const role = $("role").value;
  const c = { signer: sid, role, dataset: role === "learner" ? "learner" : "psl-lab-capture", region: $("region").value, device: $("device").value,
    age_group: "18+", adult: true, hearing: role === "deaf" ? "Deaf" : role === "interpreter" ? "hearing (interpreter)" : "hearing learner",
    witness: $("witness").value.trim().slice(0, 60), agree_landmarks: true, agree_video: false, form_version: "2026-12-03",
    app: "sign-capture-web " + APP_VERSION, ua: navigator.userAgent, saved: localIso() };
  await putConsent(c);
  persist();
  start(c);
};

async function showResume() {
  const cs = await allConsent();
  if (!cs.length) return;
  $("resume").classList.remove("hidden");
  const box = $("resumeList"); box.innerHTML = "";
  for (const c of cs) {
    const b = document.createElement("button"); b.className = "ghost";
    b.textContent = `${c.signer} (${c.role}, ${c.region})`;
    b.onclick = () => start(c);
    box.appendChild(b);
  }
}

async function start(c) {
  consent = c; ls.set("signer", c.signer);
  $("who").textContent = `${c.signer} | ${c.role} | ${c.region}`;
  $("consentCard").classList.add("hidden"); $("workCard").classList.remove("hidden");
  if (!words.length) { status("Loading the word list ..."); try { await wordsP; } catch { /* reported at boot */ } }
  if ($("batch").value === "full") { try { await loadFull(); } catch (e) { status("Could not load the full list: " + e.message, "bad"); $("batch").value = "refall"; ls.set("batch", "refall"); } }
  await refreshCounts(); buildList(); show(); updateSendInfo(); status("");
  loadHolistic().catch(() => {});      // warm up in the background
}

$("switchBtn").onclick = () => { stopCamera(); consent = null; $("workCard").classList.add("hidden"); $("consentCard").classList.remove("hidden"); showResume(); };
$("wipeBtn").onclick = async () => {
  if (!confirm("Delete ALL takes and consent records on this phone? This cannot be undone.")) return;
  await wipeAll(); stopCamera(); location.reload();
};

// ---------- words ----------
async function loadWords() {
  const rows = parseCsv(await (await fetch("words.csv")).text());
  words = rows.filter(r => r.word).map(r => ({ word: r.word, label: safe(r.word), urdu: r.urdu || "", roman: r.roman || "", group: r.group || "", clip: r.clip || "", ref: r.ref || "",
    url: REF_OK.test(r.url || "") ? r.url : "" }));
  const dl = $("wordList"); dl.innerHTML = "";
  for (const w of words) dl.appendChild(new Option(w.word));
}

function buildList() {
  const batch = $("batch").value;
  if (batch === "full") list = full ? full.slice() : [];
  else if (batch === "all") list = words.slice();
  else if (batch === "ref") list = words.filter(w => w.group === "ref100");
  // All words with a reference clip (owner 14 Dec 2026): Reference 100 first, then clip "1", then clip "2" (matched later),
  // each in file order, so the list position equals the number of the clip file on MEGA (001 to 738).
  else if (batch === "refall") list = words.filter(w => w.group === "ref100")
    .concat(words.filter(w => w.clip === "1" && w.group !== "ref100"), words.filter(w => w.clip === "2" && w.group !== "ref100"));
  else {
    list = words.filter(w => BASIC_GROUPS.includes(w.group));
    for (const x of BASIC_EXTRA) { const w = words.find(w => w.word === x); if (w && !list.includes(w)) list.push(w); }
    list = list.slice(0, 100);
  }
  pos = Math.min(ls.get("pos." + batch, 0), list.length - 1);
  // start at the first word that still needs takes
  const target = +$("target").value;
  if (batch === "full") { const i = list.findIndex(w => (counts[w.label] || 0) < target); pos = i >= 0 ? i : 0; return; }   // always resume at the first sign still needing takes
  if ((counts[list[pos]?.label] || 0) >= target) { const i = list.findIndex(w => (counts[w.label] || 0) < target); if (i >= 0) pos = i; }
}

async function refreshCounts() {
  counts = {};
  for (const t of await allTakes()) if (t.signer === consent.signer) counts[t.label] = (counts[t.label] || 0) + 1;
}

function show() {
  const w = list[pos]; if (!w) return;
  ls.set("pos." + $("batch").value, pos);
  $("wordEn").textContent = pretty(w.word);
  $("wordUr").textContent = w.urdu;
  $("wordRo").textContent = w.roman ? "Roman: " + w.roman : "";
  const target = +$("target").value, n = counts[w.label] || 0;
  $("takeCount").textContent = `${n} / ${target}`;
  const a = $("refLink");
  if (w.url) { a.href = w.url; a.classList.remove("hidden"); } else { a.removeAttribute("href"); a.classList.add("hidden"); }
  const done = list.filter(x => (counts[x.label] || 0) >= target).length;
  $("batchBar").style.width = (100 * done / list.length).toFixed(1) + "%";
  $("batchText").textContent = `Word ${pos + 1} of ${list.length}. Finished: ${done} of ${list.length} words (${target} takes each).`;
  $("retakeBtn").disabled = !(lastTake && lastTake.label === w.label);
  showFull(w, target);
  showRef(w);
}

// ---------- reference video ----------
// Muted, looping, inline. Plays by itself when the word changes; paused and hidden during countdown and take.
const refUrl = w => w && w.ref ? CLIP_BASE + w.ref + ".mp4" : "";
let refRate = [0.5, 0.75, 1].includes(+ls.get("refRate", 1)) ? +ls.get("refRate", 1) : 1, refManual = false;
function refPlay() { const v = $("refVid"); if (v.getAttribute("src")) { v.muted = true; v.play().catch(() => {}); } }
function showRef(w) {
  const u = refUrl(w), v = $("refVid");
  $("refPanel").classList.toggle("hidden", !u); $("pair").classList.toggle("has-ref", !!u);
  if (!u) { if (v.getAttribute("src")) { v.pause(); v.removeAttribute("src"); v.load(); } v.dataset.ref = ""; return; }
  if (v.dataset.ref === w.ref) return;            // same word redrawn after a take: keep playing
  v.dataset.ref = w.ref; v.src = u; $("refOpen").href = u;
  v.defaultPlaybackRate = refRate; v.playbackRate = refRate; refManual = false;
  if (!recording && !busy) refPlay();
}
function refHold(on) {
  $("pair").classList.toggle("recording", on);
  const v = $("refVid");
  if (on) v.pause(); else if (!refManual) { v.currentTime = 0; refPlay(); }
}
function refButtons() {
  const v = $("refVid");
  $("refPlay").textContent = v.paused ? "Play" : "Pause";
  $("refPlay").setAttribute("aria-label", (v.paused ? "Play" : "Pause") + " reference video");
  for (const b of document.querySelectorAll(".speeds button")) b.classList.toggle("on", +b.dataset.rate === refRate);
}
$("refVid").addEventListener("play", refButtons); $("refVid").addEventListener("pause", refButtons);
$("refVid").addEventListener("loadedmetadata", () => { $("refVid").playbackRate = refRate; });
$("refPlay").onclick = () => { const v = $("refVid"); if (v.paused) { refManual = false; refPlay(); } else { refManual = true; v.pause(); } };
$("refReplay").onclick = () => { const v = $("refVid"); refManual = false; v.currentTime = 0; refPlay(); };
for (const b of document.querySelectorAll(".speeds button")) b.onclick = () => {
  refRate = +b.dataset.rate; ls.set("refRate", refRate);
  const v = $("refVid"); v.defaultPlaybackRate = refRate; v.playbackRate = refRate; refButtons();
};
refButtons();
function showFull(w, target) {
  const on = !!w.phase, a = $("refLink"); $("fullInfo").classList.toggle("hidden", !on);
  if (!on) { a.textContent = "open reference"; return; }
  const dn = x => (counts[x.label] || 0) >= target, tot = list.length, done = list.filter(dn).length;
  const per = p => { const l = list.filter(x => x.phase === p); return `${l.filter(dn).length} / ${l.length}`; };
  $("wordEn").textContent = pretty(w.word) + (w.alt && w.alt.toLowerCase() !== pretty(w.word).toLowerCase() ? "  (" + w.alt + ")" : "");
  $("fullPhase").textContent = `${PHASES[w.phase]}. Sign ${pos + 1} of ${tot}.`;
  $("fullProg").textContent = `Done ${done} / ${tot}. Phase 1 ${per(1)}, phase 2 ${per(2)}, phase 3 ${per(3)}. (${tot} = the 788 pk-hfad signs + ${tot - 788} stage-1 words that are not in it.)`;
  const left = tot - done;
  $("fullHours").textContent = `About ${(left * MIN_PER_SIGN / 60).toFixed(1)} h left (${left} signs x ${MIN_PER_SIGN} min). All ${tot} signs: about ${Math.round(tot * MIN_PER_SIGN / 60)} h.`;
  const n = [];
  if (w.clip) { a.href = refUrl(w) || w.clip; a.textContent = "open reference video"; a.classList.remove("hidden"); n.push("Watch the pk-hfad reference video (public CC BY 4.0 clip, one signer from Hamza Foundation Academy), then copy the sign."); }
  if (w.phase === 1) n.push("Stage-1 word: learn the sign from the FESF dictionary (psl.org.pk) in your own browser or on the lab PC, as in the recording brief. Do not copy FESF videos anywhere.");
  $("fullRef").textContent = n.join(" ");
}
function go(d) { if (recording || busy) return; pos = (pos + d + list.length) % list.length; lastTake = null; show(); status(""); }
$("nextBtn").onclick = () => go(1);
$("prevBtn").onclick = () => go(-1);
$("jump").onchange = () => {
  const q = $("jump").value.trim().toLowerCase(); if (!q) return;
  let i = list.findIndex(w => w.word === q || w.label === safe(q));
  if (i < 0) { const w = words.find(w => w.word === q); if (w) { $("batch").value = "all"; ls.set("batch", "all"); buildList(); i = list.indexOf(w); } }
  if (i >= 0) { pos = i; lastTake = null; show(); }
  $("jump").value = "";
};

// ---------- settings ----------
// 14 Dec: owner chose all 738 words for every recorder. Move anyone still on "Reference 100" to "refall" once,
// keeping their place (refall starts with the same 100 words in the same order).
if (!ls.get("mig.refall", false)) {
  const b = ls.get("batch", null);
  if (b === null || b === "ref") { ls.set("batch", "refall"); const p = ls.get("pos.ref", null); if (p !== null) ls.set("pos.refall", p); }
  ls.set("mig.refall", true);
}
if (new URLSearchParams(location.search).get("list") === "full") ls.set("batch", "full");   // link for the full-list signer: ?list=full
for (const id of ["facing", "secs", "target", "batch"]) {
  const v = ls.get(id, null); if (v !== null) $(id).value = v;
  $(id).onchange = async () => { ls.set(id, $(id).value); if (id === "batch") { if ($("batch").value === "full") { try { await loadFull(); } catch (e) { status("Could not load the full list: " + e.message, "bad"); $("batch").value = "refall"; ls.set("batch", "refall"); } } buildList(); show(); } else if (id === "target") show(); else if (id === "facing" && stream) startCamera(); };
}
$("handsfree").checked = ls.get("handsfree", false);
$("handsfree").onchange = () => ls.set("handsfree", $("handsfree").checked);

// ---------- MediaPipe + camera ----------
function loadHolistic() {
  if (!holisticP) holisticP = (async () => {
    const fs = await FilesetResolver.forVisionTasks("./vendor/mediapipe/wasm");
    const order = new URLSearchParams(location.search).has("cpu") ? ["CPU"] : ["GPU", "CPU"];   // ?cpu forces the CPU path (tests, odd GPUs)
    for (const delegate of order) {
      try {
        holistic = await HolisticLandmarker.createFromOptions(fs, { baseOptions: { modelAssetPath: "./vendor/mediapipe/holistic_landmarker.task", delegate },
          runningMode: "VIDEO", minPoseDetectionConfidence: 0.4, minHandLandmarksConfidence: 0.4 });
        console.log("holistic ready", delegate);
        navigator.serviceWorker?.ready.then(r => r.active && r.active.postMessage("warm")).catch(() => {});
        return holistic;
      } catch (e) { console.warn(delegate, e); }
    }
    holisticP = null;
    throw new Error("MediaPipe Holistic failed to load");
  })();
  return holisticP;
}

function toFrame(r) {
  const f = new Array(K).fill(null);
  const put = (arr, off, idx) => { if (!arr) return; (idx || arr.map((_, i) => i)).forEach((i, n) => { const p = arr[i]; if (p) f[off + n] = [p.x, p.y, p.z]; }); };
  put(r.poseLandmarks?.[0], 0); put(r.leftHandLandmarks?.[0], 33); put(r.rightHandLandmarks?.[0], 54); put(r.faceLandmarks?.[0], 75, FACE);
  return f;
}

function stopCamera() {
  if (stream) stream.getTracks().forEach(t => t.stop());
  stream = null;
  if (wake) { wake.release().catch(() => {}); wake = null; }
}

async function startCamera() {
  status("Loading hand tracker. First time only: about 23 MB, can take a few minutes on a slow connection ...");
  $("camBtn").disabled = true;
  try {
    await loadHolistic();
    stopCamera();
    stream = await navigator.mediaDevices.getUserMedia({ audio: false,
      video: { facingMode: { ideal: $("facing").value }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
    const v = $("cam"); v.srcObject = stream; await v.play();
    const mirror = $("facing").value === "user";
    v.classList.toggle("mirror", mirror); $("overlay").classList.toggle("mirror", mirror);
    $("stage").style.aspectRatio = `${v.videoWidth} / ${v.videoHeight}`;
    try { wake = await navigator.wakeLock?.request("screen"); } catch { /* not supported */ }
    $("recBtn").disabled = false; $("camBtn").textContent = "Restart camera";
    status("Camera on. Stand 1.5 to 2 m away, whole upper body and both hands in view. Then press Record.");
    requestAnimationFrame(loop);
  } catch (e) {
    status("Camera error: " + e.message, "bad");
  } finally { $("camBtn").disabled = false; }
}
$("camBtn").onclick = startCamera;
document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState === "visible" && stream && !wake) { try { wake = await navigator.wakeLock?.request("screen"); } catch { /* ignore */ } }
});

function loop() {
  const v = $("cam");
  if (!stream) return;
  const now = performance.now();
  if (v.readyState >= 2 && now - lastT >= 1000 / FPS) {
    lastT = now;
    let f;
    try { f = toFrame(holistic.detectForVideo(v, now)); } catch (e) { console.warn(e); f = new Array(K).fill(null); }
    const c = $("overlay");
    if (c.width !== v.videoWidth) { c.width = v.videoWidth; c.height = v.videoHeight; }
    const g = c.getContext("2d"); g.clearRect(0, 0, c.width, c.height);
    drawSkeleton(g, f, c.width, c.height, { aspect: c.height / c.width, clear: false });
    if (recording) frames.push(f);
    rateN++;
    if (now - rateT0 > 2000) { rate = rateN * 1000 / (now - rateT0); rateN = 0; rateT0 = now; $("rate").textContent = `${rate.toFixed(0)} fps${rate < 8 ? " (slow phone: close other apps)" : ""}`; }
  }
  requestAnimationFrame(loop);
}

// ---------- recording ----------
async function record() {
  if (recording || busy || !stream || !consent) return;
  if (!list[pos]) { status("The word list is not loaded yet. Check the connection and reload the page.", "bad"); return; }
  busy = true; $("recBtn").disabled = true; $("retakeBtn").disabled = true;
  const w = list[pos], secs = +$("secs").value;
  status(`Get ready: "${pretty(w.word)}"`);
  const cnt = $("count");
  refHold(true);
  for (const n of [3, 2, 1]) { cnt.textContent = n; await sleep(1000); }
  cnt.textContent = ""; cnt.classList.add("rec");
  frames = []; recording = true; $("recBtn").classList.add("on");
  const t0 = performance.now();
  while (performance.now() - t0 < secs * 1000) { cnt.textContent = "REC " + Math.ceil(secs - (performance.now() - t0) / 1000); await sleep(100); }
  recording = false; $("recBtn").classList.remove("on"); cnt.textContent = ""; cnt.classList.remove("rec");
  refHold(false);
  const fr = frames.slice(), hf = handFrac(fr), v = $("cam");
  let ok = false;
  if (fr.length < 5) status("Take too short: the phone could not keep up. Try again. / ریکارڈنگ بہت چھوٹی۔ دوبارہ کریں۔", "bad");
  else if (hf < MIN_HAND) status(`Rejected: hands seen in only ${Math.round(hf * 100)}% of the take (need 50%). Check light, distance and that both hands are in the picture, then try again. / ہاتھ صاف نظر نہیں آئے۔ روشنی اور فاصلہ دیکھیں، دوبارہ کریں۔`, "bad");
  else {
    const d = new Date(), portrait = v.videoHeight > v.videoWidth;
    const take = { id: `cap_${consent.signer}_${w.label}_${stamp(d)}`, label: w.label, signer: consent.signer, dataset: consent.dataset,
      frames: fr.length, hand_frac: Math.round(hf * 1000) / 1000, error: "", region: safe(consent.region),
      device: safe(`${consent.device}-${$("facing").value === "user" ? "front" : "back"}-${portrait ? "portrait" : "landscape"}`, 40),
      created: localIso(d), fps: Math.round(fr.length / secs * 10) / 10, aspect: v.videoHeight / v.videoWidth, lm: framesToHalf(fr).buffer, mark: "", sent: false };
    try {
      await putTake(take);
      lastTake = take; counts[w.label] = (counts[w.label] || 0) + 1; ok = true;
      status(`Saved take ${counts[w.label]} of "${pretty(w.word)}". Hands seen ${Math.round(hf * 100)}%. / محفوظ ہو گیا۔`, "good");
    } catch (e) { status("Could not save: " + e.message, "bad"); }
  }
  busy = false; $("recBtn").disabled = false;
  show(); updateSendInfo();
  const target = +$("target").value;
  if (ok && (counts[w.label] || 0) >= target) {
    status($("status").textContent + " Word done, next word. / اگلا لفظ۔", "good");
    await sleep(1500); if (list[pos] === w) go(1);
  }
  if ($("handsfree").checked && ok) {
    let stop = false; cancelHandsfree = () => { stop = true; };
    await sleep(2000);
    cancelHandsfree = null;
    if (!stop && stream && !recording && !busy) record();
  }
}
$("recBtn").onclick = () => { if (cancelHandsfree) cancelHandsfree(); record(); };
$("retakeBtn").onclick = async () => {
  if (cancelHandsfree) cancelHandsfree();
  if (lastTake && lastTake.label === list[pos].label) {
    await delTake(lastTake.id);
    counts[lastTake.label] = Math.max(0, (counts[lastTake.label] || 1) - 1);
    lastTake = null; show(); updateSendInfo();
  }
  record();
};

// ---------- send ----------
async function updateSendInfo() {
  const all = await allTakes(), unsent = all.filter(t => !t.sent).length;
  $("sendInfo").textContent = `${all.length} takes on this phone, ${unsent} not sent yet. Only body, hand and face points are saved; no video, no photos.`;
}

function download(blob, name) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
async function toBase64(blob) {
  const u8 = new Uint8Array(await blob.arrayBuffer()); let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s).replace(/.{76}/g, "$&\n");
}

let lastExport = null;
$("shareBtn").onclick = async () => {
  const ss = $("sendStatus");
  if (!lastExport) return;
  const { blob, name, text } = lastExport;
  try {
    const zf = new File([blob], name, { type: "application/zip" });
    if (navigator.canShare && navigator.canShare({ files: [zf] })) { await navigator.share({ files: [zf], title: name, text }); return; }
    // Chrome on Android does not share .zip files; a .zip.txt (base64) goes through WhatsApp, and import_capture_zip.py reads it.
    const tf = new File([await toBase64(blob)], name + ".txt", { type: "text/plain" });
    if (navigator.canShare && navigator.canShare({ files: [tf] })) { await navigator.share({ files: [tf], title: name, text }); return; }
    ss.textContent = `Sharing is not available here. Open WhatsApp, attach, Document, and pick ${name} from Downloads.`;
  } catch (e) { if (e.name !== "AbortError") console.warn(e); }
};

$("sendBtn").onclick = async () => {
  const ss = $("sendStatus");
  const takes = (await allTakes()).filter(t => $("inclSent").checked || !t.sent).sort((a, b) => a.id < b.id ? -1 : 1);
  if (!takes.length) { ss.textContent = "Nothing new to send."; return; }
  ss.textContent = `Packing ${takes.length} takes ...`;
  const signers = new Set(takes.map(t => t.signer));
  const consents = (await allConsent()).filter(c => signers.has(c.signer));
  const blob = await buildZip(takes, consents);
  const tag = [...signers].join("+").slice(0, 40);
  // Name = signer code(s) + date + session number of that day on this phone. Signer codes only, never real names.
  const day = localIso().slice(0, 10), sk = `sess.${tag}.${day}`, sn = ls.get(sk, 0) + 1;
  ls.set(sk, sn);
  const name = `psl_capture_${tag}_${day}_s${String(sn).padStart(2, "0")}.zip`;
  const text = `PSL capture: ${takes.length} takes from ${[...signers].join(", ")}`;
  // Owner 14 Dec 2026: recordings go to a MEGA upload link. Save the ZIP, then open the link; sharing stays as a fallback.
  download(blob, name);
  lastExport = { blob, name, text };
  for (const t of takes) { t.sent = true; await putTake(t); }
  ss.textContent = "";
  const en = document.createElement("span"), ur = document.createElement("span");
  en.textContent = `Saved ${name} (${takes.length} takes). Now tap "Upload to MEGA", tap Add, and pick this file from Downloads.`;
  ur.className = "ur";
  ur.textContent = `فائل ${name} محفوظ ہو گئی۔ اب "Upload to MEGA" دبائیں، Add دبائیں، اور Downloads سے یہی فائل چنیں۔`;
  ss.append(en, ur);
  $("megaBtn").hidden = false; $("shareBtn").hidden = false;
  updateSendInfo();
};

// ---------- boot ----------
const wordsP = loadWords();
(async () => {
  $("megaBtn").href = MEGA_UPLOAD_URL;
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(e => console.warn("sw", e));
  try { await wordsP; } catch (e) { status("Could not load the word list: " + e.message, "bad"); }
  await showResume();
  const last = ls.get("signer", null);
  if (last) { const c = (await allConsent()).find(c => c.signer === last); if (c) $("sid").value = c.signer; }
})();
