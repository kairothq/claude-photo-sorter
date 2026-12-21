"""Optional: label every file with TypeSafe's Jev image model instead of (or as well as) Claude.

  python scripts/label_jev.py --estimate   # no API calls: count files, estimate tokens
  python scripts/label_jev.py              # label everything -> work/jev.json (resumable)

Needs JEV_KEY (or TYPESAFE_API_KEY) in your environment or in a .env file in this repo.
Each file is one "choice" question: a 280px preview + the folder list from categories.json.
Only the 280px preview leaves your computer, never the original photo.
"""
import os, sys, time
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(__file__))
from common import DATA, JEV_CACHE, JEV_OUT, THUMBS, categories, categories_fingerprint, load, save
import jev

TOKENS_PER_FILE = jev.tokens_per_file(len(categories()))
MODEL = jev.MODEL

recs = load(os.path.join(DATA, "inventory.json"))
done = load(JEV_OUT, {})
FP = categories_fingerprint()
cache = load(JEV_CACHE, {})  # sha256 -> answer, per set of folders: a file is never paid for twice
reused = 0
for r in recs:
    hit = cache.get(r.get("sha256", ""), {})
    if hit.get("fp") == FP and ("error" in done.get(str(r["id"]), {"error": 1})):
        done[str(r["id"])] = {k: v for k, v in hit.items() if k != "fp"} | {"tokens": 0}
        reused += 1
if reused:
    save(JEV_OUT, done)
todo = [r for r in recs if str(r["id"]) not in done or "error" in done[str(r["id"])]]

if "--estimate" in sys.argv:
    print(f"{len(recs)} files, {len(todo)} still to label with Jev" + (f" ({reused} already labelled before)." if reused else "."))
    print(f"Estimated tokens: ~{len(todo) * TOKENS_PER_FILE:,} "
          f"(about {TOKENS_PER_FILE} per file). Multiply by the per-token price on console.typesafe.ai.")
    sys.exit()


KEY = jev.env_key()
cats = categories()
crit = {k: {c["key"]: c["rule"] for c in cats if c["kind"] == k} for k in ("photo", "video")}


def ask(r):
    return r["id"], jev.ask(KEY, os.path.join(THUMBS, f"{r['id']}.jpg"), r["kind"], r["name"], crit[r["kind"]])


byid = {r["id"]: r for r in recs}
print(f"Labelling {len(todo)} files with {MODEL}" + (f" ({reused} reused from before)" if reused else "") + "...", flush=True)
t0, tokens = time.time(), 0
with ThreadPoolExecutor(6) as ex:
    for n, (i, res) in enumerate(ex.map(ask, todo), 1):
        done[str(i)] = res
        tokens += res.get("tokens", 0)
        if "key" in res:
            cache[byid[i].get("sha256", "")] = {"key": res["key"], "confidence": res["confidence"], "fp": FP}
        if n % 10 == 0 or n == len(todo):
            print(f"PROGRESS {n} {len(todo)}", flush=True)
        if n % 50 == 0 or n == len(todo):
            save(JEV_OUT, done)
            save(JEV_CACHE, cache)
            print(f"  {n}/{len(todo)}  tokens so far {tokens:,}", flush=True)
errs = [k for k, v in done.items() if "error" in v]
print(f"Done in {time.time() - t0:.0f}s: {len(done) - len(errs)} labelled, {len(errs)} errors, {tokens:,} tokens."
      + (f" First error: {done[errs[0]]['error']}" if errs else ""))
