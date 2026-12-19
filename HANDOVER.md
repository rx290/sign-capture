# Sign Capture handover

Where work stands, so a crash, restart or new agent can resume cleanly. Update at the end of every task (newest first). Decisions live in DECISIONS.md.

## 2026-12-19
- Reference video player live (commit eb41b7e): muted loop autoplay, Pause/Replay, 0.5/0.75/1x, beside camera on desktop, above on phone, paused + hidden during countdown and take. Cache 2026-12-19a.
- Clips: new public repo rx290/psl-ref-clips (788 pk-hfad-1 clips, 318 MB, Pages, video/mp4). Release assets do not work inline (octet-stream attachment from another host, blocked by CSP).
- Tests: `tests/test_ref_player.py` (local and `URL=https://rx290.github.io/sign-capture/`, both ALL PASS), `tests/test_full_list.py` ALL PASS. Screenshots `docs/shots_player_1219/`.

## 2026-12-15 (evening)
- Full list mode added: `list788.json` (built by `tools/build_list788.py`), `?list=full`, phases 50 / 106 / 661 = 817 entries, resume at first sign needing takes, hours estimate, reference link. Cache 2026-12-15b. Test: `~/ensei-qa/.venv/bin/python tests/test_full_list.py` (all pass).
- Fixed: "All 738 words" list was really 100 (app.js did not read the `clip` column); it is 738 now.
- Open: 40 Urdu letters + l-two, o-two (Ensei ids) are not in pk-hfad-1, so not in the walk. Add as a separate batch if wanted.

## 2026-12-15
- Upload to MEGA: URL in `MEGA_UPLOAD_URL` (app.js), ZIP named `psl_capture_<signer>_<date>_s<NN>.zip`, English + Urdu instruction after saving; cache 2026-12-15a. Headless Brave test passed (export, importer dry run, button opens the file request).
- Branch `main`, last commit 997b441 Default word list: all 738 words with videos; move Reference-100 users over once, keeping their place (2026-12-14).
- Static recorder at https://rx290.github.io/sign-capture/ (landmarks only, consent first, offline, zip export). Data flows into psl-lab via scripts/import_capture_zip.py.
- Latest: word list of all 738 words with reference clips, MEGA upload step after saving the ZIP.
- Next: learners record the Reference 100 batch; PSL modelling resumes once enough signers per word arrive.
