# sign-capture

A static web page for recording Pakistan Sign Language (PSL) signs on a phone, for the PSL Lab research project.

Open it here: https://rx290.github.io/sign-capture/

## What it is

The page runs MediaPipe Holistic (bundled in `vendor/`, Apache-2.0) in the browser. Each camera frame becomes 115 body, hand and face points. Only these points are kept, in the browser storage of the phone (IndexedDB). No video and no photos are saved or sent.

Flow:

1. Consent screen in English and Urdu. Adults (18+) only. A signer code instead of a real name, region, device and role: learner (default), Deaf signer or interpreter.
2. Word card: the word, its Urdu form when the list has one, and a progress counter. The first batch is "Reference 100": 100 everyday words that each have an open-licence reference clip (pk-hfad-1, CC BY 4.0, group "ref100" in words.csv). "All words with videos" (738: Reference 100 first, then words with `clip` 1, then `clip` 2, so list position = clip file number on MEGA), "Basic 100" and "All words" are in Settings.

   **Full list (817 signs: the 788 pk-hfad signs plus 29 stage-1 words not in it), after Stage 1** (Settings, Word list, or open the site with `?list=full`): walks one signer through every sign in a fixed order: phase 1 the 50 stage-1 words, phase 2 the 106 signs used in the Ensei app, phase 3 the other 661 pk-hfad-1 signs (817 entries = the 788 pk-hfad signs + 29 stage-1 words not in it). It always jumps to the first sign still needing takes, shows done / total, progress per phase, an hours estimate (6 min per sign, about 82 h) and the reference (a public pk-hfad release clip link, or the FESF lookup instruction for stage-1 words). Data file `list788.json`, built by `tools/build_list788.py`; test `tests/test_full_list.py`.
   **Reference video player** (19 Dec 2026): when the word has a pk-hfad-1 clip, the clip plays on the page by itself (muted, looping, inline, phone and laptop), beside the camera on a wide screen and above it on a phone. Buttons: Pause / Play, Replay, speed 0.5x, 0.75x, 1x (kept between words), "open in new tab". The credit line "pk-hfad-1 ... CC BY 4.0" sits under the video. During the countdown and the take the video is paused and hidden, then it plays again. Stage-1 words without an open clip show no player and keep the FESF lookup text. The clips are served by GitHub Pages from the public repo [rx290/psl-ref-clips](https://github.com/rx290/psl-ref-clips) (all 788 pk-hfad-1 clips, renamed only, 318 MB, `video/mp4`, same origin as this page). The GitHub release files cannot be used inline: they download as `application/octet-stream` attachments from a signed URL on another host that the page's Content-Security-Policy blocks. `words.csv` and `list788.json` carry the clip file name in `ref` (`tools/add_clip_refs.py`). Test: `tests/test_ref_player.py`.
3. Record: 3-2-1 countdown, then the take stops by itself after the set time (default 4 seconds). Default 3 takes per word, then the next word comes up.
4. Quality check: a take is rejected with a message when hands are visible in less than half of the frames. Re-take deletes the last take of the current word and records again.
5. Hands-free mode (Settings) starts the next take by itself after a good one, for recording alone with the phone on a tripod.

Takes from the learner role are tagged `dataset=learner`. They are used for training only, never as the correct form of a sign.

## Privacy

- Nothing leaves the phone until you press **Send to Asad**, and then only as a file that you send yourself.
- No server, no accounts, no analytics, no cookies. A Content-Security-Policy blocks requests to any other site; the only outside files are the public reference clips from rx290.github.io (videos are only played, nothing is sent).
- After the first load the page works offline (a service worker keeps about 23 MB of files).
- **Delete all data on this phone** is under "More" on the recording screen. To delete data that was already sent, give your signer code to Asad; it is deleted within 14 days.

## How to record

- Put the phone on a tripod, landscape or portrait. Use the front camera to see yourself, or the back camera for better quality.
- Good, even light from the front. No window or lamp behind you.
- Plain background, plain clothes that contrast with your skin.
- Stand 1.5 to 2 m from the phone so your head, upper body and both hands stay in the picture, also when your hands go up or out.
- The small number in the corner of the camera view is the tracking speed. Below 8 fps, close other apps.

## Sending

**Send to Asad** packs all takes not sent yet into one ZIP:

```
landmarks/<take>.npz    points, float16 (frames, 115, 3), plus fps and aspect
index.csv               id,label,signer,dataset,frames,hand_frac,error,region,device,created
consent/<code>.json     the consent record
review.csv              good / bad marks, when takes were reviewed
manifest.json
```

The ZIP is saved to Downloads as `psl_capture_<signer code>_<date>_s<NN>.zip` (NN = session number of that day on this phone; signer codes only, never names). Then **Upload to MEGA** appears: it opens the owner's MEGA file request in a new tab, where you tap Add and pick that ZIP. Do this after every session. The file request is upload-only: people who upload cannot see or download anything in the MEGA account. The link lives in one constant, `MEGA_UPLOAD_URL` at the top of `app.js`. No MEGA login, session key or token is in this repo, and none may be added: the page is public.

The page cannot put the file into MEGA by itself. The file request page runs on mega.nz, encrypts in its own script and has no cross-origin upload API, so a page on another origin cannot hand it a file; the user picks the saved ZIP there.

Fallback: **Share instead (WhatsApp)** opens the share sheet of the phone. Chrome on Android does not share `.zip` files, so there the same file is shared as `<name>.zip.txt` (base64 text). If the phone cannot share files at all, attach the ZIP in WhatsApp as a Document from Downloads.

## Review

`review.html` opens the takes on this phone or a ZIP file, replays each take as a skeleton animation and lets you mark it good or bad (keys: G good, B bad, N next, P previous, space replay). **Download zip with marks** saves a ZIP with `review.csv` included.

## اردو رہنمائی

1. لنک کھولیں، فارم پڑھیں اور رضامندی دیں۔
2. فون کو اسٹینڈ پر ۱.۵ سے ۲ میٹر دور رکھیں، سامنے سے اچھی روشنی ہو۔
3. ریکارڈ دبائیں اور ۳، ۲، ۱ کے بعد اشارہ کریں۔
4. ہر لفظ کے تین بار اشارے کریں، پھر اگلا لفظ۔
5. آخر میں "Send to Asad" دبائیں اور فائل واٹس ایپ پر بھیج دیں۔

## Files

- `index.html`, `app.js`: consent and recording
- `review.html`, `review.js`: replay and good / bad marks
- `store.js`: device storage, float16 `.npy` / `.npz` writing, ZIP export and import, skeleton drawing
- `sw.js`: offline cache
- `words.csv`: word list. Sources are credited in its `source` column (sign-language-translator pk-hfad-1, CC BY 4.0; Mohib SignSpeak word list, Apache-2.0; WLPSL word list). No FESF / psl.org.pk dictionary videos, images or embeds; the only videos are the pk-hfad-1 reference clips (CC BY 4.0) played from rx290/psl-ref-clips. An "open reference" link appears only for rows that have a `url` column pointing to a psl.org.pk word page.
- `vendor/mediapipe/`: MediaPipe Tasks Vision bundle, WebAssembly and the Holistic model (Apache-2.0, see `vendor/mediapipe/LICENSE.txt`)
- `vendor/jszip/`: JSZip 3.10.1 (MIT or GPLv3, see `vendor/jszip/LICENSE.markdown`)

## Licence

The code in this repository is MIT licensed (see `LICENSE`). Vendored libraries keep their own licences. The word list keeps the licences of its sources.
