"""Step 2: find duplicates.  python scripts/dupes.py

Exact = identical bytes (sha256). Near = looks the same (perceptual hash distance <= 4):
burst shots, re-saved screenshots, resized copies. The biggest file in each group is kept,
the rest are listed in dashboard/data/dupes.json and later copied to _Review/duplicates/.
Also writes work/duplicates.jpg so you can eyeball the groups before trusting them.
"""
import os, sys

from PIL import Image, ImageChops, ImageDraw

sys.path.insert(0, os.path.dirname(__file__))
from common import DATA, OVERRIDES, THUMBS, WORK, load, save

recs = load(os.path.join(DATA, "inventory.json"))
parent = {r["id"]: r["id"] for r in recs}


def find(x):
    while parent[x] != x:
        parent[x] = parent[parent[x]]
        x = parent[x]
    return x


def union(a, b):
    parent[find(b)] = find(a)


by_sha = {}
for r in recs:
    by_sha.setdefault(r["sha256"], []).append(r["id"])
for ids in by_sha.values():
    for x in ids[1:]:
        union(ids[0], x)

byid = {r["id"]: r for r in recs}


def pixels_differ(a, b):
    """Screenshots of the same app look identical to a perceptual hash (dark UI, same layout),
    so for PNGs also require almost no changed pixels: <0.4% of the preview."""
    A = Image.open(os.path.join(THUMBS, f"{a}.jpg")).convert("L")
    B = Image.open(os.path.join(THUMBS, f"{b}.jpg")).convert("L")
    changed = sum(1 for p in ImageChops.difference(A, B).getdata() if p > 40)
    return changed / (A.width * A.height) > 0.004


MAX_DIST = 4  # perceptual hash bits that may differ


def close_pairs(hashed):
    """Every pair of the same kind whose hashes differ in <= MAX_DIST bits, without comparing all pairs.
    Split each hash into MAX_DIST + 1 pieces: two hashes that differ in at most MAX_DIST bits
    must have at least one piece exactly the same, so only files sharing a piece are compared."""
    bits = max((len(h) * 4 for _, _, h in hashed), default=64)
    cuts = [bits * k // (MAX_DIST + 1) for k in range(MAX_DIST + 2)]
    buckets = {}
    for i, kind, h in hashed:
        x = int(h, 16)
        for k in range(MAX_DIST + 1):
            piece = (x >> cuts[k]) & ((1 << (cuts[k + 1] - cuts[k])) - 1)
            buckets.setdefault((kind, k, piece), []).append((i, x))
    seen = set()
    for members in buckets.values():
        for a in range(len(members)):
            for b in range(a + 1, len(members)):
                (i, x), (j, y) = members[a], members[b]
                if (i, j) not in seen and bin(x ^ y).count("1") <= MAX_DIST:
                    seen.add((i, j))
                    yield i, j


hashed = [(r["id"], r["kind"], r["phash"]) for r in recs if r.get("phash") and "error" not in r]
pairs = sorted(close_pairs(hashed))
for n, (a, b) in enumerate(pairs):
    if n % 50 == 0:
        print(f"PROGRESS {n} {len(pairs)}", flush=True)
    if byid[a]["ext"] == ".png" and byid[b]["ext"] == ".png" and byid[a]["sha256"] != byid[b]["sha256"] \
            and pixels_differ(a, b):
        continue
    union(a, b)
print(f"PROGRESS {len(pairs)} {len(pairs)}", flush=True)

groups = {}
for r in recs:
    groups.setdefault(find(r["id"]), []).append(r)
moved = {int(k) for k in load(OVERRIDES, {})}  # put in a folder by hand in the dashboard: no longer a duplicate
out = []
for g in groups.values():
    if len(g) < 2:
        continue
    g.sort(key=lambda r: (-r["bytes"], len(r["name"])))
    extra = [r for r in g[1:] if r["id"] not in moved]
    if not extra:
        continue
    out.append({"keep": g[0]["id"], "dupes": [r["id"] for r in extra],
                "type": "exact" if len({r["sha256"] for r in g}) == 1 else "near",
                "freed": sum(r["bytes"] for r in extra)})
save(os.path.join(DATA, "dupes.json"), out)

# contact sheet: one row per group, keeper first
if out:
    rows = [[g["keep"]] + g["dupes"] for g in out][:60]
    W = min(max(map(len, rows)), 8)
    sheet = Image.new("RGB", (W * 170, len(rows) * 170), "white")
    d = ImageDraw.Draw(sheet)
    for y, row in enumerate(rows):
        for x, i in enumerate(row[:W]):
            sheet.paste(Image.open(os.path.join(THUMBS, f"{i}.jpg")).resize((160, 160)), (x * 170, y * 170))
            d.rectangle((x * 170, y * 170, x * 170 + 60, y * 170 + 14), fill="black")
            d.text((x * 170 + 3, y * 170 + 2), ("KEEP " if x == 0 else "") + str(i), fill="yellow")
    os.makedirs(WORK, exist_ok=True)
    sheet.save(os.path.join(WORK, "duplicates.jpg"), quality=80)

n = sum(len(g["dupes"]) for g in out)
print(f"{len(out)} duplicate groups, {n} extra copies, {sum(g['freed'] for g in out) / 1e9:.2f} GB could be freed"
      + ("  (preview: work/duplicates.jpg)" if out else ""))
