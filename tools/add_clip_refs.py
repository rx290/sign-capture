#!/usr/bin/env python3
"""Add the "ref" field (file name in rx290/psl-ref-clips, without .mp4) to every list788.json item that has a pk-hfad clip.

The clips repo serves the 788 pk-hfad-1 videos (CC BY 4.0) from GitHub Pages under URL-safe names; its clips.json maps each
file to the release v0.0.2 label used in list788.json ("hfad"). words.csv got its "ref" column once on 2026-12-19, matched by
md5 to the numbered reference videos handed to recorders on 14 Dec.
Usage: python3 tools/add_clip_refs.py ~/psl-ref-clips/clips.json
"""
import json, sys

clips = json.load(open(sys.argv[1]))["clips"]
by_v002 = {c["label_v002"]: c["file"][len("clips/"):-4] for c in clips}
d = json.load(open("list788.json"))
n = 0
for e in d["items"]:
    if e.get("hfad"):
        e["ref"] = by_v002[e["hfad"]]; n += 1
json.dump(d, open("list788.json", "w", encoding="utf-8"), ensure_ascii=False, indent=0)
print("refs", n)
