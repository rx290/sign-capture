#!/usr/bin/env python3
"""Build list788.json, the ordered "Full list" walk of the recorder.

Order: phase 1 = the 50 stage-1 words (WORDS_50.md), phase 2 = signs used in the Ensei app, phase 3 = the rest of the
788 pk-hfad-1 signs. A stage-1 word that is also a pk-hfad-1 sign stays in phase 1 (one entry, one set of takes).

Inputs (all public metadata, no videos are downloaded):
  --assets   tab file "name<TAB>size" of release v0.0.2 of github.com/sign-language-translator/sign-language-datasets
             gh api repos/sign-language-translator/sign-language-datasets/releases --paginate \
               --jq '.[]|select(.tag_name=="v0.0.2")|.assets[]|[.name,.size]|@tsv'
  --map      parallel_texts/pk-dictionary-mapping.json from the same repo (English and Urdu labels)
  --ensei    output of: python3 tools/psl/add_owner_clips.py --list   (in the Ensei repo)
  --stage1   psl-lab-capture/capture/stage1_words.csv (word, urdu)
Usage: python3 tools/build_list788.py --assets A --map M --ensei E --stage1 S --out list788.json
"""
import argparse, csv, json, re, sys
from urllib.parse import quote

REL = "https://github.com/sign-language-translator/sign-language-datasets/releases/download/v0.0.2/"
# stage-1 word -> pk-hfad-1 label, only where it is the same sign (checked by hand against the dictionary mapping)
S1_HFAD = {"what": "what", "who": "who", "we": "we", "mother": "mother", "father": "papa", "brother": "brother", "sister": "sister",
           "help": "help", "doctor": "doctor.physician", "hospital": "hospital", "sick": "ill", "emergency": "emergency",
           "ambulance": "ambulance", "give": "give", "bathroom": "washroom", "house": "house", "today": "today", "good": "good",
           "one": "1", "five": "5", "10": "10"}
safe = lambda s, n=60: (re.sub(r"[^a-z0-9_\-]+", "-", str(s).strip().lower())[:n].strip("-") or "x")
norm = lambda l: l.replace("(", ".").replace(")", "")
AR = re.compile(r"[؀-ۿ]")


def main():
    ap = argparse.ArgumentParser()
    for a in ("assets", "map", "ensei", "stage1", "out"): ap.add_argument("--" + a, required=True)
    o = ap.parse_args()
    labs = [l.split("\t")[0][len("pk-hfad-1_"):-4] for l in open(o.assets) if l.startswith("pk-hfad-1_")]
    assert len(labs) == len(set(labs)) == 788, len(labs)
    tok = {}
    for blk in json.load(open(o.map)):
        for m in blk["mapping"]:
            if m.get("label", "").startswith("pk-hfad-1_"): tok[norm(m["label"][10:])] = m["token"]
    def hf(lab):
        t = tok.get(lab, {}); ur = [u for u in t.get("ur", []) if AR.search(u)] or t.get("ur", [])
        p = lab.split(".")
        en = p[0] + (" (" + " ".join(p[1:]).strip(" -") + ")" if len(p) > 1 and " ".join(p[1:]).strip(" -") else "")
        return {"label": safe(lab), "en": en, "ur": ur[0] if ur else "", "alt": ", ".join(t.get("en", [])[:3]), "clip": REL + "pk-hfad-1_" + quote(lab) + ".mp4", "hfad": lab}
    items, used = [], set()
    # phase 1
    s1 = list(csv.DictReader(open(o.stage1)))
    assert len(s1) == 50, len(s1)
    for r in s1:
        e = {"label": safe(r["word"]), "en": r["word"], "ur": r["urdu"], "alt": "", "phase": 1, "clip": "", "hfad": ""}
        h = S1_HFAD.get(r["word"])
        if h:
            assert h in labs, h
            e["clip"] = hf(h)["clip"]; e["hfad"] = h; used.add(h)
        items.append(e)
    # phase 2: Ensei ids that exist in pk-hfad-1
    ens = {"letter": [], "english": [], "word": []}; kind = None
    for line in open(o.ensei):
        m = re.match(r"(letter|english|word) \(", line)
        if m: kind = m.group(1)
        elif line.startswith("  ") and kind: ens[kind] += line.split()
    unmatched, ensei_ids = [], 0
    for k in ("letter", "english", "word"):
        for i in ens[k]:
            ensei_ids += 1
            if k == "letter": unmatched.append(i); continue
            lab = i if k == "word" else (i[:-4] + ".double-handed-letter" if i.endswith("-two") else i + ".single-handed-letter")
            if lab not in labs: unmatched.append(i); continue
            if lab in used: continue            # already in phase 1
            e = hf(lab); e["phase"] = 2; items.append(e); used.add(lab)
    # phase 3
    for lab in sorted(labs):
        if lab not in used:
            e = hf(lab); e["phase"] = 3; items.append(e); used.add(lab)
    ls = [e["label"] for e in items]
    dup = {x for x in ls if ls.count(x) > 1}
    assert not dup, dup
    json.dump({"version": 1, "source": "pk-hfad-1 release v0.0.2 (CC BY 4.0) + stage-1 list", "items": items}, open(o.out, "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    c = lambda p: sum(1 for e in items if e["phase"] == p)
    print("items", len(items), "phase1", c(1), "phase2", c(2), "phase3", c(3), "hfad covered", len(used), "ensei ids", ensei_ids, "unmatched", len(unmatched))
    print("unmatched:", " ".join(unmatched))
    print("stage1 also in hfad:", sum(1 for e in items if e["phase"] == 1 and e["hfad"]))


main()
