"""Video highlights: find the interesting moments in long videos, sort them, and cut them out as clips.

  python scripts/highlights.py find [--len 8] [--per-min 1.5] [--limit N]   # free, local
  python scripts/highlights.py label --estimate                            # count Jev tokens, no calls
  python scripts/highlights.py label                                       # Jev picks a folder per clip (paid)
  python scripts/highlights.py cut ["D:/where/Highlights"]                 # write the kept clips

find: looks at every video of 12 s or more (360 .insv files are skipped). Per second it measures
  how much the picture changes (keyframes only, hardware decoding), sudden sound (horns, cheers,
  laughs) and loudness, and skips dark stretches. The best few windows per video become clips; each
  clip starts in the folder its whole video was sorted into. Results: dashboard/data/highlights.json.
cut: copies each kept clip out of its video without re-encoding (full quality, fast; a clip may start
  up to a second early, at the nearest keyframe). Clips are new files, so they do take disk space.
  Originals are never changed. Writes highlights.csv; clips dropped later are removed on the next cut.
"""
import csv, glob, json, os, re, shutil, statistics, subprocess, sys, tempfile, time
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(__file__))
from common import DATA, WORK, categories, categories_fingerprint, default_dest, inside, load, save, sources_of

HL = os.path.join(WORK, "highlights")
SIG = os.path.join(HL, "signals")
OUT = os.path.join(DATA, "highlights.json")
THUMBS = os.path.join(DATA, "hl")
JEV_CACHE = os.path.join(HL, "jev_cache.json")
MIN_VIDEO = 12  # shorter videos are already short clips
FF = shutil.which("ffmpeg") or "ffmpeg"


def arg(name, default, cast=float):
    return cast(sys.argv[sys.argv.index(name) + 1]) if name in sys.argv else default


def ffmpeg(args, cwd=None):
    return subprocess.run([FF, "-hide_banner", "-nostdin", "-v", "error", *args], cwd=cwd,
                          capture_output=True, text=True, encoding="utf-8", errors="replace")


def read_meta(path):
    """metadata=print output -> [(time, {key: value})]"""
    out, cur = [], None
    if not os.path.exists(path):
        return out
    for line in open(path, encoding="utf-8", errors="replace"):
        m = re.search(r"pts_time:([\d.]+)", line)
        if m:
            cur = (float(m.group(1)), {})
            out.append(cur)
        elif "=" in line and cur:
            k, _, v = line.strip().partition("=")
            try:
                cur[1][k] = float(v)
            except ValueError:
                pass
    return out


def analyse(rec):
    """Per-second signals for one video, cached by file fingerprint so it runs once."""
    cache = os.path.join(SIG, rec["sha256"][:20] + ".json")
    if os.path.exists(cache):
        return load(cache)
    with tempfile.TemporaryDirectory() as tmp:
        vf = "scale=160:90,signalstats,select='gte(scene\\,0)',metadata=print:file=v.txt"
        for hw in (["-hwaccel", "auto"], []):
            r = ffmpeg([*hw, "-skip_frame", "nokey", "-i", rec["path"], "-map", "0:v:0", "-an", "-vf", vf, "-f", "null", "-"], cwd=tmp)
            if os.path.exists(os.path.join(tmp, "v.txt")) and os.path.getsize(os.path.join(tmp, "v.txt")) > 0:
                break
        af = ("aresample=16000,asetnsamples=8000,astats=metadata=1:reset=1:measure_overall=RMS_level:measure_perchannel=none,"
              "ametadata=print:key=lavfi.astats.Overall.RMS_level:file=a.txt")
        ffmpeg(["-i", rec["path"], "-vn", "-map", "0:a:0?", "-af", af, "-f", "null", "-"], cwd=tmp)
        video, audio = read_meta(os.path.join(tmp, "v.txt")), read_meta(os.path.join(tmp, "a.txt"))
    n = max(1, int(rec.get("duration") or 0))
    scene, yavg, rms = [None] * n, [None] * n, [-90.0] * n
    for t, kv in video:
        s = min(n - 1, int(t))
        scene[s] = max(scene[s] or 0, kv.get("lavfi.scene_score", 0))
        yavg[s] = kv.get("lavfi.signalstats.YAVG", yavg[s])
    for t, kv in audio:
        s = min(n - 1, int(t))
        v = kv.get("lavfi.astats.Overall.RMS_level", -90)
        rms[s] = max(rms[s], v if v > -90 else -90)
    for arr, empty in ((scene, 0.0), (yavg, 100.0)):  # keyframes may be sparser than one per second
        last = empty
        for i, v in enumerate(arr):
            arr[i] = last = v if v is not None else last
    sig = {"n": n, "scene": [round(x, 4) for x in scene], "yavg": [round(x, 1) for x in yavg],
           "rms": [round(x, 1) for x in rms], "frames": len(video)}
    save(cache, sig)
    return sig


