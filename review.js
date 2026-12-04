import { allTakes, allConsent, putTake, readZip, buildZip, halfToFrames, drawSkeleton, stamp } from "./store.js";

const $ = id => document.getElementById(id);
let takes = [], consents = [], source = "", cur = -1, playId = 0;

function visible() {
  const f = $("filter").value;
  return takes.filter(t => f === "all" || (f === "unmarked" ? !t.mark : t.mark === f));
}

function renderList() {
  const box = $("list"); box.innerHTML = "";
  const v = visible();
  v.forEach(t => {
    const d = document.createElement("div");
    d.className = takes.indexOf(t) === cur ? "sel" : "";
    const left = document.createElement("span"); left.textContent = `${t.label} `;
    const small = document.createElement("small"); small.className = "note"; small.textContent = `${t.signer} ${t.created}`; left.appendChild(small);
    const tag = document.createElement("span"); tag.className = "tag " + (t.mark || ""); tag.textContent = t.mark || `${Math.round(t.hand_frac * 100)}% hands`;
    d.append(left, tag);
    d.onclick = () => select(takes.indexOf(t));
    box.appendChild(d);
  });
  const good = takes.filter(t => t.mark === "good").length, bad = takes.filter(t => t.mark === "bad").length;
  $("src").textContent = `${source}: ${takes.length} takes, ${good} good, ${bad} bad, ${takes.length - good - bad} not marked. Keys: G good, B bad, N next, P previous, space replay.`;
  $("saveBtn").disabled = !takes.length;
}

function select(i) {
  if (i < 0 || i >= takes.length) return;
  cur = i; const t = takes[i];
  $("title").textContent = `${t.label} (${t.dataset})`;
  $("meta").textContent = `${t.id} | ${t.frames} frames at ${t.fps} fps | hands ${Math.round(t.hand_frac * 100)}% | ${t.region} | ${t.device}`;
  ["goodBtn", "badBtn", "playBtn"].forEach(b => $(b).disabled = false);
  renderList(); play();
}

function play() {
  const t = takes[cur]; if (!t) return;
  const fr = t._frames || (t._frames = halfToFrames(new Uint16Array(t.lm), t.frames));
  const c = $("skel");
  const portrait = t.aspect > 1;
  c.width = portrait ? 480 : 640; c.height = portrait ? 640 : 480;
  const g = c.getContext("2d"), id = ++playId, dt = 1000 / t.fps * ($("slow").checked ? 2 : 1);
  let k = 0;
  const tick = () => {
    if (id !== playId) return;
    drawSkeleton(g, fr[k], c.width, c.height, { aspect: t.aspect, mirror: /front/.test(t.device) });
    g.fillStyle = "#fff"; g.font = "16px system-ui"; g.fillText(`${k + 1}/${fr.length}`, 10, 22);
    k++; if (k < fr.length) setTimeout(tick, dt); else setTimeout(() => { if (id === playId) { k = 0; tick(); } }, 800);
  };
  tick();
}

async function mark(m) {
  const t = takes[cur]; if (!t) return;
  t.mark = t.mark === m ? "" : m;
  if (source === "this phone") { const { _frames, ...rest } = t; await putTake(rest); }
  const v = visible(), i = v.indexOf(t);
  if (i >= 0 && i + 1 < v.length) select(takes.indexOf(v[i + 1])); else renderList();
}

function step(d) {
  const v = visible(); const i = v.indexOf(takes[cur]);
  const n = v[Math.max(0, Math.min(v.length - 1, (i < 0 ? 0 : i + d)))]; if (n) select(takes.indexOf(n));
}

$("goodBtn").onclick = () => mark("good");
$("badBtn").onclick = () => mark("bad");
$("playBtn").onclick = play;
$("filter").onchange = renderList;
document.addEventListener("keydown", e => {
  if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
  const k = e.key.toLowerCase();
  if (k === "g") mark("good"); else if (k === "b") mark("bad");
  else if (k === "n" || k === "arrowright" || k === "arrowdown") step(1);
  else if (k === "p" || k === "arrowleft" || k === "arrowup") step(-1);
  else if (k === " ") { e.preventDefault(); play(); }
});

async function load(src, data) {
  takes = data.takes.sort((a, b) => a.id < b.id ? -1 : 1); consents = data.consents; source = src; cur = -1;
  renderList(); if (takes.length) select(0);
}
$("localBtn").onclick = async () => load("this phone", { takes: await allTakes(), consents: await allConsent() });
$("zipIn").onchange = async () => {
  const f = $("zipIn").files[0]; if (!f) return;
  try { await load(f.name, await readZip(f)); } catch (e) { $("src").textContent = "Could not read that file: " + e.message; }
};

$("saveBtn").onclick = async () => {
  $("saveStatus").textContent = "Packing ...";
  const blob = await buildZip(takes, consents, "reviewed");
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
  a.download = `psl_capture_reviewed_${stamp().slice(0, 10)}.zip`; document.body.appendChild(a); a.click(); a.remove();
  $("saveStatus").textContent = `Saved ${a.download} (${takes.filter(t => t.mark).length} marks in review.csv).`;
};

$("localBtn").onclick();
