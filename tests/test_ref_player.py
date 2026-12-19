"""Headless Brave test of the reference video player (owner 19 Dec 2026).
Run from the repo root: ~/ensei-qa/.venv/bin/python tests/test_ref_player.py
Live site: URL=https://rx290.github.io/sign-capture/ ~/ensei-qa/.venv/bin/python tests/test_ref_player.py
Checks: right clip src for two words, the clip plays (readyState >= 2, not paused, time moves), speed buttons, pause / replay,
auto-play on word change, panel hidden for a stage-1 word without a clip, paused + hidden during countdown and take, back after.
Clips come from https://rx290.github.io/psl-ref-clips/ in both modes, so the test needs the network."""
import http.server, threading, functools, os, sys
from urllib.parse import urljoin
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
H = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
H.log_message = lambda *a, **k: None
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 8797), H); threading.Thread(target=srv.serve_forever, daemon=True).start()
BASE = os.environ.get("URL", "http://127.0.0.1:8797/index.html")
CLIPS = "https://rx290.github.io/psl-ref-clips/clips/"
ok = True
def check(name, cond, info=""):
    global ok; ok &= bool(cond); print(("PASS " if cond else "FAIL ") + name, info)

V = "document.getElementById('refVid')"
def state(): return page.evaluate(f"(() => {{ const v = {V}; return {{ src: v.currentSrc || v.src, rs: v.readyState, paused: v.paused, t: v.currentTime, rate: v.playbackRate,"
                                  f" hidden: document.getElementById('refPanel').classList.contains('hidden') || getComputedStyle(document.getElementById('refPanel')).display === 'none' }}; }})()")
def playing(src_end, name):
    page.wait_for_function(f"{V}.readyState >= 2 && !{V}.paused && {V}.currentTime > 0.2", timeout=20000)
    s = state(); check(name + ": src", s["src"] == CLIPS + src_end, s["src"])
    check(name + ": plays", s["rs"] >= 2 and not s["paused"] and not s["hidden"], s)

def url(q): return BASE + ("&" if "?" in BASE else "?") + q

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/brave-browser", headless=True,
        args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--no-sandbox", "--disable-gpu"])
    for vw, vh, tag in ((1366, 768, "desktop"), (390, 844, "phone")):
        ctx = b.new_context(viewport={"width": vw, "height": vh}); page = ctx.new_page()
        errs = []; page.on("pageerror", lambda e: errs.append(str(e)))
        csp = []; page.on("console", lambda m: csp.append(m.text) if "Content Security Policy" in m.text else None)
        page.goto(url("list=refall&cpu")); page.wait_for_selector("#consentBtn")
        page.evaluate("localStorage.setItem('sc.batch', JSON.stringify('refall'))")
        page.fill("#sid", "test-" + tag); page.check("#cLm"); page.check("#cAdult")
        page.click("#consentBtn"); page.wait_for_selector("#workCard:not(.hidden)")
        page.wait_for_function("document.getElementById('wordEn').textContent !== '...'")
        page.select_option("#batch", "refall"); page.wait_for_timeout(300)
        w1 = page.evaluate("document.getElementById('wordEn').textContent")
        playing("aap.mp4", f"{tag} word 1 ({w1})")
        page.click("#nextBtn")
        playing("me.mp4", f"{tag} word 2 auto-plays on Next")
        # layout: beside the camera on desktop, above it on a phone
        rv, st = page.evaluate("[document.getElementById('refPanel').getBoundingClientRect().toJSON(), document.getElementById('stage').getBoundingClientRect().toJSON()]")
        if tag == "desktop": check("desktop: video beside camera", rv["right"] <= st["left"] + 1 and abs(rv["top"] - st["top"]) < 40, (rv, st))
        else: check("phone: video above camera", rv["bottom"] <= st["top"] + 1, (rv, st))
        if tag == "desktop":
            page.click(".speeds button[data-rate='0.5']"); check("speed 0.5x", abs(state()["rate"] - 0.5) < 1e-6, state()["rate"])
            t0 = state()["t"]; page.wait_for_timeout(1000); dt = state()["t"] - t0
            check("0.5x really slower (about 0.5 s per second)", 0.2 < dt < 0.8 or dt < 0, dt)
            page.click(".speeds button[data-rate='0.75']"); check("speed 0.75x", abs(state()["rate"] - 0.75) < 1e-6)
            page.click("#nextBtn"); page.wait_for_function(f"!{V}.paused && {V}.readyState >= 2", timeout=20000)
            check("speed kept on next word", abs(state()["rate"] - 0.75) < 1e-6, state()["rate"])
            page.click(".speeds button[data-rate='1']"); check("speed 1x", abs(state()["rate"] - 1) < 1e-6)
            page.click("#refPlay"); check("pause button pauses", state()["paused"])
            page.click("#refReplay"); page.wait_for_timeout(500); check("replay plays from the start", not state()["paused"] and state()["t"] < 1.5, state())
            # countdown + take: paused and hidden, then back
            page.click("#camBtn"); page.wait_for_function("!document.getElementById('recBtn').disabled", timeout=180000)
            page.click("#recBtn"); page.wait_for_timeout(1200)
            s = state(); check("countdown: reference paused and hidden", s["paused"] and s["hidden"], s)
            page.wait_for_function("!document.getElementById('pair').classList.contains('recording')", timeout=30000)
            page.wait_for_function(f"!{V}.paused", timeout=10000); s = state()
            check("after the take: reference shown and playing again", not s["paused"] and not s["hidden"], s)
            # full list: stage-1 word without clip hides the panel, Ensei sign plays
            page.goto(url("list=full&cpu")); page.wait_for_selector("#consentBtn"); page.click("#resumeList button")
            page.wait_for_function("document.getElementById('fullPhase').textContent.length > 0")
            check("stage-1 word without clip: no player, FESF note kept", state()["hidden"] and "psl.org.pk" in page.evaluate("document.getElementById('fullRef').textContent"))
            for _ in range(50): page.click("#nextBtn")
            playing("a-single-handed-letter.mp4", "full list sign 51")
            check("fallback link points at the playable clip", page.evaluate("document.getElementById('refLink').href") == CLIPS + "a-single-handed-letter.mp4")
        check(f"{tag}: no page errors", not errs, errs)
        check(f"{tag}: no CSP violations", not csp, csp[:2])
        ctx.close()
    b.close()
print("ALL PASS" if ok else "SOME FAILED"); sys.exit(0 if ok else 1)