def pct(xs, q):
    s = sorted(xs)
    return s[min(len(s) - 1, int(q * (len(s) - 1)))] if s else 0


def pick(sig, length, per_min):
    """Score every second, smooth over the clip length, take the best non-overlapping windows."""
    n, sc, ya, rm = sig["n"], sig["scene"], sig["yavg"], sig["rms"]
    if n < MIN_VIDEO or not sig.get("frames"):
        return []
    top = pct(sc, 0.9) or 1e-6
    has_audio = max(rm) > -89
    order = sorted(rm)
    rank = {v: i / max(1, len(order) - 1) for i, v in enumerate(order)}
    score = []
    for i in range(n):
        motion = min(1.0, sc[i] / top)
        lo, hi = max(0, i - 15), min(n, i + 16)
        spike = min(1.0, max(0.0, (rm[i] - statistics.median(rm[lo:hi])) / 12)) if has_audio else 0
        loud = rank[rm[i]] if has_audio else 0
        s = 0.45 * motion + 0.35 * spike + 0.2 * loud if has_audio else motion
        score.append(s * (0.4 if ya[i] < 28 else 1.0))  # night / lens covered
    L = int(min(length, n - 3))  # a 12 s phone clip gives one shorter moment
    win = [sum(score[i:i + L]) / L for i in range(1, max(2, n - L - 1))]
    if not win:
        return []
    want = max(1, min(20, round(n / 60 * per_min)))
    floor = statistics.median(win)
    chosen = []
    for i in sorted(range(len(win)), key=lambda i: -win[i]):
        if len(chosen) >= want or win[i] < floor and chosen:
            break
        start = i + 1
        if all(abs(start - c) >= L + 2 for c, _ in chosen):
            chosen.append((start, win[i]))
    best = max(win) or 1
    return [(s, min(n, s + L), round(v / best, 3)) for s, v in sorted(chosen)]


def strip(rec, cid, start, end):
    """Three frames (start, middle, end) side by side: the clip's picture in the dashboard."""
    out = os.path.join(THUMBS, cid + ".jpg")
    if os.path.exists(out):
        return
    ts = [start + 0.5, (start + end) / 2, end - 0.7]
    args = []
    for t in ts:
        args += ["-ss", f"{t:.2f}", "-i", rec["path"]]
    fc = ";".join(f"[{i}:v:0]scale=-2:200,setsar=1[f{i}]" for i in range(3)) + ";[f0][f1][f2]hstack=3"
    r = ffmpeg([*args, "-filter_complex", fc, "-frames:v", "1", "-q:v", "4", "-y", out])
    if r.returncode and not os.path.exists(out):  # odd stream: just the middle frame
        ffmpeg(["-ss", f"{ts[1]:.2f}", "-i", rec["path"], "-frames:v", "1", "-vf", "scale=-2:200", "-q:v", "4", "-y", out])


