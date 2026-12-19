"""Headless Brave test of the Full list mode. Run: ~/ensei-qa/.venv/bin/python tests/test_full_list.py (from the repo root)."""
import http.server, threading, functools, json, os, sys, tempfile
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
H = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
H.log_message = lambda *a, **k: None
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 8799), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = os.environ.get("URL", "http://127.0.0.1:8799/index.html?list=full&cpu")
items = json.load(open(ROOT + "/list788.json"))["items"]
ok = True
def check(name, cond, info=""):
    global ok; ok &= bool(cond); print(("PASS " if cond else "FAIL ") + name, info)

def label():  return page.evaluate("document.getElementById('wordEn').textContent")
def txt(i):   return page.evaluate("id => document.getElementById(id).textContent", i)

with sync_playwright() as p:
    dl = tempfile.mkdtemp()
    b = p.chromium.launch(executable_path="/usr/bin/brave-browser", headless=True, downloads_path=dl,
        args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--no-sandbox", "--disable-gpu"])
    ctx = b.new_context(accept_downloads=True); page = ctx.new_page()
    errs = []; page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto(URL); page.wait_for_selector("#consentBtn")
    page.fill("#sid", "st1-02"); page.select_option("#role", "deaf"); page.check("#cLm"); page.check("#cAdult")
    page.click("#consentBtn"); page.wait_for_selector("#workCard:not(.hidden)")
    page.wait_for_function("document.getElementById('fullPhase').textContent.length > 0")
    check("mode selected from ?list=full", page.evaluate("document.getElementById('batch').value") == "full")
    check("first item = stage-1 word 1", label().startswith("assalam o alaikum"), label())
    check("phase text", "Phase 1" in txt("fullPhase") and "of 817" in txt("fullPhase"), txt("fullPhase"))
    check("hours shown", "h left" in txt("fullHours"), txt("fullHours"))
    check("urdu shown", txt("wordUr") == items[0]["ur"], txt("wordUr"))
    check("stage-1 FESF note", "psl.org.pk" in txt("fullRef"))
    # walk the list with Next and compare with the file order
    seq = []
    for i in range(len(items)):
        seq.append(page.evaluate("[document.getElementById('fullPhase').textContent.match(/Phase (\\d)/)[1], document.getElementById('wordEn').textContent]"))
        page.click("#nextBtn")
    ph = [int(s[0]) for s in seq]
    check("phase order 1 x50, 2 x106, 3 x661", ph == [1] * 50 + [2] * 106 + [3] * 661, f"{ph.count(1)}/{ph.count(2)}/{ph.count(3)}")
    check("item 51 is first Ensei sign (a, one hand)", seq[50][1].startswith("a (single"), seq[50][1])
    check("wraps to the start", label().startswith("assalam"))
    # reference link on a phase-2 sign
    for _ in range(50): page.click("#nextBtn")
    href = page.evaluate("document.getElementById('refLink').href")
    check("pk-hfad reference link (playable copy, 19 Dec)", href == "https://rx290.github.io/psl-ref-clips/clips/a-single-handed-letter.mp4", href)
    # fake takes: first 60 labels done (3 takes each) -> resume must land on item 61
    n = page.evaluate("""async labs => { const s = await import('./store.js'); const c = (await s.allConsent())[0];
      for (const l of labs) for (let k = 0; k < 3; k++) await s.putTake({ id: `cap_st1-02_${l}_${k}`, label: l, signer: 'st1-02', dataset: c.dataset, frames: 10, hand_frac: 0.9,
        error: '', region: 'punjab', device: 'phone-front-portrait', created: '2026-12-15T22:00:0' + k, fps: 15, aspect: 1.77, lm: new Float16Array ? new ArrayBuffer(8) : new ArrayBuffer(8), mark: '', sent: false });
      return (await s.allTakes()).length; }""", [e["label"] for e in items[:60]])
    check("fake takes stored", n == 180, n)
    page.reload(); page.wait_for_selector("#consentBtn")
    page.click("#resumeList button"); page.wait_for_selector("#workCard:not(.hidden)")
    page.wait_for_function("document.getElementById('fullPhase').textContent.length > 0")
    check("resume at first sign needing takes (61)", "Sign 61 of" in txt("fullPhase") and label().startswith(items[60]["en"].split(" (")[0]), txt("fullPhase") + " | " + label())
    check("progress counts", txt("fullProg").startswith("Done 60 / 817") and "Phase 1 50 / 50" in txt("fullProg") and "phase 2 10 / 106" in txt("fullProg"), txt("fullProg"))
    check("hours drop", f"{(757*6/60):.1f} h left" in txt("fullHours"), txt("fullHours"))
    # stage-1 style list still works
    page.select_option("#batch", "refall"); page.wait_for_timeout(500); check("other mode unchanged (no full info)", "hidden" in page.evaluate("document.getElementById('fullInfo').className") and "Word 1 of 738" in txt("batchText") or "of 738" in txt("batchText"), txt("batchText"))
    page.select_option("#batch", "full"); check("back to full, resumes 61", "Sign 61 of" in txt("fullPhase"))
    # export
    with page.expect_download() as d: page.click("#sendBtn")
    f = d.value; path = os.path.join(dl, f.suggested_filename); f.save_as(path)
    check("export zip", f.suggested_filename.startswith("psl_capture_st1-02_") and os.path.getsize(path) > 1000, f.suggested_filename)
    import zipfile; z = zipfile.ZipFile(path); idx = z.read("index.csv").decode().splitlines()
    check("zip has 180 takes", len(idx) - 1 == 180, len(idx) - 1)
    page.wait_for_function("!document.getElementById('megaBtn').hidden"); check("MEGA button shown", page.evaluate("!document.getElementById('megaBtn').hidden"))
    check("no page errors", not errs, errs)
    b.close()
print("ALL PASS" if ok else "SOME FAILED"); sys.exit(0 if ok else 1)