def find():
    length, per_min, limit = arg("--len", 8, int), arg("--per-min", 1.5), arg("--limit", 0, int)
    inv = load(os.path.join(DATA, "inventory.json"), [])
    labels = load(os.path.join(DATA, "labels.json"), {})
    vids = [r for r in inv if r["kind"] == "video" and r["ext"] != ".insv" and (r.get("duration") or 0) >= MIN_VIDEO]
    vids.sort(key=lambda r: r["path"])
    if limit:
        vids = vids[:limit]
    skipped = sum(1 for r in inv if r["kind"] == "video" and r["ext"] == ".insv")
    mins = sum(r["duration"] for r in vids) / 60
    print(f"Looking at {len(vids)} videos ({mins:.0f} min of footage)"
          + (f"; {skipped} 360° .insv files skipped" if skipped else "") + "...", flush=True)
    os.makedirs(SIG, exist_ok=True)
    os.makedirs(THUMBS, exist_ok=True)
    old = {c["id"]: c for c in load(OUT, {}).get("items", [])}
    items, t0 = [], time.time()
    with ThreadPoolExecutor(2) as ex:
        for n, (rec, sig) in enumerate(zip(vids, ex.map(analyse, vids)), 1):
            for start, end, score in pick(sig, length, per_min):
                cid = f"{rec['sha256'][:10]}-{start}"
                prev = old.get(cid, {})
                items.append({"id": cid, "vid": rec["id"], "name": rec["name"], "path": rec["path"], "root": rec.get("root", 0),
                              "start": start, "end": end, "score": score,
                              "key": prev.get("key") or labels.get(str(rec["id"])) or "", "by": prev.get("by", "video"),
                              "keep": prev.get("keep", True)})
            print(f"CLIPS {len(items)}", flush=True)  # running count for the dashboard
            print(f"PROGRESS {n} {len(vids)}", flush=True)
    print(f"Found {len(items)} moments in {time.time() - t0:.0f}s. Making previews...", flush=True)
    with ThreadPoolExecutor(3) as ex:
        recs = {r["id"]: r for r in vids}
        for n, _ in enumerate(ex.map(lambda c: strip(recs[c["vid"]], c["id"], c["start"], c["end"]), items), 1):
            if n % 10 == 0 or n == len(items):
                print(f"PROGRESS {n} {len(items)}", flush=True)
    save(OUT, {"made": time.time(), "len": length, "per_min": per_min, "videos": len(vids), "minutes": round(mins),
               "skipped_360": skipped, "items": items, "cut": load(OUT, {}).get("cut")})
    print(f"Done: {len(items)} highlight clips from {len(vids)} videos.")


def label():
    import jev
    data = load(OUT) or sys.exit("Find highlights first.")
    cats = categories()
    crit = {c["key"]: c["rule"] for c in cats if c["kind"] == "video"}
    fp = categories_fingerprint(cats)
    cache = load(JEV_CACHE, {})
    todo = []
    for c in data["items"]:
        hit = cache.get(c["id"], {})
        if hit.get("fp") == fp:
            if c.get("by") != "hand":
                c["key"], c["by"] = hit["key"], "jev"
        elif c.get("by") != "hand":
            todo.append(c)
    per = jev.tokens_per_file(len(cats))
    if "--estimate" in sys.argv:
        print(f"{len(data['items'])} clips, {len(todo)} still to label with Jev. Estimated tokens: ~{len(todo) * per:,}")
        return
    key = jev.env_key()
    print(f"Labelling {len(todo)} clips with {jev.MODEL}...", flush=True)
    from PIL import Image

    def one(c):
        im = Image.open(os.path.join(THUMBS, c["id"] + ".jpg"))
        w = im.width // 3
        mid = im.crop((w, 0, 2 * w, im.height)) if im.width > im.height * 2 else im
        return c, jev.ask(key, mid, "video", c["name"], crit)

    tokens, errs = 0, 0
    with ThreadPoolExecutor(6) as ex:
        for n, (c, res) in enumerate(ex.map(one, todo), 1):
            if "key" in res and res["key"] in crit:
                c["key"], c["by"] = res["key"], "jev"
                cache[c["id"]] = {"key": res["key"], "confidence": res["confidence"], "fp": fp}
                tokens += res.get("tokens", 0)
            else:
                errs += 1
            if n % 10 == 0 or n == len(todo):
                print(f"PROGRESS {n} {len(todo)}", flush=True)
            if n % 50 == 0 or n == len(todo):
                save(JEV_CACHE, cache)
                save(OUT, data)
    save(JEV_CACHE, cache)
    save(OUT, data)
    print(f"Done: {len(todo) - errs} clips labelled, {errs} errors, {tokens:,} tokens.")


def cut():
    data = load(OUT) or sys.exit("Find highlights first.")
    src = load(os.path.join(DATA, "source.json"), {})
    sources = sources_of(src)
    base = src.get("sorted") or default_dest(sources)
    dest = os.path.abspath(sys.argv[2] if len(sys.argv) > 2 and sys.argv[2] else os.path.join(os.path.dirname(base), "Highlights"))
    if any(inside(dest, s) for s in sources):
        sys.exit("Put the highlight clips outside your photo folders.")
    cats = {c["key"]: c for c in categories()}
    fallback = [c for c in cats.values() if c["kind"] == "video"][-1]["key"]
    os.makedirs(dest, exist_ok=True)
    manifest = os.path.join(dest, "highlights.csv")  # also marks the folder as ours, so scans skip it
    before = set()
    if os.path.exists(manifest):
        with open(manifest, encoding="utf-8") as f:
            before = {row["clip"] for row in csv.DictReader(f)}
    keep = [c for c in data["items"] if c.get("keep", True)]
    rows, made, fails = [], 0, []
    for n, c in enumerate(keep, 1):
        folder = cats.get(c["key"], cats[fallback])["label"].replace("&", "and").replace("/", "-")
        stem, ext = os.path.splitext(c["name"])
        out = os.path.join(dest, folder, f"{stem}_{c['start'] // 60:02d}m{c['start'] % 60:02d}s{ext.lower() or '.mp4'}")
        os.makedirs(os.path.dirname(out), exist_ok=True)
        if not os.path.exists(out):
            tmp = out + ".part" + (ext.lower() or ".mp4")
            r = ffmpeg(["-ss", str(c["start"]), "-i", c["path"], "-t", str(c["end"] - c["start"]), "-map", "0:v:0", "-map", "0:a:0?",
                        "-c", "copy", "-avoid_negative_ts", "make_zero", "-movflags", "+faststart", "-y", tmp])
            if r.returncode or not os.path.exists(tmp):
                fails.append(f"{c['name']} @ {c['start']}s: {r.stderr.strip()[-160:]}")
                if os.path.exists(tmp):
                    os.remove(tmp)
                continue
            os.replace(tmp, out)
            made += 1
        rows.append({"clip": out, "source": c["path"], "start": c["start"], "end": c["end"], "folder": folder, "score": c["score"]})
        print(f"PROGRESS {n} {len(keep)}", flush=True)
    removed = 0
    for old in before - {r["clip"] for r in rows}:  # only files this script wrote, never originals
        if os.path.exists(old) and inside(old, dest):
            os.remove(old)
            removed += 1
    with open(manifest, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, ["clip", "source", "start", "end", "folder", "score"])
        w.writeheader()
        w.writerows(rows)
    for d in glob.glob(os.path.join(dest, "*")):
        if os.path.isdir(d) and not os.listdir(d):
            os.rmdir(d)
    data["cut"] = dest
    save(OUT, data)
    size = sum(os.path.getsize(r["clip"]) for r in rows if os.path.exists(r["clip"]))
    print(f"Done: {len(rows)} clips in {dest} ({size / 1e9:.1f} GB), {made} new, {removed} removed."
          + (f" {len(fails)} failed, first: {fails[0]}" if fails else ""))


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    {"find": find, "label": label, "cut": cut}.get(cmd, lambda: sys.exit(__doc__))()
